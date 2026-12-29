import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  CARD_CHECK_KOBO,
  PRO_KOBO,
  STARTER_KOBO,
  TRIAL_DAYS,
  addMonthKey,
  assessSubscription,
  allowsFeature,
  canManageBilling,
  cardExpiresSoon,
  claimDecision,
  classifyFailure,
  configuredAppOrigin,
  classifyPaystackResponse,
  failureSchedule,
  grantDecision,
  lagosDayOfMonth,
  mayApplyReference,
  nextBillingInstant,
  nextChargeStep,
  planAmountKobo,
  planChangeIntent,
  periodUpdateAfterPayment,
  reconcileCheckoutPayment,
  renewalCycleKey,
  subscriptionPeriodClaim,
  sameBusiness,
  terminalInvoiceStatus,
  trialEndFrom,
  webhookEventKey,
  type BillingSnapshot,
  type InvoiceClaim,
} from "./policy.ts";
import { verifyPaystackSignature } from "./signature.ts";

const NOW = "2026-06-15T12:00:00.000Z";

function snap(overrides: Partial<BillingSnapshot> = {}): BillingSnapshot {
  return {
    plan: "trial",
    pendingPlan: null,
    status: "trial_active",
    trialEndsAt: "2026-06-20T12:00:00.000Z",
    periodStart: null,
    periodEnd: null,
    nextChargeAt: null,
    cancelAt: null,
    cancelledAt: null,
    recoveryDeadlineAt: null,
    hasReusablePaymentMethod: false,
    anchorDay: null,
    legacyPaidVerified: false,
    ...overrides,
  };
}

function claim(overrides: Partial<InvoiceClaim> = {}): InvoiceClaim {
  return {
    status: "open",
    purpose: "renewal",
    attemptCount: 0,
    nextRetryAt: null,
    recoveryDeadlineAt: null,
    lockUntil: null,
    autoRetry: true,
    ...overrides,
  };
}

test("a new trial lasts 14 days and does not invent a price", () => {
  const start = new Date("2026-06-01T00:00:00.000Z");
  const end = new Date(trialEndFrom(start));
  assert.equal((end.getTime() - start.getTime()) / 86400000, TRIAL_DAYS);
  assert.equal(planAmountKobo("starter"), STARTER_KOBO);
  assert.equal(planAmountKobo("pro"), PRO_KOBO);
  assert.equal(planAmountKobo("trial"), null);
  assert.equal(planAmountKobo("enterprise"), null);
});

test("an active trial includes Pro and a lapsed trial pauses paid features without deleting data", () => {
  const active = assessSubscription(snap(), NOW);
  assert.equal(active.status, "trial_active");
  assert.equal(active.featurePlan, "pro");
  assert.equal(active.canUseShop, true);
  assert.equal(active.preserveData, true);
  assert.equal(allowsFeature(active, "analytics"), true);

  const expired = assessSubscription(snap({ trialEndsAt: "2026-06-10T12:00:00.000Z", status: "trial_active" }), NOW);
  assert.equal(expired.status, "trial_expired");
  assert.equal(expired.restricted, true);
  assert.equal(expired.canUseShop, false);
  assert.equal(expired.billingOnly, true);
  assert.equal(expired.preserveData, true);
  assert.equal(allowsFeature(expired, "shop"), false);
});

test("paid access follows the period, and a legacy paid shop is not charged or suspended", () => {
  const current = assessSubscription(snap({
    plan: "starter",
    status: "active",
    periodStart: "2026-06-01T12:00:00.000Z",
    periodEnd: "2026-07-01T12:00:00.000Z",
    hasReusablePaymentMethod: true,
  }), NOW);
  assert.equal(current.status, "active");
  assert.equal(current.featurePlan, "starter");
  assert.equal(allowsFeature(current, "staff"), false);
  assert.equal(allowsFeature(current, "shop"), true);

  const legacy = assessSubscription(snap({ plan: "pro", status: "active", trialEndsAt: null, legacyPaidVerified: true }), NOW);
  assert.equal(legacy.status, "active");
  assert.equal(legacy.featurePlan, "pro");
  assert.equal(legacy.needsPaymentMethod, true);
  assert.match(legacy.reason, /will not charge/i);

  const unpaidLabel = assessSubscription(snap({ plan: "pro", status: "active", trialEndsAt: "2026-06-01T12:00:00.000Z", legacyPaidVerified: false }), NOW);
  assert.equal(unpaidLabel.status, "trial_expired");
  assert.equal(unpaidLabel.canUseShop, false);
  assert.equal(unpaidLabel.restricted, true);
});

