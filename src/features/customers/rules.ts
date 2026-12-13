export type MatchCustomer = {
  id: string;
  name: string;
  phone: string | null;
  archivedAt?: string | null;
};

export type DebtMatch =
  | { action: "insert" }
  | { action: "use"; id: string }
  | { action: "reject"; message: string };

export type StorefrontMatch = { action: "insert" } | { action: "use"; id: string };

export function phoneDigits(value: string | null | undefined) {
  return (value ?? "").replace(/\D/g, "");
}

export function sameCustomerName(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function activeWithPhone(phone: string | null | undefined, existing: MatchCustomer[]) {
  const digits = phoneDigits(phone);
  if (!digits) return [];
  return existing.filter((row) => !row.archivedAt && phoneDigits(row.phone) === digits);
}

export function matchCustomerForDebt(name: string, phone: string | null | undefined, existing: MatchCustomer[]): DebtMatch {
  const digits = phoneDigits(phone);
  if (!digits) return { action: "insert" };
  const matches = activeWithPhone(phone, existing);
  if (matches.length === 0) return { action: "insert" };
  if (matches.length > 1) {
    return { action: "reject", message: "More than one customer has this phone. Choose the customer from the list." };
  }
  if (sameCustomerName(matches[0].name, name)) return { action: "use", id: matches[0].id };
  return {
    action: "reject",
    message: "That phone is already saved under a different name. Choose that customer or use a different phone.",
  };
}

export function matchCustomerForStorefront(name: string, phone: string | null | undefined, existing: MatchCustomer[]): StorefrontMatch {
  const digits = phoneDigits(phone);
  if (!digits) return { action: "insert" };
  const matches = activeWithPhone(phone, existing).filter((row) => sameCustomerName(row.name, name));
  if (matches.length === 1) return { action: "use", id: matches[0].id };
  return { action: "insert" };
}

export function outstandingDebt(debts: { amount: number | string; paid: number | string; status?: string | null }[]) {
  return debts.reduce((sum, debt) => {
    if (debt.status === "voided") return sum;
    return sum + Math.max(Number(debt.amount) - Number(debt.paid), 0);
  }, 0);
}

export function paymentRecordTitle(kind: string | null | undefined) {
  return kind === "initial" ? "Partial sale payment received" : "Debt payment received";
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isCustomerId(value: string) {
  return uuidPattern.test(value);
}
