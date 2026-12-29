-- Subscription billing. Additive. Apply once, before 049, on a database that already
-- has businesses.plan and businesses.trial_ends_at. Do not run this from the app.
-- Service role bypasses RLS. Ordinary clients cannot write invoices, authorisations,
-- or billing columns on businesses.
--
-- This file is not safely rerunnable. Policies and claim_billing_invoice are
-- replaced on every run. The starter/pro "active" backfill and
-- guard_business_billing replacement are skipped once legacy_paid_verified
-- exists, so a replay after 049 cannot mark unpaid shops active or restore the
-- weaker guard. Do not replay this file to "fix" billing.

alter table public.businesses add column if not exists plan text;
alter table public.businesses add column if not exists trial_ends_at timestamptz;
alter table public.businesses add column if not exists subscription_status text;
alter table public.businesses add column if not exists pending_plan text;
alter table public.businesses add column if not exists current_period_start timestamptz;
alter table public.businesses add column if not exists current_period_end timestamptz;
alter table public.businesses add column if not exists next_charge_at timestamptz;
alter table public.businesses add column if not exists cancel_at timestamptz;
alter table public.businesses add column if not exists cancelled_at timestamptz;
alter table public.businesses add column if not exists recovery_deadline_at timestamptz;
alter table public.businesses add column if not exists billing_anchor_day smallint;
alter table public.businesses add column if not exists billing_email text;
alter table public.businesses add column if not exists paystack_customer_code text;
alter table public.businesses add column if not exists has_reusable_payment_method boolean;

update public.businesses
set plan = 'trial'
where plan is null or plan not in ('trial', 'starter', 'pro');

update public.businesses
set trial_ends_at = created_at + interval '14 days'
where plan = 'trial' and trial_ends_at is null;

do $skip048status$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'legacy_paid_verified'
  ) then
    raise notice '049 billing protections are present. Not marking starter/pro rows active.';
  else
    update public.businesses
    set subscription_status = case
      when plan in ('starter', 'pro') then 'active'
      when trial_ends_at is not null and trial_ends_at > now() then 'trial_active'
      else 'trial_expired'
    end
    where subscription_status is null;
  end if;
end
$skip048status$;

update public.businesses
set has_reusable_payment_method = false
where has_reusable_payment_method is null;

alter table public.businesses alter column plan set default 'trial';
alter table public.businesses alter column subscription_status set default 'trial_active';
alter table public.businesses alter column has_reusable_payment_method set default false;
alter table public.businesses alter column plan set not null;
alter table public.businesses alter column subscription_status set not null;
alter table public.businesses alter column has_reusable_payment_method set not null;

alter table public.businesses drop constraint if exists businesses_plan_check;
alter table public.businesses
  add constraint businesses_plan_check check (plan in ('trial', 'starter', 'pro'));

alter table public.businesses drop constraint if exists businesses_subscription_status_check;
alter table public.businesses
  add constraint businesses_subscription_status_check
  check (subscription_status in ('trial_active', 'trial_expired', 'active', 'past_due', 'cancelled', 'suspended'));

alter table public.businesses drop constraint if exists businesses_pending_plan_check;
alter table public.businesses
  add constraint businesses_pending_plan_check
  check (pending_plan is null or pending_plan in ('starter', 'pro'));

alter table public.businesses drop constraint if exists businesses_anchor_day_check;
alter table public.businesses
  add constraint businesses_anchor_day_check
  check (billing_anchor_day is null or billing_anchor_day between 1 and 31);

create index if not exists businesses_next_charge_idx
  on public.businesses (next_charge_at)
  where next_charge_at is not null and cancel_at is null;

create table if not exists public.trial_claims (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete set null,
  email text,
  claimed_at timestamptz not null default now()
);

create unique index if not exists trial_claims_owner_uidx on public.trial_claims (owner_id) where owner_id is not null;
create unique index if not exists trial_claims_email_uidx on public.trial_claims (lower(email)) where email is not null;

insert into public.trial_claims (owner_id, email)
select b.owner_id, emails.email
from public.businesses b
left join lateral (
  select nullif(lower(btrim(u.email)), '') as email
  from auth.users u
  where u.id = b.owner_id
) emails on true
where not exists (
  select 1 from public.trial_claims existing where existing.owner_id = b.owner_id
)
and (
  emails.email is null
  or not exists (
    select 1 from public.trial_claims existing where lower(existing.email) = emails.email
  )
);

