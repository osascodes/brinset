import { createAdminSupabase } from "@/lib/supabase/admin";
import { sendBillingEmail } from "@/features/billing/email";
import { chargeAuthorization, initializeCheckout, verifyTransaction, type VerifiedCharge } from "@/features/billing/paystack";
import {
  CARD_CHECK_KOBO,
  addDaysIso,
  assessSubscription,
  cardExpiresSoon,
  claimDecision,
  classifyFailure,
  failureSchedule,
  grantDecision,
  isPaidPlan,
  lagosDayOfMonth,
  nextBillingInstant,
  planAmountKobo,
  planLabel,
  renewalCycleKey,
  webhookEventKey,
  type BillingSnapshot,
  type FailureClass,
  type PaidPlan,
} from "@/features/billing/policy";

type Admin = NonNullable<ReturnType<typeof createAdminSupabase>>;

export type BillingResult = { ok: true; message: string; url?: string; plan?: string } | { ok: false; message: string; retryable?: boolean };

type InvoiceRow = {
  id: string;
  business_id: string;
  plan: string;
  amount_kobo: number;
  status: string;
  purpose: string;
  cycle_key: string;
  period_start: string | null;
  period_end: string | null;
  attempt_count: number;
  initial_failure_at: string | null;
  next_retry_at: string | null;
  recovery_deadline_at: string | null;
  lock_until: string | null;
  auto_retry: boolean;
  paystack_reference: string | null;
  failure_reason: string | null;
  failure_class: string | null;
  paid_at: string | null;
};

type BusinessRow = {
  id: string;
  name: string;
  owner_id: string;
  plan: string;
  pending_plan: string | null;
  subscription_status: string;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  next_charge_at: string | null;
  cancel_at: string | null;
  cancelled_at: string | null;
  recovery_deadline_at: string | null;
  has_reusable_payment_method: boolean;
  billing_anchor_day: number | null;
  billing_email: string | null;
};

const businessColumns = "id, name, owner_id, plan, pending_plan, subscription_status, trial_ends_at, current_period_start, current_period_end, next_charge_at, cancel_at, cancelled_at, recovery_deadline_at, has_reusable_payment_method, billing_anchor_day, billing_email";

function adminOrNull() {
  return createAdminSupabase();
}

function publicFailure(message: string) {
  return message.replace(/AUTH_[a-z0-9]+/gi, "the saved card").slice(0, 240) || "The payment failed.";
}

function snapshotOf(row: BusinessRow): BillingSnapshot {
  return {
    plan: row.plan,
    pendingPlan: row.pending_plan,
    status: row.subscription_status,
    trialEndsAt: row.trial_ends_at,
    periodStart: row.current_period_start,
    periodEnd: row.current_period_end,
    nextChargeAt: row.next_charge_at,
    cancelAt: row.cancel_at,
    cancelledAt: row.cancelled_at,
    recoveryDeadlineAt: row.recovery_deadline_at,
    hasReusablePaymentMethod: row.has_reusable_payment_method,
    anchorDay: row.billing_anchor_day,
  };
}

function phaseOf(row: BusinessRow, nowIso: string) {
  const decision = assessSubscription(snapshotOf(row), nowIso);
  if (decision.status === "past_due") return "recovering" as const;
  if (decision.status === "active" || (decision.status === "cancelled" && decision.canUseShop && row.current_period_end)) return "in_period" as const;
  return "needs_checkout" as const;
}

async function loadBusiness(admin: Admin, businessId: string) {
  const { data, error } = await admin.from("businesses").select(businessColumns).eq("id", businessId).maybeSingle();
  if (error || !data) return null;
  return data as BusinessRow;
}

async function loadInvoice(admin: Admin, invoiceId: string) {
  const { data, error } = await admin.from("billing_invoices").select("*").eq("id", invoiceId).maybeSingle();
  if (error || !data) return null;
  return data as InvoiceRow;
}

const ownerEmails = new Map<string, string>();

async function ownerEmail(admin: Admin, ownerId: string) {
  const cached = ownerEmails.get(ownerId);
  if (cached !== undefined) return cached;
  const { data, error } = await admin.auth.admin.getUserById(ownerId);
  const email = error ? "" : data.user?.email || "";
  ownerEmails.set(ownerId, email);
  return email;
}

