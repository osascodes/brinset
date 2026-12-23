import assert from "node:assert/strict";
import test from "node:test";
import { debtFilters, debtMatchesFilter, debtMatchesQuery, debtTotals } from "./filters.ts";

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
