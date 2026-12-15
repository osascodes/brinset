-- Staff access lifecycle.
-- Paused: membership remains, active = false, invite_revoked_at is null.
-- Revoked: membership is ended, active = false, invite_revoked_at is set.
-- Role, user account, and historical sales are not modified.
-- Rejoining a revoked member requires a new invitation row.
-- Owning a business does not hide an active staff membership elsewhere.
-- Accepting an invite uses the confirmed auth.users email. Unconfirmed addresses and client-supplied emails are rejected.
-- Safe to rerun.

create table if not exists public.staff_access_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_member_id uuid references public.staff_members(id) on delete set null,
  staff_name text not null,
  action text not null check (action in ('paused', 'restored', 'revoked')),
  actor_id uuid not null,
  created_at timestamptz not null default now()
);

create index if not exists staff_access_events_business_idx
  on public.staff_access_events (business_id, created_at desc);

alter table public.staff_access_events enable row level security;

drop policy if exists "owners read staff access events" on public.staff_access_events;
create policy "owners read staff access events"
  on public.staff_access_events for select
  using (
    exists (
      select 1 from public.businesses b
      where b.id = staff_access_events.business_id
        and b.owner_id = auth.uid()
    )
  );

revoke all on table public.staff_access_events from public, anon;
grant select on table public.staff_access_events to authenticated;

create or replace function public.is_business_member(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.businesses b
      where b.id = p_business_id and b.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.staff_members s
      where s.business_id = p_business_id
        and s.user_id = auth.uid()
        and s.active = true
        and s.invite_revoked_at is null
    );
$$;

create or replace function public.staff_can_view_business(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff_members s
    where s.business_id = p_business_id
      and s.user_id = auth.uid()
      and s.active = true
      and s.invite_revoked_at is null
  );
$$;

-- Staff can read orders but cannot directly manage them.
DROP POLICY IF EXISTS "members manage orders" ON public.orders;
DROP POLICY IF EXISTS "members read orders" ON public.orders;

CREATE POLICY "members read orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (public.is_business_member(business_id));