async function notify(admin: Admin, input: { business: BusinessRow; kind: string; dedupeKey: string; title: string; body: string }) {
  const { error } = await admin.from("billing_notices").insert({
    business_id: input.business.id,
    kind: input.kind,
    dedupe_key: input.dedupeKey,
    title: input.title,
    body: input.body,
  });
  if (error) return;
  const email = await ownerEmail(admin, input.business.owner_id);
  if (!email) return;
  await sendBillingEmail({ to: email, subject: input.title, title: input.title, body: input.body, shopName: input.business.name });
}

async function saveAuthorization(admin: Admin, businessId: string, charge: VerifiedCharge) {
  const authorization = charge.authorization;
  if (!authorization?.reusable || !authorization.authorizationCode || !authorization.email) return false;
  const now = new Date().toISOString();
  const { error: secretError } = await admin.from("billing_authorizations").upsert({
    business_id: businessId,
    authorization_code: authorization.authorizationCode,
    customer_code: authorization.customerCode,
    email: authorization.email,
    reusable: true,
    signature: authorization.signature,
    updated_at: now,
  });
  if (secretError) return false;
  await admin.from("billing_payment_methods").upsert({
    business_id: businessId,
    brand: authorization.brand,
    last4: authorization.last4,
    exp_month: authorization.expMonth,
    exp_year: authorization.expYear,
    bank: authorization.bank,
    channel: authorization.channel,
    reusable: true,
    email: authorization.email,
    updated_at: now,
  });
  await admin.from("businesses").update({
    has_reusable_payment_method: true,
    billing_email: authorization.email,
    paystack_customer_code: authorization.customerCode,
  }).eq("id", businessId);
  return true;
}

async function extendPaidPeriod(admin: Admin, business: BusinessRow, invoice: InvoiceRow, charge: VerifiedCharge) {
  const paidAt = charge.paidAt || new Date().toISOString();
  const anchor = business.billing_anchor_day || lagosDayOfMonth(paidAt);
  const periodStart = invoice.period_start || paidAt;
  const periodEnd = invoice.period_end || nextBillingInstant(paidAt, anchor);
  const { error } = await admin.from("businesses").update({
    plan: invoice.plan,
    pending_plan: null,
    subscription_status: "active",
    current_period_start: periodStart,
    current_period_end: periodEnd,
    next_charge_at: periodEnd,
    cancel_at: null,
    cancelled_at: null,
    recovery_deadline_at: null,
    billing_anchor_day: anchor,
  }).eq("id", business.id);
  if (error) return { ok: false as const, message: "Payment was received but the plan could not be updated." };
  await admin.from("billing_invoices").update({
    period_start: periodStart,
    period_end: periodEnd,
  }).eq("id", invoice.id);
  return { ok: true as const, periodEnd };
}

async function markPaid(admin: Admin, invoice: InvoiceRow, charge: VerifiedCharge) {
  const paidAt = charge.paidAt || new Date().toISOString();
  const { data, error } = await admin
    .from("billing_invoices")
    .update({
      status: "paid",
      paid_at: paidAt,
      paystack_reference: charge.reference,
      failure_reason: null,
      failure_class: null,
      lock_until: null,
      next_retry_at: null,
      auto_retry: false,
      updated_at: paidAt,
    })
    .eq("id", invoice.id)
    .neq("status", "paid")
    .select("*")
    .maybeSingle();
  if (error) return { claimed: false, retryable: true, invoice: null as InvoiceRow | null };
  return { claimed: Boolean(data), retryable: false, invoice: (data || null) as InvoiceRow | null };
}

async function finishAttempt(admin: Admin, reference: string, status: "success" | "failed" | "paused", gateway: string, failureClass: FailureClass | null, authorizationUrl: string | null) {
  await admin.from("billing_attempts").update({
    status,
    gateway_response: publicFailure(gateway),
    failure_class: failureClass,
    authorization_url: authorizationUrl,
    finished_at: new Date().toISOString(),
  }).eq("reference", reference).eq("status", "started");
}

