import assert from "node:assert/strict";
import test from "node:test";
import { planStaffInvite, type StaffInviteRow } from "./invite-plan.ts";

const now = Date.parse("2026-12-15T00:00:00.000Z");

function row(patch: Partial<StaffInviteRow> & Pick<StaffInviteRow, "id">): StaffInviteRow {
  return {
    email: "ada@shop.com",
    user_id: null,
    active: true,
    invite_revoked_at: null,
    invite_expires_at: "2026-12-20T00:00:00.000Z",
    ...patch,
  };
}

test("a revoked membership does not block a new invitation", () => {
  const plan = planStaffInvite([
    row({ id: "revoked", user_id: "user-1", active: false, invite_revoked_at: "2026-12-01T00:00:00.000Z", invite_expires_at: null }),
  ], "Ada@Shop.com", now);
  assert.deepEqual(plan, { action: "create" });
});

test("a revoked invitation that was never accepted does not block a new invitation", () => {
  const plan = planStaffInvite([
    row({ id: "old-invite", user_id: null, active: false, invite_revoked_at: "2026-12-01T00:00:00.000Z" }),
  ], "ada@shop.com", now);
  assert.deepEqual(plan, { action: "create" });
});

test("an active membership is not invited again", () => {
  const plan = planStaffInvite([
    row({ id: "active", user_id: "user-1", invite_expires_at: null }),
  ], "ada@shop.com", now);
  assert.equal(plan.action, "reject");
  if (plan.action === "reject") assert.match(plan.message, /already has access/i);
});

test("paused access is resumed instead of re-invited", () => {
  const plan = planStaffInvite([
    row({ id: "paused", user_id: "user-1", active: false, invite_expires_at: null }),
  ], "ada@shop.com", now);
  assert.equal(plan.action, "reject");
  if (plan.action === "reject") assert.match(plan.message, /paused/i);
});

test("an open invitation is reused even when the stored email casing differs", () => {
  const plan = planStaffInvite([
    row({ id: "pending", email: "Ada@Shop.com" }),
    row({ id: "revoked", user_id: "user-1", active: false, invite_revoked_at: "2026-12-01T00:00:00.000Z", invite_expires_at: null }),
  ], "ada@shop.com", now);
  assert.deepEqual(plan, { action: "reuse", id: "pending" });
});

test("an expired invitation is retired and replaced", () => {
  const plan = planStaffInvite([
    row({ id: "expired", invite_expires_at: "2026-12-01T00:00:00.000Z" }),
  ], "ada@shop.com", now);
  assert.deepEqual(plan, { action: "create", retireId: "expired" });
});
