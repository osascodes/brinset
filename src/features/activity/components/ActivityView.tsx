"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ActivityItem, ActivityType } from "@/features/activity/queries";
import { lagosDateKey, lagosDayRange, weekStartKey } from "@/lib/dates";
import ActivityList from "./ActivityList";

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

function matchesType(item: ActivityItem, type: (typeof filters)[number]["id"]) {
  if (type === "all") return true;
  if (type === "sale") return item.type === "sale" || item.type === "void";
  return item.type === type;
}

export default function ActivityView({ items }: { items: ActivityItem[]; today?: number; week?: number }) {
  const [type, setType] = useState<(typeof filters)[number]["id"]>("all");
  const [range, setRange] = useState<(typeof ranges)[number]["id"]>("all");
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(20);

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
        <ActivityList items={filtered} />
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
