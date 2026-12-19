import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { lagosDateKey, lagosDayRange, weekStartKey } from "@/lib/dates";

export type ActivityType =
  | "sale"
  | "void"
  | "credit"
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
  customer: string | null;
  amount: number | null;
  createdAt: string;
  actor: string | null;
  href?: string;
  status?: string;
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
    .select("id, total, created_at, status, voided_at, recorded_by, customers(name), sale_items(name, quantity)")
    .eq("business_id", business.id)
    .order("created_at", { ascending: false })
    .limit(80);

  const [{ data: sales }, { data: expenses }, { data: orders }, { data: debts }, paymentsResult, { data: products }, { data: customers }, { data: staff }, accessEventsResult] = await Promise.all([
    salesQuery,
    isOwner
      ? supabase.from("expenses").select("id, title, amount, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40)
      : Promise.resolve({ data: [] }),
    supabase.from("orders").select("id, order_number, customer_name, product_name, quantity, status, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40),
    supabase.from("debts").select("id, amount, created_at, status, sale_id, customers(name), sales(recorded_by)").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40),
    supabase.from("debt_payments").select("id, amount, created_at, kind, debts(customers(name), sales(recorded_by))").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40),
    isOwner
      ? supabase.from("products").select("id, name, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(30)
      : Promise.resolve({ data: [] }),
    supabase.from("customers").select("id, name, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(30),
    isOwner
      ? supabase.from("staff_members").select("id, name, role, user_id, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(20)
      : Promise.resolve({ data: [] }),
    isOwner
      ? supabase.from("staff_access_events").select("id, staff_name, action, actor_id, created_at").eq("business_id", business.id).order("created_at", { ascending: false }).limit(40)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const payments = paymentsResult.error ? [] : paymentsResult.data ?? [];
  const staffRows = (staff ?? []) as { id: string; name: string; role: string; user_id: string | null; created_at: string }[];
  const actors = new Map<string, string>();
  for (const member of staffRows) {
    if (member.user_id) actors.set(member.user_id, member.name);
  }
  const { data: shop } = await supabase.from("businesses").select("owner_id").eq("id", business.id).maybeSingle();
  if (shop?.owner_id && !actors.has(shop.owner_id)) {
    if (user && shop.owner_id === user.id) {
      actors.set(shop.owner_id, String(user.user_metadata?.full_name || user.email || "Owner"));
    } else {
      const admin = (await import("@/lib/supabase/admin")).createAdminSupabase();
      if (admin) {
        const { data: ownerAuth } = await admin.auth.admin.getUserById(shop.owner_id);
        actors.set(shop.owner_id, String(ownerAuth?.user?.user_metadata?.full_name || ownerAuth?.user?.email || "Owner"));
      }
    }
  }

  const items: ActivityItem[] = [];
  const actorName = (id?: string | null) => {
    if (!id) return "Recorded by: Recorder unavailable";
    if (id === user?.id) return "Recorded by: You";
    const name = actors.get(id);
    return name ? `Recorded by: ${name}` : "Recorded by: Recorder unavailable";
  };
  for (const sale of sales ?? []) {
    const itemsText = (sale.sale_items ?? []).map((item: { quantity: number; name: string }) => `${item.quantity} × ${item.name}`).join(", ");
    const customer = nameOf(sale.customers as { name?: string } | { name?: string }[] | null);
    items.push({
      id: `sale-${sale.id}`,
      type: "sale",
      title: "Sale recorded",
      detail: itemsText || "Sale",
      customer,
      amount: Number(sale.total),
      createdAt: sale.created_at,
      actor: actorName(sale.recorded_by),
    });
    if (sale.status === "voided" && sale.voided_at) {
      items.push({
        id: `void-${sale.id}`,
        type: "void",
        title: "Sale voided",
        detail: itemsText || "Sale",
        customer,
        amount: Number(sale.total),
        createdAt: sale.voided_at,
        actor: actorName(sale.recorded_by),
      });
    }
  }
  for (const expense of expenses ?? []) {
    items.push({
      id: `expense-${expense.id}`,
      type: "expense",
      title: "Expense recorded",
      detail: expense.title,
      customer: null,
      amount: Number(expense.amount),
      createdAt: expense.created_at,
      actor: "Recorder unavailable",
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
      detail: order.items.join(", "),
      customer: order.customer,
      amount: null,
      createdAt: order.createdAt,
      actor: null,
    });
  }
  for (const debt of debts ?? []) {
    if (debt.status === "voided") continue;
    const saleLink = (debt as { sales?: { recorded_by?: string | null } | { recorded_by?: string | null }[] | null }).sales;
    const saleActor = Array.isArray(saleLink) ? saleLink[0]?.recorded_by : saleLink?.recorded_by;
    items.push({
      id: `debt-${debt.id}`,
      type: "debt",
      title: "Debt recorded",
      detail: "",
      customer: nameOf(debt.customers as { name?: string } | { name?: string }[] | null),
      amount: Number(debt.amount),
      createdAt: debt.created_at,
      actor: saleActor ? actorName(saleActor) : "Recorder unavailable",
    });
  }
  for (const payment of payments) {
    const debt = (Array.isArray(payment.debts) ? payment.debts[0] : payment.debts) as { customers?: { name?: string } | { name?: string }[]; sales?: { recorded_by?: string | null } | { recorded_by?: string | null }[] | null } | null;
    const paymentSale = debt?.sales;
    const paymentActor = Array.isArray(paymentSale) ? paymentSale[0]?.recorded_by : paymentSale?.recorded_by;
    items.push({
      id: `payment-${payment.id}`,
      type: "payment",
      title: payment.kind === "initial" ? "Partial sale payment received" : "Debt payment received",
      detail: "",
      customer: nameOf(debt?.customers),
      amount: Number(payment.amount),
      createdAt: payment.created_at,
      actor: paymentActor ? actorName(paymentActor) : "Recorder unavailable",
    });
  }
  for (const product of products ?? []) {
    items.push({
      id: `product-${product.id}`,
      type: "product",
      title: "Product added",
      detail: product.name,
      customer: null,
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
      customer: null,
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
      customer: null,
      amount: null,
      createdAt: member.created_at,
      actor: null,
    });
  }
  const accessEvents = accessEventsResult && "error" in accessEventsResult && accessEventsResult.error ? [] : accessEventsResult?.data ?? [];
  const accessTitle = { paused: "Staff access paused", restored: "Staff access restored", revoked: "Staff access revoked" } as const;
  for (const event of accessEvents) {
    const action = event.action as keyof typeof accessTitle;
    if (!accessTitle[action]) continue;
    items.push({
      id: `access-${event.id}`,
      type: "staff",
      title: accessTitle[action],
      detail: event.staff_name,
      customer: null,
      amount: null,
      createdAt: event.created_at,
      actor: actorName(event.actor_id),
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
