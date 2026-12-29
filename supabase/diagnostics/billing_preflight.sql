-- Read-only billing preflight. No INSERT, UPDATE, DELETE, or DDL.
-- Safe before 048 and 049. Optional tables and columns are skipped.
-- In the Supabase SQL editor, open Notices for the report lines.

do $preflight$
declare
  rec record;
  v_text text;
begin
  raise notice '--- plan distribution (not proof of payment) ---';
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'plan'
  ) then
    for rec in execute 'select coalesce(plan, ''(null)'') as plan, count(*) as shops from public.businesses group by 1 order by 2 desc'
    loop
      raise notice 'plan %: % shops', rec.plan, rec.shops;
    end loop;
  else
    raise notice 'businesses.plan does not exist yet';
  end if;

  raise notice '--- starter/pro with no verified period ---';
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'current_period_end'
  ) then
    for rec in execute $q$
      select id, name, plan, trial_ends_at
      from public.businesses
      where plan in ('starter', 'pro') and current_period_end is null
      order by created_at
    $q$
    loop
      raise notice 'unperioded % % plan=% trial_ends_at=%', rec.id, rec.name, rec.plan, rec.trial_ends_at;
    end loop;
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'plan'
  ) then
    for rec in execute $q$
      select id, name, plan, trial_ends_at
      from public.businesses
      where plan in ('starter', 'pro')
      order by created_at
    $q$
    loop
      raise notice 'labeled paid with no billing columns % % plan=% trial_ends_at=%', rec.id, rec.name, rec.plan, rec.trial_ends_at;
    end loop;
  end if;

  raise notice '--- paid subscribe/renewal invoices, if billing exists ---';
  raise notice 'A paid subscribe or renewal invoice is payment evidence. A Starter or Pro label is not.';
  if to_regclass('public.billing_invoices') is not null then
    for rec in execute $q$
      select b.id, b.name, b.plan, count(i.id) as paid_subscription_invoices
      from public.businesses b
      left join public.billing_invoices i
        on i.business_id = b.id
       and i.status = 'paid'
       and i.purpose in ('subscribe', 'renewal')
      where b.plan in ('starter', 'pro')
      group by b.id, b.name, b.plan
      order by count(i.id), b.name
    $q$
    loop
      raise notice 'shop % % plan=% paid_subscription_invoices=%', rec.id, rec.name, rec.plan, rec.paid_subscription_invoices;
    end loop;
  else
    raise notice 'billing_invoices is not installed. No payment evidence is stored yet.';
  end if;

  raise notice '--- trials ---';
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'trial_ends_at'
  ) then
    execute $q$
      select concat(
        'trial_still_running=', count(*) filter (where plan = 'trial' and trial_ends_at > now()),
        ' trial_ended=', count(*) filter (where plan = 'trial' and (trial_ends_at is null or trial_ends_at <= now())),
        ' starter_or_pro_label=', count(*) filter (where plan in ('starter', 'pro'))
      )
      from public.businesses
    $q$ into v_text;
    raise notice '%', v_text;
  end if;

  raise notice '--- duplicate auth emails ---';
  if to_regclass('auth.users') is not null then
    for rec in execute $q$
      select lower(btrim(email)) as email, count(*) as users
      from auth.users
      where nullif(btrim(email), '') is not null
      group by 1
      having count(*) > 1
      order by count(*) desc
    $q$
    loop
      raise notice 'duplicate email % (%)', rec.email, rec.users;
    end loop;
  end if;

  raise notice '--- owners with more than one shop ---';
  for rec in execute 'select owner_id, count(*) as shops from public.businesses group by owner_id having count(*) > 1'
  loop
    raise notice 'owner % shops=%', rec.owner_id, rec.shops;
  end loop;

  raise notice '--- repeated open or paid billing rows ---';
  if to_regclass('public.billing_invoices') is not null then
    for rec in execute $q$
      select business_id, purpose, status, count(*) as rows
      from public.billing_invoices
      where status in ('open', 'processing', 'paid')
      group by business_id, purpose, status
      having count(*) > 1
      order by count(*) desc
    $q$
    loop
      raise notice 'business % purpose=% status=% rows=%', rec.business_id, rec.purpose, rec.status, rec.rows;
    end loop;
  end if;

  raise notice '--- trials longer than 14 days that are still open ---';
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'trial_ends_at'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'created_at'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'current_period_end'
  ) then
    execute $q$
      select count(*)::text
      from public.businesses
      where plan = 'trial'
        and current_period_end is null
        and trial_ends_at > now()
        and trial_ends_at > created_at + interval '14 days' + interval '5 minutes'
    $q$ into v_text;
    raise notice 'open trials longer than 14 days from creation: %', v_text;
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name = 'trial_ends_at'
  ) then
    raise notice 'current_period_end is not installed yet. Long-trial count is skipped.';
  end if;

  raise notice '--- execution order ---';
  raise notice 'This script changes nothing. Apply 048 once, then 049. billing_legacy_allowlist does not exist until 049. Insert allowlist rows only after 049, and only with independent payment evidence. Then, as service role, select public.apply_billing_legacy_allowlist(). Apply 050 after that. Do not replay 048 after 049. Do not call the allowlist function from 049 or 050.';
  raise notice '--- preflight finished. No data was changed. ---';
end
$preflight$;
