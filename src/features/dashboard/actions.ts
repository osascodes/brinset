"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";

export async function dismissGuideAction() {
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") return;
  const supabase = await createServerSupabase();
  await supabase.from("businesses").update({ guide_dismissed_at: new Date().toISOString() }).eq("id", business.id);
  revalidatePath("/dashboard");
}

export async function markWelcomeSeenAction() {
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") return;
  const supabase = await createServerSupabase();
  await supabase.from("businesses").update({ welcome_seen_at: new Date().toISOString() }).eq("id", business.id);
  revalidatePath("/dashboard");
}

export async function acknowledgeGuideAction() {
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") return;
  const supabase = await createServerSupabase();
  await supabase.from("businesses").update({ guide_completed_at: new Date().toISOString() }).eq("id", business.id);
  revalidatePath("/dashboard");
}
