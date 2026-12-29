-- Corrects 048 after it has been applied. Do not edit 048 in place.
-- 048 marks every starter/pro row active. That plan value was writable without a
-- payment. This migration does not treat plan alone as proof of payment.
--
-- Production order, and the only supported order:
-- 1. Run supabase/diagnostics/billing_preflight.sql. It does not change data.
-- 2. Apply 048_subscription_billing.sql once. Do not replay it after this file.
-- 3. Apply this file. It creates public.billing_legacy_allowlist. The table does
--    not exist before this file, so allowlist rows cannot be inserted first.
-- 4. Insert a row only for a shop with independent payment evidence. Reason and
--    evidence are required. A Starter or Pro label is not evidence.
-- 5. As service role, after those inserts: select public.apply_billing_legacy_allowlist().
-- This file does not call that function. Browser roles cannot call it.
-- Unpaid starter/pro shops with no period and no paid subscribe/renewal invoice
-- return to trial or trial_expired so they can check out. Existing products,
-- sales, customers, and debts are not deleted or rewritten.
--
-- Apply 048 first. This file raises if 048 has not created subscription_status.

do $$
begin
  if to_regclass('public.businesses') is null then
    raise exception 'businesses is missing';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'subscription_status'
  ) then
    raise exception 'Apply 048_subscription_billing.sql before 049_billing_audit_remediation.sql';
  end if;
end $$;

alter table public.businesses add column if not exists legacy_paid_verified boolean;
update public.businesses set legacy_paid_verified = false where legacy_paid_verified is null;
alter table public.businesses alter column legacy_paid_verified set default false;
alter table public.businesses alter column legacy_paid_verified set not null;

alter table public.billing_invoices add column if not exists superseded_at timestamptz;

alter table public.billing_invoices drop constraint if exists billing_invoices_status_check;
alter table public.billing_invoices
  add constraint billing_invoices_status_check
  check (status in ('open', 'processing', 'paid', 'failed', 'uncollectible', 'void', 'refunded'));

create table if not exists public.billing_legacy_allowlist (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  plan text not null,
  reason text not null,
  evidence text not null,
  created_at timestamptz not null default now(),
  constraint billing_legacy_allowlist_plan_check check (plan in ('starter', 'pro')),
  constraint billing_legacy_allowlist_reason_check check (char_length(btrim(reason)) between 8 and 500),
  constraint billing_legacy_allowlist_evidence_check check (char_length(btrim(evidence)) between 8 and 500)
);

create table if not exists public.billing_refunds (
  reference text primary key,
  invoice_id uuid references public.billing_invoices(id) on delete set null,
  business_id uuid not null references public.businesses(id) on delete cascade,
  amount_kobo integer not null,
  status text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_refunds_status_check check (status in ('refunded', 'needs_reconciliation')),
  constraint billing_refunds_amount_check check (amount_kobo > 0)
);

alter table public.billing_legacy_allowlist enable row level security;
alter table public.billing_refunds enable row level security;
revoke all on table public.billing_legacy_allowlist from public, anon, authenticated;
revoke all on table public.billing_refunds from public, anon, authenticated;
grant all on table public.billing_legacy_allowlist to service_role;
grant all on table public.billing_refunds to service_role;

-- A column revoke does not remove a table-level SELECT. 006 grants shops to
-- anonymous clients and 041 already narrowed anon. Authenticated still has the
-- table grant from Supabase defaults, and the public policy is using (true).
-- Replace table SELECT with the columns the app and storefront actually read.
do $$
declare
  secret_cols text[] := array['billing_email', 'paystack_customer_code', 'legacy_paid_verified'];
  public_cols text[] := array[
    'id', 'name', 'phone', 'category', 'slug', 'logo_url', 'instagram', 'tiktok',
    'website', 'hero_url', 'store_headline', 'store_description', 'address'
  ];
  col text;
  auth_list text := '';
  anon_list text := '';
