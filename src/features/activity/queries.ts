import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { lagosDateKey, lagosDayRange, weekStartKey } from "@/lib/dates";

export type ActivityType =
  | "sale"
  | "void"
  | "payment"
  | "debt"
  | "expense"
  | "product"
  | "order"
  | "customer"
  | "staff";

export type ActivityItem = {
  id: string;
  type: ActivityType;
  title: string;
  detail: string;
  amount: number | null;
  createdAt: string;
  actor: string | null;
};

function nameOf(value: { name?: string } | { name?: string }[] | null | undefined) {
  const row = Array.isArray(value) ? value[0] : value;
  return row?.name || null;
}

export async function getActivity() {
  const business = await getCurrentBusiness();
  if (!business) return { items: [] as ActivityItem[], role: "staff" as const };

  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  const isOwner = business.role === "owner";

  let salesQuery = supabase
    .from("sales")
    .select("id, total, created_at, status, voided_at, recorded_by, sale_items(name, quantity)")
    .eq("business_id", business.id)
    .order("created_at", { ascending: false })
    .limit(80);
  if (!isOwner && user) salesQuery = salesQuery.eq("recorded_by", user.id);

  const [{ data: sales }, { data: expenses }, { data: orders }, { data: debts }, paymentsResult, { data: products }, { data: customers }, { data: staff }] = await Promise.all([
    salesQuery,
    isOwner
      ? supabase.from("expenses").select("id, title, amount, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40)
      : Promise.resolve({ data: [] }),
    supabase.from("orders").select("id, order_number, customer_name, product_name, quantity, status, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40),
    supabase.from("debts").select("id, amount, created_at, status, customers(name)").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40),
    supabase.from("debt_payments").select("id, amount, created_at, kind, debts(customers(name))").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40),
    isOwner
      ? supabase.from("products").select("id, name, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(30)
      : Promise.resolve({ data: [] }),
    supabase.from("customers").select("id, name, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(30),
    isOwner
      ? supabase.from("staff_members").select("id, name, role, user_id, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(20)
      : Promise.resolve({ data: [] }),
  ]);

  const payments = paymentsResult.error ? [] : paymentsResult.data ?? [];
  const staffRows = (staff ?? []) as { id: string; name: string; role: string; user_id: string | null; created_at: string }[];
  const actors = new Map<string, string>();
  for (const member of staffRows) {
    if (member.user_id) actors.set(member.user_id, member.name);
  }

  const items: ActivityItem[] = [];
  for (const sale of sales ?? []) {
    const itemsText = (sale.sale_items ?? []).map((item: { quantity: number; name: string }) => `${item.quantity}x ${item.name}`).join(", ");
    items.push({
      id: `sale-${sale.id}`,
      type: "sale",
      title: "Sale recorded",
      detail: itemsText || "Sale",
      amount: Number(sale.total),
      createdAt: sale.created_at,
      actor: sale.recorded_by ? actors.get(sale.recorded_by) || null : null,
    });
    if (sale.status === "voided" && sale.voided_at) {
      items.push({
        id: `void-${sale.id}`,
        type: "void",
        title: "Sale voided",
        detail: itemsText || "Sale",
        amount: Number(sale.total),
        createdAt: sale.voided_at,
        actor: null,
      });
    }
  }
  for (const expense of expenses ?? []) {
    items.push({
      id: `expense-${expense.id}`,
      type: "expense",
      title: "Expense recorded",
      detail: expense.title,
      amount: Number(expense.amount),
      createdAt: expense.created_at,
      actor: null,
    });
  }
  const orderGroups = new Map<string, { id: string; customer: string; items: string[]; createdAt: string; status: string }>();
  for (const order of orders ?? []) {
    const key = order.order_number || order.id;
    const current = orderGroups.get(key) || { id: key, customer: order.customer_name, items: [] as string[], createdAt: order.created_at || "", status: order.status };
    current.items.push(`${order.quantity}x ${order.product_name}`);
    orderGroups.set(key, current);
  }
  for (const order of orderGroups.values()) {
    items.push({
      id: `order-${order.id}`,
      type: "order",
      title: "Order received",
      detail: `${order.customer} · ${order.items.join(", ")}`,
      amount: null,
      createdAt: order.createdAt,
      actor: null,
    });
  }
  for (const debt of debts ?? []) {
    if (debt.status === "voided") continue;
    items.push({
      id: `debt-${debt.id}`,
      type: "debt",
      title: "Debt recorded",
      detail: nameOf(debt.customers as { name?: string } | { name?: string }[] | null) || "Customer",
      amount: Number(debt.amount),
      createdAt: debt.created_at,
      actor: null,
    });
  }
  for (const payment of payments) {
    const debt = (Array.isArray(payment.debts) ? payment.debts[0] : payment.debts) as { customers?: { name?: string } | { name?: string }[] } | null;
    items.push({
      id: `payment-${payment.id}`,
      type: "payment",
      title: payment.kind === "initial" ? "Partial sale payment received" : "Debt payment received",
      detail: nameOf(debt?.customers) || "Customer",
      amount: Number(payment.amount),
      createdAt: payment.created_at,
      actor: null,
    });
  }
  for (const product of products ?? []) {
    items.push({
      id: `product-${product.id}`,
      type: "product",
      title: "Product added",
      detail: product.name,
      amount: null,
      createdAt: product.created_at,
      actor: null,
    });
  }
  for (const customer of customers ?? []) {
    items.push({
      id: `customer-${customer.id}`,
      type: "customer",
      title: "Customer added",
      detail: customer.name,
      amount: null,
      createdAt: customer.created_at,
      actor: null,
    });
  }
  for (const member of staffRows) {
    items.push({
      id: `staff-${member.id}`,
      type: "staff",
      title: member.user_id ? "Staff joined" : "Staff invited",
      detail: `${member.name} · ${member.role}`,
      amount: null,
      createdAt: member.created_at,
      actor: null,
    });
  }

  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { items, role: isOwner ? "owner" as const : "staff" as const };
}

export function activityCounts(items: ActivityItem[]) {
  const todayKey = lagosDateKey(new Date());
  const weekFrom = lagosDayRange(weekStartKey(todayKey)).start;
  const today = items.filter((item) => lagosDateKey(new Date(item.createdAt)) === todayKey).length;
  const week = items.filter((item) => new Date(item.createdAt) >= weekFrom).length;
  return { today, week };
}
