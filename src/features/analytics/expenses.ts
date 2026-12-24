export const EXPENSE_CATEGORIES = ["Stock", "Rent", "Transport", "Ads", "Other"] as const;

const MISCELLANEOUS = new Set([
  "misc",
  "misc.",
  "miscellaneous",
  "others",
  "general",
  "uncategorized",
  "unspecified",
  "n/a",
  "na",
  "none",
  "unknown",
  "sundry",
]);

const CATEGORY_COLORS: Record<string, string> = {
  Stock: "#635BFF",
  Rent: "#14B8A6",
  Transport: "#D97706",
  Ads: "#059669",
  Other: "#71717A",
};

const EXTRA_COLORS = ["#E11D48", "#2563EB", "#7C3AED", "#CA8A04"];

export type ExpenseSlice = {
  category: string;
  amount: number;
  percent: number;
};

export type ExpenseAmountRow = {
  category?: string | null;
  amount?: unknown;
  created_at?: string | null;
  title?: string | null;
  business_id?: string | null;
};

export function normalizeExpenseCategory(value: unknown) {
  const raw = String(value ?? "").trim();
  const known = EXPENSE_CATEGORIES.find((category) => category.toLowerCase() === raw.toLowerCase());
  if (known) return known;
  if (MISCELLANEOUS.has(raw.toLowerCase())) return "Other";
  return raw || "Other";
}

export function expensesForBusiness<T extends { business_id?: string | null }>(rows: T[], businessId: string) {
  return rows.filter((row) => row.business_id === businessId);
}

function cents(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function percents(amounts: number[], total: number) {
  const exact = amounts.map((amount) => (amount / total) * 1000);
  const floors = exact.map((value) => Math.floor(value));
  let left = 1000 - floors.reduce((sum, value) => sum + value, 0);
  const ranked = exact
    .map((value, index) => ({ index, fraction: value - floors[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const item of ranked) {
    if (left <= 0) break;
    floors[item.index] += 1;
    left -= 1;
  }
  return floors.map((value) => value / 10);
}

export function groupExpensesByCategory(rows: ExpenseAmountRow[], from: Date, to: Date) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (!row.created_at) continue;
    const created = new Date(row.created_at);
    if (Number.isNaN(created.getTime()) || created < from || created >= to) continue;
    const amount = typeof row.amount === "number" ? row.amount : Number(String(row.amount ?? "").replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const category = normalizeExpenseCategory(row.category);
    totals.set(category, cents((totals.get(category) || 0) + cents(amount)));
  }

  const known = EXPENSE_CATEGORIES.filter((category) => totals.has(category));
  const extra = [...totals.keys()].filter((category) => !EXPENSE_CATEGORIES.includes(category as (typeof EXPENSE_CATEGORIES)[number])).sort((a, b) => a.localeCompare(b));
  const categories = [...known, ...extra];
  const amounts = categories.map((category) => totals.get(category) || 0);
  const total = cents(amounts.reduce((sum, amount) => sum + amount, 0));
  if (total <= 0) return { total: 0, slices: [] as ExpenseSlice[] };

  const shares = percents(amounts, total);
  const slices = categories.map((category, index) => ({
    category,
    amount: amounts[index],
    percent: shares[index],
  }));
  return { total, slices };
}

export function expenseCategoryColor(category: string, index: number) {
  return CATEGORY_COLORS[category] || EXTRA_COLORS[index % EXTRA_COLORS.length];
}

export function formatExpenseNaira(value: number) {
  return `₦${Number(value).toLocaleString()}`;
}

export function formatExpensePercent(percent: number, amount: number) {
  if (amount > 0 && percent < 0.1) return "<0.1%";
  if (Number.isInteger(percent)) return `${percent}%`;
  return `${percent.toFixed(1)}%`;
}

export function expenseSnapshotView(snapshot: { expenseBreakdown?: ExpenseSlice[] | null } | null | undefined) {
  if (!snapshot || !Array.isArray(snapshot.expenseBreakdown)) return { status: "unavailable" as const };
  const slices = snapshot.expenseBreakdown.filter((slice) => slice && typeof slice.category === "string" && Number.isFinite(Number(slice.amount)) && Number(slice.amount) > 0);
  const total = cents(slices.reduce((sum, slice) => sum + Number(slice.amount), 0));
  return { status: "ready" as const, total, slices };
}
