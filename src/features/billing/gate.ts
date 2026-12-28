import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { allowsFeature, assessSubscription, type AccessDecision, type BillingSnapshot, type ShopFeature } from "@/features/billing/policy";

const fields = "plan, pending_plan, subscription_status, trial_ends_at, current_period_start, current_period_end, next_charge_at, cancel_at, cancelled_at, recovery_deadline_at, has_reusable_payment_method, billing_anchor_day";

export const readBillingSnapshot = cache(async (businessId: string): Promise<BillingSnapshot | null> => {
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.from("businesses").select(fields).eq("id", businessId).maybeSingle();
    if (error || !data) return null;
    return {
      plan: data.plan ?? null,
      pendingPlan: data.pending_plan ?? null,
      status: data.subscription_status ?? null,
      trialEndsAt: data.trial_ends_at ?? null,
      periodStart: data.current_period_start ?? null,
      periodEnd: data.current_period_end ?? null,
      nextChargeAt: data.next_charge_at ?? null,
      cancelAt: data.cancel_at ?? null,
      cancelledAt: data.cancelled_at ?? null,
      recoveryDeadlineAt: data.recovery_deadline_at ?? null,
      hasReusablePaymentMethod: Boolean(data.has_reusable_payment_method),
      anchorDay: data.billing_anchor_day ?? null,
    };
  } catch {
    return null;
  }
});

export const readAccessDecision = cache(async (businessId: string): Promise<AccessDecision | null> => {
  const snapshot = await readBillingSnapshot(businessId);
  if (!snapshot) return null;
  return assessSubscription(snapshot, new Date().toISOString());
});

export async function proFeatureBlock(businessId: string, feature: ShopFeature) {
  const decision = await readAccessDecision(businessId);
  if (!decision) return null;
  if (allowsFeature(decision, feature)) return null;
  if (decision.restricted) return "This shop's paid features are paused. The owner can restore them from Billing. Nothing was deleted.";
  return "This is part of the Pro plan. Upgrade from Billing. Existing records stay as they are.";
}
