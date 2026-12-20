"use client";

import { readQueue } from "@/features/sales/offline";
import { readCostQueue } from "@/features/expenses/offline";
import { readDebtQueue } from "@/features/debts/offline";
import { readStockQueue } from "@/features/inventory/offline";
import type { HomeSyncSnapshot } from "./sync-status";

export const SYNC_EVENT = "brinset-sync";

const FRESH_MS = 2500;

const serverSnapshot: HomeSyncSnapshot = { ready: false, online: true, pending: 0, syncing: false, failed: false, fresh: false };

let syncing = 0;
let failed = false;
let freshUntil = 0;
let freshTimer: ReturnType<typeof setTimeout> | null = null;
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
    cached.failed === next.failed &&
    cached.fresh === next.fresh
  ) {
    return cached;
  }
  cached = next;
  return cached;
}

function notify() {
  cached = null;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SYNC_EVENT));
}

function cancelFresh() {
  freshUntil = 0;
  if (freshTimer) {
    clearTimeout(freshTimer);
    freshTimer = null;
  }
}

function showFresh() {
  freshUntil = Date.now() + FRESH_MS;
  if (freshTimer) clearTimeout(freshTimer);
  freshTimer = setTimeout(() => {
    freshTimer = null;
    freshUntil = 0;
    notify();
  }, FRESH_MS);
}

export function emitSyncPhase(phase: "syncing" | "idle" | "attention") {
  if (phase === "syncing") {
    syncing += 1;
    cancelFresh();
  } else {
    syncing = Math.max(0, syncing - 1);
    if (phase === "attention") {
      failed = true;
      cancelFresh();
    } else if (countPending() === 0 && syncing === 0) {
      failed = false;
      showFresh();
    }
  }
  notify();
}

export function subscribeHomeSync(onStoreChange: () => void) {
  const update = () => {
    cached = null;
    onStoreChange();
  };
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  window.addEventListener(SYNC_EVENT, update);
  window.addEventListener("bizflow-costs-synced", update);
  window.addEventListener("bizflow-payments-synced", update);
  window.addEventListener("bizflow-stock-synced", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
    window.removeEventListener(SYNC_EVENT, update);
    window.removeEventListener("bizflow-costs-synced", update);
    window.removeEventListener("bizflow-payments-synced", update);
    window.removeEventListener("bizflow-stock-synced", update);
  };
}

export function getHomeSyncSnapshot(): HomeSyncSnapshot {
  const pending = countPending();
  const syncingNow = syncing > 0;
  const failedNow = failed && pending > 0;
  return remember({
    ready: true,
    online: navigator.onLine,
    pending,
    syncing: syncingNow,
    failed: failedNow,
    fresh: freshUntil > Date.now() && pending === 0 && !syncingNow && !failedNow,
  });
}

export function getServerHomeSyncSnapshot() {
  return serverSnapshot;
}