test("a failed renewal stays usable during recovery and suspends after the deadline", () => {
  const recovering = assessSubscription(snap({
    plan: "pro",
    status: "past_due",
    periodStart: "2026-05-01T12:00:00.000Z",
    periodEnd: "2026-06-14T12:00:00.000Z",
    recoveryDeadlineAt: "2026-06-21T12:00:00.000Z",
    hasReusablePaymentMethod: true,
  }), NOW);
  assert.equal(recovering.status, "past_due");
  assert.equal(recovering.canUseShop, true);
  assert.equal(recovering.featurePlan, "pro");

  const exhausted = assessSubscription(snap({
    plan: "pro",
    status: "past_due",
    periodEnd: "2026-06-01T12:00:00.000Z",
    recoveryDeadlineAt: "2026-06-08T12:00:00.000Z",
  }), NOW);
  assert.equal(exhausted.status, "suspended");
  assert.equal(exhausted.restricted, true);
  assert.equal(exhausted.preserveData, true);
  assert.equal(exhausted.billingOnly, true);
});

test("cancellation keeps access until the paid period ends and then pauses features", () => {
  const ending = assessSubscription(snap({
    plan: "pro",
    status: "cancelled",
    cancelAt: "2026-07-01T12:00:00.000Z",
    periodEnd: "2026-07-01T12:00:00.000Z",
  }), NOW);
  assert.equal(ending.status, "cancelled");
  assert.equal(ending.canUseShop, true);
  assert.equal(ending.featurePlan, "pro");

  const ended = assessSubscription(snap({
    plan: "pro",
    status: "cancelled",
    cancelAt: "2026-06-01T12:00:00.000Z",
    periodEnd: "2026-06-01T12:00:00.000Z",
  }), NOW);
  assert.equal(ended.canUseShop, false);
  assert.equal(ended.status, "cancelled");
  assert.equal(ended.preserveData, true);
});

test("plan changes during a paid period are scheduled instead of charged immediately", () => {
  assert.equal(planChangeIntent({ currentPlan: "starter", pendingPlan: null, requested: "pro", phase: "in_period" }).action, "schedule");
  assert.equal(planChangeIntent({ currentPlan: "pro", pendingPlan: "starter", requested: "pro", phase: "recovering" }).action, "clear_pending");
  assert.equal(planChangeIntent({ currentPlan: "starter", pendingPlan: null, requested: "starter", phase: "in_period" }).action, "none");
  assert.equal(planChangeIntent({ currentPlan: "trial", pendingPlan: null, requested: "pro", phase: "needs_checkout" }).action, "checkout");
});

test("month-end billing uses the anchor day and clamps short months", () => {
  assert.equal(addMonthKey("2026-01-31", 31), "2026-02-28");
  assert.equal(addMonthKey("2026-02-28", 31), "2026-03-31");
  assert.equal(addMonthKey("2024-01-31", 31), "2024-02-29");
  const paidAt = "2026-01-31T21:00:00.000Z";
  assert.equal(lagosDayOfMonth(paidAt), 31);
  const next = nextBillingInstant(paidAt, 31);
  assert.equal(next.slice(0, 10), "2026-02-28");
  const third = nextBillingInstant(next, 31);
  assert.equal(third.slice(0, 10), "2026-03-31");
});

