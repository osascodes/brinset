import type { QueuedSale } from "./offline";

export function queuedSaleFormData(sale: QueuedSale) {
  const formData = new FormData();
  formData.set("items", JSON.stringify(sale.items));
  if (sale.customer_id) formData.set("customer_id", sale.customer_id);
  formData.set("payment_mode", sale.payment_mode || (sale.on_credit ? "unpaid" : "paid"));
  if (sale.amount_received) formData.set("amount_received", String(sale.amount_received));
  if (sale.discount) formData.set("discount", String(sale.discount));
  formData.set("submission_key", sale.id);
  return formData;
}

export function queuedSaleRemains(result: { error?: string } | undefined) {
  return Boolean(result?.error);
}

export function salesLeftInQueue(queue: QueuedSale[], outcomes: Array<{ error?: string } | "thrown">) {
  return queue.filter((sale, index) => {
    const outcome = outcomes[index];
    if (outcome === "thrown") return true;
    return queuedSaleRemains(outcome);
  });
}