async function recordFailure(admin: Admin, business: BusinessRow, invoice: InvoiceRow, input: { reference: string; message: string; failureClass: FailureClass; authorizationUrl?: string | null }) {
  const failedAt = new Date().toISOString();
  const schedule = failureSchedule({
    initialFailureAt: invoice.initial_failure_at,
    attemptCount: invoice.attempt_count,
    failedAt,
    failureClass: input.failureClass,
  });
  await finishAttempt(admin, input.reference, input.failureClass === "authentication" ? "paused" : "failed", input.message, input.failureClass, input.authorizationUrl || null);
  await admin.from("billing_invoices").update({
    status: "failed",
    attempt_count: schedule.attemptCount,
    initial_failure_at: schedule.initialFailureAt,
    next_retry_at: schedule.nextRetryAt,
    recovery_deadline_at: schedule.recoveryDeadlineAt,
    auto_retry: schedule.autoRetry,
    lock_until: null,
    failure_reason: publicFailure(input.message),
    failure_class: input.failureClass,
    paystack_reference: input.reference,
    updated_at: failedAt,
  }).eq("id", invoice.id).neq("status", "paid");

  const periodEnded = !business.current_period_end || new Date(business.current_period_end).getTime() <= Date.now();
  if (periodEnded && business.subscription_status !== "suspended") {
    await admin.from("businesses").update({
      subscription_status: "past_due",
      recovery_deadline_at: schedule.recoveryDeadlineAt,
    }).eq("id", business.id);
  }

  const title = input.failureClass === "recoverable" ? "Subscription payment failed" : "Subscription payment needs a new card";
  const body = schedule.autoRetry && schedule.nextRetryAt
    ? `${publicFailure(input.message)} Brinset will retry on ${new Date(schedule.nextRetryAt).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short" })}. You can update the card or retry from Billing.`
    : `${publicFailure(input.message)} Automatic retry is paused. Update the card from Billing. Shop records are unchanged.`;
  await notify(admin, {
    business,
    kind: "payment_failed",
    dedupeKey: `failed:${invoice.id}:${schedule.attemptCount}`,
    title,
    body,
  });
  return schedule;
}

export async function applyReference(reference: string): Promise<BillingResult> {
  const admin = adminOrNull();
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!admin) return { ok: false, message: "Billing is not available yet.", retryable: true };
  if (!secret) return { ok: false, message: "Paystack is not set up yet.", retryable: true };
  if (!reference) return { ok: false, message: "Payment reference is missing." };

  const attempt = await admin.from("billing_attempts").select("invoice_id, status").eq("reference", reference).maybeSingle();
  const invoiceId = attempt.data?.invoice_id as string | undefined;
  let invoice: InvoiceRow | null = null;
  if (invoiceId) invoice = await loadInvoice(admin, invoiceId);
  if (!invoice) {
    const byReference = await admin.from("billing_invoices").select("*").eq("paystack_reference", reference).maybeSingle();
    invoice = (byReference.data || null) as InvoiceRow | null;
  }
  if (!invoice) return { ok: false, message: "This payment does not belong to a Brinset invoice." };
  const business = await loadBusiness(admin, invoice.business_id);
  if (!business) return { ok: false, message: "Shop not found.", retryable: true };
  if (invoice.status === "paid") {
    if (invoice.purpose !== "update_method") {
      const needsExtend = business.plan !== invoice.plan || !business.current_period_end || (invoice.period_end !== null && business.current_period_end !== invoice.period_end);
      if (needsExtend) {
        const extended = await extendPaidPeriod(admin, business, invoice, {
          status: "success",
          amount: invoice.amount_kobo,
          currency: "NGN",
          reference,
          paidAt: invoice.paid_at,
          gatewayResponse: "",
          businessId: business.id,
          plan: invoice.plan,
          purpose: invoice.purpose,
          invoiceId: invoice.id,
          authorization: null,
          paused: false,
          authorizationUrl: null,
        });
        if (!extended.ok) return { ok: false, message: extended.message, retryable: true };
      }
    }
    return { ok: true, message: "Payment already confirmed.", plan: invoice.plan };
  }

  const verified = await verifyTransaction(secret, reference, business.billing_email);
  if (!verified.ok) return { ok: false, message: verified.message || "Could not verify the payment.", retryable: true };
  const charge = verified.charge;
  const decision = grantDecision(
    { status: invoice.status, amountKobo: invoice.amount_kobo, plan: invoice.plan, businessId: invoice.business_id, purpose: invoice.purpose },
    {
      status: charge.status,
      amount: charge.amount,
      currency: charge.currency,
      businessId: charge.businessId,
      plan: charge.plan,
      purpose: charge.purpose,
      reusable: charge.authorization?.reusable ?? null,
    },
  );

  if (!decision.grant) {
    if (charge.status === "pending" || charge.status === "abandoned" || charge.status === "ongoing" || charge.status === "processing" || charge.status === "queued") {
      return { ok: false, message: "Payment is still pending.", retryable: true };
    }
    if (charge.status === "success") {
      await admin.from("billing_invoices").update({
        status: "failed",
        auto_retry: false,
        lock_until: null,
        failure_reason: decision.reason,
        failure_class: "revoked",
        updated_at: new Date().toISOString(),
      }).eq("id", invoice.id).neq("status", "paid");
      await notify(admin, { business, kind: "payment_review", dedupeKey: `review:${invoice.id}`, title: "Payment needs review", body: `${decision.reason} Access was not changed.` });
      return { ok: false, message: decision.reason };
    }
    const failureClass = charge.paused ? "authentication" : classifyFailure(charge.gatewayResponse || "Payment failed");
    const existingAttempt = await admin.from("billing_attempts").select("status").eq("reference", reference).maybeSingle();
    if (existingAttempt.data?.status && existingAttempt.data.status !== "started") {
      return { ok: false, message: publicFailure(charge.gatewayResponse || "Payment failed.") };
    }
    await recordFailure(admin, business, invoice, {
      reference,
      message: charge.gatewayResponse || "Payment failed.",
      failureClass,
      authorizationUrl: charge.authorizationUrl,
    });
    return { ok: false, message: publicFailure(charge.gatewayResponse || "Payment failed.") };
  }

  const paid = await markPaid(admin, invoice, charge);
  if (paid.retryable) return { ok: false, message: "Could not record the payment.", retryable: true };
  if (decision.saveAuthorization) await saveAuthorization(admin, business.id, charge);
  if (!paid.claimed) return { ok: true, message: "Payment already confirmed.", plan: invoice.plan };

  if (decision.extendPeriod) {
    const extended = await extendPaidPeriod(admin, business, invoice, charge);
    if (!extended.ok) return { ok: false, message: extended.message, retryable: true };
    await notify(admin, {
      business,
      kind: "activated",
      dedupeKey: `paid:${invoice.id}`,
      title: invoice.purpose === "renewal" ? "Subscription renewed" : "Subscription active",
      body: `${planLabel(invoice.plan)} is active. The next billing date is ${new Date(extended.periodEnd).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" })}.`,
    });
    return { ok: true, message: "Payment confirmed.", plan: invoice.plan };
  }

  await notify(admin, {
    business,
    kind: "card_updated",
    dedupeKey: `card:${invoice.id}`,
    title: "Payment method updated",
    body: decision.saveAuthorization
      ? "The new card will be used for the next renewal. This check did not start another billing cycle."
      : "The bank did not allow this card to be reused. The previous card, if you had one, is unchanged.",
  });
  return { ok: true, message: decision.reason, plan: business.plan };
}