test("retries follow day 1, day 3 and day 5, then stop at the 7 day deadline", () => {
  const failedAt = "2026-06-01T05:00:00.000Z";
  const first = failureSchedule({ initialFailureAt: null, attemptCount: 0, failedAt, failureClass: "recoverable" });
  assert.equal(first.attemptCount, 1);
  assert.equal(first.nextRetryAt, "2026-06-02T05:00:00.000Z");
  assert.equal(first.recoveryDeadlineAt, "2026-06-08T05:00:00.000Z");

  const second = failureSchedule({ initialFailureAt: first.initialFailureAt, attemptCount: first.attemptCount, failedAt: first.nextRetryAt || failedAt, failureClass: "recoverable" });
  assert.equal(second.nextRetryAt, "2026-06-04T05:00:00.000Z");
  const third = failureSchedule({ initialFailureAt: first.initialFailureAt, attemptCount: second.attemptCount, failedAt: second.nextRetryAt || failedAt, failureClass: "recoverable" });
  assert.equal(third.nextRetryAt, "2026-06-06T05:00:00.000Z");
  const fourth = failureSchedule({ initialFailureAt: first.initialFailureAt, attemptCount: third.attemptCount, failedAt: third.nextRetryAt || failedAt, failureClass: "recoverable" });
  assert.equal(fourth.nextRetryAt, null);
  assert.equal(fourth.attemptCount, 4);

  const due = claimDecision(claim({ attemptCount: 1, nextRetryAt: "2026-06-02T05:00:00.000Z", recoveryDeadlineAt: first.recoveryDeadlineAt }), "2026-06-02T06:00:00.000Z");
  assert.equal(due.claim, true);
  const early = claimDecision(claim({ attemptCount: 1, nextRetryAt: "2026-06-02T05:00:00.000Z" }), "2026-06-01T12:00:00.000Z");
  assert.equal(early.reason, "waiting");
  const locked = claimDecision(claim({ lockUntil: "2026-06-02T07:00:00.000Z" }), "2026-06-02T06:00:00.000Z");
  assert.equal(locked.reason, "locked");
  const limited = claimDecision(claim({ attemptCount: 4 }), "2026-06-07T06:00:00.000Z");
  assert.equal(limited.reason, "retry_limit");
  const late = claimDecision(claim({ recoveryDeadlineAt: "2026-06-08T05:00:00.000Z" }), "2026-06-08T05:00:00.000Z");
  assert.equal(late.reason, "deadline");
});

test("invalid, expired, and authentication failures are not retried automatically", () => {
  assert.equal(classifyFailure("Insufficient funds"), "recoverable");
  assert.equal(classifyFailure("Expired card"), "revoked");
  assert.equal(classifyFailure("Authorization was revoked"), "revoked");
  assert.equal(classifyFailure("Please enter the OTP"), "authentication");
  const revoked = failureSchedule({ initialFailureAt: null, attemptCount: 0, failedAt: NOW, failureClass: "revoked" });
  assert.equal(revoked.autoRetry, false);
  assert.equal(revoked.nextRetryAt, null);
  const paused = claimDecision(claim({ autoRetry: false, attemptCount: 1 }), NOW);
  assert.equal(paused.reason, "needs_customer");
  const manual = claimDecision(claim({ autoRetry: false, attemptCount: 1 }), NOW, true);
  assert.equal(manual.claim, true);
});

test("access is granted only when Paystack amount, currency, shop, and plan match the server invoice", () => {
  const invoice = { status: "open", amountKobo: STARTER_KOBO, plan: "starter", businessId: "shop-a", purpose: "subscribe" };
  const good = grantDecision(invoice, {
    status: "success",
    amount: STARTER_KOBO,
    currency: "NGN",
    businessId: "shop-a",
    plan: "starter",
    purpose: "subscribe",
    reusable: true,
  });
  assert.equal(good.grant, true);
  assert.equal(good.extendPeriod, true);
  assert.equal(good.saveAuthorization, true);

  const clientPrice = grantDecision(invoice, { ...good, status: "success", amount: 100, currency: "NGN", businessId: "shop-a", plan: "starter", purpose: "subscribe", reusable: true });
  assert.equal(clientPrice.grant, false);
  const otherShop = grantDecision(invoice, { status: "success", amount: STARTER_KOBO, currency: "NGN", businessId: "shop-b", plan: "starter", purpose: "subscribe", reusable: true });
  assert.equal(otherShop.grant, false);
  assert.equal(sameBusiness("shop-a", "shop-b"), false);
  const notReusable = grantDecision(invoice, { status: "success", amount: STARTER_KOBO, currency: "NGN", businessId: "shop-a", plan: "starter", purpose: "subscribe", reusable: false });
  assert.equal(notReusable.grant, true);
  assert.equal(notReusable.saveAuthorization, false);

  const card = grantDecision(
    { status: "open", amountKobo: CARD_CHECK_KOBO, plan: "pro", businessId: "shop-a", purpose: "update_method" },
    { status: "success", amount: CARD_CHECK_KOBO, currency: "NGN", businessId: "shop-a", plan: null, purpose: "update_method", reusable: true },
  );
  assert.equal(card.grant, true);
  assert.equal(card.extendPeriod, false);
});

