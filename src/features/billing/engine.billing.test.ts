// Engine behaviour. Paystack HTTP is stubbed. Rows live in an in-memory query
// double that applies the filters applyReference and chargeInvoice send.
// SQL triggers, RLS, and invite acceptance are covered in billing.db.test.ts.
// Run with: node --experimental-strip-types --import ./src/features/billing/register-alias.mjs --test src/features/billing/engine.billing.test.ts

import assert from "node:assert/strict";
import test from "node:test";
import { PRO_KOBO, STARTER_KOBO } from "./policy.ts";
import { applyReference, chargeInvoice, setBillingAdminForTests } from "./engine.ts";

type Row = Record<string, unknown>;

class MemoryQuery {
  private filters: Array<(row: Row) => boolean> = [];
  private patch: Row | null = null;
  private inserted: Row | null = null;
  private upsertRow: Row | null = null;
  private conflict: string | null = null;
  private mode: "select" | "update" | "insert" | "upsert" = "select";
  private limitN: number | null = null;
  private db: MemoryAdmin;
  private table: string;

  constructor(db: MemoryAdmin, table: string) {
    this.db = db;
    this.table = table;
  }

  select() {
    return this;
  }

  update(patch: Row) {
    this.mode = "update";
    this.patch = patch;
    return this;
  }

  insert(row: Row) {
    this.mode = "insert";
    this.inserted = { ...row };
    return this;
  }

  upsert(row: Row, options?: { onConflict?: string }) {
    this.mode = "upsert";
    this.upsertRow = { ...row };
    this.conflict = options?.onConflict || "id";
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  neq(column: string, value: unknown) {
    this.filters.push((row) => row[column] !== value);
    return this;
  }

  is(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value || (value === null && row[column] == null));
    return this;
  }

  in(column: string, values: unknown[]) {
    const allowed = new Set(values);
    this.filters.push((row) => allowed.has(row[column]));
    return this;
  }

  order() {
    return this;
  }

  limit(count: number) {
    this.limitN = count;
    return this;
  }

  private matched() {
    const table = this.db.tables[this.table] || [];
    const rows = table.filter((row) => this.filters.every((filter) => filter(row)));
    return this.limitN === null ? rows : rows.slice(0, this.limitN);
  }

  run(single: boolean) {
    const table = this.db.tables[this.table] || (this.db.tables[this.table] = []);
    if (this.mode === "insert") {
      const row = { ...this.inserted };
      if (row.reference && table.some((item) => item.reference === row.reference)) {
        return { data: null, error: { code: "23505", message: "duplicate reference" } };
      }
      table.push(row);
      return { data: single ? { ...row } : null, error: null };
    }
    if (this.mode === "upsert") {
      const row = { ...this.upsertRow };
      const key = this.conflict || "id";
      const index = table.findIndex((item) => item[key] === row[key]);
      if (index >= 0) table[index] = { ...table[index], ...row };
      else table.push(row);
      return { data: null, error: null };
    }
    if (this.mode === "update") {
      const rows = this.matched();
      for (const row of rows) Object.assign(row, this.patch);
      const data = rows.map((row) => ({ ...row }));
      return { data: single ? data[0] || null : data, error: null };
    }
    const data = this.matched().map((row) => ({ ...row }));
    return { data: single ? data[0] || null : data, error: null };
  }

  maybeSingle() {
    return Promise.resolve(this.run(true));
  }

  then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
    return Promise.resolve(this.run(false)).then(resolve, reject);
  }
}

class MemoryAdmin {
  tables: Record<string, Row[]> = {
    businesses: [],
    billing_invoices: [],
    billing_attempts: [],
    billing_refunds: [],
    billing_notices: [],
    billing_authorizations: [],
    billing_payment_methods: [],
  };

  auth = {
    admin: {
      getUserById: async () => ({ data: { user: null }, error: { message: "none" } }),
    },
  };

  from(table: string) {
    return new MemoryQuery(this, table);
  }

  rpc(name: string, args: { p_invoice_id: string; p_lock_until: string }) {
    if (name !== "claim_billing_invoice") return Promise.resolve({ data: null, error: { message: "missing rpc" } });
    const row = this.tables.billing_invoices.find((item) => item.id === args.p_invoice_id);
    if (!row) return Promise.resolve({ data: [], error: null });
    const locked = typeof row.lock_until === "string" && new Date(row.lock_until).getTime() > Date.now();
    if (locked || !["open", "failed", "processing"].includes(String(row.status))) {
      return Promise.resolve({ data: [], error: null });
    }
    row.status = "processing";
    row.lock_until = args.p_lock_until;
    return Promise.resolve({ data: [{ ...row }], error: null });
  }
}