export async function rememberWebhook(event: string, reference: string, eventId?: number | string | null) {
  const admin = adminOrNull();
  if (!admin) return { duplicate: false, missing: true };
  const eventKey = webhookEventKey(event, { id: eventId, reference });
  const { error } = await admin.from("billing_events").insert({
    event_key: eventKey,
    event_type: event,
    reference,
  });
  if (error?.code === "23505") return { duplicate: true, missing: false };
  return { duplicate: false, missing: Boolean(error) };
}

export async function webhookAlreadyHandled(event: string, reference: string, eventId?: number | string | null) {
  const admin = adminOrNull();
  if (!admin) return false;
  const eventKey = webhookEventKey(event, { id: eventId, reference });
  const { data } = await admin.from("billing_events").select("id").eq("event_key", eventKey).maybeSingle();
  return Boolean(data);
}

export async function startCheckout(input: { businessId: string; email: string; plan: PaidPlan; purpose: "subscribe" | "update_method"; origin: string }): Promise<BillingResult> {
  const admin = adminOrNull();
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!admin) return { ok: false, message: "Billing is not available yet. Add the service role key." };
  if (!secret) return { ok: false, message: "Paystack is not set up yet." };
  const business = await loadBusiness(admin, input.businessId);
  if (!business) return { ok: false, message: "Shop not found." };
  const now = new Date().toISOString();
  const phase = phaseOf(business, now);
  if (input.purpose === "subscribe" && phase !== "needs_checkout") {
    return { ok: false, message: "This shop already has a billing cycle. Change the plan for the next bill instead of paying both." };
  }
  const amount = input.purpose === "update_method" ? CARD_CHECK_KOBO : planAmountKobo(input.plan);
  if (!amount) return { ok: false, message: "Pick a plan." };

  await admin.from("billing_invoices").update({ status: "void", updated_at: now })
    .eq("business_id", business.id)
    .in("purpose", ["subscribe", "update_method"])
    .in("status", ["open", "failed"]);

  const cycleKey = `checkout:${crypto.randomUUID()}`;
  const { data: created, error } = await admin.from("billing_invoices").insert({
    business_id: business.id,
    plan: input.plan,
    amount_kobo: amount,
    currency: "NGN",
    status: "open",
    purpose: input.purpose,
    cycle_key: cycleKey,
    auto_retry: false,
  }).select("*").single();
  if (error || !created) return { ok: false, message: "Could not open the invoice." };
  const invoice = created as InvoiceRow;

  const initialized = await initializeCheckout({
    secret,
    email: input.email,
    amountKobo: amount,
    callbackUrl: `${input.origin}/billing/callback`,
    plan: input.purpose === "update_method" ? null : input.plan,
    businessId: business.id,
    invoiceId: invoice.id,
    purpose: input.purpose,
  });
  if (!initialized.ok) {
    await admin.from("billing_invoices").update({ status: "void", failure_reason: initialized.message, updated_at: new Date().toISOString() }).eq("id", invoice.id);
    return { ok: false, message: initialized.message };
  }
  await admin.from("billing_invoices").update({ paystack_reference: initialized.reference, updated_at: new Date().toISOString() }).eq("id", invoice.id);
  await admin.from("billing_attempts").insert({
    invoice_id: invoice.id,
    business_id: business.id,
    attempt_number: 1,
    reference: initialized.reference,
    status: "started",
  });
  return { ok: true, message: "Opening Paystack.", url: initialized.url };
}

