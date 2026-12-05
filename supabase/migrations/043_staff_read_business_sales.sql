-- Allow active staff to read all sales and sale items for their own business.
-- Does not grant cost_price access. Column-level grants from migration 041 remain in place.

drop policy if exists "staff read own sales" on public.sales;
create policy "staff read business sales"
  on public.sales for select
  using (
    exists (
      select 1 from public.staff_members s
      where s.business_id = sales.business_id
        and s.user_id = auth.uid()
        and s.active = true
    )
  );

drop policy if exists "staff read own sale items" on public.sale_items;
create policy "staff read business sale items"
  on public.sale_items for select
  using (
    exists (
      select 1 from public.sales s
      join public.staff_members m on m.business_id = s.business_id
      where s.id = sale_items.sale_id
        and m.user_id = auth.uid()
        and m.active = true
    )
  );
