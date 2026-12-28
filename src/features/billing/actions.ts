"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { applyReference, cancelRenewal, resumeRenewal, retryOpenInvoice, setPendingPlan, startCheckout } from "@/features/billing/engine";
import { assessSubscription, canManageBilling, configuredAppOrigin, isPaidPlan, mayApplyReference, planChangeIntent, type BillingSnapshot, type PaidPlan } from "@/features/billing/policy";
import { readBillingSnapshot } from "@/features/billing/gate";

type BillingFailure = { ok: false; message: string };

function fail(message: string): BillingFailure {
  return { ok: false, message };
}

function refreshBilling() {
  revalidatePath("/billing");
  revalidatePath("/settings");
  revalidatePath("/dashboard");
}

async function ownerShop() {
  const business = await getCurrentBusiness();
  if (!business || !canManageBilling(business.role)) return null;
  return business;
}

function phaseFor(snapshot: BillingSnapshot) {
  const decision = assessSubscription(snapshot, new Date().toISOString());
  if (decision.status === "past_due") return "recovering" as const;
  if (decision.canUseShop && snapshot.periodEnd && (decision.status === "active" || decision.status === "cancelled")) return "in_period" as const;
  return "needs_checkout" as const;
}

export async function startPlanPaymentAction(formData: FormData): Promise<{ ok: true; url: string } | BillingFailure> {
  const plan = String(formData.get("plan") || "");
  if (!isPaidPlan(plan)) return fail("Pick a plan.");
  const business = await ownerShop();
  if (!business) return fail("Only the owner can change the plan.");

  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return fail("This account has no email.");
  const origin = configuredAppOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (!origin) return fail("The app URL is not configured.");

  const snapshot = await readBillingSnapshot(business.id);
  if (snapshot) {
    const intent = planChangeIntent({
      currentPlan: snapshot.plan,
      pendingPlan: snapshot.pendingPlan,
      requested: plan,
      phase: phaseFor(snapshot),
    });
    if (intent.action !== "checkout") return fail("This plan changes on the next bill. It is not charged today.");
  }

  const started = await startCheckout({
    businessId: business.id,
    email: user.email,
    plan,
    purpose: "subscribe",
    origin,
  });
  if (!started.ok || !started.url) return fail(started.ok ? "Could not start payment." : started.message);
  return { ok: true, url: started.url };
}

export async function updatePaymentMethodAction(): Promise<{ ok: true; url: string } | BillingFailure> {
  const business = await ownerShop();
  if (!business) return fail("Only the owner can update the card.");
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return fail("This account has no email.");
  const origin = configuredAppOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (!origin) return fail("The app URL is not configured.");
  const snapshot = await readBillingSnapshot(business.id);
  const plan = isPaidPlan(snapshot?.pendingPlan) ? snapshot.pendingPlan : isPaidPlan(snapshot?.plan) ? snapshot.plan : isPaidPlan(business.plan) ? business.plan : "starter";
  const started = await startCheckout({
    businessId: business.id,
    email: user.email,
    plan,
    purpose: "update_method",
    origin,
  });
  if (!started.ok || !started.url) return fail(started.ok ? "Could not update the card." : started.message);
  return { ok: true, url: started.url };
}

export async function schedulePlanAction(formData: FormData): Promise<{ ok: true; message: string } | BillingFailure> {
  const raw = String(formData.get("plan") || "");
  const plan = raw === "clear" ? null : raw;
  if (plan !== null && !isPaidPlan(plan)) return fail("Pick a plan.");
  const business = await ownerShop();
  if (!business) return fail("Only the owner can change the plan.");
  const result = await setPendingPlan(business.id, plan as PaidPlan | null);
  if (!result.ok) return fail(result.message);
  refreshBilling();
  return { ok: true, message: result.message };
}

export async function retryRenewalAction(): Promise<{ ok: true; message: string } | BillingFailure> {
  const business = await ownerShop();
  if (!business) return fail("Only the owner can retry a payment.");
  const result = await retryOpenInvoice(business.id);
  if (!result.ok) return fail(result.message);
  refreshBilling();
  return { ok: true, message: result.message };
}

export async function cancelRenewalAction(): Promise<{ ok: true; message: string } | BillingFailure> {
  const business = await ownerShop();
  if (!business) return fail("Only the owner can cancel renewal.");
  const result = await cancelRenewal(business.id);
  if (!result.ok) return fail(result.message);
  refreshBilling();
  return { ok: true, message: result.message };
}

export async function resumeRenewalAction(): Promise<{ ok: true; message: string } | BillingFailure> {
  const business = await ownerShop();
  if (!business) return fail("Only the owner can resume renewal.");
  const result = await resumeRenewal(business.id);
  if (!result.ok) return fail(result.message);
  refreshBilling();
  return { ok: true, message: result.message };
}

export async function confirmPlanPaymentAction(reference: string): Promise<{ ok: true; plan: string; purpose: string } | BillingFailure> {
  const business = await ownerShop();
  if (!business) return fail("Only the owner can confirm a plan.");
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("billing_invoices")
    .select("plan, purpose")
    .eq("business_id", business.id)
    .eq("paystack_reference", reference)
    .maybeSingle();
  const attempt = data ? null : await supabase.from("billing_attempts").select("invoice_id").eq("business_id", business.id).eq("reference", reference).maybeSingle();
  if (!mayApplyReference({ ownsInvoice: Boolean(data), ownsAttempt: Boolean(attempt?.data) })) {
    return fail("This payment is not for your shop.");
  }
  const result = await applyReference(reference);
  if (!result.ok) return fail(result.message);
  refreshBilling();
  return { ok: true, plan: data?.plan || result.plan || business.plan || "starter", purpose: data?.purpose || "subscribe" };
}
