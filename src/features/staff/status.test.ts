import assert from "node:assert/strict";
import test from "node:test";
import {
  accessDestination,
  staffActions,
  staffMembershipStatus,
  type AccessMembership,
} from "./status.ts";

const now = Date.parse("2026-12-10T00:00:00.000Z");

test("joined staff are active, paused, or revoked without overlap", () => {
  assert.equal(staffMembershipStatus({ user_id: "u", active: true, invite_revoked_at: null }, now), "active");
  assert.equal(staffMembershipStatus({ user_id: "u", active: false, invite_revoked_at: null }, now), "paused");
  assert.equal(staffMembershipStatus({ user_id: "u", active: false, invite_revoked_at: "2026-12-01T00:00:00.000Z" }, now), "revoked");
  assert.equal(staffMembershipStatus({ user_id: "u", active: true, invite_revoked_at: "2026-12-01T00:00:00.000Z" }, now), "revoked");
});

test("pending invites are not treated as paused memberships", () => {
  assert.equal(staffMembershipStatus({ user_id: null, active: true, invite_revoked_at: null, invite_expires_at: "2026-12-20T00:00:00.000Z" }, now), "pending");
  assert.equal(staffMembershipStatus({ user_id: null, active: true, invite_revoked_at: null, invite_expires_at: "2026-12-01T00:00:00.000Z" }, now), "expired");
  assert.equal(staffMembershipStatus({ user_id: null, active: false, invite_revoked_at: "2026-12-01T00:00:00.000Z" }, now), "revoked");
});

test("owner actions follow membership status", () => {
  assert.deepEqual(staffActions("active", true), { pause: true, resume: false, revoke: true, inviteAgain: false });
  assert.deepEqual(staffActions("paused", true), { pause: false, resume: true, revoke: true, inviteAgain: false });
  assert.deepEqual(staffActions("revoked", true), { pause: false, resume: false, revoke: false, inviteAgain: true });
  assert.equal(staffActions("pending", false).pause, false);
  assert.equal(staffActions("pending", false).revoke, true);
});

function row(status: AccessMembership["status"], kind: AccessMembership["kind"] = "staff", name = "Shop"): AccessMembership {
  return { businessId: `${kind}-${name}`, businessName: name, role: kind === "owner" ? "owner" : "Sales", kind, status };
}

test("paused-only staff go to the paused screen and stay off the chooser", () => {
  const rows = [row("paused", "staff", "Ada Stores")];
  assert.equal(accessDestination(rows, "/start"), "/access/paused");
  assert.equal(accessDestination(rows, "/dashboard"), "/access/paused");
  assert.equal(accessDestination(rows, "/sales"), "/access/paused");
  assert.equal(accessDestination(rows, "/onboarding"), "/access/paused");
  assert.equal(accessDestination(rows, "/access/paused"), null);
});

test("revoked-only staff go to the ended screen", () => {
  const rows = [row("revoked", "staff", "Ada Stores")];
  assert.equal(accessDestination(rows, "/login"), "/access/ended");
  assert.equal(accessDestination(rows, "/access/ended"), null);
  assert.equal(accessDestination(rows, "/access/paused"), "/access/ended");
});

test("an unrelated active membership keeps working", () => {
  const rows = [row("paused", "staff", "Shop A"), row("active", "owner", "Shop B")];
  assert.equal(accessDestination(rows, "/dashboard"), null);
  assert.equal(accessDestination(rows, "/access/paused"), "/dashboard");
  assert.equal(accessDestination(rows, "/sales/123"), null);
});

test("someone with no membership still uses the normal start flow", () => {
  assert.equal(accessDestination([], "/start"), null);
  assert.equal(accessDestination([], "/dashboard"), null);
  assert.equal(accessDestination([], "/access/paused"), "/start");
});
