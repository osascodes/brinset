"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

type Customer = { id: string; name: string; phone: string | null; owed: number };
type ArchivedCustomer = { id: string; name: string; phone: string | null };

export default function CustomerList({
  customers,
  archived = [],
  showArchived = false,
}: {
  customers: Customer[];
  archived?: ArchivedCustomer[];
  showArchived?: boolean;
}) {
  const [tab, setTab] = useState<"active" | "archived">("active");
  const [query, setQuery] = useState("");
  const viewingArchived = showArchived && tab === "archived";
  const source = viewingArchived ? archived : customers;
  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return source;
    return source.filter((customer) => `${customer.name} ${customer.phone || ""}`.toLowerCase().includes(value));
  }, [source, query]);

  const empty = query
    ? viewingArchived ? "No matching archived customer." : "No matching customer."
    : viewingArchived
      ? "No archived customers. People you archive stay available here."
      : "No customers yet.";

  return (
    <div className="space-y-3">
      {showArchived ? (
        <div role="tablist" aria-label="Customers" className="grid grid-cols-2 gap-1 rounded-2xl bg-zinc-100 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={!viewingArchived}
            className={`h-11 rounded-xl text-sm font-semibold ${!viewingArchived ? "bg-white text-zinc-950 shadow-sm" : "text-zinc-500"}`}
            onClick={() => { setTab("active"); setQuery(""); }}
          >
            Active <span className="tabular-nums">{customers.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewingArchived}
            className={`h-11 rounded-xl text-sm font-semibold ${viewingArchived ? "bg-white text-zinc-950 shadow-sm" : "text-zinc-500"}`}
            onClick={() => { setTab("archived"); setQuery(""); }}
          >
            Archived <span className="tabular-nums">{archived.length}</span>
          </button>
        </div>
      ) : null}
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={viewingArchived ? "Search archived customers" : "Search customers"}
        className="h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm text-zinc-950 outline-none"
      />
      {viewingArchived ? <p className="text-sm text-zinc-500">Hidden from new sales and debts. Their records stay available.</p> : null}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-200 p-6 text-sm text-zinc-500">{empty}</div>
      ) : viewingArchived ? (
        filtered.map((customer) => (
          <Link key={customer.id} href={`/customers/${customer.id}`} className="block rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-4 hover:border-zinc-400">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-semibold text-zinc-950">{customer.name}</h2>
                <p className="mt-1 text-sm text-zinc-500">{customer.phone || "No phone"}</p>
              </div>
              <span className="shrink-0 rounded-full bg-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600">Archived</span>
            </div>
          </Link>
        ))
      ) : (
        filtered.map((customer) => (
          <Link key={customer.id} href={`/customers/${customer.id}`} className="block rounded-2xl border border-zinc-200 bg-white p-4 hover:border-zinc-600">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-zinc-950">{customer.name}</h2>
                <p className="mt-1 text-sm text-zinc-400">{(customer as Customer).phone}</p>
              </div>
              <p className="text-sm text-zinc-600">₦{(customer as Customer).owed.toLocaleString()}</p>
            </div>
          </Link>
        ))
      )}
    </div>
  );
}
