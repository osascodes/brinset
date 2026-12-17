"use server";

import { headers } from "next/headers";
import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";

const prices = { starter: 500000, pro: 1000000 };

type BillingFailure = { ok: false; message: string };

function fail(message: string): BillingFailure {
  return { ok: false, message };
}

export async function startPlanPaymentAction(formData: FormData): Promise<{ ok: true; url: string } | BillingFailure> {
  const plan = String(formData.get("plan") || "");
  if (plan !== "starter" && plan !== "pro") return fail("Pick a plan");

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return fail("Paystack is not set up yet. Add PAYSTACK_SECRET_KEY.");

  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") return fail("Only the owner can change the plan");

  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return fail("This account has no email");

  const headerList = await headers();
  const origin = headerList.get("origin") || process.env.NEXT_PUBLIC_APP_URL;
  if (!origin) return fail("Could not find the app URL");

  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: prices[plan],
      currency: "NGN",
      callback_url: `${origin}/billing/callback`,
      metadata: { business_id: business.id, plan },
    }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.data?.authorization_url) {
    return fail(body?.message || "Could not start payment");
  }

  return { ok: true, url: body.data.authorization_url as string };
}

export async function confirmPlanPaymentAction(reference: string): Promise<{ ok: true; plan: string } | BillingFailure> {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return fail("Paystack is not set up yet.");

  const response = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.data?.status !== "success") {
    return fail(body?.message || "Payment was not successful");
  }

  const plan = body.data.metadata?.plan;
  const businessId = body.data.metadata?.business_id;
  if ((plan !== "starter" && plan !== "pro") || !businessId) {
    return fail("Payment is missing the plan");
  }

  const business = await getCurrentBusiness();
  if (!business || business.id !== businessId || business.role !== "owner") {
    return fail("This payment is not for your shop");
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("businesses")
    .update({ plan, trial_ends_at: null })
    .eq("id", business.id);
  if (error) return fail(error.message || "Could not update the plan.");

  return { ok: true, plan };
}
