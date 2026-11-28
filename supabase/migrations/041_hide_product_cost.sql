-- Hide product and sale-line cost prices from direct authenticated reads.
-- Owners and staff share the authenticated role, so column grants cannot
-- distinguish them. Cost is returned only by owner-checked functions.

revoke select (cost_price) on table public.products from public, anon, authenticated;
revoke select (cost_price) on table public.sale_items from public, anon, authenticated;

create or replace function public.get_owner_products(p_business_id uuid)
returns setof public.products
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.businesses b
    where b.id = p_business_id and b.owner_id = auth.uid()
  ) then
    raise exception 'Not allowed';
  end if;

  return query
  select *
  from public.products
  where business_id = p_business_id
  order by created_at desc;
end;
$$;

revoke all on function public.get_owner_products(uuid) from public, anon;
grant execute on function public.get_owner_products(uuid) to authenticated;

create or replace function public.get_owner_sale_item_costs(p_business_id uuid)
returns table (
  sale_id uuid,
  name text,
  quantity integer,
  price numeric,
  cost_price numeric
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.businesses b
    where b.id = p_business_id and b.owner_id = auth.uid()
  ) then
    raise exception 'Not allowed';
  end if;

  return query
  select si.sale_id, si.name, si.quantity, si.price, si.cost_price
  from public.sale_items si
  join public.sales s on s.id = si.sale_id
  where s.business_id = p_business_id;
end;
$$;

revoke all on function public.get_owner_sale_item_costs(uuid) from public, anon;
grant execute on function public.get_owner_sale_item_costs(uuid) to authenticated;
