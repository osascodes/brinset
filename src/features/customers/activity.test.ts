import assert from "node:assert/strict";
import test from "node:test";
import { customerDebtItems, customerPurchaseItems } from "./activity.ts";

const sales = [{
  id: "sale-1",
  total: 2500,
  created_at: "2026-12-15T10:00:00.000Z",
  status: "completed",
  sale_items: [{ name: "Rice", quantity: 2 }],
}, {
  id: "sale-2",
  total: 800,
  created_at: "2026-12-16T10:00:00.000Z",
  status: "voided",
  sale_items: [],
}, {
  id: "sale-3",
  total: 1200,
  created_at: "2026-12-14T10:00:00.000Z",
  status: "completed",
  sale_items: [{ name: "Oil", quantity: 1 }],
}];

const debts = [{
  id: "debt-1",
  amount: 2500,
  paid: 400,
  note: "Shop sale, partly paid",
  created_at: "2026-12-15T12:00:00.000Z",
  status: "open",
  sale_id: "sale-1",
  payments: [{ id: "pay-1", amount: 400, kind: "payment", created_at: "2026-12-16T08:00:00.000Z" }],
}, {
  id: "debt-2",
  amount: 700,
  paid: 700,
  note: "",
  created_at: "2026-12-13T09:00:00.000Z",
  status: "open",
  payments: [{ id: "pay-2", amount: 700, kind: "initial", created_at: "2026-12-13T09:05:00.000Z" }],
}];

test("purchases use activity rows for sales, voids, and open credit", () => {
  const items = customerPurchaseItems({ sales, debts });
  assert.deepEqual(items.map((item) => item.id), ["sale-sale-2", "sale-sale-1", "sale-sale-3"]);
  assert.equal(items[0].type, "void");
  assert.equal(items[0].title, "Sale voided");
  assert.equal(items[0].href, "/sales/sale-2");
  assert.equal(items[1].type, "credit");
  assert.equal(items[1].title, "Credit sale");
  assert.equal(items[1].detail, "2 x Rice");
  assert.equal(items[1].status, "Partly paid");
  assert.equal(items[1].amount, 2500);
  assert.equal(items[1].href, "/sales/sale-1");
  assert.equal(items[2].type, "sale");
  assert.equal(items[2].title, "Sale");
  assert.equal(items[2].href, "/sales/sale-3");
});

test("debts use activity rows for credit sales, debts, and payments", () => {
  const items = customerDebtItems({ sales, debts });
  assert.deepEqual(items.map((item) => item.id), ["payment-pay-1", "debt-debt-1", "payment-pay-2", "debt-debt-2"]);
  assert.equal(items[0].type, "payment");
  assert.equal(items[0].title, "Debt payment received");
  assert.equal(items[0].amount, 400);
  assert.equal(items[1].type, "credit");
  assert.equal(items[1].title, "Shop sale, partly paid");
  assert.equal(items[1].detail, "2 x Rice");
  assert.equal(items[1].status, `₦${(2100).toLocaleString()} left`);
  assert.equal(items[1].href, "/sales/sale-1");
  assert.equal(items[1].amount, 2500);
  assert.equal(items[2].title, "Partial sale payment received");
  assert.equal(items[3].type, "debt");
  assert.equal(items[3].title, "Debt recorded");
  assert.equal(items[3].status, "Paid");
  assert.equal(items[3].href, undefined);
});

test("customer history does not mix purchases and debts into one list", () => {
  const purchases = customerPurchaseItems({ sales, debts });
  const debtsOnly = customerDebtItems({ sales, debts });
  assert.equal(purchases.some((item) => item.type === "payment" || item.type === "debt"), false);
  assert.equal(debtsOnly.some((item) => item.id.startsWith("sale-")), false);
});
