import assert from "node:assert/strict";
import test from "node:test";
import { debtFilters, debtMatchesFilter, debtMatchesQuery, debtTotals, groupDebtsByCustomer } from "./filters.ts";
import { resolveDueDate } from "../../lib/dates.ts";

const today = "2026-12-12";

test("debt tabs stay in the existing order", () => {
  assert.deepEqual(debtFilters.map(([, label]) => label), ["All", "Outstanding", "Due Today", "Overdue", "Paid", "Voided"]);
});

test("outstanding, due today, and overdue skip paid and voided debts", () => {
  const open = { status: "open", balance: 15000, dueDate: "2026-12-20" };
  const due = { status: "open", balance: 15000, dueDate: today };
  const late = { status: "open", balance: 15000, dueDate: "2026-12-01" };
  const paid = { status: "open", balance: 0, dueDate: "2026-12-01" };
  const voided = { status: "voided", balance: 15000, dueDate: "2026-12-01" };

  assert.equal(debtMatchesFilter(open, "outstanding", today), true);
  assert.equal(debtMatchesFilter(due, "today", today), true);
  assert.equal(debtMatchesFilter(open, "today", today), false);
  assert.equal(debtMatchesFilter(late, "overdue", today), true);
  assert.equal(debtMatchesFilter(due, "overdue", today), false);
  assert.equal(debtMatchesFilter(paid, "paid", today), true);
  assert.equal(debtMatchesFilter(paid, "outstanding", today), false);
  assert.equal(debtMatchesFilter(voided, "voided", today), true);
  assert.equal(debtMatchesFilter(voided, "outstanding", today), false);
  assert.equal(debtMatchesFilter(voided, "overdue", today), false);
  assert.equal(debtMatchesFilter(voided, "all", today), true);
});

test("search matches a customer name or phone digits", () => {
  const debt = { name: "Chinedu Okafor", note: "Fabric", phone: "0803 111 2222" };
  assert.equal(debtMatchesQuery(debt, "chine"), true);
  assert.equal(debtMatchesQuery(debt, "08031112222"), true);
  assert.equal(debtMatchesQuery(debt, "111 2222"), true);
  assert.equal(debtMatchesQuery(debt, "fabric"), true);
  assert.equal(debtMatchesQuery(debt, "amaka"), false);
});

test("summary totals skip voided debts", () => {
  const totals = debtTotals([
    { status: "open", amount: 50000, paid: 15000, balance: 35000 },
    { status: "open", amount: 20000, paid: 20000, balance: 0 },
    { status: "voided", amount: 90000, paid: 10000, balance: 80000 },
  ]);
  assert.deepEqual(totals, { outstanding: 35000, recorded: 70000, collected: 35000 });
});

function debt(partial: {
  id: string;
  customerId?: string;
  name?: string;
  amount: number;
  paid: number;
  balance: number;
  dueDate?: string;
  status?: string;
  note?: string;
}) {
  return {
    customerId: "a",
    name: "Customer A",
    phone: "08030001111",
    note: partial.note || "",
    shop: "Brinset",
    status: "open",
    dueDate: "",
    ...partial,
  };
}

const ledger = [
  debt({ id: "1", amount: 20000, paid: 0, balance: 20000, dueDate: "2026-12-20" }),
  debt({ id: "2", amount: 15000, paid: 0, balance: 15000, dueDate: today }),
  debt({ id: "3", amount: 10000, paid: 10000, balance: 0, dueDate: "2026-12-01", note: "Fabric" }),
  debt({ id: "4", amount: 5000, paid: 0, balance: 5000, status: "voided", dueDate: "2026-12-01" }),
  debt({ id: "5", customerId: "b", name: "Customer B", amount: 8000, paid: 0, balance: 8000, dueDate: "2026-12-01" }),
];

function visible(filter: Parameters<typeof debtMatchesFilter>[1]) {
  return groupDebtsByCustomer(ledger.filter((item) => debtMatchesFilter(item, filter, today) && debtMatchesQuery(item, "")));
}

