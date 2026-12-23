import assert from "node:assert/strict";
import test from "node:test";
import {
  clientPaymentDecision,
  nextDebtAfterPayment,
  paymentFieldControls,
  resolvePaymentSubmission,
  serverPaymentDecision,
} from "./payment.ts";
import { enqueueDebtPayment, unsyncedDebtPayments, type QueuedPayment } from "./offline.ts";

test("the payment amount stays submittable while the request is pending", () => {
  assert.deepEqual(paymentFieldControls(false), { amountDisabled: false, amountReadOnly: false, submitDisabled: false });
  assert.deepEqual(paymentFieldControls(true), { amountDisabled: false, amountReadOnly: true, submitDisabled: true });
});

test("a positive payment is accepted, including one dropped from form data", () => {
  const omitted = new FormData();
  omitted.set("debt_id", "debt-1");
  const recovered = resolvePaymentSubmission(omitted, "2500", 10000);
  assert.equal(recovered.ok, true);
  if (recovered.ok) {
    assert.equal(recovered.amount, 2500);
    assert.equal(omitted.get("payment"), "2500.00");
  }

  const present = new FormData();
  present.set("payment", "1500.50");
  const direct = resolvePaymentSubmission(present, "", 2000);
  assert.equal(direct.ok, true);
  if (direct.ok) assert.equal(direct.amount, 1500.5);
});

test("currency formatting does not turn a positive payment into zero", () => {
  const decision = clientPaymentDecision("₦1,500", 2000);
  assert.equal(decision.ok, true);
  if (decision.ok) assert.equal(decision.amount, 1500);
});

test("zero, blank, and negative payments are rejected", () => {
  for (const raw of ["", "0", "0.00", "-10", "₦0", "  "]) {
    const form = new FormData();
    form.set("payment", raw);
    const decision = resolvePaymentSubmission(form, raw, 1000);
    assert.equal(decision.ok, false, raw);
    if (!decision.ok) assert.equal(decision.message, "Payment must be more than 0");
  }
});

test("a payment above the outstanding balance is rejected", () => {
  const form = new FormData();
  form.set("payment", "1500");
  const decision = resolvePaymentSubmission(form, "1500", 1000);
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.message, "Payment is more than what is left");
});

test("paid and voided debts cannot take another payment", () => {
  const paid = serverPaymentDecision("100", { amount: 1000, paid: 1000, status: "open" });
  assert.equal(paid.ok, false);
  if (!paid.ok) assert.equal(paid.message, "This debt is already paid");

  const voided = serverPaymentDecision("100", { amount: 1000, paid: 0, status: "voided" });
  assert.equal(voided.ok, false);
  if (!voided.ok) assert.equal(voided.message, "This debt is voided");
});

test("the server accepts a positive amount and rejects zero", () => {
  const ok = serverPaymentDecision("400.50", { amount: 1000, paid: 100, status: "open" });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.amount, 400.5);
  const zero = serverPaymentDecision("0", { amount: 1000, paid: 0, status: "open" });
  assert.equal(zero.ok, false);
  if (!zero.ok) assert.equal(zero.message, "Payment must be greater than 0");
});

test("partial repayment reduces the remaining balance", () => {
  const next = nextDebtAfterPayment(
    { amount: 10000, paid: 0, balance: 10000, payments: [] as { id: string; amount: number }[] },
    2500,
    { id: "p1", amount: 2500 },
  );
  assert.equal(next.paid, 2500);
  assert.equal(next.balance, 7500);
  assert.equal(next.payments[0].id, "p1");
});

test("final repayment clears the balance", () => {
  const next = nextDebtAfterPayment(
    { amount: 10000, paid: 7500, balance: 2500, payments: [] as { id: string }[] },
    2500,
    { id: "p2" },
  );
  assert.equal(next.paid, 10000);
  assert.equal(next.balance, 0);
});

test("offline payments stay queued until sync succeeds, without a duplicate id", () => {
  const first: QueuedPayment = { id: "pay-1", debtId: "debt-1", name: "Ada", payment: 2500 };
  const second: QueuedPayment = { id: "pay-2", debtId: "debt-2", name: "Ada", payment: 500 };
  const queued = enqueueDebtPayment(enqueueDebtPayment([first], first), second);
  assert.deepEqual(queued.map((item) => item.id), ["pay-1", "pay-2"]);
  const waiting = unsyncedDebtPayments(queued, [
    { id: "pay-1", ok: true },
    { id: "pay-2", ok: false },
  ]);
  assert.deepEqual(waiting.map((item) => item.id), ["pay-2"]);
  assert.deepEqual(unsyncedDebtPayments(queued, [
    { id: "pay-1", ok: true },
    { id: "pay-2", ok: true },
  ]), []);
});
