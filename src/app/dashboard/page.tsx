import { getCurrentUser } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import { getLowStockCount, getLowStock, getProducts } from "@/features/inventory/queries";
import { getTodaySalesTotal, getTodaySales, getTodayProfit } from "@/features/sales/queries";
import { getDebtsDue, getDebtsOwed, getRecentDebts, getRecentDebtPayments } from "@/features/debts/queries";
import { getTodayExpenses, getTodayCosts } from "@/features/expenses/queries";
import { getOrdersToDo } from "@/features/orders/queries";
import { redirect } from "next/navigation";
import LiveRefresh from "@/components/LiveRefresh";
import SavedHome from "@/features/dashboard/components/SavedHome";
import JoinSuccessModal from "@/features/dashboard/components/JoinSuccessModal";
import RestoredNotice from "@/features/dashboard/components/RestoredNotice";
import { MerchantWelcomeModal } from "@/features/dashboard/components/MerchantWelcome";
import { getAlertCount } from "@/features/notifications/queries";
import { lagosDateKey, resolveDayKey } from "@/lib/dates";
import { netProfit } from "@/features/finance/math";

function money(value: number) {
  const amount = Number(value) || 0;
  return `₦${amount.toLocaleString()}`;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ date?: string; joined?: string; role?: string; welcome?: string; restored?: string }> }) {
  const params = await searchParams;
  const dateValue = resolveDayKey(params.date);
  const isToday = dateValue === lagosDateKey(new Date());
  const dateLabel = isToday ? "Today" : new Date(`${dateValue}T12:00:00Z`).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
  const user = await getCurrentUser();
  let business = null;
  try {
    business = await getCurrentBusiness();
  } catch {
    business = null;
  }

  if (!business) {
    if (!user) return <SavedHome offline />;
    redirect("/start");
  }

  const isOwner = business.role === "owner";
  let lowStock = 0;
  let salesToday = 0;
  let debtsDue = 0;
  let costsToday = 0;
  let todayProfit = { revenue: 0, cogs: 0, missingUnits: 0 };
  let ordersToDo: { id: string; customer: string; items: string[]; status: string; createdAt: string; number: string }[] = [];
  let lowItems: { id: string; name: string; stock: number }[] = [];
  let owed: { id: string; name: string; left: number }[] = [];
  let todaySales: { id: string; total: number; items: string; createdAt?: string }[] = [];
  let todayCosts: { id: string; title: string; amount: number; createdAt?: string }[] = [];
  let recentDebts: { id: string; name: string; amount: number; createdAt: string }[] = [];
  let recentPayments: { id: string; name: string; amount: number; createdAt: string }[] = [];
  try {
    const [stock, sales, debts, costs, orders, lows, due, todays, costItems, debtItems, paymentItems, profit] = await Promise.all([
      getLowStockCount(),
      getTodaySalesTotal(dateValue),
      getDebtsDue(),
      isOwner ? getTodayExpenses(dateValue) : Promise.resolve(0),
      getOrdersToDo(),
      getLowStock(),
      getDebtsOwed(),
      getTodaySales(dateValue),
      isOwner ? getTodayCosts(dateValue) : Promise.resolve([]),
      getRecentDebts(),
      getRecentDebtPayments(),
      getTodayProfit(dateValue),
    ]);
    todayProfit = profit;
    lowStock = stock;
    salesToday = sales;
    debtsDue = debts;
    costsToday = costs;
    ordersToDo = orders;
    lowItems = lows;
    owed = due;
    todaySales = todays;
    todayCosts = costItems;
    recentDebts = debtItems;
    recentPayments = paymentItems;
  } catch {
    lowStock = 0;
    salesToday = 0;
    debtsDue = 0;
    costsToday = 0;
    ordersToDo = [];
    lowItems = [];
    owed = [];
    todaySales = [];
    todayCosts = [];
  }

  const leftToday = netProfit(todayProfit.revenue, todayProfit.cogs, costsToday);
  const missingToday = todayProfit.missingUnits;
  const name = (user?.user_metadata?.full_name as string | undefined) || user?.email || "there";
  const salesLabel = isToday ? "Sales today" : `Sales ${dateLabel}`;
  const costsLabel = isToday ? "Expenses today" : `Expenses ${dateLabel}`;
  const leftLabel = isToday ? "Net profit today" : `Net profit ${dateLabel}`;
  const missingNote = missingToday === 1 ? "⚠ 1 item missing cost" : missingToday > 1 ? `⚠ ${missingToday} items missing cost` : "";
  const stats = isOwner
    ? [
        [salesLabel, money(salesToday)],
        [costsLabel, money(costsToday)],
        [leftLabel, money(leftToday), missingNote],
        ["Outstanding debts", money(debtsDue)],
        ["Low stock", lowStock === 1 ? "1 item" : `${lowStock} items`],
        ["Orders to do", String(ordersToDo.length)],
      ]
    : [
        [salesLabel, money(salesToday)],
        ["Outstanding debts", money(debtsDue)],
        ["Low stock", lowStock === 1 ? "1 item" : `${lowStock} items`],
        ["Orders to do", String(ordersToDo.length)],
      ];

  const unreadAlerts = isOwner ? await getAlertCount() : 0;
  let guide = null;
  let welcomeSeen = false;
  if (isOwner) {
    const products = await getProducts().catch(() => []);
    const supabase = await (await import("@/lib/supabase/server")).createServerSupabase();
    const { count } = await supabase.from("staff_members").select("id", { count: "exact", head: true }).eq("business_id", business.id);
    const storefrontParts = [business.logo_url, business.hero_url, business.store_headline, business.store_description].filter(Boolean).length;
    const { data: flags } = await supabase.from("businesses").select("guide_dismissed_at, guide_completed_at, welcome_seen_at").eq("id", business.id).maybeSingle();
    const done = products.length > 0 && storefrontParts >= 2;
    const dismissedEarly = Boolean(flags?.guide_dismissed_at);
    const acknowledged = Boolean(flags?.guide_completed_at);
    guide = acknowledged || (dismissedEarly && !done) ? null : {
      hasProducts: products.length > 0,
      hasStorefront: storefrontParts >= 2,
      hasStaff: (count || 0) > 0,
    };
    welcomeSeen = Boolean(flags?.welcome_seen_at);
  }

  return (
    <>
    <LiveRefresh />
    <RestoredNotice show={params.restored === "1"} />
    {params.joined && business.role !== "owner" && params.joined === business.name ? <JoinSuccessModal shop={business.name} role={params.role || business.role || "Sales"} /> : null}
    {params.welcome === "1" && business.role === "owner" && !welcomeSeen ? <MerchantWelcomeModal shop={business.name} /> : null}
    <SavedHome
      unreadAlerts={unreadAlerts}
      guide={guide}
      snapshot={{
        category: business.category,
        name: business.name,
        welcome: `Welcome, ${name}`,
        role: business.role || "unknown",
        logoUrl: business.logo_url || "",
        avatarUrl: (user?.user_metadata?.avatar_url as string | undefined) || "",
        email: user?.email || "",
        dateValue,
        dateLabel,
        stats: stats as [string, string, string?][],
        needs: ordersToDo.map((order) => ({
          id: order.id,
          title: order.customer,
          detail: order.items.join(", "),
          status: order.status,
          createdAt: order.createdAt,
          number: order.number,
        })),
        low: lowItems,
        owed,
        today: todaySales,
        costs: todayCosts,
        debts: recentDebts,
        payments: recentPayments,
      }}
    />
    </>
  );
}
