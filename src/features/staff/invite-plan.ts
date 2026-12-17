export type StaffInviteRow = {
  id: string;
  email: string | null;
  user_id: string | null;
  active: boolean;
  invite_revoked_at: string | null;
  invite_expires_at?: string | null;
};

export type StaffInvitePlan =
  | { action: "reject"; message: string }
  | { action: "reuse"; id: string }
  | { action: "create"; retireId?: string };

function sameEmail(row: StaffInviteRow, email: string) {
  return (row.email || "").trim().toLowerCase() === email;
}

function pending(row: StaffInviteRow) {
  return !row.user_id && row.active && !row.invite_revoked_at;
}

// A revoked membership stays revoked. Re-inviting creates a new invitation row.
export function planStaffInvite(rows: StaffInviteRow[], email: string, now = Date.now()): StaffInvitePlan {
  const normalized = email.trim().toLowerCase();
  const same = rows.filter((row) => sameEmail(row, normalized));
  const openMemberships = same.filter((row) => row.user_id && !row.invite_revoked_at);
  if (openMemberships.some((row) => row.active)) return { action: "reject", message: "This person already has access." };
  if (openMemberships.length > 0) {
    return { action: "reject", message: "This person's access is paused. Resume their access instead of sending a new invitation." };
  }

  const invites = same.filter(pending);
  const open = invites.find((row) => !row.invite_expires_at || new Date(row.invite_expires_at).getTime() > now);
  if (open) return { action: "reuse", id: open.id };
  const expired = invites.find((row) => row.invite_expires_at && new Date(row.invite_expires_at).getTime() <= now);
  return expired ? { action: "create", retireId: expired.id } : { action: "create" };
}
