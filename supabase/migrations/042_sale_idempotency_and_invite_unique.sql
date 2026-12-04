-- Idempotent sale submission.
-- Does not modify or delete existing sales, debts, payments, stock, or invitations.

alter table public.sales
  add column if not exists idempotency_key text,
  add column if not exists submission_snapshot jsonb;

create unique index if not exists sales_business_idempotency_key_idx
  on public.sales (business_id, idempotency_key)
  where idempotency_key is not null;

-- Keep the exact index definition from migration 037.
do $$
declare
  v_conflicts text;
begin
  select string_agg(format('%s | %s | %s', business_id, lower(email), id), E'\n')
  into v_conflicts
  from (
    select business_id, email, id
    from public.staff_members
    where user_id is null
      and active = true
      and invite_revoked_at is null
      and email is not null
      and (business_id, lower(email)) in (
        select business_id, lower(email)
        from public.staff_members
        where user_id is null and active = true and invite_revoked_at is null and email is not null
        group by business_id, lower(email)
        having count(*) > 1
      )
    order by business_id, lower(email), created_at
  ) conflicts;
  if v_conflicts is not null then
    raise exception using
      message = 'Pending staff invite conflicts found. Do not delete them. Revoke the older duplicate, then rerun.',
      detail = v_conflicts,
      hint = 'update public.staff_members set active = false, invite_revoked_at = now() where id = <older-invite-id>;';
  end if;
end $$;

create unique index if not exists staff_pending_email_idx
  on public.staff_members (business_id, lower(email))
  where user_id is null and active = true and invite_revoked_at is null;

do $$
declare
  v_duplicates text;
begin
  select string_agg(format('%s | %s', debt_id, id), E'\n')
  into v_duplicates
  from public.debt_payments
  where kind = 'initial'
    and debt_id in (
      select debt_id from public.debt_payments
      where kind = 'initial'
      group by debt_id
      having count(*) > 1
    );
  if v_duplicates is not null then
    raise exception using
      message = 'Duplicate initial payments found. Review them before creating the unique index.',
      detail = v_duplicates;
  end if;
end $$;

create unique index if not exists debt_payments_one_initial_idx
  on public.debt_payments (debt_id)
  where kind = 'initial';

-- Earlier drafts of this migration introduced shorter signatures.
-- Do not drop them. If they exist, remove execute access so they cannot be used as an alternative path.
do $$
begin
  if to_regprocedure('public.record_cart_sale_once(uuid, jsonb, text)') is not null then
    execute 'revoke all on function public.record_cart_sale_once(uuid, jsonb, text) from public, anon, authenticated';
  end if;
  if to_regprocedure('public.attach_sale_credit(uuid, uuid, numeric, text, numeric)') is not null then
    execute 'revoke all on function public.attach_sale_credit(uuid, uuid, numeric, text, numeric) from public, anon, authenticated';
  end if;
end $$;

create or replace function public.cart_fingerprint(p_items jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_item jsonb;
  v_qty_text text;
  v_qty numeric;
  v_int integer;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Cart items must be an array';
  end if;
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item->'quantity') is distinct from 'number' then
      raise exception 'Quantity must be a JSON number';
    end if;
    v_qty_text := v_item->>'quantity';
    begin
      v_qty := v_qty_text::numeric;
    exception when others then
      raise exception 'Quantity is not a valid number';
    end;
    if v_qty is null
       or v_qty = 'NaN'::numeric
       or v_qty::text in ('NaN', 'Infinity', '-Infinity')
       or v_qty <= 0
       or v_qty <> trunc(v_qty)
       or v_qty > 2147483647 then
      raise exception 'Quantity must be a whole number greater than 0';
    end if;
  end loop;

  return coalesce((
    select jsonb_agg(row_to_json(lines) order by lines.product_id, lines.quantity, lines.n)
    from (
      select
        (item->>'product_id') as product_id,
        (item->>'quantity')::integer as quantity,
        row_number() over (
          partition by item->>'product_id', (item->>'quantity')::integer
          order by ordinality
        ) as n
      from jsonb_array_elements(p_items) with ordinality as requested(item, ordinality)
    ) lines
  ), '[]'::jsonb);