const past = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
let fetchMode: "success" | "uncertain" | "failed" = "success";
let refundMode: "success" | "uncertain" = "success";
let fetchCalls = 0;
let admin: MemoryAdmin;

function shop(overrides: Row = {}): Row {
  return {
    id: "shop-1",
    name: "Ada Stores",
    owner_id: "owner-1",
    plan: "pro",
    pending_plan: null,
    subscription_status: "past_due",
    trial_ends_at: null,
    current_period_start: null,
    current_period_end: past,
    next_charge_at: past,
    cancel_at: null,
    cancelled_at: null,
    recovery_deadline_at: null,
    has_reusable_payment_method: true,
    billing_anchor_day: 15,
    billing_email: "owner@example.com",
    legacy_paid_verified: false,
    ...overrides,
  };
}

function invoice(overrides: Row = {}): Row {
  return {
    id: "inv-1",
    business_id: "shop-1",
    plan: "pro",
    amount_kobo: PRO_KOBO,
    status: "open",
    purpose: "subscribe",
    cycle_key: "checkout:1",
    period_start: null,
    period_end: null,
    attempt_count: 0,
    initial_failure_at: null,
    next_retry_at: null,
    recovery_deadline_at: null,
    lock_until: null,
    auto_retry: false,
    paystack_reference: "ref-1",
    failure_reason: null,
    failure_class: null,
    paid_at: null,
    superseded_at: null,
    ...overrides,
  };
}

function attempt(reference: string, invoiceId: string) {
  return {
    invoice_id: invoiceId,
    business_id: "shop-1",
    attempt_number: 1,
    reference,
    status: "started",
    created_at: new Date().toISOString(),
  };
}

function payload(reference: string, status: string) {
  const row = admin.tables.billing_attempts.find((item) => item.reference === reference);
  const bill = admin.tables.billing_invoices.find((item) => item.id === row?.invoice_id || item.paystack_reference === reference);
  return {
    status: true,
    message: status === "failed" ? "Declined" : "Approved",
    data: {
      status,
      amount: bill?.amount_kobo,
      currency: "NGN",
      reference,
      id: reference,
      paid_at: new Date().toISOString(),
      gateway_response: status === "failed" ? "Declined" : "Approved",
      metadata: {
        business_id: bill?.business_id,
        plan: bill?.plan,
        purpose: bill?.purpose,
        invoice_id: bill?.id,
      },
      authorization: {
        authorization_code: "AUTH_test",
        reusable: true,
        brand: "visa",
        last4: "4081",
        exp_month: "08",
        exp_year: "2030",
        channel: "card",
      },
      customer: { email: "owner@example.com", customer_code: "CUS_test" },
    },
  };
}

function http(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body === undefined) throw new Error("unreadable");
      return body;
    },
  };
}

async function mockFetch(url: string | URL) {
  fetchCalls += 1;
  const target = String(url);
  if (target.includes("/refund")) {
    if (refundMode === "uncertain") return http(503, undefined);
    return http(200, { status: true, message: "Refund successful", data: { id: 1 } });
  }
  if (target.includes("/transaction/verify/")) {
    const reference = decodeURIComponent(target.split("/transaction/verify/")[1] || "");
    if (fetchMode === "uncertain") return http(503, undefined);
    if (fetchMode === "failed") return http(200, payload(reference, "failed"));
    return http(200, payload(reference, "success"));
  }
  if (target.includes("/transaction/charge_authorization")) {
    const reference = `brn${String(admin.tables.billing_invoices[0]?.id || "").replace(/-/g, "")}a1`;
    if (fetchMode === "uncertain") return http(503, undefined);
    if (fetchMode === "failed") return http(200, payload(reference, "failed"));
    return http(200, payload(reference, "success"));
  }
  return http(404, { status: false, message: "Transaction reference not found" });
}

test.beforeEach(() => {
  admin = new MemoryAdmin();
  fetchMode = "success";
  refundMode = "success";
  fetchCalls = 0;
  process.env.PAYSTACK_SECRET_KEY = "sk_test_brinset";
  delete process.env.RESEND_API_KEY;
  setBillingAdminForTests(admin);
  globalThis.fetch = mockFetch as typeof fetch;
});

