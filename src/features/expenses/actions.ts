"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { revalidatePath } from "next/cache";

const categories = ["Stock", "Rent", "Transport", "Ads", "Other"];

type ExpenseResult = { ok: true } | { ok: false; message: string };

function fail(message: string): ExpenseResult {
  return { ok: false, message };
}

export async function createExpenseAction(formData: FormData): Promise<ExpenseResult> {
  const title = String(formData.get("title") || "").trim();
  const category = String(formData.get("category") || "Other");
  const amount = Number(formData.get("amount") || 0);

  if (title.length < 2) return fail("Expense name is required");
  if (!categories.includes(category)) return fail("Pick a category");
  if (amount <= 0) return fail("Amount must be greater than 0");

  const business = await getCurrentBusiness();
  if (!business) return fail("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return fail(blocked);
  if (business.role !== "owner") return fail("Only the owner can record expenses");

  const supabase = await createServerSupabase();
  const { error } = await supabase.from("expenses").insert({
    business_id: business.id,
    title,
    category,
    amount,
  });
  if (error) return fail(error.message || "Could not save the expense.");
  revalidatePath("/expenses");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function deleteExpenseAction(formData: FormData) {
  const id = String(formData.get("id") || "");
  if (!id) return { error: "Cost not found" };
  const business = await getCurrentBusiness();
  if (!business) return { error: "Create your business first" };
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return { error: blocked };
  if (business.role !== "owner") return { error: "Only the owner can remove a cost" };
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("expenses").delete().eq("id", id).eq("business_id", business.id);
  if (error) return { error: error.message || "Could not remove the cost." };
  revalidatePath("/expenses");
  revalidatePath("/dashboard");
  return { error: "" };
}