async function loadReusableAuthorization(admin: Admin, businessId: string) {
  const { data } = await admin.from("billing_authorizations").select("authorization_code, email, reusable").eq("business_id", businessId).maybeSingle();
  if (!data?.reusable || !data.authorization_code || !data.email) return null;
  return { authorizationCode: data.authorization_code as string, email: data.email as string };
}

async function ensureRenewalInvoice(admin: Admin, business: BusinessRow) {
  const periodAnchor = business.current_period_end || business.next_charge_at;
  if (!periodAnchor) return null;
  const cycleKey = renewalCycleKey(periodAnchor);
  const existing = await admin.from("billing_invoices").select("*").eq("business_id", business.id).eq("cycle_key", cycleKey).neq("status", "void").maybeSingle();
  if (existing.data) return existing.data as InvoiceRow;
  const plan = isPaidPlan(business.pending_plan) ? business.pending_plan : business.plan;
  if (!isPaidPlan(plan)) return null;
  const amount = planAmountKobo(plan);
  if (!amount) return null;
  const anchor = business.billing_anchor_day || lagosDayOfMonth(periodAnchor);
  const { data, error } = await admin.from("billing_invoices").insert({
    business_id: business.id,
    plan,
    amount_kobo: amount,
    currency: "NGN",
    status: "open",
    purpose: "renewal",
    cycle_key: cycleKey,
    period_start: periodAnchor,
    period_end: nextBillingInstant(periodAnchor, anchor),
    auto_retry: true,
  }).select("*").maybeSingle();
  if (error?.code === "23505") {
    const again = await admin.from("billing_invoices").select("*").eq("business_id", business.id).eq("cycle_key", cycleKey).neq("status", "void").maybeSingle();
    return (again.data || null) as InvoiceRow | null;
  }
  return (data || null) as InvoiceRow | null;
}

async function alignInvoicePlan(admin: Admin, business: BusinessRow, invoice: InvoiceRow) {
  const plan = isPaidPlan(business.pending_plan) ? business.pending_plan : business.plan;
  if (!isPaidPlan(plan) || invoice.status === "paid" || invoice.status === "processing") return invoice;
  const amount = planAmountKobo(plan);
  if (!amount || (invoice.plan === plan && invoice.amount_kobo === amount)) return invoice;
  const { data } = await admin.from("billing_invoices").update({
    plan,
    amount_kobo: amount,
    updated_at: new Date().toISOString(),
  }).eq("id", invoice.id).in("status", ["open", "failed"]).select("*").maybeSingle();
  return (data || invoice) as InvoiceRow;
}