test("duplicate webhook keys and renewal cycles stay stable", () => {
  assert.equal(webhookEventKey("charge.success", { id: 9, reference: "brn1" }), webhookEventKey("charge.success", { id: 9, reference: "brn1" }));
  assert.notEqual(webhookEventKey("charge.success", { id: 9, reference: "brn1" }), webhookEventKey("charge.failed", { id: 9, reference: "brn1" }));
  assert.equal(renewalCycleKey("2026-07-01T12:00:00.000Z"), "renewal:2026-07-01T12:00:00.000Z");
});

test("webhook signatures reject a tampered body, a stale timestamp, and the wrong secret", () => {
  const raw = JSON.stringify({ event: "charge.success", data: { reference: "brn1", amount: STARTER_KOBO } });
  const secret = "sk_test_secret";
  const classic = createHmac("sha512", secret).update(raw).digest("hex");
  assert.equal(verifyPaystackSignature({ rawBody: raw, classicHeader: classic, modernHeader: null, secret }), true);
  assert.equal(verifyPaystackSignature({ rawBody: `${raw} `, classicHeader: classic, modernHeader: null, secret }), false);
  assert.equal(verifyPaystackSignature({ rawBody: raw, classicHeader: classic, modernHeader: null, secret: "wrong" }), false);

  const now = 1_780_000_000_000;
  const stamp = String(Math.floor(now / 1000));
  const webhookSecret = "whsec_test";
  const modern = createHmac("sha512", webhookSecret).update(`${stamp}.${raw}`).digest("hex");
  const header = `t=${stamp},v1=whk_test:${modern}`;
  assert.equal(verifyPaystackSignature({ rawBody: raw, classicHeader: null, modernHeader: header, secret: "", webhookSecret, nowMs: now }), true);
  assert.equal(verifyPaystackSignature({ rawBody: raw, classicHeader: null, modernHeader: header, secret: "", webhookSecret, nowMs: now + 301_000 }), false);
});

test("only the owner manages billing, and staff cannot use Pro features on Starter", () => {
  assert.equal(canManageBilling("owner"), true);
  assert.equal(canManageBilling("staff"), false);
  assert.equal(canManageBilling("Sales"), false);
  const starter = assessSubscription(snap({
    plan: "starter",
    status: "active",
    periodEnd: "2026-07-01T12:00:00.000Z",
  }), NOW);
  assert.equal(allowsFeature(starter, "staff"), false);
  assert.equal(allowsFeature(starter, "analytics"), false);
  assert.equal(allowsFeature(starter, "branding"), false);
  assert.equal(allowsFeature(starter, "receipt_share"), false);
  assert.equal(allowsFeature(starter, "shop"), true);
});

