import assert from "node:assert/strict";
import test from "node:test";
import { groupHomeStats, metricAlertCount, syncStatusLabel } from "./sync-status.ts";

const ready = { ready: true as const };

test("synced is only claimed when online, idle, and nothing is queued", () => {
  assert.deepEqual(syncStatusLabel({ ...ready, online: true, pending: 0, syncing: false, failed: false }), { label: "Synced", tone: "ok" });
  assert.equal(syncStatusLabel({ ...ready, online: false, pending: 0, syncing: false, failed: false }).label, "Offline");
  assert.notEqual(syncStatusLabel({ ...ready, online: false, pending: 0, syncing: false, failed: false }).label, "Synced");
});

test("offline and in-flight queues use the existing pending count", () => {
  assert.equal(syncStatusLabel({ ...ready, online: false, pending: 2, syncing: false, failed: false }).label, "Offline · 2 pending");
  assert.equal(syncStatusLabel({ ...ready, online: true, pending: 3, syncing: true, failed: false }).label, "Syncing…");
  assert.equal(syncStatusLabel({ ...ready, online: true, pending: 1, syncing: false, failed: true }).label, "Sync needs attention");
  assert.equal(syncStatusLabel({ ...ready, online: true, pending: 4, syncing: false, failed: false }).label, "4 pending");
});

test("the status stays quiet until the client can read the real queues", () => {
  assert.equal(syncStatusLabel({ ready: false, online: true, pending: 0, syncing: false, failed: false }).label, "");
});

test("home metrics keep every figure and split emphasis from alerts", () => {
  const grouped = groupHomeStats([
    ["Sales today", "₦12,000"],
    ["Expenses today", "₦2,000"],
    ["Net profit today", "₦9,000", "⚠ 1 item missing cost"],
    ["Outstanding debts", "₦4,500"],
    ["Low stock", "0 items"],
    ["Orders to do", "3"],
  ]);
  assert.deepEqual(grouped.primary.map((item) => item[0]), ["Sales today", "Net profit today"]);
  assert.equal(grouped.primary[1][2], "⚠ 1 item missing cost");
  assert.deepEqual(grouped.secondary.map((item) => item[0]), ["Expenses today", "Outstanding debts"]);
  assert.deepEqual(grouped.alerts.map((item) => item[1]), ["0 items", "3"]);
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
  assert.equal(metricAlertCount("2 items"), 2);
});
