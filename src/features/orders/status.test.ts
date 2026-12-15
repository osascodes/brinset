import assert from "node:assert/strict";
import test from "node:test";
import { orderStatusUpdate } from "./status.ts";

test("delivered orders use completion", () => {
  assert.equal(orderStatusUpdate("done"), "complete");
});

test("progress statuses use the status function", () => {
  for (const status of ["pending", "packed", "out", "cancelled"]) {
    assert.equal(orderStatusUpdate(status), "progress");
  }
});

test("unsupported statuses are rejected", () => {
  for (const status of ["", "delivered", "Done", "voided", "shipped"]) {
    assert.equal(orderStatusUpdate(status), null);
  }
});
