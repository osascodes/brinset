import { createServerSupabase } from "@/lib/supabase/server";
import { readAccessDecision, readBillingSnapshot } from "@/features/billing/gate";
import {
  cardCheckDisclosure,
  formatNairaFromKobo,
  planAmountKobo,
  planLabel,
  proFeatures,
  recurringDisclosure,
  starterFeatures,
  type PaidPlan,
} from "@/features/billing/policy";

function lagosDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
}

function statusLabel(status: string) {
  if (status === "paid") return "Paid";
  if (status === "failed" || status === "uncollectible") return "Failed";
  if (status === "void") return "Void";
  return "Pending";
}

export async function getBillingDesk(businessId: string) {
  const [decision, snapshot] = await Promise.all([
    readAccessDecision(businessId),
    readBillingSnapshot(businessId),
  ]);
  const supabase = await createServerSupabase();
  const [invoicesResult, methodResult, noticesResult] = await Promise.all([
    supabase.from("billing_invoices").select("id, plan, amount_kobo, status, purpose, created_at, paid_at, failure_reason, attempt_count, next_retry_at, paystack_reference").eq("business_id", businessId).order("created_at", { ascending: false }).limit(24),
    supabase.from("billing_payment_methods").select("brand, last4, exp_month, exp_year, reusable").eq("business_id", businessId).maybeSingle(),
    supabase.from("billing_notices").select("title, body, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(6),
  ]);

  const ready = !invoicesResult.error;
  const phase = !decision || !snapshot
    ? "needs_checkout" as const
    : decision.status === "past_due"
      ? "recovering" as const
      : decision.canUseShop && snapshot.periodEnd && (decision.status === "active" || decision.status === "cancelled")
        ? "in_period" as const
        : "needs_checkout" as const;
  const billDate = phase === "in_period" || phase === "recovering"
    ? lagosDate(snapshot?.nextChargeAt || snapshot?.periodEnd || null) || "the next billing date"
    : "today, after you confirm";

  return {
    ready,
    paystackReady: Boolean(process.env.PAYSTACK_SECRET_KEY),
    decision: decision || {
      status: "trial_active",
      label: planLabel(snapshot?.plan),
      reason: "Billing details will appear after the database update.",
      tone: "ok" as const,
      daysLeft: null,
      featurePlan: null,
      pendingPlan: null,
      needsPaymentMethod: false,
      canUseShop: true,
      restricted: false,
    },
    prices: {
      starter: formatNairaFromKobo(planAmountKobo("starter") || 0),
      pro: formatNairaFromKobo(planAmountKobo("pro") || 0),
    },
    features: { starter: starterFeatures, pro: proFeatures },
    billDate,
    trialEndLabel: lagosDate(snapshot?.trialEndsAt || null),
    periodEndLabel: lagosDate(snapshot?.periodEnd || null),
    nextChargeLabel: lagosDate(snapshot?.nextChargeAt || null),
    recoveryLabel: lagosDate(snapshot?.recoveryDeadlineAt || null),
    card: methodResult.data?.last4 ? {
      brand: methodResult.data.brand || "Card",
      last4: methodResult.data.last4 as string,
      exp: [methodResult.data.exp_month, methodResult.data.exp_year].filter(Boolean).join("/"),
      reusable: Boolean(methodResult.data.reusable),
    } : null,
    invoices: (invoicesResult.data || [])
      .filter((row) => row.status !== "void")
      .map((row) => ({
        id: row.id as string,
        plan: planLabel(row.plan as string),
        amount: formatNairaFromKobo(Number(row.amount_kobo || 0)),
        status: statusLabel(row.status as string),
        purpose: row.purpose === "update_method" ? "Card check" : row.purpose === "renewal" ? "Renewal" : "Subscription",
        createdAt: lagosDate(row.created_at as string) || "",
        paidAt: lagosDate(row.paid_at as string | null),
        failureReason: (row.failure_reason as string | null) || null,
        attemptCount: Number(row.attempt_count || 0),
        nextRetryAt: lagosDate(row.next_retry_at as string | null),
        reference: (row.paystack_reference as string | null) || null,
      })),
    notices: (noticesResult.data || []).map((row) => ({ title: row.title as string, body: row.body as string })),
    canCancel: Boolean(decision && decision.canUseShop && decision.status !== "trial_active" && !decision.restricted && snapshot?.cancelAt == null && (snapshot?.periodEnd || snapshot?.hasReusablePaymentMethod || decision.status === "active")),
    canResume: Boolean(snapshot?.cancelAt && decision?.canUseShop),
    canRetry: Boolean(decision?.status === "past_due" || decision?.restricted),
    phase,
    disclosures: {
      starter: recurringDisclosure("starter" as PaidPlan, billDate),
      pro: recurringDisclosure("pro", billDate),
      card: cardCheckDisclosure(),
    },
  };
}

export type BillingDeskData = Awaited<ReturnType<typeof getBillingDesk>>;