begin
  execute 'revoke select on table public.businesses from public, anon, authenticated';
  for col in
    select column_name
    from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses'
    order by ordinal_position
  loop
    if col = any(secret_cols) then
      continue;
    end if;
    auth_list := auth_list || quote_ident(col) || ', ';
    if col = any(public_cols) then
      anon_list := anon_list || quote_ident(col) || ', ';
    end if;
  end loop;
  auth_list := regexp_replace(auth_list, ', $', '');
  anon_list := regexp_replace(anon_list, ', $', '');
  if auth_list <> '' then
    execute format('grant select (%s) on table public.businesses to authenticated', auth_list);
  end if;
  if anon_list <> '' then
    execute format('grant select (%s) on table public.businesses to anon', anon_list);
  end if;
end $$;

create or replace function public.apply_billing_legacy_allowlist()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'Not allowed';
  end if;
  begin
    alter table public.businesses disable trigger businesses_guard_billing;
    update public.businesses b
    set plan = a.plan,
        legacy_paid_verified = true,
        subscription_status = case
          when b.current_period_end is not null then b.subscription_status
          else 'active'
        end,
        pending_plan = null
    from public.billing_legacy_allowlist a
    where a.business_id = b.id
      and b.current_period_end is null
      and not exists (
        select 1 from public.billing_invoices i
        where i.business_id = b.id
          and i.status = 'paid'
          and i.purpose in ('subscribe', 'renewal')
      );
    get diagnostics v_count = row_count;
    alter table public.businesses enable trigger businesses_guard_billing;
    return v_count;
  exception when others then
    alter table public.businesses enable trigger businesses_guard_billing;
    raise;
  end;
end;
$$;

revoke all on function public.apply_billing_legacy_allowlist() from public, anon, authenticated;
grant execute on function public.apply_billing_legacy_allowlist() to service_role;

alter table public.businesses disable trigger businesses_guard_billing;

update public.businesses b
set
  legacy_paid_verified = exists (
    select 1 from public.billing_legacy_allowlist a where a.business_id = b.id
  ),
  plan = case
    when exists (select 1 from public.billing_legacy_allowlist a where a.business_id = b.id) then (
      select a.plan from public.billing_legacy_allowlist a where a.business_id = b.id
    )
    else 'trial'
  end,
  subscription_status = case
    when exists (select 1 from public.billing_legacy_allowlist a where a.business_id = b.id) then 'active'
    when b.trial_ends_at is not null and b.trial_ends_at > now() then 'trial_active'
    else 'trial_expired'
  end,
  pending_plan = null,
  next_charge_at = null
where b.plan in ('starter', 'pro')
  and b.current_period_end is null
  and not exists (
    select 1 from public.billing_invoices i
    where i.business_id = b.id
      and i.status = 'paid'
      and i.purpose in ('subscribe', 'renewal')
  );

update public.businesses b
set legacy_paid_verified = true
where exists (
  select 1 from public.billing_invoices i
  where i.business_id = b.id
    and i.status = 'paid'
    and i.purpose in ('subscribe', 'renewal')
);

alter table public.businesses enable trigger businesses_guard_billing;

create or replace function public.guard_business_billing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(auth.role(), '');
  v_email text;
