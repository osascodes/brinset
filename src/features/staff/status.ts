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
  return rows.some((row) => row.status === "active");
}

export function accessDestination(rows: AccessMembership[], pathname: string) {
  const active = hasActiveMembership(rows);
  const paused = rows.some((row) => row.status === "paused");
  const revoked = rows.some((row) => row.status === "revoked");
  const onPaused = pathname === "/access/paused" || pathname.startsWith("/access/paused/");
  const onEnded = pathname === "/access/ended" || pathname.startsWith("/access/ended/");

  if (active) {
    if (onPaused || onEnded) return "/dashboard";
    return null;
  }
  if (paused) return onPaused ? null : "/access/paused";
  if (revoked) return onEnded ? null : "/access/ended";
  if (onPaused || onEnded) return "/start";
  return null;
}

export function pausedMemberships(rows: AccessMembership[]) {
  return rows.filter((row) => row.status === "paused");
}

export function revokedMemberships(rows: AccessMembership[]) {
  return rows.filter((row) => row.status === "revoked");
}