test("an uncertain charge keeps its reference and a superseded payment is not silently kept", () => {
  assert.equal(nextChargeStep({ openAttempt: true, transport: "none" }), "verify_same_reference");
  assert.equal(nextChargeStep({ openAttempt: false, transport: "uncertain" }), "hold");
  assert.equal(nextChargeStep({ openAttempt: false, transport: "verified_pending" }), "hold");
  assert.equal(nextChargeStep({ openAttempt: false, transport: "not_found" }), "record_failure");
  assert.equal(nextChargeStep({ openAttempt: false, transport: "definitive" }), "record_failure");
  assert.equal(nextChargeStep({ openAttempt: true, transport: "uncertain" }), "verify_same_reference");
  assert.equal(nextChargeStep({ openAttempt: false, transport: "none" }), "charge_new_reference");

  assert.equal(reconcileCheckoutPayment({
    purpose: "subscribe",
    superseded: true,
    activePeriodEnd: null,
    nowIso: NOW,
    newerSubscriptionPaid: false,
    newerCardCheckPaid: false,
  }), "grant");
  assert.equal(reconcileCheckoutPayment({
    purpose: "subscribe",
    superseded: true,
    activePeriodEnd: "2026-07-01T12:00:00.000Z",
    nowIso: NOW,
    newerSubscriptionPaid: false,
    newerCardCheckPaid: false,
  }), "refund");
  assert.equal(reconcileCheckoutPayment({
    purpose: "subscribe",
    superseded: true,
    activePeriodEnd: "2026-06-01T12:00:00.000Z",
    nowIso: NOW,
    newerSubscriptionPaid: false,
    newerCardCheckPaid: false,
  }), "grant");
  assert.equal(subscriptionPeriodClaim({
    purpose: "subscribe",
    observedPeriodEnd: "2026-06-01T12:00:00.000Z",
    invoicePeriodStart: null,
    nowIso: NOW,
  }), "claim");
  assert.equal(subscriptionPeriodClaim({
    purpose: "subscribe",
    observedPeriodEnd: "2026-07-01T12:00:00.000Z",
    invoicePeriodStart: null,
    nowIso: NOW,
  }), "refund");
  assert.equal(subscriptionPeriodClaim({
    purpose: "renewal",
    observedPeriodEnd: "2026-06-01T12:00:00.000Z",
    invoicePeriodStart: "2026-06-01T12:00:00.000Z",
    nowIso: NOW,
  }), "claim");
  assert.equal(subscriptionPeriodClaim({
    purpose: "renewal",
    observedPeriodEnd: "2026-06-01T12:00:00.000Z",
    invoicePeriodStart: "2026-06-01T12:00:00+00:00",
    nowIso: NOW,
  }), "claim");
  assert.equal(subscriptionPeriodClaim({
    purpose: "renewal",
    observedPeriodEnd: "2026-07-01T12:00:00.000Z",
    invoicePeriodStart: "2026-06-01T12:00:00.000Z",
    nowIso: NOW,
  }), "refund");
  assert.equal(subscriptionPeriodClaim({
    purpose: "renewal",
    observedPeriodEnd: "2026-07-01T12:00:00.000Z",
    invoicePeriodStart: null,
    nowIso: NOW,
  }), "refund");
  assert.equal(reconcileCheckoutPayment({
    purpose: "update_method",
    superseded: false,
    activePeriodEnd: null,
    nowIso: NOW,
    newerSubscriptionPaid: false,
    newerCardCheckPaid: false,
  }), "normal");
  assert.equal(mayApplyReference({ ownsInvoice: false, ownsAttempt: false }), false);
  assert.equal(mayApplyReference({ ownsInvoice: false, ownsAttempt: true }), true);
  assert.equal(configuredAppOrigin("https://brinset-platform.vercel.app/billing"), "https://brinset-platform.vercel.app");
  assert.equal(configuredAppOrigin("javascript:alert(1)"), null);

  assert.equal(classifyPaystackResponse({ threw: true, httpStatus: null, parsed: false, message: "" }), "uncertain");
  assert.equal(classifyPaystackResponse({ threw: false, httpStatus: 504, parsed: false, message: "" }), "uncertain");
  assert.equal(classifyPaystackResponse({ threw: false, httpStatus: 200, parsed: false, message: "" }), "uncertain");
  assert.equal(classifyPaystackResponse({ threw: false, httpStatus: 404, parsed: true, message: "Transaction reference not found" }), "not_found");
  assert.equal(classifyPaystackResponse({ threw: false, httpStatus: 400, parsed: true, message: "Insufficient funds" }), "settled");
  assert.equal(terminalInvoiceStatus("paid"), true);
  assert.equal(terminalInvoiceStatus("refunded"), true);
  assert.equal(terminalInvoiceStatus("failed"), false);

  const kept = periodUpdateAfterPayment({
    purpose: "renewal",
    invoicePlan: "starter",
    pendingPlan: "pro",
    cancelAt: "2026-07-01T12:00:00.000Z",
    periodEnd: "2026-08-01T12:00:00.000Z",
  });
  assert.equal(kept.status, "cancelled");
  assert.equal(kept.cancelAt, "2026-08-01T12:00:00.000Z");
  assert.equal(kept.nextChargeAt, null);
  assert.equal(kept.pendingPlan, "pro");
  assert.equal(kept.clearCancellation, false);

  const started = periodUpdateAfterPayment({
    purpose: "subscribe",
    invoicePlan: "pro",
    pendingPlan: "starter",
    cancelAt: "2026-07-01T12:00:00.000Z",
    periodEnd: "2026-08-01T12:00:00.000Z",
  });
  assert.equal(started.status, "active");
  assert.equal(started.cancelAt, null);
  assert.equal(started.clearCancellation, true);
  assert.equal(started.pendingPlan, "starter");
});

test("card expiry looks ahead 45 days and ignores a missing date", () => {
  assert.equal(cardExpiresSoon("07", "2026", "2026-06-01T00:00:00.000Z"), true);
  assert.equal(cardExpiresSoon("12", "2027", "2026-06-01T00:00:00.000Z"), false);
  assert.equal(cardExpiresSoon(null, null, NOW), false);
});
