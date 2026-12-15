-- Customer archive and detail permissions.
-- Apply before or after 046. This file does not create or replace is_business_member.
-- Policies call is_business_member, so they follow whichever body is already installed:
--   010 until 046 is applied (owner, or staff with active = true);
--   046 after it is applied (also requires invite_revoked_at is null).
-- Do not treat this file as proven safe to run twice until each statement has been checked
-- on the target database. It has not been executed from the repository.

create schema if not exists brinset_internal;

revoke all on schema brinset_internal from public;
revoke all on schema brinset_internal from anon;
revoke all on schema brinset_internal from authenticated;
revoke all on schema brinset_internal from service_role;

-- One-shot authorisation for a single customer change inside the current transaction.
-- Authenticated, anon, and service_role have no privileges here. A session cannot insert
-- its own grant. archive_customer and restore_customer run as the function owner and insert
-- the row immediately before the update. The trigger consumes it. A custom GUC is not used.
create table if not exists brinset_internal.customer_archive_grant (
  pid integer not null,
  txid xid8 not null,
  customer_id uuid not null,
  operation text not null check (operation in ('archive', 'restore')),
  primary key (pid, txid, customer_id)
);

revoke all on table brinset_internal.customer_archive_grant from public;
revoke all on table brinset_internal.customer_archive_grant from anon;
revoke all on table brinset_internal.customer_archive_grant from authenticated;
revoke all on table brinset_internal.customer_archive_grant from service_role;

alter table brinset_internal.customer_archive_grant enable row level security;

create or replace function brinset_internal.assert_archive_functions_trusted()
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_owner oid;
begin
  select p.proowner into v_owner
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'brinset_internal'
    and p.proname = 'assert_archive_functions_trusted'
    and p.prosecdef is true
    and pg_catalog.pg_get_function_identity_arguments(p.oid) = '';

  if v_owner is null then
    raise exception 'Customer archive is not in the trusted state.';
  end if;

  if (
    select count(*)
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('archive_customer', 'restore_customer')
      and p.prosecdef is true
      and p.proowner = v_owner
      and pg_catalog.pg_get_function_identity_arguments(p.oid) = 'p_customer_id uuid'
  ) is distinct from 2 then
    raise exception 'Customer archive is not in the trusted state.';
  end if;

  if (
    select count(*)
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'guard_customer_row'
      and p.prosecdef is true
      and p.proowner = v_owner
      and pg_catalog.pg_get_function_identity_arguments(p.oid) = ''
  ) is distinct from 1 then
    raise exception 'Customer archive is not in the trusted state.';
  end if;

  if (
    select count(*)
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'guard_customer_assignment'
      and p.prosecdef is true
      and p.proowner = v_owner
      and pg_catalog.pg_get_function_identity_arguments(p.oid) = ''
  ) is distinct from 1 then
    raise exception 'Customer archive is not in the trusted state.';
  end if;

  if (
    select c.relowner
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'brinset_internal'
      and c.relname = 'customer_archive_grant'
      and c.relkind = 'r'
  ) is distinct from v_owner then
    raise exception 'Customer archive is not in the trusted state.';
  end if;
end;
$$;

revoke all on function brinset_internal.assert_archive_functions_trusted() from public;
revoke all on function brinset_internal.assert_archive_functions_trusted() from anon;
revoke all on function brinset_internal.assert_archive_functions_trusted() from authenticated;
revoke all on function brinset_internal.assert_archive_functions_trusted() from service_role;

alter table public.customers
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid;

