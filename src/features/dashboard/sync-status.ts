export type HomeStat = [string, string, string?];

export type SyncTone = "ok" | "wait" | "sync" | "alert" | "muted";

export type HomeSyncSnapshot = {
  ready: boolean;
  online: boolean;
  pending: number;
  syncing: boolean;
  failed: boolean;
  /** True only for a few seconds after the server accepted a real queue. */
  fresh: boolean;
};

export function syncStatusLabel(input: HomeSyncSnapshot): { label: string; tone: SyncTone } {
  if (!input.ready) return { label: "", tone: "muted" };
  if (!input.online) {
    return input.pending > 0
      ? { label: `Offline · ${input.pending} pending`, tone: "wait" }
      : { label: "Offline", tone: "wait" };
  }
  if (input.syncing) return { label: "Syncing…", tone: "sync" };
  if (input.failed && input.pending > 0) return { label: "Sync failed", tone: "alert" };
  if (input.pending > 0) return { label: `${input.pending} pending`, tone: "wait" };
  if (input.fresh) return { label: "Up to date", tone: "ok" };
  return { label: "", tone: "muted" };
}

export function metricAlertCount(value: string) {
  const match = value.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

/** Two-column home cards stay in the dashboard's own order. */
export function homeCardGrid(stats: HomeStat[]) {
  return stats;
}
