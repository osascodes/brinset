export type DebtFilter = "all" | "outstanding" | "today" | "overdue" | "paid" | "voided";

export const debtFilters: [DebtFilter, string][] = [
  ["all", "All"],
  ["outstanding", "Outstanding"],
  ["today", "Due Today"],
  ["overdue", "Overdue"],
  ["paid", "Paid"],
  ["voided", "Voided"],
];

type Filterable = {
  status?: string;
  balance: number;
  dueDate?: string;
};

export function debtMatchesFilter(debt: Filterable, filter: DebtFilter, today: string) {
  const voided = debt.status === "voided";
  const outstanding = !voided && debt.balance > 0;
  if (filter === "outstanding") return outstanding;
  if (filter === "today") return outstanding && debt.dueDate === today;
  if (filter === "overdue") return Boolean(outstanding && debt.dueDate && debt.dueDate < today);
  if (filter === "paid") return !voided && debt.balance <= 0;
  if (filter === "voided") return voided;
  return true;
}

export function debtMatchesQuery(debt: { name: string; note: string; phone: string | null }, query: string) {
  const value = query.trim().toLowerCase();
  if (!value) return true;
  const digits = value.replace(/\D/g, "");
  const phone = (debt.phone || "").replace(/\D/g, "");
  if (`${debt.name} ${debt.note} ${debt.phone || ""}`.toLowerCase().includes(value)) return true;
  return Boolean(digits && phone.includes(digits));
}

export function debtTotals(debts: { status?: string; amount: number; paid: number; balance: number }[]) {
  return debts.reduce(
    (totals, debt) => {
      if (debt.status === "voided") return totals;
      totals.outstanding += Math.max(0, debt.balance);
      totals.recorded += Number(debt.amount) || 0;
      totals.collected += Number(debt.paid) || 0;
      return totals;
    },
    { outstanding: 0, recorded: 0, collected: 0 },
  );
}
