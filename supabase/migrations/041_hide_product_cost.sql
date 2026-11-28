-- Hide product and sale-line cost prices from direct reads.
-- Table-level SELECT still allows every column, so a column revoke alone is not enough.
-- Remove table SELECT and grant only the non-cost columns. Owners get cost through checked functions.

revoke select on table public.products from public, anon, authenticated;
revoke select on table public.sale_items from public, anon, authenticated;

grant select (
  id,
  business_id,
  name,
  price,
  stock,
  low_stock_at,
  image_url,
  description,
  category,
  created_at
) on table public.products to anon, authenticated;

grant select (
  id,
  sale_id,
  product_id,
  name,
  quantity,
  price
) on table public.sale_items to authenticated;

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


-- Public storefront can read shop display fields, not owner or billing columns.
revoke select on table public.businesses from anon;
grant select (
  id,
  name,
  phone,
  category,
  slug,
  logo_url,
  instagram,
  tiktok,
  website,
  hero_url,
  store_headline,
  store_description,
  address
) on table public.businesses to anon;