end;
$$;

create or replace function public.record_cart_sale_once(
  p_business_id uuid,
  p_items jsonb,
  p_key text,
  p_snapshot jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_stored jsonb;
  v_item jsonb;
  v_product_id uuid;
  v_quantity integer;
  v_name text;
  v_price numeric;
  v_cost numeric;
  v_stock integer;
  v_sale_id uuid;
  v_total numeric := 0;
  v_snap_mode text;
  v_snap_discount numeric;
  v_snap_received numeric;
  v_final_total numeric;
  v_stored_total numeric;
  v_sale_discount numeric;
  v_original_subtotal numeric;
  v_final numeric;
begin
  if p_key is null or length(trim(p_key)) < 8 then
    raise exception 'Missing submission key';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item';
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'Missing submission details';
  end if;
  if not public.is_business_member(p_business_id) then
    raise exception 'Not allowed';
  end if;
  if public.cart_fingerprint(p_items) is distinct from public.cart_fingerprint(coalesce(p_snapshot->'items', '[]'::jsonb)) then
    raise exception 'Submission details do not match the cart';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_business_id::text || ':' || p_key));

  select id, submission_snapshot into v_existing, v_stored
  from public.sales
  where business_id = p_business_id and idempotency_key = p_key
  limit 1;

  if v_existing is not null then
    if v_stored is distinct from p_snapshot
       or public.cart_fingerprint(p_items) is distinct from (
         select public.cart_fingerprint(coalesce(jsonb_agg(jsonb_build_object('product_id', product_id, 'quantity', quantity)), '[]'::jsonb))
         from public.sale_items
         where sale_id = v_existing
       ) then
      raise exception 'This submission key already belongs to a different sale';
    end if;
    -- For existing submissions, validate partial payment against the correct final total.
    -- New sales are created with total = undiscounted subtotal; discount is applied later.
    if (p_snapshot->>'payment_mode') = 'partial' then
      select total, coalesce(discount, 0) into v_stored_total, v_sale_discount
      from public.sales where id = v_existing;

      v_snap_discount := coalesce((p_snapshot->>'discount')::numeric, 0);
      if jsonb_typeof(p_snapshot->'amount_received') is distinct from 'number' then
        raise exception 'Snapshot amount received must be a JSON number';
      end if;
      begin
        v_snap_received := (p_snapshot->>'amount_received')::numeric;
      exception when others then
        raise exception 'Snapshot amount received is not a valid number';
      end;
      if v_snap_received is null
         or v_snap_received = 'NaN'::numeric
         or v_snap_received::text in ('NaN', 'Infinity', '-Infinity')
         or v_snap_received < 0 then
        raise exception 'Snapshot amount received is not valid';
      end if;

      -- Snapshot discount must be finite, non-negative.
      if v_snap_discount is null
         or v_snap_discount = 'NaN'::numeric
         or v_snap_discount::text in ('NaN', 'Infinity', '-Infinity')
         or v_snap_discount < 0 then
        raise exception 'Discount must be a valid amount';
      end if;

      -- Determine original subtotal and final total.
      if v_sale_discount > 0 then
        -- Discount already applied; stored total is the final total.
        v_original_subtotal := v_stored_total + v_sale_discount;
        v_final := v_stored_total;
      else
        -- Discount not yet applied; stored total is still the subtotal.
        v_original_subtotal := v_stored_total;
        v_final := v_stored_total - v_snap_discount;
      end if;

      if v_snap_discount > v_original_subtotal then
        raise exception 'Discount is more than the total';
      end if;

      if v_snap_received <= 0 or v_snap_received >= v_final then
        raise exception 'Amount received must be more than 0 and less than the total';
      end if;
    end if;
    return v_existing;
  end if;

  -- Validate quantities in both carts before any integer cast or sale creation.
  perform public.cart_fingerprint(p_items);
  perform public.cart_fingerprint(coalesce(p_snapshot->'items', '[]'::jsonb));

  insert into public.sales (business_id, total, recorded_by, idempotency_key, submission_snapshot)
  values (p_business_id, 0, auth.uid(), p_key, p_snapshot)
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    -- Quantity already validated by cart_fingerprint; safe to cast.
    v_quantity := (v_item->>'quantity')::integer;
    select name, price, stock, cost_price into v_name, v_price, v_stock, v_cost
    from public.products
    where id = v_product_id and business_id = p_business_id
    for update;
    if v_name is null then
      raise exception 'Product not found';
    end if;
    if v_stock < v_quantity then
      raise exception 'Not enough stock for %', v_name;
    end if;
    insert into public.sale_items (sale_id, product_id, name, quantity, price, cost_price)
    values (v_sale_id, v_product_id, v_name, v_quantity, v_price, v_cost);
    update public.products set stock = stock - v_quantity where id = v_product_id;
    v_total := v_total + (v_price * v_quantity);
  end loop;

  -- Authoritative validation of payment mode, snapshot fields and partial payment.
  v_snap_mode := coalesce(p_snapshot->>'payment_mode', '');
  if v_snap_mode not in ('paid', 'unpaid', 'partial') then
    raise exception 'Invalid payment mode';
  end if;
  v_snap_discount := coalesce((p_snapshot->>'discount')::numeric, 0);
  if jsonb_typeof(p_snapshot->'amount_received') is distinct from 'number' then
    raise exception 'Snapshot amount received must be a JSON number';
  end if;
  begin
    v_snap_received := (p_snapshot->>'amount_received')::numeric;
  exception when others then
    raise exception 'Snapshot amount received is not a valid number';
  end;
  if v_snap_discount is null
     or v_snap_discount = 'NaN'::numeric
     or v_snap_discount::text in ('NaN', 'Infinity', '-Infinity')
     or v_snap_discount < 0
     or v_snap_discount > v_total then
    raise exception 'Discount is not valid for this sale';
  end if;
  if v_snap_received is null
     or v_snap_received = 'NaN'::numeric
     or v_snap_received::text in ('NaN', 'Infinity', '-Infinity')
     or v_snap_received < 0 then
    raise exception 'Amount received is not valid';
  end if;
  v_final_total := v_total - v_snap_discount;
  if v_snap_mode = 'partial' then
    if v_snap_received <= 0 or v_snap_received >= v_final_total then
      raise exception 'Amount received must be more than 0 and less than the total';
    end if;
  elsif v_snap_mode = 'paid' then
    if v_snap_received <> 0 then
      raise exception 'Paid sales must not record an amount received in the snapshot';
    end if;
  elsif v_snap_mode = 'unpaid' then
    if v_snap_received <> 0 then
      raise exception 'Unpaid sales must not record an amount received';
    end if;
  end if;

  update public.sales set total = v_total where id = v_sale_id;
  return v_sale_id;
