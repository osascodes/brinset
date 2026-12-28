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
    create table if not exists auth.users (id uuid primary key, email text);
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
      user_id uuid,
      active boolean not null default true,
      invite_revoked_at timestamptz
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
      ('00000000-0000-0000-0000-000000000004', 'paid@example.com');
    insert into public.businesses (id, owner_id, name, created_at, plan, trial_ends_at) values
      ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Unpaid click', now() - interval '40 days', 'pro', now() - interval '20 days'),
      ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'Allowlisted', now() - interval '40 days', 'starter', now() - interval '20 days'),
      ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004', 'Verified earlier', now() - interval '40 days', 'pro', now() - interval '20 days');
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
    const visible = await db.query<{ name: string }>("select name from public.businesses where id = '10000000-0000-0000-0000-000000000001'");
    assert.equal(visible.rows[0].name, "Unpaid click");
    await db.exec("insert into public.orders (business_id, customer_name) values ('10000000-0000-0000-0000-000000000001', 'Ada')");
    await assert.rejects(db.query("select authorization_code from public.billing_authorizations"), /permission denied/i);
  } finally {
    await db.exec("reset role");
  }
  const placed = await db.query<{ customer_name: string }>("select customer_name from public.orders where business_id = '10000000-0000-0000-0000-000000000001'");
  assert.equal(placed.rows[0].customer_name, "Ada");

  await db.exec("set role authenticated");
  try {
    await assert.rejects(db.query("select paystack_customer_code from public.businesses"), /permission denied/i);
    const plan = await db.query<{ plan: string }>("select plan from public.businesses where id = '10000000-0000-0000-0000-000000000001'");
    assert.equal(plan.rows[0].plan, "trial");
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
