type CustomerActivityItem = {
  id: string;
  type: "sale" | "void" | "payment" | "debt";
  title: string;
  detail: string;
  customer: null;
  amount: number;
  createdAt: string;
  actor: null;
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
  note?: string | null;
  created_at: string;
  status?: string | null;
  payments: PaymentRow[];
};

export function customerActivityItems(source: { sales: SaleRow[]; debts: DebtRow[] }): CustomerActivityItem[] {
  const items: CustomerActivityItem[] = [];

  for (const sale of source.sales) {
    const detail = (sale.sale_items ?? []).map((item) => `${item.quantity} x ${item.name}`).join(", ");
    const voided = sale.status === "voided";
    items.push({
      id: `sale-${sale.id}`,
      type: voided ? "void" : "sale",
      title: voided ? "Sale voided" : "Sale",
      detail,
      customer: null,
      amount: Number(sale.total),
      createdAt: sale.created_at,
      actor: null,
    });
  }

  for (const debt of source.debts) {
    items.push({
      id: `debt-${debt.id}`,
      type: "debt",
      title: debt.note?.trim() || "Debt recorded",
      detail: debt.status === "voided" ? "Voided" : "",
      customer: null,
      amount: Number(debt.amount),
      createdAt: debt.created_at,
      actor: null,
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

  return items.sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
}
