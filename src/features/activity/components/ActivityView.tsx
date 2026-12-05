"use client";

import { useMemo, useState } from "react";
import { Box, ChevronDown, HandCoins, Receipt, ShoppingBag, ShoppingCart, UserPlus, Users, Wallet, XCircle } from "lucide-react";
import type { ActivityItem, ActivityType } from "@/features/activity/queries";
import { formatLagosTime, lagosDateKey, lagosDayRange, weekStartKey } from "@/lib/dates";

const filters: { id: "all" | ActivityType; label: string }[] = [
  { id: "all", label: "All activity" },
  { id: "sale", label: "Sales" },
  { id: "payment", label: "Payments" },
  { id: "debt", label: "Debts" },
  { id: "expense", label: "Expenses" },
  { id: "product", label: "Products" },
  { id: "order", label: "Orders" },
  { id: "customer", label: "Customers" },
  { id: "staff", label: "Staff" },
];

const ranges = [
  { id: "all", label: "All dates" },
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
] as const;

function iconFor(type: ActivityType) {
  if (type === "sale") return { Icon: ShoppingCart, wrap: "bg-emerald-500/15 text-emerald-600" };
  if (type === "void") return { Icon: XCircle, wrap: "bg-rose-500/15 text-rose-500" };
  if (type === "payment") return { Icon: Wallet, wrap: "bg-[#635BFF]/15 text-[#635BFF]" };
  if (type === "debt") return { Icon: HandCoins, wrap: "bg-amber-500/15 text-amber-500" };
  if (type === "expense") return { Icon: Receipt, wrap: "bg-rose-500/15 text-rose-500" };
  if (type === "product") return { Icon: Box, wrap: "bg-emerald-500/15 text-emerald-500" };
  if (type === "order") return { Icon: ShoppingBag, wrap: "bg-[#635BFF]/15 text-[#635BFF]" };
  if (type === "customer") return { Icon: UserPlus, wrap: "bg-sky-500/15 text-sky-500" };
  return { Icon: Users, wrap: "bg-zinc-500/15 text-zinc-400" };
}

function matchesType(item: ActivityItem, type: (typeof filters)[number]["id"]) {
  if (type === "all") return true;
  if (type === "sale") return item.type === "sale" || item.type === "void";
  return item.type === type;
}

function dayLabel(value: string) {
  const key = lagosDateKey(new Date(value));
  const today = lagosDateKey(new Date());
  const yesterday = lagosDateKey(new Date(Date.now() - 86400000));
  const time = formatLagosTime(value);
  if (key === today) return `Today, ${time}`;
  if (key === yesterday) return `Yesterday, ${time}`;
  const date = new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
  return `${date}, ${time}`;
}

function groupLabel(value: string) {
  const key = lagosDateKey(new Date(value));
  const today = lagosDateKey(new Date());
  const yesterday = lagosDateKey(new Date(Date.now() - 86400000));
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return new Date(value).toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
}

