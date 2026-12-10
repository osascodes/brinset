export type InviteRecord = {
  email: string | null;
  userId: string | null;
  active: boolean;
  revokedAt: string | null;
  expiresAt: string | null;
};

export type InviteDecision =
  | { ok: true }
  | {
      ok: false;
      reason: "missing-email" | "not-found" | "email-mismatch" | "used" | "expired" | "inactive" | "already-member";
    };

export function normalizeAccountEmail(value: string | null | undefined) {
  const email = String(value || "").trim().toLowerCase();
  return email.includes("@") ? email : "";
}

export function evaluateInviteAcceptance(input: {
  authenticatedEmail: string | null | undefined;
  invite: InviteRecord | null;
  alreadyMember?: boolean;
  now?: number;
}): InviteDecision {
  const email = normalizeAccountEmail(input.authenticatedEmail);
  if (!email) return { ok: false, reason: "missing-email" };
  if (!input.invite) return { ok: false, reason: "not-found" };

  const invited = normalizeAccountEmail(input.invite.email);
  if (!invited || invited !== email) return { ok: false, reason: "email-mismatch" };
  if (input.invite.userId) return { ok: false, reason: "used" };

  const now = input.now ?? Date.now();
  if (input.invite.expiresAt && new Date(input.invite.expiresAt).getTime() <= now) {
    return { ok: false, reason: "expired" };
  }
  if (!input.invite.active || input.invite.revokedAt) return { ok: false, reason: "inactive" };
  if (input.alreadyMember) return { ok: false, reason: "already-member" };
  return { ok: true };
}

export function inviteAcceptanceMessage(decision: InviteDecision) {
  if (decision.ok) return "";
  if (decision.reason === "missing-email") return "Your account has no email address.";
  if (decision.reason === "email-mismatch") return "This invitation was sent to a different email address.";
  if (decision.reason === "used") return "This invitation has already been used.";
  if (decision.reason === "expired") return "This invitation has expired.";
  if (decision.reason === "already-member") return "You already belong to this business. Ask the owner to restore your access.";
  if (decision.reason === "inactive") return "This invitation is no longer valid.";
  return "Invite code is not valid.";
}