end;
$$;

revoke all on function public.record_cart_sale_once(uuid, jsonb, text, jsonb) from public;
revoke all on function public.record_cart_sale_once(uuid, jsonb, text, jsonb) from anon;
grant execute on function public.record_cart_sale_once(uuid, jsonb, text, jsonb) to authenticated;

create or replace function public.apply_sale_discount(p_sale_id uuid, p_discount numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_subtotal numeric;
begin
  if p_discount is null
     or p_discount = 'NaN'::numeric
     or p_discount::text in ('NaN', 'Infinity', '-Infinity')
     or p_discount < 0 then
    raise exception 'Discount must be a valid amount';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_sale.id is null then
    raise exception 'Sale not found';
  end if;
  if not public.is_business_member(v_sale.business_id) then
    raise exception 'Not allowed';
  end if;
  if v_sale.status = 'voided' then
    raise exception 'This sale is voided';
  end if;
  if coalesce(v_sale.discount, 0) > 0 then
    if abs(v_sale.discount - p_discount) > 0.009 then
      raise exception 'This sale already has a different discount';
    end if;
    return;
  end if;
  -- Do not apply or change a discount after a debt or payment has been attached.
  if exists (
    select 1 from public.debts
    where business_id = v_sale.business_id
      and sale_id = p_sale_id
      and status is distinct from 'voided'
  ) then
    raise exception 'Cannot change the discount after credit has been attached to this sale';
  end if;
  select coalesce(sum(quantity * price), 0) into v_subtotal
  from public.sale_items where sale_id = p_sale_id;
  if p_discount > v_subtotal then
    raise exception 'Discount is more than the total';
  end if;
  update public.sales
  set discount = p_discount, total = v_subtotal - p_discount
  where id = p_sale_id;
end;
$$;

revoke all on function public.apply_sale_discount(uuid, numeric) from public;
revoke all on function public.apply_sale_discount(uuid, numeric) from anon;
grant execute on function public.apply_sale_discount(uuid, numeric) to authenticated;

create or replace function public.set_sale_customer(p_sale_id uuid, p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_sale.id is null then
    raise exception 'Sale not found';
  end if;
  if not public.is_business_member(v_sale.business_id) then
    raise exception 'Not allowed';
  end if;
  if v_sale.status = 'voided' then
    raise exception 'This sale is voided';
  end if;
  if not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.business_id = v_sale.business_id
  ) then
    raise exception 'Customer not found';
  end if;
  if v_sale.customer_id is not null and v_sale.customer_id <> p_customer_id then
    raise exception 'This sale already belongs to a different customer';
  end if;
  -- Do not allow a customer change that conflicts with an existing debt.
  if exists (
    select 1 from public.debts
    where business_id = v_sale.business_id
      and sale_id = p_sale_id
      and status is distinct from 'voided'
      and customer_id <> p_customer_id
  ) then
    raise exception 'This sale already has a debt for a different customer';
  end if;
  if v_sale.customer_id is null then
    update public.sales set customer_id = p_customer_id where id = p_sale_id;
  end if;
end;
$$;

revoke all on function public.set_sale_customer(uuid, uuid) from public;
revoke all on function public.set_sale_customer(uuid, uuid) from anon;
grant execute on function public.set_sale_customer(uuid, uuid) to authenticated;

create or replace function public.attach_sale_credit(
  p_sale_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_note text,
  p_received numeric default 0,
  p_due_date date default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_debt public.debts%rowtype;
  v_initial numeric;
  v_snap_mode text;
  v_snap_received numeric;
begin
  if p_amount is null
     or p_amount = 'NaN'::numeric
     or p_amount::text in ('NaN', 'Infinity', '-Infinity')
     or p_amount <= 0 then
    raise exception 'Amount must be a valid amount';
  end if;
  if p_received is null
     or p_received = 'NaN'::numeric
     or p_received::text in ('NaN', 'Infinity', '-Infinity')
     or p_received < 0 then
    raise exception 'Amount received must be a valid amount';
  end if;
  if p_received >= p_amount then
    raise exception 'Amount received must be less than the sale total';
  end if;

  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_sale.id is null then
    raise exception 'Sale not found';
  end if;
  if not public.is_business_member(v_sale.business_id) then
    raise exception 'Not allowed';
  end if;
  if v_sale.status = 'voided' then
    raise exception 'This sale is voided';
  end if;
  if abs(v_sale.total - p_amount) > 0.009 then
    raise exception 'Debt amount does not match the sale total';
  end if;

  -- Enforce the original payment snapshot before creating or reusing any debt or initial payment.
  if v_sale.submission_snapshot is null or jsonb_typeof(v_sale.submission_snapshot) <> 'object' then
    raise exception 'Missing or invalid submission snapshot';
  end if;
  v_snap_mode := coalesce(v_sale.submission_snapshot->>'payment_mode', '');
  if v_snap_mode not in ('unpaid', 'partial') then
    raise exception 'Credit can only be attached to unpaid or partial sales';
  end if;
  if jsonb_typeof(v_sale.submission_snapshot->'amount_received') is distinct from 'number' then
    raise exception 'Snapshot amount received must be a JSON number';
  end if;
  begin
    v_snap_received := (v_sale.submission_snapshot->>'amount_received')::numeric;
  exception when others then
    raise exception 'Snapshot amount received is not a valid number';
  end;
  if v_snap_received is null
     or v_snap_received = 'NaN'::numeric
     or v_snap_received::text in ('NaN', 'Infinity', '-Infinity')
     or v_snap_received < 0 then
    raise exception 'Snapshot amount received is not valid';
  end if;
  if abs(p_received - v_snap_received) > 0.009 then
    raise exception 'Amount received does not match the original submission';
  end if;
  if v_snap_mode = 'unpaid' then
    if p_received <> 0 then
      raise exception 'Unpaid sales must have zero received';
    end if;
  elsif v_snap_mode = 'partial' then
    if p_received <= 0 or p_received >= v_sale.total then
      raise exception 'Partial amount received must be greater than 0 and less than the total';
    end if;
  end if;
  if not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.business_id = v_sale.business_id
  ) then
    raise exception 'Customer not found';
  end if;
  if v_sale.customer_id is not null and v_sale.customer_id <> p_customer_id then
    raise exception 'Sale already belongs to a different customer';
  end if;
  if v_sale.customer_id is null then
    update public.sales set customer_id = p_customer_id where id = p_sale_id;
    v_sale.customer_id := p_customer_id;
  end if;

  perform pg_advisory_xact_lock(hashtext(p_sale_id::text || ':credit'));

  if exists (
    select 1 from public.debts
    where business_id = v_sale.business_id and sale_id = p_sale_id and status = 'voided'
  ) and not exists (
    select 1 from public.debts
    where business_id = v_sale.business_id and sale_id = p_sale_id and status is distinct from 'voided'
  ) then
    raise exception 'This sale already has a voided debt. Create a new sale instead of retrying.';
  end if;

  select * into v_debt
  from public.debts
  where business_id = v_sale.business_id
    and sale_id = p_sale_id
    and status is distinct from 'voided'
  order by created_at
  limit 1
  for update;

  if v_debt.id is not null then
    if v_debt.customer_id <> p_customer_id then
      raise exception 'This sale already has a debt for a different customer';
    end if;
    if abs(v_debt.amount - p_amount) > 0.009 then
      raise exception 'This sale already has a debt for a different amount';
    end if;
    if v_debt.due_date is distinct from p_due_date then
      raise exception 'This sale already has a different due date';
    end if;
  else
    insert into public.debts (business_id, customer_id, amount, note, sale_id, due_date)
    values (v_sale.business_id, p_customer_id, p_amount, nullif(p_note, ''), p_sale_id, p_due_date)
    returning * into v_debt;
  end if;

  select amount into v_initial
  from public.debt_payments
  where business_id = v_sale.business_id and debt_id = v_debt.id and kind = 'initial'
  limit 1;

  if p_received = 0 then
    if v_initial is not null then
      raise exception 'This debt already has an initial payment';
    end if;
    return v_debt.id;
  end if;

  if v_initial is null then
    update public.debts
    set paid = coalesce(paid, 0) + p_received
    where id = v_debt.id and business_id = v_sale.business_id;
    insert into public.debt_payments (business_id, debt_id, amount, kind)
    values (v_sale.business_id, v_debt.id, p_received, 'initial');
  elsif abs(v_initial - p_received) > 0.009 then
    raise exception 'Existing initial payment does not match the requested amount';
  end if;

  return v_debt.id;
end;
$$;

revoke all on function public.attach_sale_credit(uuid, uuid, numeric, text, numeric, date) from public;
revoke all on function public.attach_sale_credit(uuid, uuid, numeric, text, numeric, date) from anon;
grant execute on function public.attach_sale_credit(uuid, uuid, numeric, text, numeric, date) to authenticated;
