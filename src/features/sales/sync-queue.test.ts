import assert from "node:assert/strict";
import test from "node:test";
import type { QueuedSale } from "./offline.ts";
import { queuedSaleFormData, salesLeftInQueue } from "./sync-queue.ts";

function sale(patch: Partial<QueuedSale> = {}): QueuedSale {
  return {
    id: "sale-queue-1",
    items: [{ product_id: "product-1", quantity: 2 }],
    customer_id: "customer-1",
    payment_mode: "paid",
    discount: 100,
    label: "2 x Rice",
    total: 1800,
    ...patch,
  };
}

test("sync sends the existing queued sale id as the submission key", () => {
  const queued = sale();
  const first = queuedSaleFormData(queued);
  const retry = queuedSaleFormData(queued);
  assert.equal(first.get("submission_key"), queued.id);
  assert.equal(retry.get("submission_key"), queued.id);
  assert.equal(first.get("items"), JSON.stringify(queued.items));
  assert.equal(first.get("customer_id"), queued.customer_id);
  assert.equal(first.get("discount"), "100");
});

test("a confirmed sync removes the sale and a failure keeps the same queued sale", () => {
  const queued = sale();
  const failed = sale({ id: "sale-queue-2", discount: 0 });
  const thrown = sale({ id: "sale-queue-3" });
  const queue = [queued, failed, thrown];
  const left = salesLeftInQueue(queue, [{ error: "" }, { error: "Product not found" }, "thrown"]);
  assert.deepEqual(left.map((item) => item.id), ["sale-queue-2", "sale-queue-3"]);
  assert.equal(left[0], failed);
  assert.deepEqual(left[0], failed);
});

test("retrying a failed sync uses the same submission key and queued data", () => {
  const queued = sale({ id: "sale-queue-9", payment_mode: "partial", amount_received: 500 });
  const firstTry = queuedSaleFormData(queued);
  const stillQueued = salesLeftInQueue([queued], [{ error: "Could not record the sale" }]);
  const secondTry = queuedSaleFormData(stillQueued[0]);
  assert.equal(stillQueued.length, 1);
  assert.equal(secondTry.get("submission_key"), firstTry.get("submission_key"));
  assert.equal(secondTry.get("submission_key"), "sale-queue-9");
  assert.equal(secondTry.get("payment_mode"), "partial");
  assert.equal(secondTry.get("amount_received"), "500");
  assert.deepEqual(stillQueued[0].items, queued.items);
});
