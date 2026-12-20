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

function rank(label: string, order: string[]) {
  const index = order.findIndex((item) => label.startsWith(item));
  return index === -1 ? order.length : index;
}

export function groupHomeStats(stats: HomeStat[]) {
  const primary: HomeStat[] = [];
  const secondary: HomeStat[] = [];
  const alerts: HomeStat[] = [];
  for (const stat of stats) {
    const label = stat[0];
    if (label.startsWith("Sales") || label.startsWith("Net profit")) primary.push(stat);
    else if (label === "Low stock" || label === "Orders to do") alerts.push(stat);
    else secondary.push(stat);
  }
  primary.sort((a, b) => rank(a[0], ["Sales", "Net profit"]) - rank(b[0], ["Sales", "Net profit"]));
  secondary.sort((a, b) => rank(a[0], ["Expenses", "Outstanding", "Debts"]) - rank(b[0], ["Expenses", "Outstanding", "Debts"]));
  alerts.sort((a, b) => rank(a[0], ["Low stock", "Orders"]) - rank(b[0], ["Low stock", "Orders"]));
  return { primary, secondary, alerts };
}
