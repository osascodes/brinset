export const TRIAL_DAYS = 14;
export const STARTER_KOBO = 500_000;
export const PRO_KOBO = 1_000_000;
export const CARD_CHECK_KOBO = 10_000;
export const RECOVERY_DAYS = 7;
export const MAX_AUTO_ATTEMPTS = 4;
export const PRESERVE_BUSINESS_DATA = true;

export type PaidPlan = "starter" | "pro";
export type SubscriptionStatus = "trial_active" | "trial_expired" | "active" | "past_due" | "cancelled" | "suspended";
export type ShopFeature = "shop" | "staff" | "analytics" | "branding" | "receipt_share";
export type FailureClass = "recoverable" | "revoked" | "authentication";
export type InvoicePurpose = "subscribe" | "renewal" | "update_method" | "manual_retry";

export type BillingSnapshot = {
  plan: string | null;
  pendingPlan: string | null;
  status: string | null;
  trialEndsAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  nextChargeAt: string | null;
  cancelAt: string | null;
  cancelledAt: string | null;
  recoveryDeadlineAt: string | null;
  hasReusablePaymentMethod: boolean;
  anchorDay: number | null;
  legacyPaidVerified: boolean;
};

export type AccessDecision = {
  status: SubscriptionStatus;
  featurePlan: PaidPlan | "pro" | null;
  restricted: boolean;
  canUseShop: boolean;
  billingOnly: boolean;
  daysLeft: number | null;
  tone: "ok" | "warning" | "blocked";
  label: string;
  reason: string;
  pendingPlan: PaidPlan | null;
  hasReusablePaymentMethod: boolean;
  needsPaymentMethod: boolean;
  preserveData: true;
};

export type InvoiceClaim = {
  status: string;
  purpose: string;
  attemptCount: number;
  nextRetryAt: string | null;
  recoveryDeadlineAt: string | null;
  lockUntil: string | null;
  autoRetry: boolean;
};

export type GrantInvoice = {
  status: string;
  amountKobo: number;
  plan: string;
  businessId: string;
  purpose: string;
};

