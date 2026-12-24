import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { addDateKey, lagosDayRange } from "../../lib/dates.ts";
import {
  expenseSnapshotView,
  expensesForBusiness,
  formatExpensePercent,
  groupExpensesByCategory,
  normalizeExpenseCategory,
} from "./expenses.ts";
import { chartRangeLabel } from "./range-label.ts";

const day = "2026-12-24T12:00:00.000Z";

function row(category: string, amount: unknown, createdAt = day, title = "Fuel", businessId = "shop-a") {
  return { category, amount, created_at: createdAt, title, business_id: businessId };
}

test("expense names stay out of the category", () => {
  assert.equal(normalizeExpenseCategory("Transport"), "Transport");
  assert.equal(normalizeExpenseCategory(" stock "), "Stock");
  assert.equal(normalizeExpenseCategory("ADS"), "Ads");
  const { slices } = groupExpensesByCategory([
    row("Transport", 2000, day, "Fuel"),
    row("Fuel", 300, day, "Fuel"),
  ], new Date("2026-12-01T00:00:00.000Z"), new Date("2026-12-31T00:00:00.000Z"));
  assert.deepEqual(slices.map((slice) => slice.category), ["Transport", "Fuel"]);
  assert.equal(slices[0].amount, 2000);
  assert.equal(slices[1].amount, 300);
});

test("miscellaneous labels fold into Other and known categories stay themselves", () => {
  assert.equal(normalizeExpenseCategory("miscellaneous"), "Other");
  assert.equal(normalizeExpenseCategory("others"), "Other");
  assert.equal(normalizeExpenseCategory(""), "Other");
  assert.equal(normalizeExpenseCategory("Logistics"), "Logistics");
  const from = new Date("2026-12-01T00:00:00.000Z");
  const to = new Date("2026-12-31T00:00:00.000Z");
  const { slices, total } = groupExpensesByCategory([
    row("miscellaneous", 100),
    row("others", 50),
    row("STOCK", 25),
    row("  ads ", 25),
    row("Logistics", 100),
  ], from, to);
  assert.equal(total, 300);
  assert.equal(slices.find((slice) => slice.category === "Other")?.amount, 150);
  assert.equal(slices.find((slice) => slice.category === "Stock")?.amount, 25);
  assert.equal(slices.find((slice) => slice.category === "Ads")?.amount, 25);
  assert.equal(slices.find((slice) => slice.category === "Logistics")?.amount, 100);
  assert.equal(slices.reduce((sum, slice) => sum + slice.amount, 0), total);
});

test("category totals and percentages use only the selected period", () => {
  const from = lagosDayRange("2026-12-18").start;
  const to = lagosDayRange(addDateKey("2026-12-24", 1)).start;
  const { slices, total } = groupExpensesByCategory([
    row("Stock", 6000, "2026-12-18T00:30:00.000Z"),
    row("Rent", 3000, "2026-12-20T10:00:00.000Z"),
    row("Transport", 1000, "2026-12-24T20:00:00.000Z"),
    row("Ads", 9000, "2026-12-17T20:00:00.000Z"),
    row("Other", 9000, "2026-12-24T23:30:00.000Z"),
  ], from, to);
  assert.equal(total, 10000);
  assert.deepEqual(slices.map((slice) => [slice.category, slice.amount, slice.percent]), [
    ["Stock", 6000, 60],
    ["Rent", 3000, 30],
    ["Transport", 1000, 10],
  ]);
  assert.equal(slices.reduce((sum, slice) => sum + slice.percent, 0), 100);
});

test("lagos midnight keeps an expense on the correct local day", () => {
  const today = lagosDayRange("2026-12-24");
  const { slices, total } = groupExpensesByCategory([
    row("Transport", 1000, "2026-12-23T23:30:00.000Z"),
    row("Transport", 500, "2026-12-24T22:59:00.000Z"),
    row("Rent", 9000, "2026-12-23T22:59:00.000Z"),
    row("Ads", 2000, "2026-12-24T23:00:00.000Z"),
  ], today.start, today.end);
  assert.equal(total, 1500);
  assert.equal(slices.length, 1);
  assert.equal(slices[0].category, "Transport");
  assert.equal(slices[0].percent, 100);
  assert.equal(lagosDayRange(addDateKey("2026-12-24", 1)).start.toISOString(), "2026-12-24T23:00:00.000Z");
});

