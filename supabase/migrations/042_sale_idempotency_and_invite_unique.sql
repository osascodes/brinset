-- Prevent duplicate pending staff invites and duplicate sale submissions.
-- Safe to run once on the existing production database.

alter table public.sales
  add column if not exists idempotency_key text;

create unique index if not exists sales_business_idempotency_key_idx
  on public.sales (business_id, idempotency_key)
  where idempotency_key is not null;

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

grant execute on function public.record_cart_sale_once(uuid, jsonb, text) to authenticated;