export async function chargeInvoice(invoiceId: string, manual: boolean): Promise<BillingResult> {
  const admin = adminOrNull();
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!admin || !secret) return { ok: false, message: "Billing is not available yet.", retryable: true };
  const loaded = await loadInvoice(admin, invoiceId);
  if (!loaded) return { ok: false, message: "Invoice not found." };
  const business = await loadBusiness(admin, loaded.business_id);
  if (!business) return { ok: false, message: "Shop not found." };
  if (business.cancel_at && loaded.purpose === "renewal") return { ok: false, message: "Renewal is cancelled." };
  const invoice = await alignInvoicePlan(admin, business, loaded);
  const now = new Date().toISOString();
  const decision = claimDecision({
    status: invoice.status,
    purpose: invoice.purpose,
    attemptCount: invoice.attempt_count,
    nextRetryAt: invoice.next_retry_at,
    recoveryDeadlineAt: invoice.recovery_deadline_at,
    lockUntil: invoice.lock_until,
    autoRetry: invoice.auto_retry,
  }, now, manual);
  if (!decision.claim) {
    if (decision.reason === "locked") return { ok: false, message: "A payment is already in progress." };
    if (decision.reason === "deadline") return { ok: false, message: "The recovery window has ended." };
    if (decision.reason === "waiting") return { ok: false, message: "The next retry is not due yet." };
    if (decision.reason === "closed") return { ok: true, message: "This invoice is already settled.", plan: invoice.plan };
    return { ok: false, message: "This invoice cannot be charged automatically." };
  }

  const authorization = await loadReusableAuthorization(admin, business.id);
  if (!authorization) {
    const failedAt = now;
    const deadline = invoice.recovery_deadline_at || addDaysIso(business.current_period_end || failedAt, 7);
    await admin.from("billing_invoices").update({
      status: "failed",
      auto_retry: false,
      failure_reason: "No reusable card is saved.",
      failure_class: "revoked",
      recovery_deadline_at: deadline,
      lock_until: null,
      updated_at: failedAt,
    }).eq("id", invoice.id).neq("status", "paid");
    await admin.from("businesses").update({
      subscription_status: "past_due",
      recovery_deadline_at: deadline,
      has_reusable_payment_method: false,
    }).eq("id", business.id);
    await notify(admin, {
      business,
      kind: "payment_method_missing",
      dedupeKey: `missing-card:${invoice.id}`,
      title: "Add a card to renew",
      body: "Brinset could not renew this shop because no reusable card is saved. Nothing was charged. Update the payment method from Billing.",
    });
    return { ok: false, message: "No reusable card is saved." };
  }

  const openAttempt = await admin.from("billing_attempts").select("reference, status").eq("invoice_id", invoice.id).eq("status", "started").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (openAttempt.data?.reference) {
    return applyReference(openAttempt.data.reference as string);
  }

  const claimed = await admin.rpc("claim_billing_invoice", {
    p_invoice_id: invoice.id,
    p_lock_until: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });
  const claimedRow = Array.isArray(claimed.data) ? claimed.data[0] : claimed.data;
  if (claimed.error || !claimedRow) return { ok: false, message: "A payment is already in progress." };

  const attemptNumber = invoice.attempt_count + 1;
  const reference = `brn${invoice.id.replace(/-/g, "")}a${attemptNumber}`;
  const { error: attemptError } = await admin.from("billing_attempts").insert({
    invoice_id: invoice.id,
    business_id: business.id,
    attempt_number: attemptNumber,
    reference,
    status: "started",
  });
  if (attemptError) {
    await admin.from("billing_invoices").update({ status: "failed", lock_until: null, updated_at: new Date().toISOString() }).eq("id", invoice.id).eq("status", "processing");
    return { ok: false, message: "Could not start the charge.", retryable: true };
  }

  const charged = await chargeAuthorization({
    secret,
    authorizationCode: authorization.authorizationCode,
    email: authorization.email,
    amountKobo: invoice.amount_kobo,
    reference,
    plan: invoice.plan as PaidPlan,
    businessId: business.id,
    invoiceId: invoice.id,
    purpose: invoice.purpose,
  });
  if (!charged.ok && !charged.charge) {
    await recordFailure(admin, business, { ...invoice, status: "processing" }, {
      reference,
      message: charged.message,
      failureClass: classifyFailure(charged.message),
    });
    return { ok: false, message: publicFailure(charged.message) };
  }
  return applyReference(reference);
}