export default function ActivityView({ items }: { items: ActivityItem[]; today?: number; week?: number }) {
  const [type, setType] = useState<(typeof filters)[number]["id"]>("all");
  const [range, setRange] = useState<(typeof ranges)[number]["id"]>("all");
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(20);
  const resetVisible = () => setVisible(20);

  const categoryItems = useMemo(() => items.filter((item) => matchesType(item, type)), [items, type]);

  const counts = useMemo(() => {
    const todayKey = lagosDateKey(new Date());
    const weekStart = lagosDayRange(weekStartKey(todayKey)).start;
    return {
      today: categoryItems.filter((item) => lagosDateKey(new Date(item.createdAt)) === todayKey).length,
      week: categoryItems.filter((item) => new Date(item.createdAt) >= weekStart).length,
    };
  }, [categoryItems]);

  const filteredAll = useMemo(() => {
    const todayKey = lagosDateKey(new Date());
    const monthKey = todayKey.slice(0, 7);
    const weekStart = lagosDayRange(weekStartKey(todayKey)).start;
    return categoryItems.filter((item) => {
      const key = lagosDateKey(new Date(item.createdAt));
      if (range === "today") return key === todayKey;
      if (range === "week") return new Date(item.createdAt) >= weekStart;
      if (range === "month") return key.startsWith(monthKey);
      return true;
    });
  }, [categoryItems, range]);
  const filtered = filteredAll.slice(0, visible);
  const hasMore = filteredAll.length > visible;

  const groups = filtered.reduce<{ label: string; items: ActivityItem[] }[]>((list, item) => {
    const label = groupLabel(item.createdAt);
    const current = list[list.length - 1];
    if (!current || current.label !== label) list.push({ label, items: [item] });
    else current.items.push(item);
    return list;
  }, []);

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold">Activity</h1>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="inline-flex items-center gap-1 rounded-full bg-[#635BFF]/10 px-3 py-1 text-xs font-semibold text-[#635BFF] dark:bg-[#635BFF]/20"
          aria-expanded={open}
        >
          {filters.find((item) => item.id === type)?.label}
          <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      <p className="mt-1 text-sm text-zinc-500 dark:text-[#A3A3A3]">A record of what's happening in your business.</p>
      {open ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => { setType(item.id); setOpen(false); setVisible(20); }}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${type === item.id ? "bg-[#635BFF]/10 text-[#635BFF] dark:bg-[#635BFF]/20" : "bg-zinc-100 text-zinc-600 dark:bg-[#141414] dark:text-[#A3A3A3]"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-zinc-100 p-3 dark:bg-[#141414]">
          <p className="text-sm text-zinc-500 dark:text-[#A3A3A3]">Today</p>
          <p className="mt-1 text-xl font-semibold">{counts.today} {counts.today === 1 ? "activity" : "activities"}</p>
        </div>
        <div className="rounded-xl bg-zinc-100 p-3 dark:bg-[#141414]">
          <p className="text-sm text-zinc-500 dark:text-[#A3A3A3]">This week</p>
          <p className="mt-1 text-xl font-semibold">{counts.week} {counts.week === 1 ? "activity" : "activities"}</p>
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Recent history</h2>
        <select value={range} onChange={(event) => { setRange(event.target.value as typeof range); setVisible(20); }} className="bg-transparent text-right text-sm text-zinc-500 outline-none dark:text-[#A3A3A3]">
          {ranges.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </div>
      <div className="mt-2">
        {groups.length === 0 ? (
          <p className="py-6 text-sm text-zinc-500 dark:text-[#737373]">No activity for this filter.</p>
        ) : groups.map((group) => (
          <section key={group.label} className="mt-4">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-[#737373]">{group.label}</p>
            <div className="divide-y divide-zinc-100 dark:divide-[#222222]">
              {group.items.map((item) => {
                const { Icon, wrap } = iconFor(item.type);
                const incoming = item.type === "sale" || item.type === "payment";
                return (
                  <div key={item.id} className="flex items-start gap-3 py-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${wrap}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{item.title}</p>
                      {item.customer ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">Customer: {item.customer}</p> : null}
                      {item.actor ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">{item.actor}</p> : null}
                      {item.detail && (item.type === "sale" || item.type === "void") ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">Items: {item.detail}</p> : null}
                      {item.detail && item.type !== "sale" && item.type !== "void" ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">{item.detail}</p> : null}
                      {item.amount !== null ? (
                        <p className={`mt-1 text-sm font-semibold ${incoming ? "text-emerald-500" : "text-zinc-500 dark:text-[#A3A3A3]"}`}>₦{item.amount.toLocaleString()}</p>
                      ) : null}
                      <p className="mt-0.5 text-xs text-zinc-400 dark:text-[#737373]">{dayLabel(item.createdAt)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {hasMore ? (
        <button
          type="button"
          onClick={() => setVisible((value) => value + 20)}
          className="mt-4 w-full rounded-lg border border-zinc-200 py-2 text-sm font-semibold text-[#635BFF] dark:border-[#222222]"
        >
          Load more activities
        </button>
      ) : null}
    </div>
  );
}
