import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { isCustomerId, outstandingDebt } from "./rules";

type PaymentRow = { id: string; amount: number; kind: string | null; created_at: string };

function asPayments(value: unknown): PaymentRow[] {
  const rows = Array.isArray(value) ? value : [];
  return rows
    .map((row) => {
      const payment = row as { id?: string; amount?: number | string; kind?: string | null; created_at?: string };
      if (!payment.id || !payment.created_at) return null;
      return {
        id: payment.id,
        amount: Number(payment.amount),
        kind: payment.kind ?? null,
        created_at: payment.created_at,
      };
    })
    .filter((row): row is PaymentRow => Boolean(row))
    .sort((left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime());
}

export async function getCustomerHistory(customerId: string) {
  if (!isCustomerId(customerId)) return null;
  const business = await getCurrentBusiness();
  if (!business) return null;

  const supabase = await createServerSupabase();
  const { data: customer } = await supabase
    .from("customers")
    .select("id, name, phone, archived_at")
    .eq("id", customerId)
    .eq("business_id", business.id)
    .single();
  if (!customer) return null;

  const { data: debts } = await supabase
    .from("debts")
    .select("id, amount, paid, note, created_at, sale_id, status, debt_payments(id, amount, kind, created_at)")
    .eq("business_id", business.id)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false });

  const debtRows = (debts ?? []).map((debt) => ({
    ...debt,
    payments: asPayments(debt.debt_payments),
  }));
  const saleIds = debtRows.map((debt) => debt.sale_id).filter((id): id is string => typeof id === "string" && isCustomerId(id));

  const saleSelect = "id, total, created_at, status, sale_items(name, quantity, price)";
  const { data: linkedSales } = await supabase
    .from("sales")
    .select(saleSelect)
    .eq("business_id", business.id)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false });

  const linked = linkedSales ?? [];
  const seen = new Set(linked.map((sale) => sale.id));
  const extraIds = saleIds.filter((id) => !seen.has(id));
  let extra: typeof linked = [];
  if (extraIds.length > 0) {
    const { data } = await supabase
      .from("sales")
      .select(saleSelect)
      .eq("business_id", business.id)
      .in("id", extraIds);
    extra = data ?? [];
  }

  const sales = [...linked, ...extra].sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime());
  const owed = outstandingDebt(debtRows);
  return { customer, sales, debts: debtRows, owed };
}
