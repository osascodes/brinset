import assert from "node:assert/strict";
import test from "node:test";
import {
  isCustomerId,
  matchCustomerForDebt,
  matchCustomerForStorefront,
  outstandingDebt,
  paymentRecordTitle,
} from "./rules.ts";

const ada = { id: "ada", name: "Ada Obi", phone: "0803 111 2222", archivedAt: null };
const adaArchived = { id: "old", name: "Ada Obi", phone: "08031112222", archivedAt: "2026-01-01T00:00:00Z" };
const bola = { id: "bola", name: "Bola Ade", phone: "08031112222", archivedAt: null };
const secondAda = { id: "ada-2", name: "Ada Obi", phone: "08031112222", archivedAt: null };

test("debt matching does not reuse a name when the phone is blank", () => {
  const result = matchCustomerForDebt("Ada Obi", "", [ada]);
  assert.deepEqual(result, { action: "insert" });
});

test("debt matching reuses one active customer with the same phone and name", () => {
  const result = matchCustomerForDebt(" ada obi ", "08031112222", [ada, adaArchived]);
  assert.deepEqual(result, { action: "use", id: "ada" });
});

test("debt matching refuses a phone that belongs to a different name", () => {
  const result = matchCustomerForDebt("Chioma", "0803 111 2222", [ada]);
  assert.equal(result.action, "reject");
});

test("debt matching refuses several customers with the same phone", () => {
  const result = matchCustomerForDebt("Ada Obi", "08031112222", [ada, secondAda]);
  assert.equal(result.action, "reject");
});

test("debt matching does not revive an archived phone match", () => {
  const result = matchCustomerForDebt("Ada Obi", "08031112222", [adaArchived]);
  assert.deepEqual(result, { action: "insert" });
});

test("storefront reuses only one active same name and phone", () => {
  assert.deepEqual(matchCustomerForStorefront("Ada Obi", "08031112222", [ada, bola]), { action: "use", id: "ada" });
  assert.deepEqual(matchCustomerForStorefront("Chioma", "08031112222", [ada]), { action: "insert" });
  assert.deepEqual(matchCustomerForStorefront("Ada Obi", "08031112222", [ada, secondAda]), { action: "insert" });
  assert.deepEqual(matchCustomerForStorefront("Ada Obi", "", [ada]), { action: "insert" });
  assert.deepEqual(matchCustomerForStorefront("Ada Obi", "08031112222", [adaArchived]), { action: "insert" });
});

test("outstanding debt ignores voided rows and keeps their records out of the total", () => {
  assert.equal(outstandingDebt([
    { amount: 1000, paid: 200, status: "open" },
    { amount: 5000, paid: 0, status: "voided" },
    { amount: "300", paid: "50", status: "open" },
  ]), 1050);
});

test("payment labels match the activity feed", () => {
  assert.equal(paymentRecordTitle("initial"), "Partial sale payment received");
  assert.equal(paymentRecordTitle("later"), "Debt payment received");
  assert.equal(paymentRecordTitle(null), "Debt payment received");
});

test("customer history ids must be uuids", () => {
  assert.equal(isCustomerId("6f1e8c3e-6e3a-4f0b-9a1d-0c2b7a6e5d11"), true);
  assert.equal(isCustomerId("6f1e8c3e-6e3a-4f0b-9a1d-0c2b7a6e5d11,business_id.neq.x"), false);
});
