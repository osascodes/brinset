-- Billing integrity after 049. Do not edit 048 or 049 in place.
--
-- 1. Staff invite acceptance is a before-update on staff_members. 049 requires
--    the caller to already be a member, so accept_staff_invite could not bind
--    the invite. The exception is only that binding: same business, unused
--    invite, confirmed matching email, no other column changes. It is not a
--    bypass for role, shop, or billing changes. A shop that cannot use staff
--    still cannot accept the invite.
-- 2. Trials that are still open and longer than 14 days from shop creation are
--    capped. Paid periods and legacy_paid_verified shops are not rewritten.
--    Already expired trial timestamps are left as history.
-- 3. Authenticated users no longer read every shop. Anonymous storefront
--    reads stay on the public columns. Logged-in storefront reads use
--    public.storefront_shops, which does not include owner or billing columns.
--
-- Order: 048, then 049, then this file. Insert billing_legacy_allowlist rows
-- only after 049, then call apply_billing_legacy_allowlist() as service role.
-- This file does not grandfather anyone and does not call that function.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'legacy_paid_verified'
  ) then
    raise exception 'Apply 049_billing_audit_remediation.sql before 050_billing_integrity.sql';
  end if;
  if to_regclass('public.staff_members') is null then
    raise exception 'staff_members is missing';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'staff_members' and column_name = 'email'
  ) then
    raise exception 'staff_members.email is missing. Apply the staff invite migrations before 050.';
  end if;
end $$;