create or replace function public.guard_customer_row()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_operation text;
begin
  if tg_op = 'DELETE' then
    raise exception 'Customers cannot be deleted. Archive the customer instead.';
  end if;

  if tg_op = 'INSERT' then
    if new.archived_at is not null or new.archived_by is not null then
      raise exception 'New customers cannot be archived.';
    end if;
    return new;
  end if;

  if new.business_id is distinct from old.business_id
     or new.id is distinct from old.id
     or new.created_at is distinct from old.created_at then
    raise exception 'Customer identity cannot be changed.';
  end if;

  if new.archived_at is not distinct from old.archived_at
     and new.archived_by is not distinct from old.archived_by then
    if old.archived_at is not null
       and (new.name is distinct from old.name or new.phone is distinct from old.phone) then
      raise exception 'Archived customer details cannot be edited. Restore the customer first.';
    end if;
    return new;
  end if;

  if new.name is distinct from old.name
     or new.phone is distinct from old.phone
     or new.id is distinct from old.id
     or new.created_at is distinct from old.created_at then
    raise exception 'Archiving cannot change customer details.';
  end if;

  if old.archived_at is null and new.archived_at is not null and new.archived_by is not null then
    if new.archived_by is distinct from auth.uid() then
      raise exception 'Only the owner can archive a customer.';
    end if;
    v_operation := 'archive';
  elsif old.archived_at is not null and new.archived_at is null and new.archived_by is null then
    v_operation := 'restore';
  else
    raise exception 'Invalid customer archive change.';
  end if;

  perform brinset_internal.assert_archive_functions_trusted();

  delete from brinset_internal.customer_archive_grant
  where pid = pg_backend_pid()
    and txid = pg_current_xact_id()
    and customer_id = old.id
    and operation = v_operation;

  if not found then
    raise exception 'Only the owner can archive or restore a customer.';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_customer_row() from public;
revoke all on function public.guard_customer_row() from anon;
grant execute on function public.guard_customer_row() to authenticated;
grant execute on function public.guard_customer_row() to service_role;

drop trigger if exists customers_guard_insert on public.customers;
create trigger customers_guard_insert
  before insert on public.customers
  for each row execute function public.guard_customer_row();

drop trigger if exists customers_guard_update on public.customers;
create trigger customers_guard_update
  before update on public.customers
  for each row execute function public.guard_customer_row();

drop trigger if exists customers_guard_delete on public.customers;
create trigger customers_guard_delete
  before delete on public.customers
  for each row execute function public.guard_customer_row();

-- Reject a new sale or debt assignment to an archived customer, or to a customer
-- from another business. Leave an existing link alone when customer_id and
-- business_id do not change, including after that customer is archived.
create or replace function public.guard_customer_assignment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_business uuid;
  v_archived timestamptz;
begin
  if tg_op = 'UPDATE'
     and new.customer_id is not distinct from old.customer_id
     and new.business_id is not distinct from old.business_id then
    return new;
  end if;

  if new.customer_id is null then
    return new;
  end if;

  select business_id, archived_at
    into v_business, v_archived
  from public.customers
  where id = new.customer_id
  for update;

  if not found or v_business is distinct from new.business_id then
    raise exception 'Customer not found';
  end if;
  if v_archived is not null then
    raise exception 'This customer is archived.';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_customer_assignment() from public;
revoke all on function public.guard_customer_assignment() from anon;
grant execute on function public.guard_customer_assignment() to authenticated;
grant execute on function public.guard_customer_assignment() to service_role;

drop trigger if exists sales_guard_customer_assignment on public.sales;
create trigger sales_guard_customer_assignment
  before insert or update on public.sales
  for each row execute function public.guard_customer_assignment();

drop trigger if exists debts_guard_customer_assignment on public.debts;
create trigger debts_guard_customer_assignment
  before insert or update on public.debts
  for each row execute function public.guard_customer_assignment();

