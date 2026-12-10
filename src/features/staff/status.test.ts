import assert from "node:assert/strict";
import test from "node:test";
import {
  accessDestination,
  activeWorkspaces,
  selectedWorkspace,
  staffActions,
  staffMembershipStatus,
  unavailableWorkspaces,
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

function row(status: AccessMembership["status"], kind: AccessMembership["kind"] = "staff", name = "Shop", businessId?: string): AccessMembership {
  return {
    businessId: businessId || `${kind}-${name}`,
    businessName: name,
    role: kind === "owner" ? "owner" : "Sales",
    kind,
    status,
  };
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

test("owner only and staff only open that workspace", () => {
  const owner = [row("active", "owner", "My Shop")];
  const staff = [row("active", "staff", "Ada Stores")];
  assert.equal(selectedWorkspace(owner, null)?.businessName, "My Shop");
  assert.equal(selectedWorkspace(staff, null)?.kind, "staff");
  assert.equal(accessDestination(owner, "/dashboard"), null);
  assert.equal(accessDestination(staff, "/sales"), null);
  assert.equal(accessDestination(owner, "/businesses"), "/dashboard");
  assert.equal(accessDestination(staff, "/start"), "/dashboard");
});

test("owning a business does not hide staff work at another business", () => {
  const owned = row("active", "owner", "My Shop");
  const job = row("active", "staff", "Ada Stores");
  assert.deepEqual(activeWorkspaces([owned, job]).map((item) => item.businessName), ["Ada Stores", "My Shop"]);
  assert.equal(accessDestination([owned, job], "/dashboard", null), "/businesses");
  assert.equal(accessDestination([owned, job], "/start", null), "/businesses");
  assert.equal(accessDestination([owned, job], "/login", null), "/businesses");
  assert.equal(accessDestination([owned, job], "/businesses", null), null);
  assert.equal(selectedWorkspace([owned, job], null), null);
  assert.equal(selectedWorkspace([owned, job], job.businessId)?.kind, "staff");
  assert.equal(selectedWorkspace([owned, job], owned.businessId)?.kind, "owner");
  assert.equal(accessDestination([owned, job], "/dashboard", job.businessId), null);
  assert.equal(accessDestination([owned, job], "/sales/1", owned.businessId), null);
});

test("several staff businesses require an explicit choice", () => {
  const ada = row("active", "staff", "Ada Stores");
  const bola = row("active", "staff", "Bola Gadgets");
  assert.equal(accessDestination([ada, bola], "/dashboard", null), "/businesses");
  assert.equal(accessDestination([ada, bola], "/onboarding", null), null);
  assert.equal(selectedWorkspace([ada, bola], ada.businessId)?.businessName, "Ada Stores");
  assert.notEqual(selectedWorkspace([ada, bola], ada.businessId)?.businessId, bola.businessId);
  assert.equal(accessDestination([ada, bola], "/businesses", bola.businessId), null);
});

test("pausing or revoking one membership leaves the others open", () => {
  const paused = row("paused", "staff", "Ada Stores");
  const revoked = row("revoked", "staff", "Closed Shop");
  const owned = row("active", "owner", "My Shop");
  const other = row("active", "staff", "Bola Gadgets");
  const rows = [paused, revoked, owned, other];
  assert.deepEqual(activeWorkspaces(rows).map((item) => item.businessName), ["Bola Gadgets", "My Shop"]);
  assert.deepEqual(unavailableWorkspaces(rows).map((item) => item.businessName), ["Ada Stores", "Closed Shop"]);
  assert.equal(paused.status, "paused");
  assert.equal(owned.status, "active");
  assert.equal(accessDestination(rows, "/dashboard", paused.businessId), "/businesses");
  assert.equal(selectedWorkspace([paused, owned], paused.businessId)?.businessName, "My Shop");
  assert.equal(accessDestination([paused, owned], "/dashboard", null), null);
  assert.equal(accessDestination([revoked, other], "/dashboard", null), null);
  assert.equal(accessDestination([paused], "/dashboard", paused.businessId), "/access/paused");
  assert.equal(accessDestination([revoked], "/dashboard", revoked.businessId), "/access/ended");
});

test("the same business is not listed twice when the owner is also a staff row", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const rows = [row("active", "staff", "My Shop", id), row("paused", "staff", "My Shop", id), row("active", "owner", "My Shop", id)];
  const open = activeWorkspaces(rows);
  assert.equal(open.length, 1);
  assert.equal(open[0]?.kind, "owner");
  assert.equal(unavailableWorkspaces(rows).length, 0);
  assert.equal(selectedWorkspace(rows, null)?.kind, "owner");
});