export async function runBillingCycle(now = new Date()) {
  const admin = adminOrNull();
  if (!admin) return { ok: false as const, message: "Billing is not available yet.", charged: 0, failed: 0, skipped: 0 };
  const nowIso = now.toISOString();
  let charged = 0;
  let failed = 0;
  let skipped = 0;

  const exhausted = await admin.from("billing_invoices").select("id, business_id").eq("purpose", "renewal").in("status", ["open", "failed"]).lte("recovery_deadline_at", nowIso).limit(40);
  for (const row of exhausted.data || []) {
    const business = await loadBusiness(admin, row.business_id as string);
    if (!business) continue;
    const periodEnd = business.current_period_end ? new Date(business.current_period_end).getTime() : 0;
    if (periodEnd > now.getTime()) {
      skipped += 1;
      continue;
    }
    await admin.from("billing_invoices").update({ status: "uncollectible", auto_retry: false, lock_until: null, updated_at: nowIso }).eq("id", row.id).neq("status", "paid");
    await admin.from("businesses").update({ subscription_status: "suspended" }).eq("id", business.id).in("subscription_status", ["past_due", "active"]);
    await notify(admin, {
      business,
      kind: "recovery_exhausted",
      dedupeKey: `exhausted:${row.id}`,
      title: "Subscription paused",
      body: "The payment could not be recovered. Paid features are paused. Your products, customers, sales, and records are still in the shop. Pay from Billing to restore access.",
    });
    failed += 1;
  }

  const due = await admin.from("businesses").select("id").lte("next_charge_at", nowIso).is("cancel_at", null).in("subscription_status", ["active", "past_due"]).in("plan", ["starter", "pro"]).limit(25);
  for (const row of due.data || []) {
    const business = await loadBusiness(admin, row.id as string);
    if (!business || business.cancel_at) {
      skipped += 1;
      continue;
    }
    const invoice = await ensureRenewalInvoice(admin, business);
    if (!invoice) {
      skipped += 1;
      continue;
    }
    const result = await chargeInvoice(invoice.id, false);
    if (result.ok) charged += 1;
    else if (/already in progress|not due yet|already settled|cannot be charged automatically|No reusable card/i.test(result.message)) skipped += 1;
    else failed += 1;
  }

  const retries = await admin.from("billing_invoices").select("id").eq("purpose", "renewal").in("status", ["open", "failed"]).lte("next_retry_at", nowIso).limit(25);
  for (const row of retries.data || []) {
    const result = await chargeInvoice(row.id as string, false);
    if (result.ok) charged += 1;
    else if (/already in progress|not due yet|already settled|cannot be charged automatically|No reusable card/i.test(result.message)) skipped += 1;
    else failed += 1;
  }

  const trials = await admin.from("businesses").select(businessColumns).eq("plan", "trial").in("subscription_status", ["trial_active", "trial_expired"]).limit(80);
  for (const row of (trials.data || []) as BusinessRow[]) {
    if (!row.trial_ends_at) continue;
    const end = new Date(row.trial_ends_at).getTime();
    if (end <= now.getTime() && row.subscription_status === "trial_active") {
      await admin.from("businesses").update({ subscription_status: "trial_expired" }).eq("id", row.id).eq("plan", "trial");
      await notify(admin, { business: row, kind: "trial_expired", dedupeKey: `trial-expired:${row.trial_ends_at}`, title: "Free trial ended", body: "Choose Starter or Pro from Billing to keep using paid features. Nothing in the shop was deleted." });
    } else if (end > now.getTime() && end - now.getTime() <= 3 * 86400000) {
      await notify(admin, { business: row, kind: "trial_ending", dedupeKey: `trial-ending:${row.trial_ends_at}`, title: "Free trial ends soon", body: "Your Pro trial is almost over. Choose Starter or Pro before it ends. A card is only charged after you authorise payment." });
    }
  }

  const soon = new Date(now.getTime() + 3 * 86400000).toISOString();
  const upcoming = await admin.from("businesses").select(businessColumns).gt("next_charge_at", nowIso).lte("next_charge_at", soon).is("cancel_at", null).eq("has_reusable_payment_method", true).limit(40);
  for (const row of (upcoming.data || []) as BusinessRow[]) {
    if (!row.next_charge_at) continue;
    const plan = isPaidPlan(row.pending_plan) ? row.pending_plan : row.plan;
    await notify(admin, {
      business: row,
      kind: "renewal_upcoming",
      dedupeKey: `renewal:${row.next_charge_at}:${plan}`,
      title: "Subscription renews soon",
      body: `${planLabel(plan)} renews on ${new Date(row.next_charge_at).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short" })}. Only that plan is charged.`,
    });
  }

  const methods = await admin.from("billing_payment_methods").select("business_id, exp_month, exp_year").eq("reusable", true).limit(80);
  for (const method of methods.data || []) {
    if (!cardExpiresSoon(method.exp_month as string | null, method.exp_year as string | null, nowIso)) continue;
    const business = await loadBusiness(admin, method.business_id as string);
    if (!business) continue;
    await notify(admin, {
      business,
      kind: "card_expiring",
      dedupeKey: `card-expiring:${method.exp_year}-${method.exp_month}`,
      title: "Card expiring",
      body: "The card saved for renewal expires soon. Update it from Billing before the next charge.",
    });
  }

  return { ok: true as const, message: "Billing cycle finished.", charged, failed, skipped };
}