create or replace function public.set_store_order_status(p_order_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_business uuid;
  v_number text;
  v_row record;
  v_group_status text;
  v_count integer := 0;
  v_seen boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;
  if p_status is null or p_status not in ('pending', 'packed', 'out', 'cancelled') then
    raise exception 'Invalid order status';
  end if;

  select business_id, order_number
    into v_business, v_number
  from public.orders
  where id = p_order_id;

  if not found then
    raise exception 'Order not found';
  end if;
  if not public.is_business_member(v_business) then
    raise exception 'Not allowed';
  end if;

  for v_row in
    select id, status, business_id, order_number
    from public.orders
    where business_id = v_business
      and (
        (v_number is not null and order_number = v_number)
        or id = p_order_id
      )
    order by id
    for update
  loop
    v_count := v_count + 1;
    if v_row.id = p_order_id then
      v_seen := true;
      if v_row.business_id is distinct from v_business
         or v_row.order_number is distinct from v_number then
        raise exception 'This order cannot change status';
      end if;
    end if;
    if v_row.status is null then
      raise exception 'This order cannot change status';
    end if;
    if v_row.status = 'done' then
      raise exception 'A completed order cannot change status';
    end if;
    if v_group_status is null then
      v_group_status := v_row.status;
    elsif v_row.status is distinct from v_group_status then
      raise exception 'This order cannot change status';
    end if;
  end loop;

  if v_count = 0 or not v_seen or v_group_status is null then
    raise exception 'Order not found';
  end if;
  if v_group_status = 'cancelled' then
    raise exception 'A cancelled order cannot change status';
  end if;
  if v_group_status not in ('pending', 'packed', 'out') then
    raise exception 'This order cannot change status';
  end if;

  update public.orders
  set status = p_status
  where business_id = v_business
    and (
      (v_number is not null and order_number = v_number)
      or id = p_order_id
    )
    and status = v_group_status;
end;
$$;

revoke all on function public.set_store_order_status(uuid, text) from public;
revoke all on function public.set_store_order_status(uuid, text) from anon;
grant execute on function public.set_store_order_status(uuid, text) to authenticated;

drop function if exists public.current_membership();
drop function if exists public.current_membership(uuid);
create or replace function public.current_membership(p_business_id uuid default null)
returns table (
  id uuid,
  name text,
  phone text,
  category text,
  slug text,
  logo_url text,
  instagram text,
  tiktok text,
  website text,
  hero_url text,
  store_headline text,
  store_description text,
  address text,
  role text
)
language sql
stable
security definer
set search_path = public
as $$
  with accessible as (
    select b.id, b.name, b.phone, b.category, b.slug, b.logo_url, b.instagram, b.tiktok, b.website,
           b.hero_url, b.store_headline, b.store_description, b.address, 'owner'::text as role, 0 as kind_rank
    from public.businesses b
    where b.owner_id = auth.uid()
    union all
    select b.id, b.name, b.phone, b.category, b.slug, b.logo_url, b.instagram, b.tiktok, b.website,
           b.hero_url, b.store_headline, b.store_description, b.address, s.role, 1 as kind_rank
    from public.staff_members s
    join public.businesses b on b.id = s.business_id
    where s.user_id = auth.uid()
      and s.active = true
      and s.invite_revoked_at is null
  ),
  chosen as (
    select distinct on (a.id) a.id, a.name, a.phone, a.category, a.slug, a.logo_url, a.instagram, a.tiktok,
           a.website, a.hero_url, a.store_headline, a.store_description, a.address, a.role
    from accessible a
    order by a.id, a.kind_rank
  )
  select c.id, c.name, c.phone, c.category, c.slug, c.logo_url, c.instagram, c.tiktok, c.website,
         c.hero_url, c.store_headline, c.store_description, c.address, c.role
  from chosen c
  where (p_business_id is not null and c.id = p_business_id)
     or (p_business_id is null and (select count(*) from chosen) = 1);
$$;

revoke all on function public.current_membership(uuid) from public, anon;
grant execute on function public.current_membership(uuid) to authenticated;

create or replace function public.my_access()
returns table (
  business_id uuid,
  business_name text,
  role text,
  kind text,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select b.id, b.name, 'owner'::text, 'owner'::text, 'active'::text
  from public.businesses b
  where b.owner_id = auth.uid()
  union all
  select b.id, b.name, s.role, 'staff'::text,
    case
      when s.invite_revoked_at is not null then 'revoked'
      when s.active then 'active'
      else 'paused'
    end
  from public.staff_members s
  join public.businesses b on b.id = s.business_id
  where s.user_id = auth.uid();
$$;

revoke all on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

create or replace function public.prevent_revoked_staff_reactivation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.invite_revoked_at is not null then
    if new.active is true or new.invite_revoked_at is null then
      raise exception 'Revoked staff access cannot be restored. Send a new invitation.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists staff_revoked_lock on public.staff_members;
create trigger staff_revoked_lock
  before update on public.staff_members
  for each row
  execute function public.prevent_revoked_staff_reactivation();

create or replace function public.set_staff_access(p_member_id uuid, p_action text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.staff_members%rowtype;
  v_owner uuid;
  v_event text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;
  if p_action not in ('pause', 'resume', 'revoke') then
    raise exception 'Invalid action';
  end if;

  select * into v_member
  from public.staff_members
  where id = p_member_id
  for update;

  if not found then
    raise exception 'Staff member not found';
  end if;

  select owner_id into v_owner
  from public.businesses
  where id = v_member.business_id;

  if v_owner is distinct from auth.uid() then
    raise exception 'Only the owner can change staff access';
  end if;

  if p_action = 'pause' then
    if v_member.user_id is null then
      raise exception 'This invitation has not been accepted';
    end if;
    if v_member.invite_revoked_at is not null then
      raise exception 'Revoked access cannot be paused';
    end if;
    if v_member.active is not true then
      raise exception 'This staff member is not active';
    end if;
    update public.staff_members
    set active = false
    where id = v_member.id;
    v_event := 'paused';
  elsif p_action = 'resume' then
    if v_member.user_id is null then
      raise exception 'This invitation has not been accepted';
    end if;
    if v_member.invite_revoked_at is not null then
      raise exception 'Revoked access cannot be restored. Send a new invitation.';
    end if;
    if v_member.active is true then
      raise exception 'This staff member is already active';
    end if;
    if exists (
      select 1 from public.staff_members other
      where other.business_id = v_member.business_id
        and other.user_id = v_member.user_id
        and other.active = true
        and other.invite_revoked_at is null
        and other.id <> v_member.id
    ) then
      raise exception 'An active membership already exists';
    end if;
    update public.staff_members
    set active = true
    where id = v_member.id;
    v_event := 'restored';
  else
    if v_member.invite_revoked_at is not null or (v_member.user_id is null and v_member.active is not true) then
      raise exception 'Access is already revoked';
    end if;
    update public.staff_members
    set active = false,
        invite_revoked_at = now()
    where id = v_member.id;
    v_event := 'revoked';
  end if;

  insert into public.staff_access_events (business_id, staff_member_id, staff_name, action, actor_id)
  values (v_member.business_id, v_member.id, v_member.name, v_event, auth.uid());

  return v_event;
end;
$$;

revoke all on function public.set_staff_access(uuid, text) from public, anon;
grant execute on function public.set_staff_access(uuid, text) to authenticated;

drop function if exists public.accept_staff_invite(text, text);
drop function if exists public.accept_staff_invite(text);
create or replace function public.accept_staff_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_confirmed timestamptz;
  v_member public.staff_members%rowtype;
  v_now timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  select nullif(lower(btrim(u.email)), ''), u.email_confirmed_at
    into v_email, v_confirmed
  from auth.users u
  where u.id = auth.uid();

  if v_email is null or position('@' in v_email) = 0 then
    raise exception 'Your account has no email address.';
  end if;

  if v_confirmed is null then
    raise exception 'Confirm your email address before joining this business.';
  end if;

  select * into v_member
  from public.staff_members
  where invite_code = upper(btrim(coalesce(p_code, '')))
  limit 1
  for update;

  if not found then
    raise exception 'Invite code is not valid.';
  end if;

  if nullif(lower(btrim(coalesce(v_member.email, ''))), '') is distinct from v_email then
    raise exception 'This invitation was sent to a different email address.';
  end if;

  if v_member.user_id is not null then
    raise exception 'This invitation has already been used.';
  end if;

  if v_member.invite_expires_at is not null and v_member.invite_expires_at <= v_now then
    raise exception 'This invitation has expired.';
  end if;

  if v_member.active is distinct from true or v_member.invite_revoked_at is not null then
    raise exception 'This invitation is no longer valid.';
  end if;

  if exists (
    select 1 from public.staff_members
    where business_id = v_member.business_id
      and user_id = auth.uid()
      and invite_revoked_at is null
      and id <> v_member.id
  ) then
    raise exception 'You already belong to this business. Ask the owner to restore your access.';
  end if;

  update public.staff_members
  set user_id = auth.uid(),
      active = true
  where id = v_member.id
    and user_id is null
    and active = true
    and invite_revoked_at is null
    and lower(btrim(email)) = v_email
    and (invite_expires_at is null or invite_expires_at > v_now);

  if not found then
    raise exception 'This invitation is no longer valid.';
  end if;

  return v_member.id;
end;
$$;

revoke all on function public.accept_staff_invite(text) from public, anon;
grant execute on function public.accept_staff_invite(text) to authenticated;

drop policy if exists "staff read business sales" on public.sales;
create policy "staff read business sales"
  on public.sales for select
  using (
    exists (
      select 1 from public.staff_members s
      where s.business_id = sales.business_id
        and s.user_id = auth.uid()
        and s.active = true
        and s.invite_revoked_at is null
    )
  );

drop policy if exists "staff read business sale items" on public.sale_items;
create policy "staff read business sale items"
  on public.sale_items for select
  using (
    exists (
      select 1 from public.sales s
      join public.staff_members m on m.business_id = s.business_id
      where s.id = sale_items.sale_id
        and m.user_id = auth.uid()
        and m.active = true
        and m.invite_revoked_at is null
    )
  );

do $$
begin
  begin
    alter publication supabase_realtime add table public.staff_members;
  exception
    when duplicate_object then null;
    when undefined_object then null;
    when insufficient_privilege then null;
  end;
end $$;