create or replace function public.assert_staff_invite_billing(p_business_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan text;
  v_status text;
  v_trial timestamptz;
  v_period_end timestamptz;
  v_recovery timestamptz;
  v_cancel timestamptz;
  v_legacy boolean;
  v_can_shop boolean := false;
  v_feature_plan text := null;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return;
  end if;
  select plan, subscription_status, trial_ends_at, current_period_end,
         recovery_deadline_at, cancel_at, coalesce(legacy_paid_verified, false)
    into v_plan, v_status, v_trial, v_period_end, v_recovery, v_cancel, v_legacy
  from public.businesses
  where id = p_business_id;

  if not found then
    raise exception 'Billing access could not be confirmed.';
  end if;

  if v_cancel is not null and v_plan in ('starter', 'pro') and v_period_end is not null and v_period_end <= now() then
    v_can_shop := false;
  elsif v_status = 'suspended'
     or (
       v_plan in ('starter', 'pro')
       and v_period_end is not null
       and v_period_end <= now()
       and v_cancel is null
       and (
         (v_recovery is null and v_period_end <= now() - interval '7 days')
         or (v_recovery is not null and v_recovery <= now())
       )
     ) then
    v_can_shop := false;
  elsif v_plan in ('starter', 'pro') and v_period_end is not null and v_period_end > now() then
    v_can_shop := true;
    v_feature_plan := v_plan;
  elsif v_plan in ('starter', 'pro') and v_period_end is not null and v_period_end <= now() and v_cancel is null then
    v_can_shop := true;
    v_feature_plan := v_plan;
  elsif v_legacy and v_plan in ('starter', 'pro') and v_period_end is null and v_status not in ('suspended', 'trial_expired') then
    v_can_shop := true;
    v_feature_plan := v_plan;
  elsif v_trial is not null and v_trial > now() and v_status is distinct from 'suspended' then
    v_can_shop := true;
    v_feature_plan := 'pro';
  else
    v_can_shop := false;
  end if;

  if not v_can_shop then
    raise exception 'This shop''s paid features are paused. The owner can restore them from Billing. Nothing was deleted.';
  end if;
  if v_feature_plan is distinct from 'pro' then
    raise exception 'Staff access is part of the Pro plan. Ask the owner to upgrade. Shop records stay as they are.';
  end if;
end;
$$;

revoke all on function public.assert_staff_invite_billing(uuid) from public, anon, authenticated;
grant execute on function public.assert_staff_invite_billing(uuid) to service_role;

create or replace function public.guard_shop_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid;
  v_feature text := 'shop';
  v_email text;
  v_confirmed timestamptz;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_table_name = 'orders' and tg_op = 'INSERT' then
    return new;
  end if;

  if tg_table_name = 'staff_members' and tg_op = 'UPDATE' then
    if exists (
      select 1 from public.businesses b
      where b.id = coalesce(new.business_id, old.business_id)
        and b.owner_id = auth.uid()
    ) then
      return new;
    end if;

    if auth.uid() is not null
       and old.user_id is null
       and new.user_id = auth.uid()
       and old.business_id is not distinct from new.business_id
       and old.active is true
       and new.active is true
       and old.invite_revoked_at is null
       and new.invite_revoked_at is null
       and (old.invite_expires_at is null or old.invite_expires_at > now())
       and (to_jsonb(old) - 'user_id') = (to_jsonb(new) - 'user_id')
       and not exists (
         select 1 from public.staff_members s
         where s.business_id = old.business_id
           and s.user_id = auth.uid()
           and s.invite_revoked_at is null
           and s.id <> old.id
       )
    then
      select nullif(lower(btrim(u.email)), ''), u.email_confirmed_at
        into v_email, v_confirmed
      from auth.users u
      where u.id = auth.uid();
      if v_confirmed is not null
         and v_email is not null
         and nullif(lower(btrim(coalesce(old.email, ''))), '') = v_email
      then
        perform public.assert_staff_invite_billing(old.business_id);
        return new;
      end if;
    end if;
  end if;

  if tg_table_name = 'businesses' then
    if tg_op = 'UPDATE' and (
      new.logo_url is distinct from old.logo_url
      or new.hero_url is distinct from old.hero_url
      or new.store_headline is distinct from old.store_headline
      or new.store_description is distinct from old.store_description
      or new.instagram is distinct from old.instagram
      or new.tiktok is distinct from old.tiktok
      or new.website is distinct from old.website
    ) then
      perform public.assert_shop_operation(old.id, 'branding');
    end if;
    return new;
  end if;

  v_business := case when tg_op = 'DELETE' then old.business_id else new.business_id end;
  if tg_table_name = 'staff_members' then
    v_feature := 'staff';
  end if;
  perform public.assert_shop_operation(v_business, v_feature);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

alter table public.businesses disable trigger businesses_guard_billing;

update public.businesses
set
  trial_ends_at = created_at + interval '14 days',
  subscription_status = case
    when subscription_status = 'suspended' then subscription_status
    when created_at + interval '14 days' > now() then 'trial_active'
    else 'trial_expired'
  end
where plan = 'trial'
  and current_period_end is null
  and coalesce(legacy_paid_verified, false) = false
  and trial_ends_at > now()
  and trial_ends_at > created_at + interval '14 days' + interval '5 minutes';

alter table public.businesses enable trigger businesses_guard_billing;

alter table public.businesses enable row level security;

drop policy if exists "public can view shops" on public.businesses;
create policy "public can view shops"
  on public.businesses
  for select
  to anon
  using (true);

drop policy if exists "members read own shop" on public.businesses;
create policy "members read own shop"
  on public.businesses
  for select
  to authenticated
  using (public.is_business_member(id));

do $view$
declare
  cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into cols
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'businesses'
    and column_name in (
      'id', 'name', 'phone', 'category', 'slug', 'logo_url', 'instagram', 'tiktok',
      'website', 'hero_url', 'store_headline', 'store_description', 'address'
    );
  if cols is null then
    raise exception 'storefront_shops requires public business columns';
  end if;
  execute 'drop view if exists public.storefront_shops';
  execute format(
    'create view public.storefront_shops with (security_invoker = false) as select %s from public.businesses',
    cols
  );
end
$view$;

revoke all on table public.storefront_shops from public;
grant select on table public.storefront_shops to anon, authenticated;
