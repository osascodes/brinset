"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { revalidatePath } from "next/cache";
import { matchCustomerForDebt } from "@/features/customers/rules";

async function operableBusiness() {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) throw new Error(blocked);
  return business;
}

export async function createCustomerAction(formData: FormData) {
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  if (name.length < 2) throw new Error("Customer name is required");

  const business = await operableBusiness();
  const supabase = await createServerSupabase();
  const { data: rows, error: listError } = await supabase
    .from("customers")
    .select("id, name, phone, archived_at")
    .eq("business_id", business.id);
  if (listError) throw new Error(listError.message);

  const decision = matchCustomerForDebt(
    name,
    phone,
    (rows ?? []).map((row) => ({ id: row.id, name: row.name, phone: row.phone, archivedAt: row.archived_at })),
  );
  if (decision.action === "reject") throw new Error(decision.message);
  if (decision.action === "use") {
    const existing = (rows ?? []).find((row) => row.id === decision.id);
    if (!existing) throw new Error("Customer not found");
    revalidatePath("/debts");
    revalidatePath("/customers");
    return { id: existing.id, name: existing.name };
  }

  const { data, error } = await supabase.from("customers").insert({
    business_id: business.id,
    name,
    phone: phone || null,
  }).select("id, name").single();
  if (error) throw new Error(error.message);
  revalidatePath("/debts");
  revalidatePath("/customers");
  return data;
}

export async function createDebtAction(formData: FormData) {
  const customerId = String(formData.get("customer_id") || "");
  const amount = Number(formData.get("amount") || 0);
  const note = String(formData.get("note") || "").trim();
  if (!customerId) throw new Error("Pick a customer");
  if (amount <= 0) throw new Error("Amount must be greater than 0");

  const business = await operableBusiness();

  const supabase = await createServerSupabase();
  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id, archived_at")
    .eq("id", customerId)
    .eq("business_id", business.id)
    .maybeSingle();
  if (customerError) throw new Error(customerError.message);
  if (!customer) throw new Error("Customer not found");
  if (customer.archived_at) throw new Error("This customer is archived.");

  const { error } = await supabase.from("debts").insert({
    business_id: business.id,
    customer_id: customerId,
    amount,
    note: note || null,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/debts");
  revalidatePath("/dashboard");
}

export async function recordPaymentAction(formData: FormData) {
  const debtId = String(formData.get("debt_id") || "");
  const payment = Number(formData.get("payment") || 0);
  if (!debtId) throw new Error("Missing debt");
  if (payment <= 0) throw new Error("Payment must be greater than 0");

  const business = await operableBusiness();

  const supabase = await createServerSupabase();
  const { data: debt, error: readError } = await supabase
    .from("debts")
    .select("id, amount, paid")
    .eq("id", debtId)
    .eq("business_id", business.id)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!debt) throw new Error("Debt not found");

  const { error } = await supabase.rpc("record_debt_payment", { p_debt_id: debt.id, p_amount: payment });
  if (error) throw new Error(error.message);
  revalidatePath("/debts");
  revalidatePath("/dashboard");
  revalidatePath("/activity");
}
