"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { deleteExpenseAction } from "@/features/expenses/actions";
import { actionMessage, showPending } from "@/lib/action-message";

type Cost = { id: string; title: string; detail: string; amount: number; at?: string };

export default function CostList({ costs, todayOnly = false }: { costs: Cost[]; todayOnly?: boolean }) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState(costs);
  const [pendingId, setPendingId] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const removing = useRef(false);
  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return items.filter((cost) => {
      if (todayOnly && cost.at && new Date(cost.at) < start) return false;
      if (!value) return true;
      return `${cost.title} ${cost.detail}`.toLowerCase().includes(value);
    });
  }, [items, query, todayOnly]);

  useEffect(() => {
    if (!todayOnly) return;
    document.getElementById("costs-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [todayOnly]);

  return (
    <div id="costs-list" className="space-y-3">
      {todayOnly ? <h2 className="text-lg font-semibold text-zinc-950">Today's costs</h2> : null}

      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search expenses"
        className="h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm text-zinc-950 outline-none"
      />
      {errorMessage ? <p className="text-sm text-red-400">{errorMessage}</p> : null}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-200 p-6 text-sm text-zinc-500">No matching cost.</div>
      ) : (
        filtered.map((cost) => (
          <div key={cost.id} className="rounded-2xl border border-zinc-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-zinc-950">{cost.title}</h2>
                <p className="mt-1 text-sm text-zinc-500">{cost.detail}</p>
              </div>
              <p className="text-sm text-zinc-950">₦{cost.amount.toLocaleString()}</p>
            </div>
            <button
              type="button"
              disabled={pendingId !== ""}
              onClick={async () => {
                if (removing.current) return;
                removing.current = true;
                showPending(() => {
                  setErrorMessage("");
                  setPendingId(cost.id);
                });
                try {
                  const formData = new FormData();
                  formData.set("id", cost.id);
                  const result = await deleteExpenseAction(formData);
                  if (result?.error) {
                    setErrorMessage(result.error);
                    return;
                  }
                  setItems((current) => current.filter((item) => item.id !== cost.id));
                } catch (error: unknown) {
                  setErrorMessage(actionMessage(error, "Could not remove the cost."));
                } finally {
                  removing.current = false;
                  setPendingId("");
                }
              }}
              className="mt-3 text-sm font-semibold text-red-400 disabled:opacity-60"
            >
              {pendingId === cost.id ? "Removing expense…" : "Remove"}
            </button>
          </div>
        ))
      )}
    </div>
  );
}
