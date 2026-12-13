"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { customerEditSchema, customerSchema } from "./schema";
import { isCustomerId } from "./rules";
import { revalidatePath } from "next/cache";

async function operableBusiness() {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) throw new Error(blocked);
  return business;
}

function revalidateCustomer(id?: string) {
  revalidatePath("/customers");
  revalidatePath("/sales");
  revalidatePath("/debts");
  if (id) revalidatePath(`/customers/${id}`);
}

export async function createCustomerAction(formData: FormData) {
  const parsed = customerSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || "Invalid customer");

  const business = await operableBusiness();
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("customers").insert({
    business_id: business.id,
    name: parsed.data.name,
    phone: parsed.data.phone,
  });
  if (error) throw new Error(error.message);
  revalidateCustomer();
}

export async function updateCustomerAction(formData: FormData) {
  const id = String(formData.get("id") || "");
  if (!isCustomerId(id)) throw new Error("Customer not found");
  const parsed = customerEditSchema.safeParse({
    name: formData.get("name"),
    phone: String(formData.get("phone") ?? ""),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || "Invalid customer");

  const business = await operableBusiness();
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
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Archived customer details cannot be edited. Restore the customer first.");
  revalidateCustomer(id);
}

async function setArchive(id: string, restore: boolean) {
  if (!isCustomerId(id)) throw new Error("Customer not found");
  const business = await operableBusiness();
  if (business.role !== "owner") throw new Error(restore ? "Only the owner can restore a customer." : "Only the owner can archive a customer.");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc(restore ? "restore_customer" : "archive_customer", { p_customer_id: id });
  if (error) throw new Error(error.message);
  revalidateCustomer(id);
}

export async function archiveCustomerAction(formData: FormData) {
  await setArchive(String(formData.get("id") || ""), false);
}

export async function restoreCustomerAction(formData: FormData) {
  await setArchive(String(formData.get("id") || ""), true);
}