test.afterEach(() => {
  setBillingAdminForTests(null);
});

test("engine: two successful lapsed-shop checkouts grant one period and refund the other", async () => {
  admin.tables.businesses.push(shop());
  admin.tables.billing_invoices.push(
    invoice({ id: "inv-old", paystack_reference: "ref-old", cycle_key: "checkout:old", superseded_at: new Date().toISOString() }),
    invoice({ id: "inv-new", paystack_reference: "ref-new", cycle_key: "checkout:new" }),
  );
  admin.tables.billing_attempts.push(attempt("ref-old", "inv-old"), attempt("ref-new", "inv-new"));

  const first = await applyReference("ref-old");
  assert.equal(first.ok, true);
  const second = await applyReference("ref-new");
  assert.equal(second.ok, false);

  const business = admin.tables.businesses[0];
  const paid = admin.tables.billing_invoices.filter((row) => row.status === "paid");
  const refund = admin.tables.billing_refunds[0];
  assert.equal(paid.length, 1);
  assert.equal(paid[0].id, "inv-old");
  assert.equal(admin.tables.billing_invoices.find((row) => row.id === "inv-new")?.status, "refunded");
  assert.equal(refund.status, "refunded");
  assert.equal(refund.reference, "ref-new");
  assert.ok(new Date(String(business.current_period_end)).getTime() > Date.now());
  const period = String(business.current_period_end);
  const again = await applyReference("ref-old");
  assert.equal(again.ok, true);
  assert.equal(admin.tables.billing_invoices.filter((row) => row.status === "paid").length, 1);
  assert.equal(String(admin.tables.businesses[0].current_period_end), period);
});

test("engine: concurrent checkout verification still keeps a single period", async () => {
  admin.tables.businesses.push(shop());
  admin.tables.billing_invoices.push(
    invoice({ id: "inv-a", paystack_reference: "ref-a", cycle_key: "checkout:a" }),
    invoice({ id: "inv-b", paystack_reference: "ref-b", cycle_key: "checkout:b" }),
  );
  admin.tables.billing_attempts.push(attempt("ref-a", "inv-a"), attempt("ref-b", "inv-b"));
  await Promise.all([applyReference("ref-a"), applyReference("ref-b")]);
  const paid = admin.tables.billing_invoices.filter((row) => row.status === "paid");
  const refunded = admin.tables.billing_refunds;
  assert.equal(paid.length, 1);
  assert.equal(refunded.length, 1);
  assert.equal(refunded[0].status, "refunded");
  assert.notEqual(paid[0].paystack_reference, refunded[0].reference);
  assert.ok(new Date(String(admin.tables.businesses[0].current_period_end)).getTime() > Date.now());
});

test("engine: an unconfirmed refund stays flagged and is not granted later", async () => {
  refundMode = "uncertain";
  admin.tables.businesses.push(shop({ current_period_end: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString() }));
  admin.tables.billing_invoices.push(invoice({ id: "inv-extra", paystack_reference: "ref-extra", cycle_key: "checkout:extra" }));
  admin.tables.billing_attempts.push(attempt("ref-extra", "inv-extra"));
  const result = await applyReference("ref-extra");
  assert.equal(result.ok, false);
  assert.equal(admin.tables.billing_refunds[0].status, "needs_reconciliation");
  assert.notEqual(admin.tables.billing_invoices[0].status, "paid");
  const replay = await applyReference("ref-extra");
  assert.equal(replay.ok, false);
  assert.match(replay.ok ? "" : replay.message, /reconciliation/i);
  assert.notEqual(admin.tables.billing_invoices[0].status, "paid");
});

test("engine: a renewal can still extend the lapsed period it was opened for", async () => {
  admin.tables.businesses.push(shop({ pending_plan: "pro", plan: "starter" }));
  admin.tables.billing_invoices.push(invoice({
    purpose: "renewal",
    plan: "starter",
    amount_kobo: STARTER_KOBO,
    period_start: past,
    cycle_key: `renewal:${past}`,
    auto_retry: true,
  }));
  admin.tables.billing_attempts.push(attempt("ref-1", "inv-1"));
  const result = await applyReference("ref-1");
  assert.equal(result.ok, true);
  assert.equal(admin.tables.businesses[0].plan, "starter");
  assert.equal(admin.tables.businesses[0].pending_plan, "pro");
  assert.equal(admin.tables.businesses[0].subscription_status, "active");
  assert.equal(admin.tables.billing_refunds.length, 0);
});

