import assert from "node:assert/strict";
import test from "node:test";
import { groupHomeStats, metricAlertCount, syncStatusLabel } from "./sync-status.ts";

const ready = { ready: true as const, fresh: false };

test("being online with an empty queue is not a permanent synced badge", () => {
  const quiet = syncStatusLabel({ ...ready, online: true, pending: 0, syncing: false, failed: false, fresh: false });
  assert.equal(quiet.label, "");
  assert.notEqual(quiet.label, "Synced");
  assert.notEqual(quiet.label, "Up to date");
  assert.equal(syncStatusLabel({ ...ready, online: true, pending: 0, syncing: false, failed: false, fresh: true }).label, "Up to date");
});

test("offline, waiting, in-flight, and failed queues stay distinct from success", () => {
  assert.equal(syncStatusLabel({ ...ready, online: false, pending: 0, syncing: false, failed: false }).label, "Offline");
  assert.equal(syncStatusLabel({ ...ready, online: false, pending: 2, syncing: false, failed: false }).label, "Offline · 2 pending");
  assert.equal(syncStatusLabel({ ...ready, online: true, pending: 3, syncing: true, failed: false }).label, "Syncing…");
  assert.equal(syncStatusLabel({ ...ready, online: true, pending: 1, syncing: false, failed: true }).label, "Sync failed");
  assert.equal(syncStatusLabel({ ...ready, online: true, pending: 4, syncing: false, failed: false }).label, "4 pending");
  assert.notEqual(syncStatusLabel({ ...ready, online: true, pending: 1, syncing: false, failed: true, fresh: true }).label, "Up to date");
});

test("the status stays quiet until the client can read the real queues", () => {
  assert.equal(syncStatusLabel({ ready: false, online: true, pending: 0, syncing: false, failed: false, fresh: false }).label, "");
});

test("home metrics keep every figure and the three card rows", () => {
  const grouped = groupHomeStats([
    ["Sales today", "₦12,000"],
    ["Expenses today", "₦2,000"],
    ["Net profit today", "₦9,000", "⚠ 1 item missing cost"],
    ["Outstanding debts", "₦4,500"],
    ["Low stock", "0 items"],
    ["Orders to do", "3"],
  ]);
  assert.deepEqual(
    [...grouped.primary, ...grouped.secondary, ...grouped.alerts].map((item) => item[0]),
    ["Sales today", "Net profit today", "Expenses today", "Outstanding debts", "Low stock", "Orders to do"],
  );
  assert.equal(grouped.primary[1][2], "⚠ 1 item missing cost");
  assert.equal(metricAlertCount("0 items"), 0);
  assert.equal(metricAlertCount("1 item"), 1);
  assert.equal(metricAlertCount("3"), 3);
});

test("staff home still shows the metrics they already have", () => {
  const grouped = groupHomeStats([
    ["Sales today", "₦1,000"],
    ["Outstanding debts", "₦0"],
    ["Low stock", "2 items"],
    ["Orders to do", "0"],
  ]);
  assert.deepEqual(grouped.primary.map((item) => item[0]), ["Sales today"]);
  assert.deepEqual(grouped.secondary.map((item) => item[0]), ["Outstanding debts"]);
  assert.deepEqual(grouped.alerts.map((item) => item[0]), ["Low stock", "Orders to do"]);
  assert.equal(metricAlertCount("2 items"), 2);
});
