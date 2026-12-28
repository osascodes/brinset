import { redirect } from "next/navigation";
import Link from "next/link";
import CtaArrow from "@/components/CtaArrow";
import { getAuthState } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import { getAnalytics } from "@/features/analytics/queries";
import { allowsFeature } from "@/features/billing/policy";
import { readAccessDecision } from "@/features/billing/gate";
import SavedStats from "@/features/analytics/components/SavedStats";
import SalesOverview from "@/features/analytics/components/SalesOverview";
import ExpenseDonut from "@/features/analytics/components/ExpenseDonut";
import { BarChart2, CalendarRange, ReceiptText, Scale, TrendingUp, Wallet } from "lucide-react";
import { analyticsChartsGridClass, analyticsSummaryGridClass } from "@/features/analytics/summary-layout";
import { chartRangeLabel } from "@/features/analytics/range-label";

// Helper: compute a capped period-over-period % change.
// Revenue/profit: green when positive, red when negative.
// Costs: green when negative (costs fell), red when positive (costs rose).
// Caps zero-baseline spikes cleanly.
function pct(current: number, previous: number): number | null {
  if (previous === 0) {
    return null;
  }
  const raw = Math.round(((current - previous) / previous) * 100);
  return Math.max(-999, Math.min(999, raw));
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; range?: string }> }) {
  const { offline } = await getAuthState();
  let business = null;
  try {
    business = await getCurrentBusiness();
  } catch {
    business = null;
  }
  if (!business) {
    if (!offline) {
      const { user } = await getAuthState();
      if (user) redirect("/onboarding");
      redirect("/login");
    }
    return <SavedStats offline />;
  }
  if (business.role !== "owner") redirect("/dashboard");
  const access = await readAccessDecision(business.id);
  if (access && !allowsFeature(access, "analytics")) {
    return (
      <main className="px-4 py-8 md:px-8">
        <div className="mx-auto max-w-xl rounded-2xl border border-zinc-200 bg-white p-6">
          <h1 className="text-2xl font-semibold text-zinc-950">Analytics is on Pro</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-600">{access.restricted ? access.reason : "Home still shows basic sales numbers. Full analytics is part of Pro."}</p>
          <Link href="/billing" className="mt-5 inline-flex h-11 items-center rounded-lg bg-[#635BFF] px-4 text-sm font-semibold text-white">Review billing</Link>
        </div>
      </main>
    );
  }

  const params = await searchParams;
  const analytics = await getAnalytics(params.from, params.to, params.range);
  const left = analytics.netProfit;
  const prevLeft = analytics.prevNetProfit;

  // Upgrade 4 — Real period-over-period % on all 4 cards
  // For costs: green = cost decreased (good), red = cost increased (bad)
  const weekSalesPct = pct(analytics.weekSales, analytics.prevWeekSales);
  const monthSalesPct = pct(analytics.monthSales, analytics.prevMonthSales);
  const weekCostsPct = pct(analytics.weekCosts, analytics.prevWeekCosts);
  const leftPct = pct(left, prevLeft);
  const collectedPct = pct(analytics.collectedThisWeek || 0, analytics.prevCollectedThisWeek || 0);
  const debtPct = analytics.prevOutstandingDebts === null
    ? null
    : pct(analytics.outstandingDebts || 0, analytics.prevOutstandingDebts);

  // Appearance config per card (Natural case title, matching icons from mockup 1)
  const cards = [
    {
      label: "Sales this week",
      value: analytics.weekSales,
      tone: "text-[#635BFF]",
      Icon: BarChart2,
      pct: weekSalesPct,
      note: "",
      pctColor: (v: number) => (v >= 0 ? "text-emerald-600" : "text-rose-600"),
      pctArrow: (v: number) => (v >= 0 ? "↑" : "↓"),
    },
    {
      label: "Sales this month",
      value: analytics.monthSales,
      tone: "text-[#635BFF]",
      Icon: CalendarRange,
      pct: monthSalesPct,
      note: "",
      pctColor: (v: number) => (v >= 0 ? "text-emerald-600" : "text-rose-600"),
      pctArrow: (v: number) => (v >= 0 ? "↑" : "↓"),
    },
    {
      label: "Net profit this week",
      value: left,
      tone: "text-emerald-600",
      Icon: TrendingUp,
      pct: leftPct,
      note: "",
      pctColor: (v: number) => (v >= 0 ? "text-emerald-600" : "text-rose-600"),
      pctArrow: (v: number) => (v >= 0 ? "↑" : "↓"),
    },
    {
      label: "Expenses this week",
      value: analytics.weekCosts,
      tone: "text-amber-600",
      Icon: ReceiptText,
      pct: weekCostsPct,
      note: "",
      pctColor: (v: number) => (v <= 0 ? "text-emerald-600" : "text-rose-600"),
      pctArrow: (v: number) => (v >= 0 ? "↑" : "↓"),
    },
    {
      label: "Money collected this week",
      value: analytics.collectedThisWeek || 0,
      tone: "text-[#635BFF]",
      Icon: Wallet,
      pct: collectedPct,
      note: "",
      pctColor: (v: number) => (v >= 0 ? "text-emerald-600" : "text-rose-600"),
      pctArrow: (v: number) => (v >= 0 ? "↑" : "↓"),
    },
    {
      label: "Outstanding debts",
      value: analytics.outstandingDebts || 0,
      tone: "text-amber-600",
      Icon: Scale,
      pct: debtPct,
      note: "",
      pctColor: (v: number) => (v > 0 ? "text-rose-600" : "text-emerald-600"),
      pctArrow: (v: number) => (v > 0 ? "↑" : "↓"),
    },
  ];

  const insightDays = analytics.weekDays?.length ? analytics.weekDays : analytics.days;
  const bestDay = insightDays.reduce((best, day) => day.total > best.total ? day : best, insightDays[0] || { label: "", total: 0 });
  const topShown = analytics.topProducts.slice(0, 5);
  const topMax = Math.max(...topShown.map((item) => item.quantity), 1);
  const productQuery = new URLSearchParams();
  if (params.range) productQuery.set("range", params.range);
  if (params.from) productQuery.set("from", params.from);
  if (params.to) productQuery.set("to", params.to);
  const productHref = `/analytics/products${productQuery.toString() ? `?${productQuery}` : ""}`;

  return (
    <>
      <SavedStats
        snapshot={{
          name: business.name,
          weekSales: analytics.weekSales,
          monthSales: analytics.monthSales,
          weekCosts: analytics.weekCosts,
          days: analytics.days,
          topProducts: analytics.topProducts,
          lowStock: analytics.lowStock,
          expenseBreakdown: analytics.expenseSlices,
          expenseRangeLabel: chartRangeLabel(analytics.chartRange || "7", analytics.chartFrom, analytics.chartTo),
        }}
      />
    <main className="w-full overflow-x-hidden px-4 py-6 pb-24 md:px-8">
      <div className="mx-auto w-full max-w-5xl min-w-0">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-semibold">Analytics</h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-[#737373]">Understand your business performance</p>
          </div>

        </div>

        <div className={analyticsSummaryGridClass}>
          {cards.map((card) => {
            const Icon = card.Icon;
            return (
              <div key={card.label} className="analytics-card min-w-0 rounded-2xl border border-zinc-100 bg-[#F4F4F9] p-4 dark:border-[#222222] dark:bg-[#141414]">
                <div className="flex items-center gap-2">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/80 shadow-sm dark:bg-[#0D0D0D] ${card.tone}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <p className="analytics-heading text-xs font-medium leading-4 text-zinc-600 dark:text-[#A3A3A3]">{card.label}</p>
                </div>
                <p className="analytics-figure mt-2 break-words text-xl font-bold text-zinc-900 dark:text-white">₦{Number(card.value).toLocaleString()}</p>
                {card.label === "Net profit this week" && analytics.missingCostUnits > 0 ? (
                  <p className="mt-1.5 text-xs font-medium text-amber-700">⚠ {analytics.missingCostUnits === 1 ? "1 item missing cost" : `${analytics.missingCostUnits} items missing cost`}</p>
                ) : card.note ? (
                  <p className="mt-1.5 text-xs text-zinc-500">{card.note}</p>
                ) : card.pct !== null ? (
                  <p className={`mt-1.5 flex items-center gap-0.5 text-xs font-semibold ${card.pctColor(card.pct)}`}>
                    <span className="text-sm leading-none">{card.pctArrow(card.pct)}</span>
                    <span>{Math.abs(card.pct)}%</span>
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-zinc-400 dark:text-[#737373]">No prior data</p>
                )}
              </div>
            );
          })}
        </div>

        <div className={analyticsChartsGridClass}>
          <SalesOverview days={analytics.chartDays} from={analytics.chartFrom} to={analytics.chartTo} range={analytics.chartRange || "7"} />
          <ExpenseDonut slices={analytics.expenseSlices} rangeLabel={chartRangeLabel(analytics.chartRange || "7", analytics.chartFrom, analytics.chartTo)} />
        </div>

        {/* Top-selling products — immediately visible after compact chart */}
        <section className="analytics-card mt-4 rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold dark:text-[#A3A3A3]">Top-selling products</h2>
            <a href={productHref} className="inline-flex items-center gap-1 text-sm font-medium text-[#635BFF]">View all <CtaArrow /></a>
          </div>
          <div className="mt-3 space-y-4">
            {topShown.length === 0 ? (
              <p className="text-sm text-zinc-500">No sales yet.</p>
            ) : (
              topShown.map((product) => (
                <div key={product.name} className="flex items-center gap-3">
                  {product.image ? (
                    <img src={product.image} alt="" className="h-10 w-10 rounded-xl object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#635BFF]/10 text-xs font-semibold text-[#635BFF]">{product.name.slice(0, 1)}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <p className="truncate font-medium">{product.name}</p>
                      <p className="shrink-0 text-zinc-500">{product.quantity} sold</p>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-100">
                      <div className="h-full rounded-full bg-[#635BFF]" style={{ width: `${Math.round((product.quantity / topMax) * 100)}%` }} />
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="analytics-surface mt-4 rounded-lg bg-[#635BFF]/10 p-4 dark:bg-[#141414]">
          <p className="font-semibold">Recent insights</p>
          <p className="mt-1 text-sm text-zinc-600 dark:text-[#A3A3A3]">{bestDay.total > 0 ? `Your strongest day this week is ${bestDay.label}, with ₦${bestDay.total.toLocaleString()} in sales.` : "Record a few sales this week and the strongest day will show here."}</p>
        </section>

        <section className="analytics-card mt-4 rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
          <h2 className="font-semibold dark:text-[#A3A3A3]">Low stock</h2>
          <div className="mt-3 space-y-3">
            {analytics.lowStock.length === 0 ? (
              <p className="text-sm text-zinc-500">Nothing is low.</p>
            ) : (
              analytics.lowStock.map((product) => (
                <div key={product.name} className="flex items-center justify-between">
                  <p className="text-sm font-medium">{product.name}</p>
                  <p className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-700">{product.stock} left</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
      <style>{`@keyframes barRise { from { transform: scaleY(0.15); opacity: 0.3; } to { transform: scaleY(1); opacity: 1; } }`}</style>
    </main>
    </>
  );
}