export type GrantTransaction = {
  status: string;
  amount: number;
  currency: string;
  businessId: string | null;
  plan: string | null;
  purpose: string | null;
  reusable: boolean | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

function lagosDateKey(date: Date) {
  return new Date(date.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

export function isPaidPlan(value: string | null | undefined): value is PaidPlan {
  return value === "starter" || value === "pro";
}

export function planAmountKobo(plan: string | null | undefined) {
  if (plan === "starter") return STARTER_KOBO;
  if (plan === "pro") return PRO_KOBO;
  return null;
}

export function formatNairaFromKobo(kobo: number) {
  const naira = kobo / 100;
  return `₦${naira.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

export function planLabel(plan: string | null | undefined) {
  if (plan === "pro") return "Pro";
  if (plan === "starter") return "Starter";
  return "Free trial";
}

export function trialEndFrom(start: Date) {
  return new Date(start.getTime() + TRIAL_DAYS * DAY_MS).toISOString();
}

export function addDaysIso(iso: string, days: number) {
  return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString();
}

export function lagosDayOfMonth(iso: string) {
  const key = lagosDateKey(new Date(iso));
  return Number(key.slice(8, 10));
}

export function addMonthKey(dateKey: string, anchorDay: number) {
  const [yearText, monthText] = dateKey.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const day = Math.min(Math.max(anchorDay, 1), last);
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function nextBillingInstant(paidAtIso: string, anchorDay: number) {
  const paid = new Date(paidAtIso);
  const key = lagosDateKey(paid);
  const nextKey = addMonthKey(key, anchorDay);
  const lagosTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(paid);
  const [hour, minute, second] = lagosTime.split(":").map(Number);
  const [year, month, day] = nextKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second) - 60 * 60 * 1000).toISOString();
}

export function recurringDisclosure(plan: PaidPlan, billDateLabel: string) {
  const name = planLabel(plan);
  const price = formatNairaFromKobo(planAmountKobo(plan) || 0);
  return `${name} is ${price} per month. The first charge is on ${billDateLabel}. Brinset then charges ${price} once each month until you cancel. A plan change replaces the next charge. It does not charge Starter and Pro in the same cycle.`;
}

export function cardCheckDisclosure() {
  return `Paystack will confirm the new card with a ${formatNairaFromKobo(CARD_CHECK_KOBO)} check. That amount is not your monthly fee and does not start a second subscription.`;
}

function daysUntil(target: number, now: number) {
  return Math.max(0, Math.ceil((target - now) / DAY_MS));
}

export function assessSubscription(snapshot: BillingSnapshot, nowIso: string): AccessDecision {
  const now = new Date(nowIso).getTime();
  const trialEnd = snapshot.trialEndsAt ? new Date(snapshot.trialEndsAt).getTime() : null;
  const periodEnd = snapshot.periodEnd ? new Date(snapshot.periodEnd).getTime() : null;
  const recoveryEnd = snapshot.recoveryDeadlineAt ? new Date(snapshot.recoveryDeadlineAt).getTime() : null;
  const paidPlan = isPaidPlan(snapshot.plan) ? snapshot.plan : null;
  const pendingPlan = isPaidPlan(snapshot.pendingPlan) ? snapshot.pendingPlan : null;
  const cancelled = Boolean(snapshot.cancelAt) || snapshot.status === "cancelled";
  const inPaidPeriod = Boolean(paidPlan && periodEnd !== null && periodEnd > now);
  const legacyPaid = Boolean(
    snapshot.legacyPaidVerified
    && paidPlan
    && periodEnd === null
    && snapshot.status !== "suspended"
    && snapshot.status !== "trial_expired",
  );
  const shared = {
    pendingPlan,
    hasReusablePaymentMethod: snapshot.hasReusablePaymentMethod,
    needsPaymentMethod: !snapshot.hasReusablePaymentMethod,
    preserveData: true as const,
  };

  if (cancelled && paidPlan && periodEnd !== null && periodEnd <= now) {
    return {
      ...shared,
      status: "cancelled",
      featurePlan: null,
      restricted: true,
      canUseShop: false,
      billingOnly: true,
      daysLeft: 0,
      tone: "blocked",
      label: "Cancelled",
      reason: "The paid period has ended, so paid features are paused. Your products, customers, sales, and records are still in the shop.",
    };
  }

  if (snapshot.status === "suspended" || (paidPlan && periodEnd !== null && periodEnd <= now && !cancelled && (recoveryEnd === null ? now - periodEnd >= RECOVERY_DAYS * DAY_MS : recoveryEnd <= now))) {
    return {
      ...shared,
      status: "suspended",
      featurePlan: null,
      restricted: true,
      canUseShop: false,
      billingOnly: true,
      daysLeft: 0,
      tone: "blocked",
      label: "Suspended",
      reason: "Payment recovery has ended. Shop records are still here. Billing can restore access after a successful payment.",
    };
  }

  if (inPaidPeriod && paidPlan && periodEnd !== null) {
    const daysLeft = daysUntil(periodEnd, now);
    if (cancelled) {
      return {
        ...shared,
        status: "cancelled",
        featurePlan: paidPlan,
        restricted: false,
        canUseShop: true,
        billingOnly: false,
        daysLeft,
        tone: "warning",
        label: "Cancels at period end",
        reason: "Automatic renewal is off. Access stays until the period you already paid for ends. Nothing is deleted.",
        needsPaymentMethod: false,
      };
    }
    return {
      ...shared,
      status: "active",
      featurePlan: paidPlan,
      restricted: false,
      canUseShop: true,
      billingOnly: false,
      daysLeft,
      tone: snapshot.hasReusablePaymentMethod ? "ok" : "warning",
      label: planLabel(paidPlan),
      reason: snapshot.hasReusablePaymentMethod
        ? `Renews on the billing date. One ${formatNairaFromKobo(planAmountKobo(pendingPlan || paidPlan) || 0)} charge.`
        : "Add a card before the next billing date. Brinset will not charge you until you authorise a payment method.",
    };
  }

  if (paidPlan && periodEnd !== null && periodEnd <= now && !cancelled) {
    const deadline = recoveryEnd ?? periodEnd + RECOVERY_DAYS * DAY_MS;
    return {
      ...shared,
      status: "past_due",
      featurePlan: paidPlan,
      restricted: false,
      canUseShop: true,
      billingOnly: false,
      daysLeft: daysUntil(deadline, now),
      tone: "warning",
      label: "Payment needs attention",
      reason: "The renewal did not succeed. Access stays during recovery. Update the card or retry the payment. Brinset will not open a second subscription.",
    };
  }

  if (legacyPaid && paidPlan) {
    if (cancelled) {
      return {
        ...shared,
        status: "cancelled",
        featurePlan: paidPlan,
        restricted: false,
        canUseShop: true,
        billingOnly: false,
        daysLeft: null,
        tone: "warning",
        label: "Renewal off",
        reason: "Automatic renewal is off. This shop has no billing date on file, so access is unchanged and nothing is deleted.",
        needsPaymentMethod: false,
      };
    }
    return {
      ...shared,
      status: "active",
      featurePlan: paidPlan,
      restricted: false,
      canUseShop: true,
      billingOnly: false,
      daysLeft: null,
      tone: snapshot.hasReusablePaymentMethod ? "ok" : "warning",
      label: planLabel(paidPlan),
      reason: snapshot.hasReusablePaymentMethod
        ? "This plan is active."
        : "This plan was paid before monthly renewal. Brinset will not charge a card until you authorise one and a billing date is set.",
    };
  }

  if (trialEnd !== null && trialEnd > now && snapshot.status !== "suspended") {
    const daysLeft = daysUntil(trialEnd, now);
    return {
      ...shared,
      status: "trial_active",
      featurePlan: "pro",
      restricted: false,
      canUseShop: true,
      billingOnly: false,
      daysLeft,
      tone: daysLeft <= 3 ? "warning" : "ok",
      label: "Free trial",
      reason: "Pro is included until the trial ends. No card is required to start.",
    };
  }

  return {
    ...shared,
    status: "trial_expired",
    featurePlan: null,
    restricted: true,
    canUseShop: false,
    billingOnly: true,
    daysLeft: 0,
    tone: "blocked",
    label: "Trial ended",
    reason: "Choose Starter or Pro to continue. Your products, customers, sales, and records stay in the shop.",
    needsPaymentMethod: true,
  };
}

export function allowsFeature(decision: AccessDecision, feature: ShopFeature) {
  if (feature === "shop") return decision.canUseShop;
  return decision.canUseShop && decision.featurePlan === "pro";
}

export function canManageBilling(role: string | null | undefined) {
  return role === "owner";
}

export function planChangeIntent(input: {
  currentPlan: string | null;
  pendingPlan: string | null;
  requested: PaidPlan;
  phase: "in_period" | "recovering" | "needs_checkout";
}) {
  if (input.phase === "needs_checkout") return { action: "checkout" as const };
  if (input.currentPlan === input.requested && !input.pendingPlan) return { action: "none" as const };
  if (input.currentPlan === input.requested && input.pendingPlan) return { action: "clear_pending" as const };
  return { action: "schedule" as const };
}

export function classifyFailure(message: string): FailureClass {
  const text = message.toLowerCase();
  if (/insufficient|not sufficient|low funds/.test(text)) return "recoverable";
  if (/timeout|temporar|try again|processing error|issuer or switch inoperative|system malfunction/.test(text)) return "recoverable";
  if (/expired card|invalid card|lost card|stolen|pickup|do not honor|no such authorization|authorization.*(invalid|revok|deactiv|not found)|unrecognized card|restricted card/.test(text)) return "revoked";
  if (/otp|pin|authentication|paused|authorization url|additional auth/.test(text)) return "authentication";
  return "recoverable";
}

export function failureSchedule(input: {
  initialFailureAt: string | null;
  attemptCount: number;
  failedAt: string;
  failureClass: FailureClass;
}) {
  const initialFailureAt = input.initialFailureAt ?? input.failedAt;
  const attemptCount = input.attemptCount + 1;
  const recoveryDeadlineAt = addDaysIso(initialFailureAt, RECOVERY_DAYS);
  if (input.failureClass !== "recoverable") {
    return { attemptCount, initialFailureAt, nextRetryAt: null as string | null, recoveryDeadlineAt, autoRetry: false };
  }
  let nextRetryAt: string | null = null;
  if (attemptCount === 1) nextRetryAt = addDaysIso(initialFailureAt, 1);
  else if (attemptCount === 2) nextRetryAt = addDaysIso(initialFailureAt, 3);
  else if (attemptCount === 3) nextRetryAt = addDaysIso(initialFailureAt, 5);
  if (nextRetryAt && new Date(nextRetryAt).getTime() > new Date(recoveryDeadlineAt).getTime()) nextRetryAt = null;
  return { attemptCount, initialFailureAt, nextRetryAt, recoveryDeadlineAt, autoRetry: Boolean(nextRetryAt) };
}

export function claimDecision(invoice: InvoiceClaim, nowIso: string, manual = false) {
  const now = new Date(nowIso).getTime();
  if (invoice.purpose === "update_method" || invoice.purpose === "subscribe") {
    return { claim: false, reason: "customer_checkout" };
  }
  if (invoice.status === "paid" || invoice.status === "void" || invoice.status === "uncollectible") {
    return { claim: false, reason: "closed" };
  }
  if (invoice.lockUntil && new Date(invoice.lockUntil).getTime() > now) {
    return { claim: false, reason: "locked" };
  }
  if (invoice.recoveryDeadlineAt && new Date(invoice.recoveryDeadlineAt).getTime() <= now) {
    return { claim: false, reason: "deadline" };
  }
  if (!manual && !invoice.autoRetry) return { claim: false, reason: "needs_customer" };
  if (!manual && invoice.attemptCount >= MAX_AUTO_ATTEMPTS) return { claim: false, reason: "retry_limit" };
  if (manual && invoice.attemptCount >= MAX_AUTO_ATTEMPTS + 4) return { claim: false, reason: "retry_limit" };
  if (!manual && invoice.nextRetryAt && new Date(invoice.nextRetryAt).getTime() > now) {
    return { claim: false, reason: "waiting" };
  }
  return { claim: true, reason: "due" };
}

export function grantDecision(invoice: GrantInvoice, transaction: GrantTransaction) {
  if (invoice.status === "void") return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Invoice was cancelled." };
  if (transaction.status !== "success") return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Payment was not successful." };
  if (transaction.currency.toUpperCase() !== "NGN") return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Payment currency was not naira." };
  if (transaction.amount !== invoice.amountKobo) return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Payment amount did not match the invoice." };
  if (!transaction.businessId || transaction.businessId !== invoice.businessId) {
    return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Payment is for a different shop." };
  }
  if (transaction.purpose && transaction.purpose !== invoice.purpose) {
    return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Payment purpose did not match." };
  }
  if (invoice.purpose !== "update_method") {
    if (!isPaidPlan(invoice.plan) || transaction.plan !== invoice.plan) {
      return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Payment plan did not match." };
    }
    if (invoice.amountKobo !== planAmountKobo(invoice.plan)) {
      return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Invoice price did not match the plan." };
    }
  } else if (invoice.amountKobo !== CARD_CHECK_KOBO) {
    return { grant: false, saveAuthorization: false, extendPeriod: false, reason: "Card check amount was not valid." };
  }
  const saveAuthorization = transaction.reusable === true;
  return {
    grant: true,
    saveAuthorization,
    extendPeriod: invoice.purpose !== "update_method",
    reason: saveAuthorization ? "Payment confirmed." : "Payment confirmed. This card cannot be reused for renewal.",
  };
}

export function webhookEventKey(event: string, data: { id?: number | string | null; reference?: string | null }) {
  return `${event}:${data.id ?? ""}:${data.reference ?? ""}`;
}

export function blockedBillingDecision(): AccessDecision {
  return {
    status: "suspended",
    featurePlan: null,
    restricted: true,
    canUseShop: false,
    billingOnly: true,
    daysLeft: 0,
    tone: "blocked",
    label: "Billing unavailable",
    reason: "Billing status could not be confirmed. Paid actions are paused until it can be read. Nothing was deleted.",
    pendingPlan: null,
    hasReusablePaymentMethod: false,
    needsPaymentMethod: true,
    preserveData: true,
  };
}

export type ChargeTransport = "none" | "uncertain" | "definitive" | "verified_success" | "verified_failed" | "verified_pending" | "not_found";

export function nextChargeStep(input: { openAttempt: boolean; transport: ChargeTransport }) {
  if (input.openAttempt && (input.transport === "none" || input.transport === "uncertain" || input.transport === "verified_pending")) {
    return "verify_same_reference" as const;
  }
  if (input.transport === "uncertain" || input.transport === "verified_pending") return "hold" as const;
  if (input.transport === "not_found" || input.transport === "verified_failed" || input.transport === "definitive") return "record_failure" as const;
  if (input.transport === "verified_success") return "grant" as const;
  if (input.openAttempt) return "verify_same_reference" as const;
  return "charge_new_reference" as const;
}

export function reconcileCheckoutPayment(input: {
  purpose: string;
  superseded: boolean;
  activePeriodEnd: string | null;
  nowIso: string;
  newerSubscriptionPaid: boolean;
  newerCardCheckPaid: boolean;
}) {
  if (!input.superseded) return "normal" as const;
  if (input.purpose === "update_method") return input.newerCardCheckPaid ? "refund" as const : "grant" as const;
  if (input.purpose === "renewal") return "refund" as const;
  const active = Boolean(input.activePeriodEnd && new Date(input.activePeriodEnd).getTime() > new Date(input.nowIso).getTime());
  if (active || input.newerSubscriptionPaid) return "refund" as const;
  return "grant" as const;
}

function sameBillingInstant(left: string, right: string) {
  const a = new Date(left).getTime();
  const b = new Date(right).getTime();
  return Number.isFinite(a) && Number.isFinite(b) && a === b;
}

// One subscribe payment may claim a null or already-lapsed period. A second
// successful checkout must refund once that period is already in the future.
// A renewal may claim only the period it was opened for. Timestamps are
// compared as instants, not strings, because Postgres and Paystack do not
// use one ISO spelling.
export function subscriptionPeriodClaim(input: {
  purpose: string;
  observedPeriodEnd: string | null;
  invoicePeriodStart: string | null;
  nowIso: string;
}) {
  const observed = input.observedPeriodEnd ? new Date(input.observedPeriodEnd).getTime() : null;
  const now = new Date(input.nowIso).getTime();
  if (input.purpose === "renewal") {
    if (input.invoicePeriodStart && input.observedPeriodEnd) {
      return sameBillingInstant(input.invoicePeriodStart, input.observedPeriodEnd) ? "claim" as const : "refund" as const;
    }
    if (observed !== null && observed > now) return "refund" as const;
    return "claim" as const;
  }
  if (input.purpose === "update_method") return "skip" as const;
  if (observed !== null && observed > now) return "refund" as const;
  return "claim" as const;
}

export function mayApplyReference(input: { ownsInvoice: boolean; ownsAttempt: boolean }) {
  return input.ownsInvoice || input.ownsAttempt;
}

export function configuredAppOrigin(value: string | null | undefined) {
  const raw = (value || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function renewalCycleKey(periodStartIso: string) {
  return `renewal:${periodStartIso}`;
}

export function classifyPaystackResponse(input: {
  threw: boolean;
  httpStatus: number | null;
  parsed: boolean;
  message: string;
}) {
  if (input.threw) return "uncertain" as const;
  if (input.httpStatus === 404 || /transaction (reference )?not found|no such transaction/i.test(input.message)) {
    return "not_found" as const;
  }
  if (!input.parsed || input.httpStatus === 408 || input.httpStatus === 429 || (input.httpStatus !== null && input.httpStatus >= 500)) {
    return "uncertain" as const;
  }
  return "settled" as const;
}

export function terminalInvoiceStatus(status: string) {
  return status === "paid" || status === "refunded";
}

export function periodUpdateAfterPayment(input: {
  purpose: string;
  invoicePlan: string;
  pendingPlan: string | null;
  cancelAt: string | null;
  periodEnd: string;
}) {
  const keepCancel = input.purpose === "renewal" && Boolean(input.cancelAt);
  const pending = isPaidPlan(input.pendingPlan) && input.pendingPlan !== input.invoicePlan ? input.pendingPlan : null;
  return {
    plan: input.invoicePlan,
    pendingPlan: pending,
    status: keepCancel ? "cancelled" as const : "active" as const,
    nextChargeAt: keepCancel ? null : input.periodEnd,
    cancelAt: keepCancel ? input.periodEnd : null,
    clearCancellation: !keepCancel,
  };
}

export function sameBusiness(left: string, right: string) {
  return left === right;
}

export function cardExpiresSoon(expMonth: string | null, expYear: string | null, nowIso: string) {
  const month = Number(expMonth);
  const year = Number(expYear);
  if (!month || !year) return false;
  const fullYear = year < 100 ? 2000 + year : year;
  const expiryMonthStart = new Date(Date.UTC(fullYear, month - 1, 1));
  const days = (expiryMonthStart.getTime() - new Date(nowIso).getTime()) / DAY_MS;
  return days <= 45;
}

export const starterFeatures = [
  "1 shop",
  "Public storefront link",
  "Inventory and sales",
  "Receipts",
  "Customers and debt ledger",
  "Expense tracking",
  "Basic sales numbers",
];

export const proFeatures = [
  "Everything in Starter",
  "Staff accounts",
  "Full analytics",
  "WhatsApp receipt image",
  "Store logo, cover, and social links",
];
