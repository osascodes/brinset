-- Prevent duplicate sale submissions and keep pending staff invites unique.
-- Does not modify or delete existing financial records.
-- Safe to review and run once on the existing production database.

alter table public.sales
  add column if not exists idempotency_key text;

create unique index if not exists sales_business_idempotency_key_idx
  on public.sales (business_id, idempotency_key)
  where idempotency_key is not null;

-- The pending-invite index was first added in migration 037.
-- Check for conflicts before creating it. Do not delete invitations.
do $$
declare
  v_conflicts text;
begin
  select string_agg(
    format('%s | %s | %s', business_id, lower(email), id),
    E'\n'
  )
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
        where user_id is null
          and active = true
          and invite_revoked_at is null
          and email is not null
        group by business_id, lower(email)
        having count(*) > 1
      )
    order by business_id, lower(email), created_at
  ) conflicts;

  if v_conflicts is not null then
    raise exception using
      message = 'Pending staff invite conflicts found. Do not delete them. Mark the older duplicate as revoked, then rerun this migration.',
      detail = v_conflicts,
      hint = 'update public.staff_members set active = false, invite_revoked_at = now() where id = <older-invite-id>;';
  end if;
end $$;

create unique index if not exists staff_pending_email_idx
  on public.staff_members (business_id, lower(email))
  where user_id is null
    and active = true
    and invite_revoked_at is null
    and email is not null;

create or replace function public.record_cart_sale_once(
  p_business_id uuid,
  p_items jsonb,
  p_key text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_item jsonb;
  v_product_id uuid;
  v_quantity integer;
  v_name text;
  v_price numeric;
  v_cost numeric;
  v_stock integer;
  v_sale_id uuid;
  v_total numeric := 0;
begin
  if p_key is null or length(trim(p_key)) < 8 then
    raise exception 'Missing submission key';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item';
  end if;
  if not public.is_business_member(p_business_id) then
    raise exception 'Not allowed';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_business_id::text || ':' || p_key));

  select id into v_existing
  from public.sales
  where business_id = p_business_id
    and idempotency_key = p_key
  limit 1;
  if v_existing is not null then
    return v_existing;
  end if;

  insert into public.sales (business_id, total, recorded_by, idempotency_key)
  values (p_business_id, 0, auth.uid(), p_key)
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity is null or v_quantity < 1 then
      raise exception 'Quantity must be at least 1';
    end if;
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

  update public.sales set total = v_total where id = v_sale_id;
  return v_sale_id;
end;
$$;

revoke all on function public.record_cart_sale_once(uuid, jsonb, text) from public;
revoke all on function public.record_cart_sale_once(uuid, jsonb, text) from anon;
grant execute on function public.record_cart_sale_once(uuid, jsonb, text) to authenticated;

create or replace function public.attach_sale_credit(
  p_sale_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_note text,
  p_received numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_total numeric;
  v_debt_id uuid;
begin
  if p_amount <= 0 then
    raise exception 'Amount must be greater than 0';
  end if;

  select business_id, total into v_business_id, v_total
  from public.sales
  where id = p_sale_id;
  if v_business_id is null then
    raise exception 'Sale not found';
  end if;
  if not public.is_business_member(v_business_id) then
    raise exception 'Not allowed';
  end if;
  if not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.business_id = v_business_id
  ) then
    raise exception 'Customer not found';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_sale_id::text || ':credit'));

  select id into v_debt_id
  from public.debts
  where business_id = v_business_id
    and sale_id = p_sale_id
    and status is distinct from 'voided'
  order by created_at
  limit 1;

  if v_debt_id is null then
    insert into public.debts (business_id, customer_id, amount, note, sale_id)
    values (v_business_id, p_customer_id, p_amount, nullif(p_note, ''), p_sale_id)
    returning id into v_debt_id;
  end if;

  if p_received > 0 then
    if not exists (
      select 1 from public.debt_payments
      where business_id = v_business_id
        and debt_id = v_debt_id
        and kind = 'initial'
    ) then
      update public.debts
      set paid = p_received
      where id = v_debt_id and business_id = v_business_id;
      insert into public.debt_payments (business_id, debt_id, amount, kind)
      values (v_business_id, v_debt_id, p_received, 'initial');
    end if;
  end if;

  return v_debt_id;
end;
$$;

revoke all on function public.attach_sale_credit(uuid, uuid, numeric, text, numeric) from public;
revoke all on function public.attach_sale_credit(uuid, uuid, numeric, text, numeric) from anon;
grant execute on function public.attach_sale_credit(uuid, uuid, numeric, text, numeric) to authenticated;
