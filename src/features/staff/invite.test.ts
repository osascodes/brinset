import assert from "node:assert/strict";
import test from "node:test";
import { evaluateInviteAcceptance, inviteAcceptanceMessage } from "./invite.ts";

const now = Date.parse("2026-12-10T00:00:00.000Z");

const openInvite = {
  email: "Ada@Shop.com",
  userId: null,
  active: true,
  revokedAt: null,
  expiresAt: "2026-12-20T00:00:00.000Z",
};

test("the authenticated email can accept a matching invitation", () => {
  const decision = evaluateInviteAcceptance({
    authenticatedEmail: " ada@shop.com ",
    invite: openInvite,
    now,
  });
  assert.deepEqual(decision, { ok: true });
  assert.equal(inviteAcceptanceMessage(decision), "");
});

test("a different authenticated email cannot accept the invitation", () => {
  const decision = evaluateInviteAcceptance({
    authenticatedEmail: "other@shop.com",
    invite: { ...openInvite, expiresAt: "2026-12-01T00:00:00.000Z", userId: "already" },
    now,
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.reason, "email-mismatch");
  assert.match(inviteAcceptanceMessage(decision), /different email/i);
});

test("a missing authenticated email is rejected before the invitation is accepted", () => {
  for (const authenticatedEmail of [null, undefined, "", "   ", "not-an-email"]) {
    const decision = evaluateInviteAcceptance({ authenticatedEmail, invite: openInvite, now });
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.equal(decision.reason, "missing-email");
  }
});

test("an expired invitation is rejected for the invited account", () => {
  const decision = evaluateInviteAcceptance({
    authenticatedEmail: "ada@shop.com",
    invite: { ...openInvite, expiresAt: "2026-12-01T00:00:00.000Z" },
    now,
  });
  assert.deepEqual(decision, { ok: false, reason: "expired" });
});

test("a used invitation cannot be accepted again", () => {
  const decision = evaluateInviteAcceptance({
    authenticatedEmail: "ada@shop.com",
    invite: { ...openInvite, userId: "user-1" },
    now,
  });
  assert.deepEqual(decision, { ok: false, reason: "used" });
  assert.match(inviteAcceptanceMessage(decision), /already been used/i);
});