begin
  if v_role = 'service_role' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.plan is distinct from 'trial' then
      raise exception 'A shop starts on the free trial.';
    end if;
    if new.trial_ends_at is null
       or new.trial_ends_at < now() - interval '5 minutes'
       or new.trial_ends_at > now() + interval '14 days' + interval '5 minutes' then
      raise exception 'The free trial length is not valid.';
    end if;
    if new.subscription_status is not null and new.subscription_status is distinct from 'trial_active' then
      raise exception 'A shop starts on the free trial.';
    end if;
    new.subscription_status := 'trial_active';
    new.pending_plan := null;
    new.current_period_start := null;
    new.current_period_end := null;
    new.next_charge_at := null;
    new.cancel_at := null;
    new.cancelled_at := null;
    new.recovery_deadline_at := null;
    new.billing_anchor_day := null;
    new.billing_email := null;
    new.paystack_customer_code := null;
    new.has_reusable_payment_method := false;
    new.legacy_paid_verified := false;

    select nullif(lower(btrim(email)), '') into v_email from auth.users where id = new.owner_id;
    if new.owner_id is not null and exists (select 1 from public.trial_claims where owner_id = new.owner_id) then
      raise exception 'This account has already used its free trial.';
    end if;
    if v_email is not null and exists (select 1 from public.trial_claims where lower(email) = v_email) then
      raise exception 'This account has already used its free trial.';
    end if;
    insert into public.trial_claims (owner_id, email) values (new.owner_id, v_email);
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.plan is distinct from old.plan
       or new.trial_ends_at is distinct from old.trial_ends_at
       or new.subscription_status is distinct from old.subscription_status
       or new.pending_plan is distinct from old.pending_plan
       or new.current_period_start is distinct from old.current_period_start
       or new.current_period_end is distinct from old.current_period_end
       or new.next_charge_at is distinct from old.next_charge_at
       or new.cancel_at is distinct from old.cancel_at
       or new.cancelled_at is distinct from old.cancelled_at
       or new.recovery_deadline_at is distinct from old.recovery_deadline_at
       or new.billing_anchor_day is distinct from old.billing_anchor_day
       or new.billing_email is distinct from old.billing_email
       or new.paystack_customer_code is distinct from old.paystack_customer_code
       or new.has_reusable_payment_method is distinct from old.has_reusable_payment_method
       or new.legacy_paid_verified is distinct from old.legacy_paid_verified
    then
      raise exception 'Billing can only be changed by Brinset.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.billing_access_snapshot(p_business_id uuid)
