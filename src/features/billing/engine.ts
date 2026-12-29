import { createAdminSupabase } from "@/lib/supabase/admin";
import { sendBillingEmail } from "@/features/billing/email";
import { chargeAuthorization, initializeCheckout, refundCharge, verifyTransaction, type VerifiedCharge } from "@/features/billing/paystack";
import {
  CARD_CHECK_KOBO,
  addDaysIso,
  assessSubscription,
  cardExpiresSoon,
  claimDecision,
  classifyFailure,
  configuredAppOrigin,
  failureSchedule,
  grantDecision,
  isPaidPlan,
  lagosDayOfMonth,
  nextBillingInstant,
  nextChargeStep,
  periodUpdateAfterPayment,
  planAmountKobo,
  planLabel,
  reconcileCheckoutPayment,
  renewalCycleKey,
  subscriptionPeriodClaim,
  terminalInvoiceStatus,
  webhookEventKey,
  type BillingSnapshot,
  type ChargeTransport,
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
  superseded_at: string | null;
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
  legacy_paid_verified?: boolean | null;
};

const businessColumns = "id, name, owner_id, plan, pending_plan, subscription_status, trial_ends_at, current_period_start, current_period_end, next_charge_at, cancel_at, cancelled_at, recovery_deadline_at, has_reusable_payment_method, billing_anchor_day, billing_email, legacy_paid_verified";

let testAdmin: Admin | null = null;

export function setBillingAdminForTests(admin: unknown) {
  testAdmin = (admin as Admin | null) || null;
}