test("engine: cancellation verifies an in-flight renewal and does not start another charge", async () => {
  const business = shop({
    cancel_at: past,
    cancelled_at: past,
    pending_plan: "starter",
    subscription_status: "cancelled",
  });
  admin.tables.businesses.push(business);
  admin.tables.billing_invoices.push(invoice({
    purpose: "renewal",
    status: "processing",
    period_start: past,
    auto_retry: true,
    lock_until: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  }));
  admin.tables.billing_attempts.push(attempt("ref-1", "inv-1"));
  const callsBefore = fetchCalls;
  const result = await chargeInvoice("inv-1", false);
  assert.equal(result.ok, true);
  assert.equal(fetchCalls - callsBefore, 1);
  assert.equal(admin.tables.billing_attempts.length, 1);
  assert.equal(admin.tables.businesses[0].subscription_status, "cancelled");
  assert.equal(admin.tables.businesses[0].next_charge_at, null);
  assert.ok(admin.tables.businesses[0].cancel_at);
  assert.equal(admin.tables.businesses[0].pending_plan, "starter");
  assert.notEqual(admin.tables.businesses[0].subscription_status, "active");
});

test("engine: cancellation before a charge does not call Paystack", async () => {
  admin.tables.businesses.push(shop({ cancel_at: past, cancelled_at: past, subscription_status: "cancelled" }));
  admin.tables.billing_invoices.push(invoice({ purpose: "renewal", auto_retry: true, period_start: past }));
  admin.tables.billing_authorizations.push({ business_id: "shop-1", authorization_code: "AUTH_test", email: "owner@example.com", reusable: true });
  const result = await chargeInvoice("inv-1", false);
  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.message, /cancelled/i);
  assert.equal(fetchCalls, 0);
  assert.equal(admin.tables.billing_attempts.length, 0);
});

test("engine: an uncertain renewal stays on the original reference after cancellation", async () => {
  fetchMode = "uncertain";
  admin.tables.businesses.push(shop({ cancel_at: null }));
  admin.tables.billing_invoices.push(invoice({ purpose: "renewal", auto_retry: true, period_start: past, status: "open" }));
  admin.tables.billing_authorizations.push({ business_id: "shop-1", authorization_code: "AUTH_test", email: "owner@example.com", reusable: true });
  const first = await chargeInvoice("inv-1", false);
  assert.equal(first.ok, false);
  assert.equal(admin.tables.billing_attempts.length, 1);
  const reference = admin.tables.billing_attempts[0].reference;
  assert.equal(admin.tables.billing_invoices[0].status, "processing");
  assert.equal(admin.tables.billing_invoices[0].paystack_reference, reference);
  admin.tables.businesses[0].cancel_at = past;
  admin.tables.businesses[0].cancelled_at = past;
  const callsBefore = fetchCalls;
  const second = await chargeInvoice("inv-1", false);
  assert.equal(second.ok, false);
  assert.equal(second.ok ? false : second.retryable, true);
  assert.equal(admin.tables.billing_attempts.length, 1);
  assert.equal(admin.tables.billing_attempts[0].reference, reference);
  assert.equal(admin.tables.billing_attempts[0].status, "started");
  assert.equal(admin.tables.billing_invoices[0].status, "processing");
  assert.ok(fetchCalls > callsBefore);
  assert.equal(admin.tables.billing_refunds.length, 0);
});

test("engine: a failed in-flight renewal after cancellation is recorded and not retried", async () => {
  fetchMode = "failed";
  admin.tables.businesses.push(shop({ cancel_at: past, cancelled_at: past, subscription_status: "cancelled" }));
  admin.tables.billing_invoices.push(invoice({
    purpose: "renewal",
    status: "processing",
    auto_retry: true,
    period_start: past,
  }));
  admin.tables.billing_attempts.push(attempt("ref-1", "inv-1"));
  const result = await chargeInvoice("inv-1", false);
  assert.equal(result.ok, false);
  assert.equal(admin.tables.billing_invoices[0].status, "failed");
  assert.equal(admin.tables.billing_invoices[0].auto_retry, false);
  assert.equal(admin.tables.billing_invoices[0].next_retry_at, null);
  assert.equal(admin.tables.billing_attempts[0].status, "failed");
  assert.equal(admin.tables.businesses[0].subscription_status, "cancelled");
  assert.equal(admin.tables.billing_attempts.length, 1);
});
