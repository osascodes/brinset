import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function migrate(db: PGlite) {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz
    );
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create or replace function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '')
    $$;
    create table public.businesses (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid not null references auth.users(id),
      name text not null,
      created_at timestamptz not null default now(),
      plan text,
      trial_ends_at timestamptz,
      logo_url text,
      hero_url text,
      store_headline text,
      store_description text,
      instagram text,
      tiktok text,
      website text,
      unique (owner_id)
    );
    create table public.products (
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id),
      name text not null
    );
    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id),
      customer_name text
    );
    create table public.staff_members (
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id),
      name text,
      phone text,
      role text,
      email text,
      user_id uuid,
      invite_code text,
      invite_expires_at timestamptz,
      invite_revoked_at timestamptz,
      active boolean not null default true
    );
    create or replace function public.is_business_member(p_business_id uuid)
    returns boolean language sql stable security definer set search_path = public as $$
      select exists (
        select 1 from public.staff_members s
        where s.business_id = p_business_id and s.user_id = auth.uid() and s.active = true and s.invite_revoked_at is null
      ) or exists (
        select 1 from public.businesses b where b.id = p_business_id and b.owner_id = auth.uid()
      );
    $$;
    insert into auth.users (id, email) values
      ('00000000-0000-0000-0000-000000000001', 'unpaid@example.com'),
      ('00000000-0000-0000-0000-000000000002', 'legacy@example.com'),
      ('00000000-0000-0000-0000-000000000003', 'staff@example.com'),
      ('00000000-0000-0000-0000-000000000004', 'paid@example.com'),
      ('00000000-0000-0000-0000-000000000009', 'long@example.com'),
      ('00000000-0000-0000-0000-000000000010', 'expired-long@example.com');
    insert into public.businesses (id, owner_id, name, created_at, plan, trial_ends_at) values
      ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Unpaid click', now() - interval '40 days', 'pro', now() - interval '20 days'),
      ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'Allowlisted', now() - interval '40 days', 'starter', now() - interval '20 days'),
      ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004', 'Verified earlier', now() - interval '40 days', 'pro', now() - interval '20 days'),
      ('10000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-000000000009', 'Too long trial', now() - interval '1 day', 'trial', now() + interval '40 days'),
      ('10000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000010', 'Expired long trial', now() - interval '30 days', 'trial', now() - interval '1 day');
  `);
  await db.exec(readFileSync(new URL("../../../supabase/migrations/048_subscription_billing.sql", import.meta.url), "utf8"));
  await db.exec(`
    grant select on public.businesses to anon, authenticated;
    grant insert on public.products to authenticated;
    grant insert on public.orders to anon, authenticated;
    grant select on public.billing_invoices to authenticated;
    insert into public.products (business_id, name) values ('10000000-0000-0000-0000-000000000001', 'Kept scarf');
    insert into public.billing_invoices (business_id, plan, amount_kobo, status, purpose, cycle_key, paystack_reference)
    values ('10000000-0000-0000-0000-000000000003', 'pro', 1000000, 'paid', 'subscribe', 'paid-legacy', 'ref-paid-legacy');
  `);
  await db.exec(readFileSync(new URL("../../../supabase/migrations/049_billing_audit_remediation.sql", import.meta.url), "utf8"));
  await db.exec(readFileSync(new URL("../../../supabase/migrations/050_billing_integrity.sql", import.meta.url), "utf8"));
}

test("unpaid plan labels are not grandfathered and an allowlist is explicit", async () => {
  const db = new PGlite();
  await migrate(db);
  const unpaid = await db.query<{ plan: string; subscription_status: string; legacy_paid_verified: boolean }>(
    "select plan, subscription_status, legacy_paid_verified from public.businesses where id = '10000000-0000-0000-0000-000000000001'",
  );
  assert.equal(unpaid.rows[0].plan, "trial");
  assert.equal(unpaid.rows[0].subscription_status, "trial_expired");
  assert.equal(unpaid.rows[0].legacy_paid_verified, false);

  await db.exec(`
    insert into public.billing_legacy_allowlist (business_id, plan, reason, evidence)
    values ('10000000-0000-0000-0000-000000000002', 'starter', 'Bank transfer on 2026-05-01', 'receipt 4412 from finance');
    select public.apply_billing_legacy_allowlist();
  `);
  const legacy = await db.query<{ plan: string; subscription_status: string; legacy_paid_verified: boolean }>(
    "select plan, subscription_status, legacy_paid_verified from public.businesses where id = '10000000-0000-0000-0000-000000000002'",
  );
  assert.equal(legacy.rows[0].plan, "starter");
  assert.equal(legacy.rows[0].subscription_status, "active");
  assert.equal(legacy.rows[0].legacy_paid_verified, true);

  const paid = await db.query<{ plan: string; subscription_status: string; legacy_paid_verified: boolean }>(
    "select plan, subscription_status, legacy_paid_verified from public.businesses where id = '10000000-0000-0000-0000-000000000003'",
  );
  assert.equal(paid.rows[0].plan, "pro");
  assert.equal(paid.rows[0].subscription_status, "active");
  assert.equal(paid.rows[0].legacy_paid_verified, true);
  const kept = await db.query<{ name: string }>(
    "select name from public.products where business_id = '10000000-0000-0000-0000-000000000001'",
  );
  assert.equal(kept.rows[0].name, "Kept scarf");

  const longTrial = await db.query<{ plan: string; subscription_status: string; still_open: boolean; capped: boolean }>(`
    select plan, subscription_status,
      trial_ends_at > now() as still_open,
      trial_ends_at <= created_at + interval '14 days' + interval '1 minute' as capped
    from public.businesses where id = '10000000-0000-0000-0000-000000000009'
  `);
  assert.equal(longTrial.rows[0].plan, "trial");
  assert.equal(longTrial.rows[0].subscription_status, "trial_active");
  assert.equal(longTrial.rows[0].still_open, true);
  assert.equal(longTrial.rows[0].capped, true);

  const expiredLong = await db.query<{ subscription_status: string; still_recent: boolean; not_rewritten: boolean }>(`
    select subscription_status,
      trial_ends_at > now() - interval '2 days' and trial_ends_at <= now() as still_recent,
      trial_ends_at > created_at + interval '14 days' + interval '5 minutes' as not_rewritten
    from public.businesses where id = '10000000-0000-0000-0000-000000000010'
  `);
  assert.equal(expiredLong.rows[0].subscription_status, "trial_expired");
  assert.equal(expiredLong.rows[0].still_recent, true);
  assert.equal(expiredLong.rows[0].not_rewritten, true);

  const allowlistExec = await db.query<{ ok: boolean }>(
    "select has_function_privilege('authenticated', 'public.apply_billing_legacy_allowlist()', 'execute') as ok",
  );
  assert.equal(allowlistExec.rows[0].ok, false);

  await assert.rejects(
    db.exec(`insert into public.businesses (owner_id, name, plan, trial_ends_at) values ('00000000-0000-0000-0000-000000000003', 'Long trial', 'trial', now() + interval '20 days')`),
    /free trial length/i,
  );

  await db.exec(`
    insert into auth.users (id, email) values
      ('00000000-0000-0000-0000-000000000005', 'second@example.com'),
      ('00000000-0000-0000-0000-000000000006', 'second@example.com');
  `);
  await db.exec(`insert into public.businesses (owner_id, name, plan, trial_ends_at) values ('00000000-0000-0000-0000-000000000005', 'Second trial', 'trial', now() + interval '14 days')`);
  await assert.rejects(
    db.exec(`insert into public.businesses (owner_id, name, plan, trial_ends_at) values ('00000000-0000-0000-0000-000000000006', 'Copied trial', 'trial', now() + interval '14 days')`),
    /already used its free trial/i,
  );
});

test("anonymous clients cannot read billing secrets and suspended writes fail closed", async () => {
  const db = new PGlite();
  await migrate(db);
  const priv = await db.query<{ anon_email: boolean; anon_name: boolean; auth_code: boolean; auth_plan: boolean; anon_auth: boolean; user_auth: boolean }>(`
    select
      has_column_privilege('anon', 'public.businesses', 'billing_email', 'select') as anon_email,
      has_column_privilege('anon', 'public.businesses', 'name', 'select') as anon_name,
      has_column_privilege('authenticated', 'public.businesses', 'paystack_customer_code', 'select') as auth_code,
      has_column_privilege('authenticated', 'public.businesses', 'plan', 'select') as auth_plan,
      has_table_privilege('anon', 'public.billing_authorizations', 'select') as anon_auth,
      has_table_privilege('authenticated', 'public.billing_authorizations', 'select') as user_auth
  `);
  assert.equal(priv.rows[0].anon_email, false);
  assert.equal(priv.rows[0].anon_name, true);
  assert.equal(priv.rows[0].auth_code, false);
  assert.equal(priv.rows[0].auth_plan, true);
  assert.equal(priv.rows[0].anon_auth, false);
  assert.equal(priv.rows[0].user_auth, false);

  await db.exec(`
    select set_config('request.jwt.claim.role', 'service_role', false);
    update public.businesses set billing_email = 'secret@example.com', paystack_customer_code = 'CUS_secret' where id = '10000000-0000-0000-0000-000000000001';
    insert into public.billing_invoices (business_id, plan, amount_kobo, status, purpose, cycle_key, paystack_reference)
    values ('10000000-0000-0000-0000-000000000001', 'pro', 1000000, 'open', 'subscribe', 'cross-shop', 'other-shop-ref');
    select set_config('request.jwt.claim.role', '', false);
  `);
  await db.exec("set role anon");
  try {
    await assert.rejects(db.query("select billing_email from public.businesses"), /permission denied/i);
    await assert.rejects(db.query("select owner_id from public.businesses"), /permission denied/i);
    const visible = await db.query<{ name: string }>("select name from public.businesses where id = '10000000-0000-0000-0000-000000000001'");
    assert.equal(visible.rows[0].name, "Unpaid click");
    const anonCard = await db.query<{ name: string }>("select name from public.storefront_shops where id = '10000000-0000-0000-0000-000000000003'");
    assert.equal(anonCard.rows[0].name, "Verified earlier");
    await db.exec("insert into public.orders (business_id, customer_name) values ('10000000-0000-0000-0000-000000000001', 'Ada')");
    await assert.rejects(db.query("select authorization_code from public.billing_authorizations"), /permission denied/i);
  } finally {
    await db.exec("reset role");
  }
  const placed = await db.query<{ customer_name: string }>("select customer_name from public.orders where business_id = '10000000-0000-0000-0000-000000000001'");
  assert.equal(placed.rows[0].customer_name, "Ada");

  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("set role authenticated");
  try {
    await assert.rejects(db.query("select paystack_customer_code from public.businesses"), /permission denied/i);
    const plan = await db.query<{ plan: string }>("select plan from public.businesses where id = '10000000-0000-0000-0000-000000000001'");
    assert.equal(plan.rows[0].plan, "trial");
    const otherPlan = await db.query("select plan, owner_id, subscription_status from public.businesses where id = '10000000-0000-0000-0000-000000000003'");
    assert.equal(otherPlan.rows.length, 0);
    const card = await db.query<{ name: string }>("select name from public.storefront_shops where id = '10000000-0000-0000-0000-000000000003'");
    assert.equal(card.rows[0].name, "Verified earlier");
  } finally {
    await db.exec("reset role");
  }

  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("set role authenticated");
  try {
    const hidden = await db.query("select id from public.billing_invoices where paystack_reference = 'other-shop-ref'");
    assert.equal(hidden.rows.length, 0);
  } finally {
    await db.exec("reset role");
  }
  await db.exec(`select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false)`);
  await db.exec("set role authenticated");
  try {
    const own = await db.query("select id from public.billing_invoices where paystack_reference = 'other-shop-ref'");
    assert.equal(own.rows.length, 1);
  } finally {
    await db.exec("reset role");
  }

  await db.exec(`
    create or replace function public.test_direct_stock_write(p_business uuid, p_name text)
    returns void language plpgsql security definer set search_path = public as $$
    begin
      insert into public.products (business_id, name) values (p_business, p_name);
    end;
    $$;
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await assert.rejects(
    db.exec("select public.test_direct_stock_write('10000000-0000-0000-0000-000000000001', 'RPC stock')"),
    /paused/i,
  );
  await assert.rejects(
    db.exec("insert into public.products (business_id, name) values ('10000000-0000-0000-0000-000000000001', 'Blocked stock')"),
    /paused/i,
  );

  await db.exec(`
    select set_config('request.jwt.claim.role', 'service_role', false);
    update public.businesses
      set plan = 'starter',
          subscription_status = 'active',
          current_period_end = now() + interval '10 days',
          legacy_paid_verified = false
      where id = '10000000-0000-0000-0000-000000000002';
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("insert into public.products (business_id, name) values ('10000000-0000-0000-0000-000000000002', 'Owner stock')");
  await assert.rejects(
    db.exec("insert into public.staff_members (business_id, user_id, active) values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', true)"),
    /Pro plan/i,
  );

  await db.exec(`
    select set_config('request.jwt.claim.role', 'service_role', false);
    insert into public.staff_members (business_id, user_id, active) values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', true);
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await assert.rejects(
    db.exec("insert into public.products (business_id, name) values ('10000000-0000-0000-0000-000000000002', 'Staff stock')"),
    /Pro plan/i,
  );

  await db.exec(`
    select set_config('request.jwt.claim.role', 'service_role', false);
    update public.businesses set plan = 'pro' where id = '10000000-0000-0000-0000-000000000002';
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("insert into public.products (business_id, name) values ('10000000-0000-0000-0000-000000000002', 'Pro staff stock')");
});

test("due billing pages past waiting retries and a claim lock is single-use", async () => {
  const db = new PGlite();
  await migrate(db);
  await db.exec("select set_config('request.jwt.claim.role', 'service_role', false)");
  const ids: string[] = [];
  for (let i = 0; i < 50; i += 1) {
    const owner = crypto.randomUUID();
    const shop = crypto.randomUUID();
    ids.push(shop);
    await db.query("insert into auth.users (id, email) values ($1, $2)", [owner, `shop${i}@example.com`]);
    await db.query(
      "insert into public.businesses (id, owner_id, name, plan, subscription_status, next_charge_at, legacy_paid_verified, has_reusable_payment_method) values ($1, $2, $3, 'pro', 'active', now() - interval '1 day', false, false)",
      [shop, owner, `Shop ${i}`],
    );
    if (i < 10) {
      await db.query(
        "insert into public.billing_invoices (business_id, plan, amount_kobo, status, purpose, cycle_key, next_retry_at, auto_retry) values ($1, 'pro', 1000000, 'failed', 'renewal', $2, now() + interval '2 days', true)",
        [shop, `renewal:wait-${i}`],
      );
    }
  }
  const first = await db.query<{ id: string; next_charge_at: string }>("select id, next_charge_at from public.list_due_billing_businesses(now(), 25, null, null)");
  assert.equal(first.rows.length, 25);
  const waiting = new Set(ids.slice(0, 10));
  assert.equal(first.rows.some((row) => waiting.has(row.id)), false);
  const last = first.rows[first.rows.length - 1];
  const second = await db.query<{ id: string }>("select id from public.list_due_billing_businesses(now(), 25, $1, $2)", [last.next_charge_at, last.id]);
  assert.equal(second.rows.length, 15);
  const seen = new Set([...first.rows, ...second.rows].map((row) => row.id));
  assert.equal(seen.size, 40);
  assert.equal([...seen].some((id) => waiting.has(id)), false);
  const retries = await db.query<{ business_id: string }>(`
    select i.business_id
    from public.list_retry_billing_invoices(now(), 100, null, null) r
    join public.billing_invoices i on i.id = r.id
  `);
  assert.equal(retries.rows.some((row) => waiting.has(row.business_id)), false);

  const invoice = await db.query<{ id: string }>(
    "insert into public.billing_invoices (business_id, plan, amount_kobo, status, purpose, cycle_key) values ($1, 'pro', 1000000, 'open', 'renewal', 'renewal:lock') returning id",
    [ids[10]],
  );
  const claimed = await db.query("select id from public.claim_billing_invoice($1, now() + interval '5 minutes')", [invoice.rows[0].id]);
  assert.equal(claimed.rows.length, 1);
  const blocked = await db.query("select id from public.claim_billing_invoice($1, now() + interval '5 minutes')", [invoice.rows[0].id]);
  assert.equal(blocked.rows.length, 0);
});

function acceptStaffInviteSql() {
  const source = readFileSync(new URL("../../../supabase/migrations/046_staff_access_lifecycle.sql", import.meta.url), "utf8");
  const start = source.indexOf("create or replace function public.accept_staff_invite(p_code text)");
  const end = source.indexOf("revoke all on function public.accept_staff_invite(text) from public, anon;");
  if (start < 0 || end < start) throw new Error("accept_staff_invite SQL not found");
  return `${source.slice(start, end)}
revoke all on function public.accept_staff_invite(text) from public, anon;
grant execute on function public.accept_staff_invite(text) to authenticated;`;
}

test("database: accept_staff_invite binds trial and pro invites and rejects restricted shops", async () => {
  const db = new PGlite();
  await migrate(db);
  await db.exec(acceptStaffInviteSql());
  await db.exec(`
    alter table public.staff_members enable row level security;
    drop policy if exists "owners manage staff" on public.staff_members;
    create policy "owners manage staff" on public.staff_members for all
      using (exists (
        select 1 from public.businesses b
        where b.id = staff_members.business_id and b.owner_id = auth.uid()
      ))
      with check (exists (
        select 1 from public.businesses b
        where b.id = staff_members.business_id and b.owner_id = auth.uid()
      ));
    grant select, update on public.staff_members to authenticated;
    insert into auth.users (id, email, email_confirmed_at) values
      ('00000000-0000-0000-0000-000000000011', 'trial-owner@example.com', now()),
      ('00000000-0000-0000-0000-000000000012', 'trial-staff@example.com', now()),
      ('00000000-0000-0000-0000-000000000013', 'pro-owner@example.com', now()),
      ('00000000-0000-0000-0000-000000000014', 'pro-staff@example.com', now()),
      ('00000000-0000-0000-0000-000000000015', 'starter-owner@example.com', now()),
      ('00000000-0000-0000-0000-000000000016', 'starter-staff@example.com', now()),
      ('00000000-0000-0000-0000-000000000017', 'expired-owner@example.com', now()),
      ('00000000-0000-0000-0000-000000000018', 'expired-staff@example.com', now());
    select set_config('request.jwt.claim.role', 'service_role', false);
    insert into public.businesses (id, owner_id, name, plan, subscription_status, trial_ends_at, legacy_paid_verified, has_reusable_payment_method)
    values
      ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000011', 'Trial shop', 'trial', 'trial_active', now() + interval '7 days', false, false),
      ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000013', 'Pro shop', 'pro', 'active', null, false, false),
      ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000015', 'Starter shop', 'starter', 'active', null, false, false),
      ('20000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000017', 'Expired trial shop', 'trial', 'trial_expired', now() - interval '1 day', false, false);
    update public.businesses
      set current_period_end = now() + interval '10 days'
      where id in ('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003');
    insert into public.staff_members (id, business_id, name, phone, role, email, invite_code, active, invite_expires_at)
    values
      ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Tola', '08030000000', 'Sales', 'trial-staff@example.com', 'TRIALCODE', true, now() + interval '7 days'),
      ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'Sade', '08030000001', 'Stock', 'pro-staff@example.com', 'PROCODE01', true, now() + interval '7 days'),
      ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000003', 'Femi', '08030000002', 'Sales', 'starter-staff@example.com', 'STARTCODE', true, now() + interval '7 days'),
      ('30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000004', 'Ngozi', '08030000003', 'Sales', 'expired-staff@example.com', 'EXPIRE01', true, now() + interval '7 days');
  `);

  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000012', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await assert.rejects(
    db.exec("update public.staff_members set role = 'Owner', user_id = '00000000-0000-0000-0000-000000000012' where id = '30000000-0000-0000-0000-000000000001'"),
    /not active/i,
  );
  await db.exec("set role authenticated");
  try {
    await db.exec("update public.staff_members set role = 'Owner', user_id = '00000000-0000-0000-0000-000000000012' where id = '30000000-0000-0000-0000-000000000001'");
    const joined = await db.query<{ accept_staff_invite: string }>("select public.accept_staff_invite('trialcode')");
    assert.equal(joined.rows[0].accept_staff_invite, "30000000-0000-0000-0000-000000000001");
  } finally {
    await db.exec("reset role");
  }
  const trialMember = await db.query<{ user_id: string; role: string }>(
    "select user_id, role from public.staff_members where id = '30000000-0000-0000-0000-000000000001'",
  );
  assert.equal(trialMember.rows[0].user_id, "00000000-0000-0000-0000-000000000012");
  assert.equal(trialMember.rows[0].role, "Sales");

  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000014', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("set role authenticated");
  try {
    const joined = await db.query<{ accept_staff_invite: string }>("select public.accept_staff_invite('procode01')");
    assert.equal(joined.rows[0].accept_staff_invite, "30000000-0000-0000-0000-000000000002");
  } finally {
    await db.exec("reset role");
  }

  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000016', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("set role authenticated");
  try {
    await assert.rejects(db.query("select public.accept_staff_invite('startcode')"), /Pro plan/i);
  } finally {
    await db.exec("reset role");
  }
  const starter = await db.query<{ user_id: string | null }>(
    "select user_id from public.staff_members where id = '30000000-0000-0000-0000-000000000003'",
  );
  assert.equal(starter.rows[0].user_id, null);

  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000018', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("set role authenticated");
  try {
    await assert.rejects(db.query("select public.accept_staff_invite('expire01')"), /paused/i);
  } finally {
    await db.exec("reset role");
  }
  const expired = await db.query<{ user_id: string | null }>(
    "select user_id from public.staff_members where id = '30000000-0000-0000-0000-000000000004'",
  );
  assert.equal(expired.rows[0].user_id, null);

  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000013', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("set role authenticated");
  try {
    await db.exec("update public.staff_members set phone = '08039999999' where id = '30000000-0000-0000-0000-000000000002'");
  } finally {
    await db.exec("reset role");
  }
  const renamed = await db.query<{ phone: string }>("select phone from public.staff_members where id = '30000000-0000-0000-0000-000000000002'");
  assert.equal(renamed.rows[0].phone, "08039999999");
});

test("database: replaying 048 does not undo 049 or grandfather from an empty allowlist", async () => {
  const db = new PGlite();
  await migrate(db);
  const source = readFileSync(new URL("../../../supabase/migrations/049_billing_audit_remediation.sql", import.meta.url), "utf8");
  assert.equal(source.includes("select public.apply_billing_legacy_allowlist();"), false);
  assert.match(source, /billing_legacy_allowlist is created by 049|It creates public.billing_legacy_allowlist/);
  await db.exec(readFileSync(new URL("../../../supabase/migrations/048_subscription_billing.sql", import.meta.url), "utf8"));
  const unpaid = await db.query<{ plan: string; subscription_status: string; legacy_paid_verified: boolean }>(
    "select plan, subscription_status, legacy_paid_verified from public.businesses where id = '10000000-0000-0000-0000-000000000001'",
  );
  assert.equal(unpaid.rows[0].plan, "trial");
  assert.equal(unpaid.rows[0].subscription_status, "trial_expired");
  assert.equal(unpaid.rows[0].legacy_paid_verified, false);
  const guard = await db.query<{ prosrc: string }>("select prosrc from pg_proc where proname = 'guard_business_billing'");
  assert.match(guard.rows[0].prosrc, /legacy_paid_verified/);
  await db.exec(`
    insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000021', 'replay@example.com');
    select set_config('request.jwt.claim.role', '', false);
    select set_config('request.jwt.claim.sub', '', false);
  `);
  await assert.rejects(
    db.exec(`insert into public.businesses (owner_id, name, plan, trial_ends_at) values ('00000000-0000-0000-0000-000000000021', 'Replay trial', 'trial', now() + interval '14 days' + interval '12 hours')`),
    /free trial length/i,
  );
  await db.exec(`
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
    select set_config('request.jwt.claim.role', 'authenticated', false);
  `);
  await db.exec("set role authenticated");
  try {
    await assert.rejects(db.query("select public.apply_billing_legacy_allowlist()"), /not allowed|permission denied/i);
  } finally {
    await db.exec("reset role");
  }
});

