"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { customerEditSchema, customerSchema } from "./schema";
import { isCustomerId } from "./rules";
import { revalidatePath } from "next/cache";

type CustomerResult = { ok: true } | { ok: false; message: string };

function fail(message: string): CustomerResult {
  return { ok: false, message };
}

function fromPostgrest(error: { message?: string } | null, fallback: string): CustomerResult {
  const message = error?.message?.trim() || "";
  if (!message || message.length > 180) return fail(fallback);
  return fail(message);
}

async function operableBusiness() {
  const business = await getCurrentBusiness();
  if (!business) return fail("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return fail(blocked);
  return business;
}

function revalidateCustomer(id?: string) {
  revalidatePath("/customers");
  revalidatePath("/sales");
  revalidatePath("/debts");
  if (id) revalidatePath(`/customers/${id}`);
}

export async function createCustomerAction(formData: FormData): Promise<CustomerResult> {
  const parsed = customerSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Check the customer details and try again.");

  const business = await operableBusiness();
  if ("ok" in business) return business;
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("customers").insert({
    business_id: business.id,
    name: parsed.data.name,
    phone: parsed.data.phone,
  });
  if (error) return fromPostgrest(error, "Could not add this customer.");
  revalidateCustomer();
  return { ok: true };
}

export async function updateCustomerAction(formData: FormData): Promise<CustomerResult> {
  const id = String(formData.get("id") || "");
  if (!isCustomerId(id)) return fail("Customer not found.");
  const parsed = customerEditSchema.safeParse({
    name: formData.get("name"),
    phone: String(formData.get("phone") ?? ""),
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Check the customer details and try again.");

  const business = await operableBusiness();
  if ("ok" in business) return business;
  const supabase = await createServerSupabase();
  const phone = parsed.data.phone.trim();
  const { data, error } = await supabase
    .from("customers")
    .update({ name: parsed.data.name, phone: phone || null })
    .eq("id", id)
    .eq("business_id", business.id)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) return fromPostgrest(error, "Could not update this customer.");
  if (!data) return fail("Archived customer details cannot be edited. Restore the customer first.");
  revalidateCustomer(id);
  return { ok: true };
}

async function setArchive(id: string, restore: boolean): Promise<CustomerResult> {
  if (!isCustomerId(id)) return fail("Customer not found.");
  const business = await operableBusiness();
  if ("ok" in business) return business;
  if (business.role !== "owner") return fail(restore ? "Only the owner can restore a customer." : "Only the owner can archive a customer.");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc(restore ? "restore_customer" : "archive_customer", { p_customer_id: id });
  if (error) return fromPostgrest(error, restore ? "Could not restore this customer." : "Could not archive this customer.");
  revalidateCustomer(id);
  return { ok: true };
}

export async function archiveCustomerAction(formData: FormData) {
  return setArchive(String(formData.get("id") || ""), false);
}

export async function restoreCustomerAction(formData: FormData) {
  return setArchive(String(formData.get("id") || ""), true);
}
