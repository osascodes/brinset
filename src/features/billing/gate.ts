import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { allowsFeature, assessSubscription, blockedBillingDecision, type AccessDecision, type BillingSnapshot, type ShopFeature } from "@/features/billing/policy";

type SnapshotRead = { mode: "ready"; snapshot: BillingSnapshot } | { mode: "unmigrated" } | { mode: "unavailable" };

function snapshotFrom(row: Record<string, unknown>): BillingSnapshot {
  return {
    plan: (row.plan as string | null) ?? null,
    pendingPlan: (row.pending_plan as string | null) ?? null,
    status: (row.subscription_status as string | null) ?? null,
    trialEndsAt: (row.trial_ends_at as string | null) ?? null,
    periodStart: (row.current_period_start as string | null) ?? null,
    periodEnd: (row.current_period_end as string | null) ?? null,
    nextChargeAt: (row.next_charge_at as string | null) ?? null,
    cancelAt: (row.cancel_at as string | null) ?? null,
    cancelledAt: (row.cancelled_at as string | null) ?? null,
    recoveryDeadlineAt: (row.recovery_deadline_at as string | null) ?? null,
    hasReusablePaymentMethod: Boolean(row.has_reusable_payment_method),
    anchorDay: (row.billing_anchor_day as number | null) ?? null,
    legacyPaidVerified: Boolean(row.legacy_paid_verified),
  };
}

function missingFunction(error: { code?: string; message?: string } | null) {
  const message = error?.message || "";
  return error?.code === "PGRST202" || error?.code === "42883" || /billing_access_snapshot/i.test(message) && /does not exist|could not find|schema cache/i.test(message);
}

export const readBillingState = cache(async (businessId: string): Promise<SnapshotRead> => {
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.rpc("billing_access_snapshot", { p_business_id: businessId });
    if (missingFunction(error)) return { mode: "unmigrated" };
    if (error) return { mode: "unavailable" };
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { mode: "unavailable" };
    return { mode: "ready", snapshot: snapshotFrom(row as Record<string, unknown>) };
  } catch {
    return { mode: "unavailable" };
  }
});

export const readBillingSnapshot = cache(async (businessId: string): Promise<BillingSnapshot | null> => {
  const read = await readBillingState(businessId);
  if (read.mode !== "ready") return null;
  return read.snapshot;
});

export const readAccessDecision = cache(async (businessId: string): Promise<AccessDecision | null> => {
  const read = await readBillingState(businessId);
  if (read.mode === "unmigrated") return null;
  if (read.mode === "unavailable") return blockedBillingDecision();
  return assessSubscription(read.snapshot, new Date().toISOString());
});

export async function proFeatureBlock(businessId: string, feature: ShopFeature) {
  const decision = await readAccessDecision(businessId);
  if (!decision) return null;
  if (allowsFeature(decision, feature)) return null;
  if (decision.restricted) return "This shop's paid features are paused. The owner can restore them from Billing. Nothing was deleted.";
  return "This is part of the Pro plan. Upgrade from Billing. Existing records stay as they are.";
}