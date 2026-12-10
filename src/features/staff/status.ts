export type MembershipKind = "owner" | "staff";
export type LiveStatus = "active" | "paused" | "revoked";
export type RosterStatus = "pending" | "expired" | LiveStatus;

export type StaffRecord = {
  user_id: string | null;
  active: boolean;
  invite_revoked_at: string | null;
  invite_expires_at?: string | null;
};

export type AccessMembership = {
  businessId: string;
  businessName: string;
  role: string;
  kind: MembershipKind;
  status: LiveStatus;
};

export function staffMembershipStatus(member: StaffRecord, now = Date.now()): RosterStatus {
  if (member.invite_revoked_at) return "revoked";
  if (!member.user_id) {
    if (!member.active) return "revoked";
    if (member.invite_expires_at && new Date(member.invite_expires_at).getTime() <= now) return "expired";
    return "pending";
  }
  if (!member.active) return "paused";
  return "active";
}

export function staffActions(status: RosterStatus, joined: boolean) {
  if (!joined) {
    return {
      pause: false,
      resume: false,
      revoke: status === "pending" || status === "expired",
      inviteAgain: status === "expired" || status === "revoked",
    };
  }
  return {
    pause: status === "active",
    resume: status === "paused",
    revoke: status === "active" || status === "paused",
    inviteAgain: status === "revoked",
  };
}

export function hasActiveMembership(rows: AccessMembership[]) {
  return activeWorkspaces(rows).length > 0;
}

function preferOwner(current: AccessMembership, next: AccessMembership) {
  return next.kind === "owner" && current.kind !== "owner" ? next : current;
}

export function activeWorkspaces(rows: AccessMembership[]) {
  const byBusiness = new Map<string, AccessMembership>();
  for (const row of rows) {
    if (row.status !== "active") continue;
    const current = byBusiness.get(row.businessId);
    byBusiness.set(row.businessId, current ? preferOwner(current, row) : row);
  }
  return [...byBusiness.values()].sort((a, b) => a.businessName.localeCompare(b.businessName) || a.businessId.localeCompare(b.businessId));
}

export function unavailableWorkspaces(rows: AccessMembership[]) {
  const open = new Set(activeWorkspaces(rows).map((row) => row.businessId));
  const byBusiness = new Map<string, AccessMembership>();
  for (const row of rows) {
    if (row.status === "active" || open.has(row.businessId)) continue;
    const current = byBusiness.get(row.businessId);
    if (!current || (row.status === "paused" && current.status !== "paused")) byBusiness.set(row.businessId, row);
  }
  return [...byBusiness.values()].sort((a, b) => a.businessName.localeCompare(b.businessName));
}

export function selectedWorkspace(rows: AccessMembership[], selectedId: string | null) {
  const active = activeWorkspaces(rows);
  if (selectedId) {
    const chosen = active.find((row) => row.businessId === selectedId);
    if (chosen) return chosen;
  }
  return active.length === 1 ? active[0] : null;
}

function onPath(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function accessDestination(rows: AccessMembership[], pathname: string, selectedId: string | null = null) {
  const active = activeWorkspaces(rows);
  const selected = selectedId ? active.find((row) => row.businessId === selectedId) : undefined;
  const onPaused = onPath(pathname, "/access/paused");
  const onEnded = onPath(pathname, "/access/ended");
  const onChoose = onPath(pathname, "/businesses");
  const onStart = pathname === "/start";
  const onboarding = onPath(pathname, "/onboarding");
  const owns = rows.some((row) => row.kind === "owner" && row.status === "active");

  if (active.length === 0) {
    if (rows.some((row) => row.status === "paused")) return onPaused ? null : "/access/paused";
    if (rows.some((row) => row.status === "revoked")) return onEnded ? null : "/access/ended";
    if (onPaused || onEnded || onChoose) return "/start";
    return null;
  }

  if (onboarding && !owns) return null;

  if (active.length > 1 && !selected) return onChoose ? null : "/businesses";

  if (onPaused || onEnded || onStart) return "/dashboard";
  if (onChoose && active.length === 1) return "/dashboard";
  return null;
}

export function pausedMemberships(rows: AccessMembership[]) {
  return rows.filter((row) => row.status === "paused");
}

export function revokedMemberships(rows: AccessMembership[]) {
  return rows.filter((row) => row.status === "revoked");
}