test("one category is a complete share and an empty period has no slices", () => {
  const from = new Date("2026-12-24T00:00:00.000Z");
  const to = new Date("2026-12-25T00:00:00.000Z");
  const single = groupExpensesByCategory([row("Rent", 4500)], from, to);
  assert.equal(single.slices.length, 1);
  assert.equal(single.slices[0].percent, 100);
  assert.equal(single.total, single.slices[0].amount);
  const empty = groupExpensesByCategory([row("Rent", 4500, "2026-11-01T00:00:00.000Z")], from, to);
  assert.deepEqual(empty, { total: 0, slices: [] });
});

test("zero and invalid amounts do not break the percentage", () => {
  const from = new Date("2026-12-01T00:00:00.000Z");
  const to = new Date("2026-12-31T00:00:00.000Z");
  const { slices, total } = groupExpensesByCategory([
    row("Stock", 0),
    row("Stock", -20),
    row("Stock", "nope"),
    row("Stock", Number.NaN),
    row("Rent", "1,500"),
    row("Ads", 10, "not-a-date"),
  ], from, to);
  assert.equal(total, 1500);
  assert.equal(slices.length, 1);
  assert.equal(slices[0].category, "Rent");
  assert.equal(slices[0].percent, 100);
  assert.equal(formatExpensePercent(0, 5), "<0.1%");
  assert.equal(formatExpensePercent(33.3, 10), "33.3%");
});

test("uneven splits still add up to 100 percent", () => {
  const from = new Date("2026-12-01T00:00:00.000Z");
  const to = new Date("2026-12-31T00:00:00.000Z");
  const { slices } = groupExpensesByCategory([
    row("Stock", 1),
    row("Rent", 1),
    row("Transport", 1),
  ], from, to);
  assert.ok(slices.every((slice) => slice.percent === 33.3 || slice.percent === 33.4));
  assert.equal(slices.reduce((sum, slice) => sum + Math.round(slice.percent * 10), 0), 1000);
});

test("another business's expenses are left out", () => {
  const from = new Date("2026-12-01T00:00:00.000Z");
  const to = new Date("2026-12-31T00:00:00.000Z");
  const scoped = expensesForBusiness([
    row("Rent", 4000, day, "Shop", "shop-a"),
    row("Ads", 9000, day, "Boost", "shop-b"),
  ], "shop-a");
  const { slices, total } = groupExpensesByCategory(scoped, from, to);
  assert.equal(total, 4000);
  assert.deepEqual(slices.map((slice) => slice.category), ["Rent"]);
  const source = readFileSync(new URL("./queries.ts", import.meta.url), "utf8");
  assert.match(source, /\.from\("expenses"\)/);
  assert.match(source, /\.eq\("business_id", business\.id\)/);
  assert.match(source, /amount, created_at, category, business_id/);
  assert.match(source, /expensesForBusiness\(/);
});

test("an older offline snapshot does not invent an expense breakdown", () => {
  assert.deepEqual(expenseSnapshotView({ weekSales: 10 } as { expenseBreakdown?: never }), { status: "unavailable" });
  assert.deepEqual(expenseSnapshotView(null), { status: "unavailable" });
  const ready = expenseSnapshotView({ expenseBreakdown: [] });
  assert.equal(ready.status, "ready");
  if (ready.status === "ready") {
    assert.equal(ready.total, 0);
    assert.deepEqual(ready.slices, []);
  }
  const saved = expenseSnapshotView({ expenseBreakdown: [{ category: "Transport", amount: 2500, percent: 100 }] });
  assert.equal(saved.status, "ready");
  if (saved.status === "ready") assert.equal(saved.total, 2500);
});

test("the donut uses the same range labels as sales overview", () => {
  assert.equal(chartRangeLabel("7", "2026-12-18", "2026-12-24"), "Last 7 days");
  assert.equal(chartRangeLabel("today", "2026-12-24", "2026-12-24"), "Today");
  assert.equal(chartRangeLabel("month", "2026-12-01", "2026-12-31"), "This month");
  assert.match(chartRangeLabel("custom", "2026-12-01", "2026-12-24"), /1 Dec/);
  assert.match(chartRangeLabel("custom", "2026-12-01", "2026-12-24"), /24 Dec 2026/);
});
