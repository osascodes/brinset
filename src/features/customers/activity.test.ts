import assert from "node:assert/strict";
import test from "node:test";
import { customerActivityItems } from "./activity.ts";

test("customer activity keeps sales, debts, and payments in chronological order", () => {
  const items = customerActivityItems({
    sales: [{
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
    }],
    debts: [{
      id: "debt-1",
      amount: 1000,
      note: "Credit",
      created_at: "2026-12-15T12:00:00.000Z",
      status: "open",
      payments: [{ id: "pay-1", amount: 400, kind: "payment", created_at: "2026-12-16T08:00:00.000Z" }],
    }],
  });

  assert.deepEqual(items.map((item) => item.id), ["sale-sale-2", "payment-pay-1", "debt-debt-1", "sale-sale-1"]);
  assert.equal(items[0].type, "void");
  assert.equal(items[0].title, "Sale voided");
  assert.equal(items[1].type, "payment");
  assert.equal(items[1].title, "Debt payment received");
  assert.equal(items[3].detail, "2 x Rice");
  assert.equal(items[3].amount, 2500);
});
