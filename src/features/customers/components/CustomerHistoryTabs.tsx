"use client";

import { useState, type ReactNode } from "react";

export default function CustomerHistoryTabs({
  purchaseCount,
  debtCount,
  purchases,
  debts,
}: {
  purchaseCount: number;
  debtCount: number;
  purchases: ReactNode;
  debts: ReactNode;
}) {
  const [tab, setTab] = useState<"purchases" | "debts">("purchases");
  const selected = "bg-white text-zinc-950 shadow-sm";
  const idle = "text-zinc-500";

  return (
    <div className="mt-8">
      <div role="tablist" aria-label="Customer history" className="grid grid-cols-2 gap-1 rounded-2xl bg-zinc-100 p-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "purchases"}
          className={`h-11 rounded-xl text-sm font-semibold active:opacity-80 ${tab === "purchases" ? selected : idle}`}
          onClick={() => setTab("purchases")}
        >
          Purchases <span className="tabular-nums">{purchaseCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "debts"}
          className={`h-11 rounded-xl text-sm font-semibold active:opacity-80 ${tab === "debts" ? selected : idle}`}
          onClick={() => setTab("debts")}
        >
          Debts <span className="tabular-nums">{debtCount}</span>
        </button>
      </div>
      <div className="mt-3" role="tabpanel">
        {tab === "purchases" ? purchases : debts}
      </div>
    </div>
  );
}
