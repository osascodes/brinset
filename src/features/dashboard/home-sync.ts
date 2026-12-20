"use client";

import { readQueue } from "@/features/sales/offline";
import { readCostQueue } from "@/features/expenses/offline";
import { readDebtQueue } from "@/features/debts/offline";
import { readStockQueue } from "@/features/inventory/offline";
import type { HomeSyncSnapshot } from "./sync-status";

export const SYNC_EVENT = "brinset-sync";

const serverSnapshot: HomeSyncSnapshot = { ready: false, online: true, pending: 0, syncing: false, failed: false };

let syncing = 0;
let failed = false;
let cached: HomeSyncSnapshot | null = null;

function countPending() {
  return readQueue().length + readCostQueue().length + readDebtQueue().length + readStockQueue().length;
}

function remember(next: HomeSyncSnapshot) {
  if (
    cached &&
    cached.ready === next.ready &&
    cached.online === next.online &&
    cached.pending === next.pending &&
    cached.syncing === next.syncing &&
    cached.failed === next.failed
  ) {
    return cached;
  }
  cached = next;
  return cached;
}

export function emitSyncPhase(phase: "syncing" | "idle" | "attention") {
  if (phase === "syncing") syncing += 1;
  else {
    syncing = Math.max(0, syncing - 1);
    if (phase === "attention") failed = true;
    if (phase === "idle" && countPending() === 0) failed = false;
  }
  cached = null;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SYNC_EVENT));
}

export function subscribeHomeSync(onStoreChange: () => void) {
  const notify = () => {
    cached = null;
    onStoreChange();
  };
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  window.addEventListener(SYNC_EVENT, notify);
  window.addEventListener("bizflow-costs-synced", notify);
  window.addEventListener("bizflow-payments-synced", notify);
  window.addEventListener("bizflow-stock-synced", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
    window.removeEventListener(SYNC_EVENT, notify);
    window.removeEventListener("bizflow-costs-synced", notify);
    window.removeEventListener("bizflow-payments-synced", notify);
    window.removeEventListener("bizflow-stock-synced", notify);
  };
}

export function getHomeSyncSnapshot(): HomeSyncSnapshot {
  const pending = countPending();
  return remember({
    ready: true,
    online: navigator.onLine,
    pending,
    syncing: syncing > 0,
    failed: failed && pending > 0,
  });
}

export function getServerHomeSyncSnapshot() {
  return serverSnapshot;
}
