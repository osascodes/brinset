export type CustomerActivityItem = {
  id: string;
  type: "sale" | "void" | "credit" | "payment" | "debt";
  title: string;
  detail: string;
  customer: null;
  amount: number;
  createdAt: string;
  actor: null;
  href?: string;
  status?: string;
};

type SaleRow = {
  id: string;
  total: number | string;
  created_at: string;
  status?: string | null;
  sale_items?: { name: string; quantity: number }[] | null;
};

type PaymentRow = {
  id: string;
  amount: number | string;
  kind?: string | null;
  created_at: string;
};

type DebtRow = {
  id: string;
  amount: number | string;
  paid?: number | string | null;
  note?: string | null;
  created_at: string;
  status?: string | null;
  sale_id?: string | null;
  payments: PaymentRow[];
};

function saleDetail(sale: SaleRow) {
  return (sale.sale_items ?? []).map((item) => `${item.quantity} x ${item.name}`).join(", ");
}

function amountLeft(debt: DebtRow) {
  return Math.max(0, Number(debt.amount) - Number(debt.paid || 0));
}

function debtStatus(debt: DebtRow) {
  if (debt.status === "voided") return "Voided";
  const left = amountLeft(debt);
  return left > 0 ? `₦${left.toLocaleString()} left` : "Paid";
}

function creditStatus(saleId: string, debts: DebtRow[]) {
  const linked = debts.filter((debt) => debt.sale_id === saleId && debt.status !== "voided");
  if (linked.length === 0) return null;
  const left = linked.reduce((sum, debt) => sum + amountLeft(debt), 0);
  const paid = linked.reduce((sum, debt) => sum + Number(debt.paid || 0), 0);
  if (left <= 0) return null;
  return paid > 0 ? "Partly paid" : "On credit";
}

function byNewest(left: CustomerActivityItem, right: CustomerActivityItem) {
  return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
}

export function customerPurchaseItems(source: { sales: SaleRow[]; debts: DebtRow[] }): CustomerActivityItem[] {
  const items: CustomerActivityItem[] = source.sales.map((sale) => {
    const voided = sale.status === "voided";
    const credit = voided ? null : creditStatus(sale.id, source.debts);
    const type: CustomerActivityItem["type"] = voided ? "void" : credit ? "credit" : "sale";
    return {
      id: `sale-${sale.id}`,
      type,
      title: voided ? "Sale voided" : credit ? "Credit sale" : "Sale",
      detail: saleDetail(sale),
      customer: null,
      amount: Number(sale.total),
      createdAt: sale.created_at,
      actor: null,
      href: `/sales/${sale.id}`,
      status: credit || undefined,
    };
  });
  return items.sort(byNewest);
}

export function customerDebtItems(source: { sales: SaleRow[]; debts: DebtRow[] }): CustomerActivityItem[] {
  const items: CustomerActivityItem[] = [];
  for (const debt of source.debts) {
    const sale = source.sales.find((row) => row.id === debt.sale_id);
    const credit = Boolean(debt.sale_id);
    items.push({
      id: `debt-${debt.id}`,
      type: credit ? "credit" : "debt",
      title: debt.note?.trim() || (credit ? "Credit sale" : "Debt recorded"),
      detail: sale ? saleDetail(sale) : "",
      customer: null,
      amount: Number(debt.amount),
      createdAt: debt.created_at,
      actor: null,
      href: debt.sale_id ? `/sales/${debt.sale_id}` : undefined,
      status: debtStatus(debt),
    });
    for (const payment of debt.payments) {
      items.push({
        id: `payment-${payment.id}`,
        type: "payment",
        title: payment.kind === "initial" ? "Partial sale payment received" : "Debt payment received",
        detail: "",
        customer: null,
        amount: Number(payment.amount),
        createdAt: payment.created_at,
        actor: null,
      });
    }
  }
  return items.sort(byNewest);
}
