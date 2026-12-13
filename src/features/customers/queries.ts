import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { outstandingDebt } from "./rules";

export async function getCustomers() {
  const business = await getCurrentBusiness();
  if (!business) return [];

  const supabase = await createServerSupabase();
  const [{ data: customers }, { data: debts }] = await Promise.all([
    supabase
      .from("customers")
      .select("id, name, phone, created_at")
      .eq("business_id", business.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("debts")
      .select("customer_id, amount, paid, status")
      .eq("business_id", business.id),
  ]);

  return (customers ?? []).map((customer) => {
    const owed = outstandingDebt((debts ?? []).filter((debt) => debt.customer_id === customer.id));
    return { ...customer, owed };
  });
}

export async function getArchivedCustomers() {
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") return [];

  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("customers")
    .select("id, name, phone, archived_at")
    .eq("business_id", business.id)
    .not("archived_at", "is", null)
    .order("name");
  return data ?? [];
}
