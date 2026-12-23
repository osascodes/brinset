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

function roundMoney(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export type GroupableDebt = {
  id: string;
  customerId: string;
  name: string;
  phone: string | null;
  note: string;
  amount: number;
  paid: number;
  balance: number;
  status?: string;
  shop?: string;
};

export type CustomerDebtGroup<T extends GroupableDebt> = {
  customerId: string;
  name: string;
  phone: string | null;
  shop: string;
  debts: T[];
  amount: number;
  paid: number;
  balance: number;
  voidedOnly: boolean;
};

export function groupDebtsByCustomer<T extends GroupableDebt>(debts: T[]): CustomerDebtGroup<T>[] {
  const order: string[] = [];
  const groups = new Map<string, CustomerDebtGroup<T>>();
  for (const debt of debts) {
    let group = groups.get(debt.customerId);
    if (!group) {
      group = {
        customerId: debt.customerId,
        name: debt.name,
        phone: debt.phone,
        shop: debt.shop || "",
        debts: [],
        amount: 0,
        paid: 0,
        balance: 0,
        voidedOnly: false,
      };
      groups.set(debt.customerId, group);
      order.push(debt.customerId);
    }
    group.debts.push(debt);
  }

  return order.map((id) => {
    const group = groups.get(id)!;
    const active = group.debts.filter((debt) => debt.status !== "voided");
    const source = active.length > 0 ? active : group.debts;
    group.voidedOnly = active.length === 0;
    group.amount = roundMoney(source.reduce((sum, debt) => sum + (Number(debt.amount) || 0), 0));
    group.paid = roundMoney(source.reduce((sum, debt) => sum + (Number(debt.paid) || 0), 0));
    group.balance = group.voidedOnly
      ? 0
      : roundMoney(active.reduce((sum, debt) => sum + Math.max(0, Number(debt.balance) || 0), 0));
    return group;
  });
}