returns table (
  plan text,
  pending_plan text,
  subscription_status text,
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  next_charge_at timestamptz,
  cancel_at timestamptz,
  cancelled_at timestamptz,
  recovery_deadline_at timestamptz,
  has_reusable_payment_method boolean,
  billing_anchor_day smallint,
  legacy_paid_verified boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not allowed';
  end if;
  if not exists (
    select 1 from public.businesses b
    where b.id = p_business_id and b.owner_id = auth.uid()
  ) and not public.is_business_member(p_business_id) then
    raise exception 'Not allowed';
  end if;
  return query
  select
    b.plan,
    b.pending_plan,
    b.subscription_status,
    b.trial_ends_at,
    b.current_period_start,
    b.current_period_end,
    b.next_charge_at,
    b.cancel_at,
    b.cancelled_at,
    b.recovery_deadline_at,
    b.has_reusable_payment_method,
    b.billing_anchor_day,
    b.legacy_paid_verified
  from public.businesses b
  where b.id = p_business_id;
end;
$$;

revoke all on function public.billing_access_snapshot(uuid) from public, anon;
grant execute on function public.billing_access_snapshot(uuid) to authenticated, service_role;

create or replace function public.assert_shop_operation(p_business_id uuid, p_feature text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(auth.role(), '');
  v_plan text;
  v_status text;
  v_trial timestamptz;
  v_period_end timestamptz;
  v_recovery timestamptz;
  v_cancel timestamptz;
  v_legacy boolean;
  v_owner uuid;
  v_can_shop boolean := false;
  v_feature_plan text := null;
begin
  if v_role = 'service_role' then
    return;
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'legacy_paid_verified'
  ) then
    raise exception 'Billing access could not be confirmed.';
  end if;

  select owner_id, plan, subscription_status, trial_ends_at, current_period_end,
         recovery_deadline_at, cancel_at, coalesce(legacy_paid_verified, false)
    into v_owner, v_plan, v_status, v_trial, v_period_end, v_recovery, v_cancel, v_legacy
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
  if p_feature <> 'shop' and v_feature_plan is distinct from 'pro' then
    raise exception 'This is part of the Pro plan. Upgrade from Billing. Existing records stay as they are.';
  end if;
  if auth.uid() is distinct from v_owner then
    if v_feature_plan is distinct from 'pro' then
      raise exception 'Staff access is part of the Pro plan. Ask the owner to upgrade. Shop records stay as they are.';
    end if;
    if not public.is_business_member(p_business_id) then
      raise exception 'Your access to this business is not active';
    end if;
  end if;
end;
$$;

revoke all on function public.assert_shop_operation(uuid, text) from public, anon, authenticated;
grant execute on function public.assert_shop_operation(uuid, text) to service_role;

create or replace function public.guard_shop_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business uuid;
  v_feature text := 'shop';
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

do $$
declare
  t text;
begin
  foreach t in array array['products', 'sales', 'sale_items', 'customers', 'debts', 'debt_payments', 'expenses', 'orders', 'staff_members']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_guard_subscription', t);
      execute format(
        'create trigger %I before insert or update or delete on public.%I for each row execute function public.guard_shop_subscription()',
        t || '_guard_subscription',
        t
      );
    end if;
  end loop;
end $$;

drop trigger if exists businesses_guard_subscription on public.businesses;
create trigger businesses_guard_subscription
  before update on public.businesses
  for each row
  execute function public.guard_shop_subscription();

create or replace function public.list_due_billing_businesses(
  p_now timestamptz,
  p_limit integer,
  p_after timestamptz,
  p_after_id uuid
)
returns table (id uuid, next_charge_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not allowed';
  end if;
  return query
  select b.id, b.next_charge_at
  from public.businesses b
  where b.next_charge_at is not null
    and b.next_charge_at <= p_now
    and b.cancel_at is null
    and b.subscription_status in ('active', 'past_due')
    and b.plan in ('starter', 'pro')
    and (
      p_after is null
      or b.next_charge_at > p_after
      or (b.next_charge_at = p_after and (p_after_id is null or b.id > p_after_id))
    )
    and not exists (
      select 1 from public.billing_invoices i
      where i.business_id = b.id
        and i.purpose = 'renewal'
        and i.status in ('open', 'failed', 'processing')
        and (
          i.status = 'processing'
          or coalesce(i.auto_retry, false) = false
          or (i.next_retry_at is not null and i.next_retry_at > p_now)
        )
    )
  order by b.next_charge_at, b.id
  limit least(greatest(coalesce(p_limit, 100), 1), 100);
end;
$$;

create or replace function public.list_retry_billing_invoices(
  p_now timestamptz,
  p_limit integer,
  p_after timestamptz,
  p_after_id uuid
)
returns table (id uuid, sort_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not allowed';
  end if;
  return query
  select i.id, coalesce(i.next_retry_at, i.lock_until, i.created_at) as sort_at
  from public.billing_invoices i
  where i.purpose = 'renewal'
    and (
      (i.status in ('open', 'failed') and i.auto_retry = true and i.next_retry_at is not null and i.next_retry_at <= p_now)
      or (i.status = 'processing' and (i.lock_until is null or i.lock_until <= p_now))
    )
    and (
      p_after is null
      or coalesce(i.next_retry_at, i.lock_until, i.created_at) > p_after
      or (
        coalesce(i.next_retry_at, i.lock_until, i.created_at) = p_after
        and (p_after_id is null or i.id > p_after_id)
      )
    )
  order by coalesce(i.next_retry_at, i.lock_until, i.created_at), i.id
  limit least(greatest(coalesce(p_limit, 100), 1), 100);
end;
$$;

revoke all on function public.list_due_billing_businesses(timestamptz, integer, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.list_retry_billing_invoices(timestamptz, integer, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.list_due_billing_businesses(timestamptz, integer, timestamptz, uuid) to service_role;
grant execute on function public.list_retry_billing_invoices(timestamptz, integer, timestamptz, uuid) to service_role;

-- Do not call apply_billing_legacy_allowlist() here. The allowlist is empty
-- until an operator inserts verified rows after this file commits.