test("one customer with several debts appears once, with only that tab's balance", () => {
  const outstanding = visible("outstanding");
  const customer = outstanding.find((group) => group.customerId === "a");
  assert.equal(outstanding.filter((group) => group.customerId === "a").length, 1);
  assert.equal(customer?.debts.length, 2);
  assert.equal(customer?.balance, 35000);
  assert.deepEqual(customer?.debts.map((item) => item.id), ["1", "2"]);

  const paid = visible("paid").find((group) => group.customerId === "a");
  assert.equal(paid?.debts.length, 1);
  assert.equal(paid?.debts[0].id, "3");
  assert.equal(paid?.paid, 10000);

  const voided = visible("voided").find((group) => group.customerId === "a");
  assert.equal(voided?.debts.length, 1);
  assert.equal(voided?.voidedOnly, true);
  assert.equal(voided?.balance, 0);
  assert.equal(voided?.amount, 5000);

  const due = visible("today").find((group) => group.customerId === "a");
  assert.equal(due?.balance, 15000);
  assert.equal(due?.debts.length, 1);

  const overdue = visible("overdue");
  assert.equal(overdue.find((group) => group.customerId === "a"), undefined);
  assert.equal(overdue.find((group) => group.customerId === "b")?.balance, 8000);
});

test("customers who only share a name stay separate", () => {
  const groups = groupDebtsByCustomer([
    debt({ id: "1", customerId: "a", name: "Ada", amount: 10, paid: 0, balance: 10 }),
    debt({ id: "2", customerId: "c", name: "Ada", amount: 20, paid: 0, balance: 20 }),
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map((group) => group.balance), [10, 20]);
});

test("grouping does not double-count summary totals", () => {
  const totals = debtTotals(ledger);
  const active = groupDebtsByCustomer(ledger.filter((item) => item.status !== "voided"));
  const outstanding = active.reduce((sum, group) => sum + group.balance, 0);
  const recorded = active.reduce((sum, group) => sum + group.amount, 0);
  const collected = active.reduce((sum, group) => sum + group.paid, 0);
  assert.equal(outstanding, totals.outstanding);
  assert.equal(recorded, totals.recorded);
  assert.equal(collected, totals.collected);
  assert.equal(totals.outstanding, 43000);
  assert.equal(totals.recorded, 53000);
  assert.equal(totals.collected, 10000);
});

test("search still matches a name, phone, or note before grouping", () => {
  const matched = groupDebtsByCustomer(ledger.filter((item) => debtMatchesFilter(item, "all", today) && debtMatchesQuery(item, "fabric")));
  assert.equal(matched.length, 1);
  assert.deepEqual(matched[0].debts.map((item) => item.id), ["3"]);
  const byPhone = groupDebtsByCustomer(ledger.filter((item) => debtMatchesQuery(item, "08030001111") && debtMatchesFilter(item, "outstanding", today)));
  assert.equal(byPhone.find((group) => group.customerId === "a")?.balance, 35000);
});

test("due date selection resolves today, tomorrow, and a custom date", () => {
  assert.deepEqual(resolveDueDate("none", "", today), { ok: true, dueDate: null });
  assert.deepEqual(resolveDueDate("today", "", today), { ok: true, dueDate: today });
  assert.deepEqual(resolveDueDate("tomorrow", "", today), { ok: true, dueDate: "2026-12-13" });
  assert.deepEqual(resolveDueDate("tomorrow", "", "2026-12-31"), { ok: true, dueDate: "2027-01-01" });
  assert.deepEqual(resolveDueDate("custom", "2026-12-25", today), { ok: true, dueDate: "2026-12-25" });
  assert.equal(resolveDueDate("custom", "", today).ok, false);
  assert.equal(resolveDueDate("custom", "25/12/2026", today).ok, false);
});

test("saved due dates drive due today and overdue, and a missing date stays out of both", () => {
  const tomorrow = resolveDueDate("tomorrow", "", today);
  assert.equal(tomorrow.ok, true);
  if (!tomorrow.ok) return;
  const saved = { status: "open", balance: 100, dueDate: tomorrow.dueDate || "" };
  assert.equal(debtMatchesFilter(saved, "today", today), false);
  assert.equal(debtMatchesFilter(saved, "today", "2026-12-13"), true);
  assert.equal(debtMatchesFilter(saved, "overdue", "2026-12-20"), true);
  assert.equal(debtMatchesFilter({ status: "open", balance: 100 }, "today", today), false);
  assert.equal(debtMatchesFilter({ status: "open", balance: 100 }, "overdue", today), false);
});