export async function setPendingPlan(businessId: string, plan: PaidPlan | null) {
  const admin = adminOrNull();
  if (!admin) return { ok: false as const, message: "Billing is not available yet." };
  const business = await loadBusiness(admin, businessId);
  if (!business) return { ok: false as const, message: "Shop not found." };
  const { error } = await admin.from("businesses").update({ pending_plan: plan }).eq("id", businessId);
  if (error) return { ok: false as const, message: "Could not update the next plan." };
  const nextPlan = plan || (isPaidPlan(business.plan) ? business.plan : null);
  if (nextPlan) {
    const amount = planAmountKobo(nextPlan);
    if (amount) {
      await admin.from("billing_invoices").update({ plan: nextPlan, amount_kobo: amount, updated_at: new Date().toISOString() })
        .eq("business_id", businessId)
        .eq("purpose", "renewal")
        .in("status", ["open", "failed"]);
    }
  }
  return { ok: true as const, message: plan ? `${planLabel(plan)} will replace the current plan on the next bill.` : "The next bill stays on the current plan." };
}

export async function cancelRenewal(businessId: string) {
  const admin = adminOrNull();
  if (!admin) return { ok: false as const, message: "Billing is not available yet." };
  const business = await loadBusiness(admin, businessId);
  if (!business) return { ok: false as const, message: "Shop not found." };
  const now = new Date().toISOString();
  const cancelAt = business.current_period_end || now;
  const { error } = await admin.from("businesses").update({
    cancel_at: cancelAt,
    cancelled_at: now,
    subscription_status: business.current_period_end ? "cancelled" : business.subscription_status,
    pending_plan: null,
  }).eq("id", businessId);
  if (error) return { ok: false as const, message: "Could not cancel renewal." };
  await admin.from("billing_invoices").update({ status: "void", auto_retry: false, updated_at: now })
    .eq("business_id", businessId)
    .eq("purpose", "renewal")
    .in("status", ["open", "failed"]);
  await notify(admin, {
    business,
    kind: "cancelled",
    dedupeKey: `cancelled:${now}`,
    title: "Renewal cancelled",
    body: business.current_period_end
      ? `Access continues until ${new Date(cancelAt).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" })}. Brinset will not charge this shop again unless you resume. Nothing is deleted.`
      : "Automatic renewal is off. Nothing is deleted.",
  });
  return { ok: true as const, message: "Renewal cancelled." };
}

export async function resumeRenewal(businessId: string) {
  const admin = adminOrNull();
  if (!admin) return { ok: false as const, message: "Billing is not available yet." };
  const business = await loadBusiness(admin, businessId);
  if (!business) return { ok: false as const, message: "Shop not found." };
  if (!business.current_period_end || new Date(business.current_period_end).getTime() <= Date.now()) {
    return { ok: false as const, message: "The paid period has ended. Choose a plan to pay again." };
  }
  const { error } = await admin.from("businesses").update({
    cancel_at: null,
    cancelled_at: null,
    subscription_status: "active",
    next_charge_at: business.current_period_end,
  }).eq("id", businessId);
  if (error) return { ok: false as const, message: "Could not resume renewal." };
  return { ok: true as const, message: "Renewal is on again. The next charge uses the current plan." };
}

export async function retryOpenInvoice(businessId: string) {
  const admin = adminOrNull();
  if (!admin) return { ok: false as const, message: "Billing is not available yet." };
  const { data } = await admin.from("billing_invoices").select("id").eq("business_id", businessId).eq("purpose", "renewal").in("status", ["open", "failed", "processing"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!data?.id) return { ok: false as const, message: "There is no payment to retry." };
  return chargeInvoice(data.id as string, true);
}