function adminOrNull() {
  if (testAdmin) return testAdmin;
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
    legacyPaidVerified: Boolean((row as BusinessRow & { legacy_paid_verified?: boolean }).legacy_paid_verified),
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
  const patch = periodUpdateAfterPayment({
    purpose: invoice.purpose,
    invoicePlan: invoice.plan,
    pendingPlan: business.pending_plan,
    cancelAt: business.cancel_at,
    periodEnd,
  });
  const claim = subscriptionPeriodClaim({
    purpose: invoice.purpose,
    observedPeriodEnd: business.current_period_end,
    invoicePeriodStart: invoice.period_start,
    nowIso: new Date().toISOString(),
  });
  if (claim === "refund") {
    return { ok: false as const, conflict: true, message: "Another payment already extended this billing period." };
  }
  if (claim !== "claim") {
    return { ok: true as const, conflict: false, periodEnd: business.current_period_end || periodEnd };
  }
  let update = admin.from("businesses").update({
    plan: patch.plan,
    pending_plan: patch.pendingPlan,
    subscription_status: patch.status,
    current_period_start: periodStart,
    current_period_end: periodEnd,
    next_charge_at: patch.nextChargeAt,
    cancel_at: patch.cancelAt,
    cancelled_at: patch.clearCancellation ? null : (business.cancelled_at || paidAt),
    recovery_deadline_at: null,
    billing_anchor_day: anchor,
  }).eq("id", business.id);
  if (business.current_period_end) update = update.eq("current_period_end", business.current_period_end);
  else update = update.is("current_period_end", null);
  const { data, error } = await update.select("id").maybeSingle();
  if (error) return { ok: false as const, conflict: false, message: "Payment was received but the plan could not be updated." };
  if (!data) return { ok: false as const, conflict: true, message: "Another payment already extended this billing period." };
  await admin.from("billing_invoices").update({
    period_start: periodStart,
    period_end: periodEnd,
  }).eq("id", invoice.id);
  return { ok: true as const, conflict: false, periodEnd };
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
  if (business.cancel_at && invoice.purpose === "renewal") {
    await finishAttempt(admin, input.reference, input.failureClass === "authentication" ? "paused" : "failed", input.message, input.failureClass, input.authorizationUrl || null);
    await admin.from("billing_invoices").update({
      status: "failed",
      auto_retry: false,
      next_retry_at: null,
      lock_until: null,
      failure_reason: publicFailure(input.message),
      failure_class: input.failureClass,
      paystack_reference: input.reference,
      updated_at: failedAt,
    }).eq("id", invoice.id).neq("status", "paid");
    await notify(admin, {
      business,
      kind: "payment_failed",
      dedupeKey: `failed:${invoice.id}:cancelled`,
      title: "Renewal charge was not collected",
      body: `${publicFailure(input.message)} The subscription stays cancelled, and Brinset will not start another charge.`,
    });
    return failureSchedule({
      initialFailureAt: failedAt,
      attemptCount: invoice.attempt_count,
      failedAt,
      failureClass: "revoked",
    });
  }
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

async function repairMissingPeriod(admin: Admin, business: BusinessRow, invoice: InvoiceRow) {
  if (business.current_period_end || invoice.purpose === "update_method") return;
  const paidAt = invoice.paid_at || new Date().toISOString();
  const anchor = business.billing_anchor_day || lagosDayOfMonth(paidAt);
  const periodStart = invoice.period_start || paidAt;
  const periodEnd = invoice.period_end || nextBillingInstant(paidAt, anchor);
  await admin.from("businesses").update({
    plan: invoice.plan,
    current_period_start: periodStart,
    current_period_end: periodEnd,
    next_charge_at: business.cancel_at ? null : periodEnd,
    billing_anchor_day: anchor,
  }).eq("id", business.id).is("current_period_end", null);
  await admin.from("billing_invoices").update({
    period_start: periodStart,
    period_end: periodEnd,
  }).eq("id", invoice.id);
}

async function settleUnusablePayment(admin: Admin, secret: string, business: BusinessRow, invoice: InvoiceRow, reference: string, reason: string) {
  const now = new Date().toISOString();
  const refunded = await refundCharge(secret, reference);
  const status = refunded.ok ? "refunded" : "needs_reconciliation";
  await admin.from("billing_refunds").upsert({
    reference,
    invoice_id: invoice.id,
    business_id: business.id,
    amount_kobo: invoice.amount_kobo,
    status,
    reason,
    updated_at: now,
  }, { onConflict: "reference" });
  await admin.from("billing_invoices").update({
    status: refunded.ok ? "refunded" : "failed",
    auto_retry: false,
    lock_until: null,
    failure_reason: refunded.ok ? reason : `${reason} ${refunded.message}`,
    failure_class: "revoked",
    paystack_reference: reference,
    updated_at: now,
  }).eq("id", invoice.id).neq("status", "refunded");
  await notify(admin, {
    business,
    kind: refunded.ok ? "payment_refunded" : "payment_review",
    dedupeKey: `refund:${invoice.id}:${reference}`,
    title: refunded.ok ? "Payment refunded" : "Payment needs reconciliation",
    body: refunded.ok
      ? `${reason} Paystack was asked to refund it. Shop records were not changed.`
      : `${reason} The refund could not be confirmed (${refunded.message}). The payment is recorded for reconciliation and access was not changed.`,
  });
  return refunded.ok;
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
  const existingRefund = await admin.from("billing_refunds").select("status").eq("reference", reference).maybeSingle();
  if (existingRefund.data?.status === "refunded") return { ok: false, message: "Payment was refunded." };
  if (existingRefund.data?.status === "needs_reconciliation") return { ok: false, message: "Payment is waiting for reconciliation." };
  if (terminalInvoiceStatus(invoice.status)) {
    if (invoice.status === "paid") await repairMissingPeriod(admin, business, invoice);
    return { ok: true, message: invoice.status === "refunded" ? "Payment was refunded." : "Payment already confirmed.", plan: invoice.plan };
  }

  const verified = await verifyTransaction(secret, reference, business.billing_email);
  if (!verified.ok) {
    const transport: ChargeTransport = verified.uncertain ? "uncertain" : verified.notFound ? "not_found" : "verified_pending";
    const step = nextChargeStep({ openAttempt: attempt.data?.status === "started", transport });
    if (step === "record_failure" && verified.notFound && attempt.data?.status === "started") {
      await recordFailure(admin, business, invoice, {
        reference,
        message: "The charge was not created.",
        failureClass: "recoverable",
      });
      return { ok: false, message: "The charge was not created." };
    }
    return { ok: false, message: verified.message || "Could not verify the payment.", retryable: true };
  }
  const charge = verified.charge;
  const superseded = invoice.status === "void" || Boolean(invoice.superseded_at);
  const decision = grantDecision(
    { status: invoice.status === "void" ? "open" : invoice.status, amountKobo: invoice.amount_kobo, plan: invoice.plan, businessId: invoice.business_id, purpose: invoice.purpose },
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
    const transport: ChargeTransport = ["pending", "abandoned", "ongoing", "processing", "queued"].includes(charge.status) ? "verified_pending" : "verified_failed";
    const step = nextChargeStep({ openAttempt: attempt.data?.status === "started", transport: charge.status === "success" ? "verified_success" : transport });
    if (step === "hold" || step === "verify_same_reference") {
      return { ok: false, message: "Payment is still pending.", retryable: true };
    }
    if (charge.status === "success") {
      await settleUnusablePayment(admin, secret, business, invoice, reference, decision.reason);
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

  if (superseded) {
    const newerSubscription = await admin.from("billing_invoices").select("id").eq("business_id", business.id).eq("status", "paid").in("purpose", ["subscribe", "renewal"]).neq("id", invoice.id).limit(1);
    const newerCard = await admin.from("billing_invoices").select("id").eq("business_id", business.id).eq("status", "paid").eq("purpose", "update_method").neq("id", invoice.id).limit(1);
    const action = reconcileCheckoutPayment({
      purpose: invoice.purpose,
      superseded: true,
      activePeriodEnd: business.current_period_end,
      nowIso: new Date().toISOString(),
      newerSubscriptionPaid: Boolean(newerSubscription.data?.length),
      newerCardCheckPaid: Boolean(newerCard.data?.length),
    });
    if (action === "refund") {
      await settleUnusablePayment(admin, secret, business, invoice, reference, "A newer checkout or an active billing period already covers this shop.");
      return { ok: false, message: "This checkout was replaced. The payment was sent for a refund." };
    }
  }

  const paid = await markPaid(admin, invoice, charge);
  if (paid.retryable) return { ok: false, message: "Could not record the payment.", retryable: true };
  if (decision.saveAuthorization) await saveAuthorization(admin, business.id, charge);
  if (!paid.claimed) return { ok: true, message: "Payment already confirmed.", plan: invoice.plan };

  if (decision.extendPeriod) {
    const extended = await extendPaidPeriod(admin, business, invoice, charge);
    if (!extended.ok && extended.conflict) {
      await settleUnusablePayment(admin, secret, business, invoice, reference, "Another payment already started this billing period.");
      return { ok: false, message: "A subscription is already active. This extra payment was sent for a refund." };
    }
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
  const origin = configuredAppOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (!origin) return { ok: false, message: "The app URL is not configured." };

  await admin.from("billing_invoices").update({ status: "void", updated_at: now })
    .eq("business_id", business.id)
    .in("purpose", ["subscribe", "update_method"])
    .in("status", ["open", "failed"])
    .is("paystack_reference", null);

  await admin.from("billing_invoices").update({ superseded_at: now, updated_at: now })
    .eq("business_id", business.id)
    .in("purpose", ["subscribe", "update_method"])
    .in("status", ["open", "failed", "processing"])
    .not("paystack_reference", "is", null)
    .is("superseded_at", null);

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
    callbackUrl: `${origin}/billing/callback`,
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
  const invoice = await alignInvoicePlan(admin, business, loaded);
  const openAttempt = await admin.from("billing_attempts").select("reference, status").eq("invoice_id", invoice.id).eq("status", "started").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const startedReference = typeof openAttempt.data?.reference === "string" ? openAttempt.data.reference : "";
  if (startedReference) return applyReference(startedReference);
  if (invoice.status === "processing" && invoice.paystack_reference) return applyReference(invoice.paystack_reference);
  if (business.cancel_at && invoice.purpose === "renewal") return { ok: false, message: "Renewal is cancelled." };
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
    if (attemptError.code === "23505") {
      const existing = await admin.from("billing_attempts").select("reference, status").eq("invoice_id", invoice.id).eq("attempt_number", attemptNumber).maybeSingle();
      if (existing.data?.status === "started" && existing.data.reference) return applyReference(existing.data.reference as string);
    }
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
  const transport: ChargeTransport = charged.uncertain ? "uncertain" : (!charged.ok && !charged.charge ? "definitive" : "none");
  const step = nextChargeStep({ openAttempt: false, transport });
  if (step === "hold") {
    await admin.from("billing_invoices").update({
      status: "processing",
      lock_until: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      paystack_reference: reference,
      failure_reason: "Payment result is not confirmed yet.",
      updated_at: new Date().toISOString(),
    }).eq("id", invoice.id).neq("status", "paid");
    return { ok: false, message: "The bank has not confirmed this charge yet. It will be checked before any new charge.", retryable: true };
  }
  if (step === "record_failure") {
    const failureMessage = charged.ok ? "The charge failed." : charged.message;
    await recordFailure(admin, business, { ...invoice, status: "processing" }, {
      reference,
      message: failureMessage,
      failureClass: classifyFailure(failureMessage),
    });
    return { ok: false, message: publicFailure(failureMessage) };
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

  const dueIds: string[] = [];
  let afterCharge: string | null = null;
  let afterId: string | null = null;
  for (let page = 0; page < 20 && dueIds.length < 500; page += 1) {
    const due = await admin.rpc("list_due_billing_businesses", {
      p_now: nowIso,
      p_limit: 100,
      p_after: afterCharge,
      p_after_id: afterId,
    });
    const rows = (due.data || []) as { id: string; next_charge_at: string }[];
    if (due.error || rows.length === 0) break;
    for (const row of rows) dueIds.push(row.id);
    const last = rows[rows.length - 1];
    afterCharge = last.next_charge_at;
    afterId = last.id;
    if (rows.length < 100) break;
  }
  for (const id of dueIds) {
    const business = await loadBusiness(admin, id);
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
    else if (/already in progress|not due yet|already settled|cannot be charged automatically|No reusable card|not confirmed yet/i.test(result.message)) skipped += 1;
    else failed += 1;
  }

  const retryIds: string[] = [];
  let afterRetry: string | null = null;
  let afterRetryId: string | null = null;
  for (let page = 0; page < 20 && retryIds.length < 500; page += 1) {
    const retries = await admin.rpc("list_retry_billing_invoices", {
      p_now: nowIso,
      p_limit: 100,
      p_after: afterRetry,
      p_after_id: afterRetryId,
    });
    const rows = (retries.data || []) as { id: string; sort_at: string }[];
    if (retries.error || rows.length === 0) break;
    for (const row of rows) retryIds.push(row.id);
    const last = rows[rows.length - 1];
    afterRetry = last.sort_at;
    afterRetryId = last.id;
    if (rows.length < 100) break;
  }
  for (const id of retryIds) {
    const result = await chargeInvoice(id, false);
    if (result.ok) charged += 1;
    else if (/already in progress|not due yet|already settled|cannot be charged automatically|No reusable card|not confirmed yet/i.test(result.message)) skipped += 1;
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
