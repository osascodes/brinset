"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";

type GuideResult = { ok: true } | { ok: false; message: string };

async function mark(column: "guide_dismissed_at" | "welcome_seen_at" | "guide_completed_at", failure: string): Promise<GuideResult> {
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") return { ok: false, message: "Only the owner can update this." };
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("businesses").update({ [column]: new Date().toISOString() }).eq("id", business.id);
  if (error) return { ok: false, message: failure };
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function dismissGuideAction() {
  return mark("guide_dismissed_at", "Could not dismiss the guide. Try again.");
}

export async function markWelcomeSeenAction() {
  return mark("welcome_seen_at", "Could not continue. Try again.");
}

export async function acknowledgeGuideAction() {
  return mark("guide_completed_at", "Could not save that. Try again.");
}
