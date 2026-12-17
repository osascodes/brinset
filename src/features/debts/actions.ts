"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { revalidatePath } from "next/cache";
import { matchCustomerForDebt } from "@/features/customers/rules";

type DebtResult = { ok: true } | { ok: false; message: string };
type CustomerDebtResult = { ok: true; id: string; name: string } | { ok: false; message: string };

function fail(message: string): { ok: false; message: string } {
  return { ok: false, message };
}

async function operableBusiness() {
  const business = await getCurrentBusiness();
  if (!business) return fail("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return fail(blocked);
  return { ok: true as const, business };
}

export async function createCustomerAction(formData: FormData): Promise<CustomerDebtResult> {
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  if (name.length < 2) return fail("Customer name is required");

  const access = await operableBusiness();
  if (!access.ok) return access;
  const business = access.business;
  const supabase = await createServerSupabase();
  const { data: rows, error: listError } = await supabase
    .from("customers")
    .select("id, name, phone, archived_at")
    .eq("business_id", business.id);
  if (listError) return fail(listError.message || "Could not look up customers.");

  const decision = matchCustomerForDebt(
    name,
    phone,
    (rows ?? []).map((row) => ({ id: row.id, name: row.name, phone: row.phone, archivedAt: row.archived_at })),
  );
  if (decision.action === "reject") return fail(decision.message);
  if (decision.action === "use") {
    const existing = (rows ?? []).find((row) => row.id === decision.id);
    if (!existing) return fail("Customer not found");
    revalidatePath("/debts");
    revalidatePath("/customers");
    return { ok: true, id: existing.id, name: existing.name };
  }

  const { data, error } = await supabase.from("customers").insert({
    business_id: business.id,
    name,
    phone: phone || null,
  }).select("id, name").single();
  if (error || !data) return fail(error?.message || "Could not save the customer.");
  revalidatePath("/debts");
  revalidatePath("/customers");
  return { ok: true, id: data.id, name: data.name };
}

export async function createDebtAction(formData: FormData): Promise<DebtResult> {
  const customerId = String(formData.get("customer_id") || "");
  const amount = Number(formData.get("amount") || 0);
  const note = String(formData.get("note") || "").trim();
  if (!customerId) return fail("Pick a customer");
  if (amount <= 0) return fail("Amount must be greater than 0");

  const access = await operableBusiness();
  if (!access.ok) return access;
  const business = access.business;

  const supabase = await createServerSupabase();
  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id, archived_at")
    .eq("id", customerId)
    .eq("business_id", business.id)
    .maybeSingle();
  if (customerError) return fail(customerError.message || "Could not look up the customer.");
  if (!customer) return fail("Customer not found");
  if (customer.archived_at) return fail("This customer is archived.");

  const { error } = await supabase.from("debts").insert({
    business_id: business.id,
    customer_id: customerId,
    amount,
    note: note || null,
  });
  if (error) return fail(error.message || "Could not save the debt.");
  revalidatePath("/debts");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function recordPaymentAction(formData: FormData): Promise<DebtResult> {
  const debtId = String(formData.get("debt_id") || "");
  const payment = Number(formData.get("payment") || 0);
  if (!debtId) return fail("Missing debt");
  if (payment <= 0) return fail("Payment must be greater than 0");

  const access = await operableBusiness();
  if (!access.ok) return access;
  const business = access.business;

  const supabase = await createServerSupabase();
  const { data: debt, error: readError } = await supabase
    .from("debts")
    .select("id, amount, paid")
    .eq("id", debtId)
    .eq("business_id", business.id)
    .maybeSingle();
  if (readError) return fail(readError.message || "Could not read the debt.");
  if (!debt) return fail("Debt not found");

  const { error } = await supabase.rpc("record_debt_payment", { p_debt_id: debt.id, p_amount: payment });
  if (error) return fail(error.message || "Could not record the payment.");
  revalidatePath("/debts");
  revalidatePath("/dashboard");
  revalidatePath("/activity");
  return { ok: true };
}