create or replace function public.archive_customer(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_business uuid;
  v_owner uuid;
  v_archived timestamptz;
  v_updated integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  select business_id, archived_at
    into v_business, v_archived
  from public.customers
  where id = p_customer_id
  for update;

  if not found then
    raise exception 'Customer not found';
  end if;
  if v_archived is not null then
    raise exception 'This customer is already archived.';
  end if;

  select owner_id into v_owner
  from public.businesses
  where id = v_business;

  if v_owner is distinct from auth.uid() then
    raise exception 'Only the owner can archive a customer.';
  end if;

  delete from brinset_internal.customer_archive_grant
  where pid = pg_backend_pid()
    and txid is distinct from pg_current_xact_id();

  insert into brinset_internal.customer_archive_grant (pid, txid, customer_id, operation)
  values (pg_backend_pid(), pg_current_xact_id(), p_customer_id, 'archive');

  update public.customers
  set archived_at = now(),
      archived_by = auth.uid()
  where id = p_customer_id
    and business_id = v_business
    and archived_at is null;

  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'This customer could not be archived.';
  end if;
end;
$$;

create or replace function public.restore_customer(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_business uuid;
  v_owner uuid;
  v_archived timestamptz;
  v_updated integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  select business_id, archived_at
    into v_business, v_archived
  from public.customers
  where id = p_customer_id
  for update;

  if not found then
    raise exception 'Customer not found';
  end if;
  if v_archived is null then
    raise exception 'This customer is not archived.';
  end if;

  select owner_id into v_owner
  from public.businesses
  where id = v_business;

  if v_owner is distinct from auth.uid() then
    raise exception 'Only the owner can restore a customer.';
  end if;

  delete from brinset_internal.customer_archive_grant
  where pid = pg_backend_pid()
    and txid is distinct from pg_current_xact_id();

  insert into brinset_internal.customer_archive_grant (pid, txid, customer_id, operation)
  values (pg_backend_pid(), pg_current_xact_id(), p_customer_id, 'restore');

  update public.customers
  set archived_at = null,
      archived_by = null
  where id = p_customer_id
    and business_id = v_business
    and archived_at is not null;

  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'This customer could not be restored.';
  end if;
end;
$$;

revoke all on function public.archive_customer(uuid) from public;
revoke all on function public.archive_customer(uuid) from anon;
grant execute on function public.archive_customer(uuid) to authenticated;

revoke all on function public.restore_customer(uuid) from public;
revoke all on function public.restore_customer(uuid) from anon;
grant execute on function public.restore_customer(uuid) to authenticated;

drop policy if exists "owners manage customers" on public.customers;
drop policy if exists "members manage customers" on public.customers;
drop policy if exists "members read customers" on public.customers;
drop policy if exists "members insert customers" on public.customers;
drop policy if exists "members update customer details" on public.customers;

create policy "members read customers"
  on public.customers for select
  using (public.is_business_member(business_id));

create policy "members insert customers"
  on public.customers for insert
  with check (
    public.is_business_member(business_id)
    and archived_at is null
    and archived_by is null
  );

create policy "members update customer details"
  on public.customers for update
  using (
    public.is_business_member(business_id)
    and archived_at is null
  )
  with check (
    public.is_business_member(business_id)
    and archived_at is null
    and archived_by is null
  );

revoke all on table public.customers from public;
revoke all on table public.customers from anon;
revoke all on table public.customers from authenticated;
revoke all on table public.customers from service_role;

grant select on table public.customers to authenticated;
grant insert (business_id, name, phone) on table public.customers to authenticated;
grant update (name, phone) on table public.customers to authenticated;

grant select on table public.customers to service_role;
grant insert (business_id, name, phone) on table public.customers to service_role;
grant update (name, phone) on table public.customers to service_role;

do $$
declare
  r record;
begin
  for r in
    select con.conname, rel.relname
    from pg_catalog.pg_constraint con
    join pg_catalog.pg_class rel on rel.oid = con.conrelid
    join pg_catalog.pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname in ('debts', 'sales')
      and con.contype = 'f'
      and (
        select att.attname
        from pg_catalog.pg_attribute att
        where att.attrelid = rel.oid
          and att.attnum = con.conkey[1]
          and att.attnum > 0
      ) = 'customer_id'
      and pg_catalog.array_length(con.conkey, 1) = 1
  loop
    execute pg_catalog.format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end $$;

alter table public.debts
  add constraint debts_customer_id_fkey
  foreign key (customer_id) references public.customers(id) on delete restrict;

alter table public.sales
  add constraint sales_customer_id_fkey
  foreign key (customer_id) references public.customers(id) on delete restrict;

create or replace function public.set_sale_customer(p_sale_id uuid, p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_sale public.sales%rowtype;
  v_archived timestamptz;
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

  select archived_at into v_archived
  from public.customers
  where id = p_customer_id and business_id = v_sale.business_id;
  if not found then
    raise exception 'Customer not found';
  end if;
  if v_archived is not null then
    raise exception 'This customer is archived.';
  end if;

  if v_sale.customer_id is not null and v_sale.customer_id <> p_customer_id then
    raise exception 'This sale already belongs to a different customer';
  end if;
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
set search_path = pg_catalog, pg_temp
as $$
declare
  v_sale public.sales%rowtype;
  v_debt public.debts%rowtype;
  v_initial numeric;
  v_snap_mode text;
  v_snap_received numeric;
  v_archived timestamptz;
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

  select archived_at into v_archived
  from public.customers
  where id = p_customer_id and business_id = v_sale.business_id;
  if not found then
    raise exception 'Customer not found';
  end if;
  if v_archived is not null then
    raise exception 'This customer is archived.';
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

create or replace function public.complete_store_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_order record;
  v_item record;
  v_price numeric;
  v_cost numeric;
  v_stock integer;
  v_name text;
  v_sale_id uuid;
  v_total numeric := 0;
  v_customer_id uuid;
  v_business uuid;
  v_number text;
  v_product_id uuid;
begin
  select business_id, order_number
    into v_business, v_number
  from public.orders
  where id = p_order_id;

  if not found then
    raise exception 'Order not found';
  end if;

  perform 1
  from public.orders
  where business_id = v_business
    and (
      (v_number is not null and order_number = v_number)
      or id = p_order_id
    )
  order by id
  for update;

  select * into v_order
  from public.orders
  where id = p_order_id
    and business_id = v_business
    and order_number is not distinct from v_number;

  if v_order.id is null then
    raise exception 'Order not found';
  end if;
  if v_order.status = 'done' then
    raise exception 'Order is already completed';
  end if;

  if not public.is_business_member(v_order.business_id) then
    raise exception 'Not allowed';
  end if;

  if exists (
    select 1 from public.sales
    where business_id = v_order.business_id
      and source = 'storefront'
      and order_number = v_order.order_number
      and v_order.order_number is not null
  ) then
    raise exception 'This order already has a sale';
  end if;

  -- Reuse the oldest unarchived customer with this exact phone, as in 030.
  -- Archived rows are not reused. No match inserts a new row and does not change an existing link.
  select c.id into v_customer_id
  from public.customers c
  where c.business_id = v_order.business_id
    and c.phone = v_order.customer_phone
    and c.archived_at is null
  order by c.created_at asc
  limit 1;

  if v_customer_id is null then
    insert into public.customers (business_id, name, phone)
    values (v_order.business_id, v_order.customer_name, nullif(v_order.customer_phone, ''))
    returning id into v_customer_id;
  end if;

  insert into public.sales (business_id, total, customer_id, source, order_number)
  values (v_order.business_id, 0, v_customer_id, 'storefront', v_order.order_number)
  returning id into v_sale_id;

  for v_product_id in
    select distinct o.product_id
    from public.orders o
    where o.business_id = v_order.business_id
      and o.status in ('pending', 'packed', 'out')
      and o.product_id is not null
      and (
        (v_order.order_number is not null and o.order_number = v_order.order_number)
        or o.id = v_order.id
      )
    order by o.product_id
  loop
    select name into v_name
    from public.products
    where id = v_product_id and business_id = v_order.business_id
    for update;

    if not found then
      raise exception 'Product not found';
    end if;
  end loop;

  for v_item in
    select * from public.orders
    where business_id = v_order.business_id
      and status in ('pending', 'packed', 'out')
      and (
        (v_order.order_number is not null and order_number = v_order.order_number)
        or id = v_order.id
      )
    order by id
    for update
  loop
    if v_item.product_id is null then
      raise exception 'Product missing on order';
    end if;

    select name, price, stock, cost_price into v_name, v_price, v_stock, v_cost
    from public.products
    where id = v_item.product_id and business_id = v_item.business_id
    for update;

    if v_name is null then
      raise exception 'Product not found';
    end if;
    if v_stock < v_item.quantity then
      raise exception 'Not enough stock for %', v_name;
    end if;

    insert into public.sale_items (sale_id, product_id, name, quantity, price, cost_price)
    values (v_sale_id, v_item.product_id, v_name, v_item.quantity, v_price, v_cost);

    update public.products
    set stock = stock - v_item.quantity
    where id = v_item.product_id;

    update public.orders set status = 'done' where id = v_item.id;
    v_total := v_total + (v_price * v_item.quantity);
  end loop;

  if v_total = 0 then
    raise exception 'Nothing to complete on this order';
  end if;

  update public.sales set total = v_total where id = v_sale_id;
end;
$$;

revoke all on function public.complete_store_order(uuid) from public;
revoke all on function public.complete_store_order(uuid) from anon;
grant execute on function public.complete_store_order(uuid) to authenticated;
