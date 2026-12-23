"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Calendar, CircleCheck, Phone, Plus, Search, Wallet, X } from "lucide-react";
import { DebtForm, PaymentForm } from "@/features/debts/components/DebtForms";
import { debtFilters, debtMatchesFilter, debtMatchesQuery, debtTotals, type DebtFilter } from "@/features/debts/filters";
import { paymentRecordTitle } from "@/features/customers/rules";
import { toast } from "@/components/Toast";
import { lagosDateKey } from "@/lib/dates";

type Payment = {
  id: string;
  amount: number;
  kind: string;
  createdAt: string;
};

type Debt = {
  id: string;
  name: string;
  note: string;
  balance: number;
  amount: number;
  paid: number;
  phone: string | null;
  shop: string;
  status?: string;
  dueDate?: string;
  createdAt: string;
  payments: Payment[];
};

type Customer = { id: string; name: string; phone: string | null };

function naira(value: number) {
  return `₦${Number(value || 0).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
}

function shortDate(value?: string) {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" }).format(date);
}

function initials(name: string) {
  const letters = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || "");
  return letters.join("") || "?";
}

function statusOf(debt: Debt) {
  if (debt.status === "voided") return "voided" as const;
  if (debt.balance <= 0) return "paid" as const;
  if (debt.paid > 0) return "partial" as const;
  return "outstanding" as const;
}

const statusLabel = {
  voided: "Voided",
  paid: "Paid",
  partial: "Partially paid",
  outstanding: "Outstanding",
};

function StatusPill({ debt }: { debt: Debt }) {
  const status = statusOf(debt);
  const tone = {
    voided: "bg-zinc-100 text-zinc-500",
    paid: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200",
    partial: "bg-[#635BFF]/10 text-[#635BFF]",
    outstanding: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-200",
  }[status];
  return <span className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>{statusLabel[status]}</span>;
}

function Progress({ debt }: { debt: Debt }) {
  if (debt.status === "voided" || debt.amount <= 0) return null;
  const ratio = Math.min(1, Math.max(0, debt.paid / debt.amount));
  const paidOff = debt.balance <= 0;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100" aria-hidden="true">
      <div className={`h-full rounded-full ${paidOff ? "bg-emerald-500" : "bg-[#635BFF]"}`} style={{ width: `${Math.max(ratio > 0 ? 6 : 0, ratio * 100)}%` }} />
    </div>
  );
}

export default function DebtList({ debts, customers }: { debts: Debt[]; customers: Customer[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DebtFilter>("outstanding");
  const [source, setSource] = useState(debts);
  const [overrides, setOverrides] = useState<Record<string, Debt>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [paying, setPaying] = useState(false);
  const today = lagosDateKey();
  const dialogRef = useRef<HTMLDivElement>(null);
  if (source !== debts) {
    setSource(debts);
    setOverrides({});
  }
  const items = debts.map((debt) => overrides[debt.id] ?? debt);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (paying) {
        setPaying(false);
        return;
      }
      if (recording) {
        setRecording(false);
        return;
      }
      setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paying, recording]);

  useEffect(() => {
    if (!recording && !paying) return;
    const node = dialogRef.current?.querySelector<HTMLElement>("input, select, button");
    node?.focus();
  }, [recording, paying]);

  const filtered = useMemo(
    () => items.filter((debt) => debtMatchesFilter(debt, filter, today) && debtMatchesQuery(debt, query)),
    [items, query, filter, today],
  );
  const totals = useMemo(() => debtTotals(items), [items]);
  const selected = items.find((debt) => debt.id === selectedId) || null;
  const outstandingCount = items.filter((debt) => debt.status !== "voided" && debt.balance > 0).length;
  const filterLabel = debtFilters.find(([key]) => key === filter)?.[1] || "Debts";

  const applyPayment = (debtId: string, amount: number) => {
    setOverrides((current) => {
      const item = current[debtId] ?? debts.find((debt) => debt.id === debtId);
      if (!item) return current;
      return {
        ...current,
        [debtId]: {
          ...item,
          paid: item.paid + amount,
          balance: Math.max(0, item.balance - amount),
          payments: [{ id: `local-${Date.now()}`, amount, kind: "later", createdAt: new Date().toISOString() }, ...item.payments],
        },
      };
    });
    setPaying(false);
    toast(navigator.onLine ? "Payment recorded" : "Saved on this phone.");
  };

  return (
    <div className={`min-w-0 space-y-5 ${selected ? "lg:pr-[26rem]" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">Debt Ledger</h1>
          <p className="mt-1 text-sm text-zinc-500">Track customer debts and payments.</p>
        </div>
        <button type="button" onClick={() => setRecording(true)} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#635BFF] px-4 text-sm font-semibold text-white hover:bg-[#5146ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] focus-visible:ring-offset-2">
          <Plus className="h-4 w-4" />
          Record Debt
        </button>
      </div>

      <section className="grid gap-3 lg:grid-cols-3" aria-label="Debt summary">
        <article className="rounded-3xl border border-[#E4DEFF] bg-[#F2EFFE] p-4 lg:col-span-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#635BFF]">Total Outstanding</p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-950 tabular-nums">{naira(totals.outstanding)}</p>
              <p className="mt-1 text-xs text-zinc-500">Unpaid customer balances</p>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#635BFF] text-white">
              <Wallet className="h-5 w-5" />
            </span>
          </div>
        </article>
        <div className="grid grid-cols-2 gap-3 lg:contents">
          <article className="rounded-3xl border border-zinc-200 bg-white p-4">
            <p className="text-xs font-medium text-zinc-500">Total Debt Recorded</p>
            <p className="mt-2 text-lg font-bold tracking-tight text-zinc-950 tabular-nums lg:text-2xl">{naira(totals.recorded)}</p>
          </article>
          <article className="rounded-3xl border border-emerald-100 bg-[#EAF8F1] p-4">
            <div className="flex items-center gap-2 text-emerald-700">
              <CircleCheck className="h-4 w-4" />
              <p className="text-xs font-medium">Total Collected</p>
            </div>
            <p className="mt-2 text-lg font-bold tracking-tight text-zinc-950 tabular-nums lg:text-2xl">{naira(totals.collected)}</p>
          </article>
        </div>
      </section>

      <div className="space-y-3">
        <label className="flex h-11 items-center gap-2 rounded-full border border-zinc-200 bg-white px-3">
          <Search className="h-4 w-4 text-zinc-400" />
          <span className="sr-only">Search customers</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search customer name or phone number..."
            className="h-full w-full bg-transparent text-sm text-zinc-950 outline-none placeholder:text-zinc-400"
          />
        </label>
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Debt status">
          {debtFilters.map(([key, label]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(key)}
                className={`h-9 shrink-0 rounded-full px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${active ? "bg-[#635BFF] text-white" : "border border-zinc-200 bg-white text-zinc-600"}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <section className="min-w-0" aria-label="Customer debts">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-zinc-950">Customer debts</h2>
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-200">{outstandingCount} outstanding</span>
        </div>
        {filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-zinc-200 px-4 py-10 text-center text-sm text-zinc-500">
            {query.trim() ? "No customers match that search." : `No ${filterLabel.toLowerCase()} debts.`}
          </div>
        ) : (
          <>
            <div className="space-y-3 lg:hidden">
              {filtered.map((debt) => (
                <button key={debt.id} type="button" onClick={() => setSelectedId(debt.id)} className="w-full rounded-3xl border border-zinc-200 bg-white p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#635BFF]/10 text-sm font-semibold text-[#635BFF]">{initials(debt.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                      <span className="block truncate font-semibold text-zinc-950">{debt.name}</span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-zinc-950">{naira(debt.amount)}</span>
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2 text-xs text-zinc-500">
                        <span className="truncate">{debt.phone || "No phone"}</span>
                        {debt.status !== "voided" && debt.paid > 0 ? <span className={debt.balance > 0 ? "text-amber-600" : "text-emerald-600"}>{naira(debt.paid)} paid</span> : <StatusPill debt={debt} />}
                      </span>
                      <span className="mt-1 block text-xs text-zinc-400">{shortDate(debt.createdAt)}{debt.status !== "voided" && debt.dueDate ? (debt.balance > 0 && debt.dueDate < today ? " · Overdue" : ` · Due ${shortDate(debt.dueDate)}`) : ""}</span>
                    </span>
                  </div>
                  {debt.status !== "voided" && debt.balance > 0 ? (
                    <span className="mt-3 block space-y-2">
                      <Progress debt={debt} />
                      <span className="flex items-center justify-between text-xs text-zinc-500">
                        <span>Remaining balance</span>
                        <span className="font-semibold text-zinc-950 tabular-nums">{naira(debt.balance)}</span>
                      </span>
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            <div className="hidden overflow-hidden rounded-3xl border border-zinc-200 bg-white lg:block">
              <table className="w-full table-fixed text-left text-sm">
                <thead className="border-b border-zinc-100 text-xs text-zinc-500">
                  <tr>
                    <th className="w-[34%] px-4 py-3 font-medium">Customer</th>
                    <th className="w-[16%] px-3 py-3 font-medium">Amount</th>
                    <th className="w-[16%] px-3 py-3 font-medium">Paid</th>
                    <th className="px-3 py-3 font-medium">Outstanding</th>
                    <th className="w-[18%] px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((debt) => (
                    <tr key={debt.id} className="border-b border-zinc-100 last:border-0">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => setSelectedId(debt.id)} className="flex w-full min-w-0 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#635BFF]/10 text-xs font-semibold text-[#635BFF]">{initials(debt.name)}</span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-zinc-950">{debt.name}</span>
                            <span className="block truncate text-xs text-zinc-500">{debt.phone || "No phone"} · {shortDate(debt.createdAt)}</span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-3 font-semibold tabular-nums text-zinc-950">{naira(debt.amount)}</td>
                      <td className={`px-3 py-3 tabular-nums ${debt.paid > 0 && debt.balance > 0 ? "text-amber-600" : debt.balance <= 0 && debt.status !== "voided" ? "text-emerald-600" : "text-zinc-500"}`}>{naira(debt.paid)}</td>
                      <td className="px-3 py-3">
                        <div className="space-y-1.5">
                          <p className="font-semibold tabular-nums text-zinc-950">{debt.status === "voided" ? "—" : naira(debt.balance)}</p>
                          <Progress debt={debt} />
                        </div>
                      </td>
                      <td className="px-4 py-3"><StatusPill debt={debt} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {selected ? (
        <aside
          className="fixed inset-0 z-50 flex flex-col bg-white lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[26rem] lg:border-l lg:border-zinc-200 lg:shadow-xl"
          role="dialog"
          aria-labelledby="debt-detail-title"
        >
            <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3">
              <button type="button" onClick={() => setSelectedId(null)} className="inline-flex h-10 items-center gap-1 rounded-full px-2 text-sm font-medium text-zinc-600 lg:hidden">
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <p className="text-sm font-medium text-zinc-500">Customer debt</p>
              <button type="button" onClick={() => setSelectedId(null)} className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-100" aria-label="Close details">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5">
              <div className="flex items-start gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#635BFF]/10 font-semibold text-[#635BFF]">{initials(selected.name)}</span>
                <div className="min-w-0">
                  <h2 id="debt-detail-title" className="truncate text-xl font-semibold text-zinc-950">{selected.name}</h2>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-zinc-500"><Phone className="h-3.5 w-3.5" />{selected.phone || "No phone number"}</p>
                </div>
              </div>
              <StatusPill debt={selected} />
              <dl className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-zinc-50 p-3">
                  <dt className="text-xs text-zinc-500">Original debt</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-zinc-950">{naira(selected.amount)}</dd>
                </div>
                <div className="rounded-2xl bg-zinc-50 p-3">
                  <dt className="text-xs text-zinc-500">Amount paid</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-zinc-950">{naira(selected.paid)}</dd>
                </div>
                <div className="col-span-2 rounded-2xl bg-[#F2EFFE] p-3">
                  <dt className="text-xs text-[#635BFF]">Outstanding balance</dt>
                  <dd className="mt-1 text-xl font-bold tabular-nums text-zinc-950">{selected.status === "voided" ? "Voided" : naira(selected.balance)}</dd>
                </div>
              </dl>
              <div className="space-y-2 text-sm text-zinc-600">
                <p className="flex items-center gap-2"><Calendar className="h-4 w-4 text-zinc-400" />Recorded {shortDate(selected.createdAt)}</p>
                <p>{selected.dueDate ? `Due ${shortDate(selected.dueDate)}` : "No due date"}</p>
                {selected.note ? <p>Note: {selected.note}</p> : null}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-950">Payment history</h3>
                {selected.payments.length === 0 ? (
                  <p className="mt-2 text-sm text-zinc-500">No payments yet.</p>
                ) : (
                  <ol className="mt-3 space-y-2">
                    {selected.payments.map((payment) => (
                      <li key={payment.id} className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-100 px-3 py-2.5">
                        <span>
                          <span className="block text-sm font-medium text-zinc-950">{paymentRecordTitle(payment.kind)}</span>
                          <span className="block text-xs text-zinc-500">{shortDate(payment.createdAt)}</span>
                        </span>
                        <span className="text-sm font-semibold tabular-nums text-zinc-950">{naira(payment.amount)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              {selected.status !== "voided" && selected.balance > 0 && selected.phone ? (
                <a
                  href={`https://wa.me/${selected.phone.replace(/\D/g, "").replace(/^0/, "234")}?text=${encodeURIComponent(`Hi ${selected.name}, this is a reminder from ${selected.shop}. You still owe NGN ${selected.balance.toLocaleString("en-NG")}.`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-11 items-center justify-center rounded-full border border-zinc-200 px-4 text-sm font-semibold text-zinc-950"
                >
                  Remind on WhatsApp
                </a>
              ) : null}
            </div>
            {selected.status !== "voided" && selected.balance > 0 ? (
              <div className="border-t border-zinc-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <button type="button" onClick={() => setPaying(true)} className="h-11 w-full rounded-full bg-[#635BFF] text-sm font-semibold text-white hover:bg-[#5146ff]">
                  Record Payment
                </button>
              </div>
            ) : null}
          </aside>
      ) : null}

      {recording ? (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setRecording(false)}>
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="record-debt-title" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 id="record-debt-title" className="text-lg font-semibold text-zinc-950">Record debt</h2>
              <button type="button" onClick={() => setRecording(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <DebtForm customers={customers} onRecorded={() => { setRecording(false); toast("Debt recorded"); }} />
          </div>
        </div>
      ) : null}

      {paying && selected && selected.status !== "voided" && selected.balance > 0 ? (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setPaying(false)}>
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="record-payment-title" className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 id="record-payment-title" className="text-lg font-semibold text-zinc-950">Record payment</h2>
                <p className="text-sm text-zinc-500">{selected.name} still owes {naira(selected.balance)}.</p>
              </div>
              <button type="button" onClick={() => setPaying(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <PaymentForm variant="stack" debtId={selected.id} name={selected.name} balance={selected.balance} onPaid={(amount) => applyPayment(selected.id, amount)} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