create table if not exists public.billing_authorizations (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  authorization_code text not null,
  customer_code text,
  email text not null,
  reusable boolean not null,
  signature text,
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_payment_methods (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  brand text,
  last4 text,
  exp_month text,
  exp_year text,
  bank text,
  channel text,
  reusable boolean not null default false,
  email text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  plan text not null,
  amount_kobo integer not null,
  currency text not null default 'NGN',
  status text not null default 'open',
  purpose text not null,
  cycle_key text not null,
  period_start timestamptz,
  period_end timestamptz,
  attempt_count integer not null default 0,
  initial_failure_at timestamptz,
  next_retry_at timestamptz,
  recovery_deadline_at timestamptz,
  lock_until timestamptz,
  auto_retry boolean not null default true,
  paystack_reference text,
  failure_reason text,
  failure_class text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_invoices_plan_check check (plan in ('starter', 'pro')),
  constraint billing_invoices_amount_check check (amount_kobo > 0),
  constraint billing_invoices_currency_check check (currency = 'NGN'),
  constraint billing_invoices_status_check check (status in ('open', 'processing', 'paid', 'failed', 'uncollectible', 'void')),
  constraint billing_invoices_purpose_check check (purpose in ('subscribe', 'renewal', 'update_method', 'manual_retry'))
);

create unique index if not exists billing_invoices_cycle_uidx
  on public.billing_invoices (business_id, cycle_key)
  where status <> 'void';

create unique index if not exists billing_invoices_reference_uidx
  on public.billing_invoices (paystack_reference)
  where paystack_reference is not null;

create index if not exists billing_invoices_business_idx
  on public.billing_invoices (business_id, created_at desc);

create index if not exists billing_invoices_retry_idx
  on public.billing_invoices (status, next_retry_at);

create table if not exists public.billing_attempts (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.billing_invoices(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  attempt_number integer not null,
  reference text not null unique,
  status text not null,
  gateway_response text,
  failure_class text,
  authorization_url text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint billing_attempts_status_check check (status in ('started', 'success', 'failed', 'paused')),
  unique (invoice_id, attempt_number)
);

create index if not exists billing_attempts_invoice_idx on public.billing_attempts (invoice_id, created_at desc);

create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null,
  reference text,
  business_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.billing_notices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null,
  dedupe_key text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  unique (business_id, dedupe_key)
);

create index if not exists billing_notices_business_idx
  on public.billing_notices (business_id, created_at desc);

alter table public.trial_claims enable row level security;
alter table public.billing_authorizations enable row level security;
alter table public.billing_payment_methods enable row level security;
alter table public.billing_invoices enable row level security;
alter table public.billing_attempts enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_notices enable row level security;

revoke all on table public.trial_claims from public, anon, authenticated;
revoke all on table public.billing_authorizations from public, anon, authenticated;
revoke all on table public.billing_events from public, anon, authenticated;
revoke all on table public.billing_invoices from public, anon, authenticated;
revoke all on table public.billing_attempts from public, anon, authenticated;
revoke all on table public.billing_payment_methods from public, anon, authenticated;
revoke all on table public.billing_notices from public, anon, authenticated;

grant all on table public.trial_claims to service_role;
grant all on table public.billing_authorizations to service_role;
grant all on table public.billing_events to service_role;
grant all on table public.billing_invoices to service_role;
grant all on table public.billing_attempts to service_role;
grant all on table public.billing_payment_methods to service_role;
grant all on table public.billing_notices to service_role;

grant select on table public.billing_invoices to authenticated;
grant select on table public.billing_attempts to authenticated;
grant select on table public.billing_payment_methods to authenticated;
grant select on table public.billing_notices to authenticated;

drop policy if exists "owners read billing invoices" on public.billing_invoices;
create policy "owners read billing invoices"
  on public.billing_invoices for select to authenticated
  using (exists (
    select 1 from public.businesses b
    where b.id = business_id and b.owner_id = auth.uid()
  ));

drop policy if exists "owners read billing attempts" on public.billing_attempts;
create policy "owners read billing attempts"
  on public.billing_attempts for select to authenticated
  using (exists (
    select 1 from public.businesses b
    where b.id = business_id and b.owner_id = auth.uid()
  ));

drop policy if exists "owners read payment methods" on public.billing_payment_methods;
create policy "owners read payment methods"
  on public.billing_payment_methods for select to authenticated
  using (exists (
    select 1 from public.businesses b
    where b.id = business_id and b.owner_id = auth.uid()
  ));

drop policy if exists "owners read billing notices" on public.billing_notices;
create policy "owners read billing notices"
  on public.billing_notices for select to authenticated
  using (exists (
    select 1 from public.businesses b
    where b.id = business_id and b.owner_id = auth.uid()
  ));

do $skip048guard$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'legacy_paid_verified'
  ) then
    raise notice '049 billing protections are present. Not replacing guard_business_billing.';
  else
    execute $fn$
      create or replace function public.guard_business_billing()
      returns trigger
      language plpgsql
      security definer
      set search_path = public
      as $body$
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
             or new.trial_ends_at > now() + interval '15 days' then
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
          then
            raise exception 'Billing can only be changed by Brinset.';
          end if;
        end if;
        return new;
      end;
      $body$;
    $fn$;

    execute 'drop trigger if exists businesses_guard_billing on public.businesses';
    execute 'create trigger businesses_guard_billing before insert or update on public.businesses for each row execute function public.guard_business_billing()';
  end if;
end
$skip048guard$;

create or replace function public.claim_billing_invoice(p_invoice_id uuid, p_lock_until timestamptz)
returns setof public.billing_invoices
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not allowed';
  end if;
  return query
  update public.billing_invoices
  set status = 'processing',
      lock_until = p_lock_until,
      updated_at = now()
  where id = p_invoice_id
    and (lock_until is null or lock_until < now())
    and (
      status in ('open', 'failed')
      or status = 'processing'
    )
  returning *;
end;
$$;

revoke all on function public.guard_business_billing() from public, anon, authenticated;
revoke all on function public.claim_billing_invoice(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_billing_invoice(uuid, timestamptz) to service_role;
