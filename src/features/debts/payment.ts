export function paymentFieldControls(pending: boolean) {
  // The amount must stay enabled. Disabling it before FormData is built drops
  // the value, and a real payment is then rejected as empty.
  return { amountDisabled: false, amountReadOnly: pending, submitDisabled: pending };
}

function cents(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

export function parsePaymentAmount(raw: string): { ok: true; amount: number } | { ok: false; message: string } {
  const cleaned = raw.trim().replace(/^NGN/i, "").replace(/₦/g, "").replace(/\s/g, "").replace(/,/g, "");
  if (!cleaned || cleaned === "." || /^-/.test(cleaned)) {
    return { ok: false, message: "Payment must be more than 0" };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return { ok: false, message: "Enter a valid payment amount" };
  }
  const amount = cents(Number(cleaned)) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, message: "Payment must be more than 0" };
  }
  return { ok: true, amount };
}

export function clientPaymentDecision(raw: string, balance: number, status?: string) {
  if (status === "voided") return { ok: false as const, message: "This debt is voided" };
  const parsed = parsePaymentAmount(raw);
  if (!parsed.ok) return parsed;
  if (cents(balance) <= 0) return { ok: false as const, message: "This debt is already paid" };
  if (cents(parsed.amount) > cents(balance)) return { ok: false as const, message: "Payment is more than what is left" };
  return { ok: true as const, amount: parsed.amount, wire: parsed.amount.toFixed(2) };
}

export function serverPaymentDecision(
  raw: string,
  debt: { amount: number; paid: number; status?: string },
) {
  if (debt.status === "voided") return { ok: false as const, message: "This debt is voided" };
  const parsed = parsePaymentAmount(raw);
  if (!parsed.ok) {
    return {
      ok: false as const,
      message: parsed.message === "Payment must be more than 0" ? "Payment must be greater than 0" : parsed.message,
    };
  }
  const balance = Math.max(0, cents(debt.amount) - cents(debt.paid)) / 100;
  if (cents(balance) <= 0) return { ok: false as const, message: "This debt is already paid" };
  if (cents(parsed.amount) > cents(balance)) return { ok: false as const, message: "Payment is more than what is left" };
  return { ok: true as const, amount: parsed.amount };
}

export function resolvePaymentSubmission(formData: FormData, captured: string, balance: number, status?: string) {
  const submitted = String(formData.get("payment") ?? "");
  const raw = submitted.trim() ? submitted : captured;
  const decision = clientPaymentDecision(raw, balance, status);
  if (decision.ok) formData.set("payment", decision.wire);
  return decision;
}

export function nextDebtAfterPayment<T extends { paid: number; balance: number; payments: P[] }, P>(
  debt: T,
  amount: number,
  payment: P,
): T {
  return {
    ...debt,
    paid: (cents(debt.paid) + cents(amount)) / 100,
    balance: Math.max(0, cents(debt.balance) - cents(amount)) / 100,
    payments: [payment, ...debt.payments],
  };
}
