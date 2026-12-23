import LiveRefresh from "@/components/LiveRefresh";
import { redirect } from "next/navigation";
import { getAuthState } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import SavedList from "@/components/SavedList";
import { getCustomers, getDebts } from "@/features/debts/queries";
import DebtList from "@/features/debts/components/DebtList";
import OfflineDebts from "@/features/debts/components/OfflineDebts";

export default async function DebtsPage() {
  const { offline } = await getAuthState();
  let business = null;
  try {
    business = await getCurrentBusiness();
  } catch {
    business = null;
  }
  if (!business) {
    if (!offline) {
      const { user } = await getAuthState();
      if (user) redirect("/onboarding");
      redirect("/login");
    }
    if (offline) {
      return (
        <>
          <LiveRefresh />
          <main className="min-w-0 overflow-x-hidden px-4 py-8 md:px-8">
            <div className="mx-auto max-w-3xl">
              <h1 className="text-2xl font-semibold text-zinc-950">Debt Ledger</h1>
              <p className="mt-2 text-sm text-zinc-500">Offline. Payments stay on this phone until the network returns.</p>
              <OfflineDebts />
            </div>
          </main>
        </>
      );
    }
    redirect("/onboarding");
  }

  const customers = await getCustomers();
  const debts = await getDebts();
  const saved = debts.map((debt) => {
    const balance = Math.max(0, Number(debt.amount) - Number(debt.paid));
    const customer = Array.isArray(debt.customers) ? debt.customers[0] : debt.customers;
    return {
      id: debt.id,
      title: customer?.name || "Customer",
      detail: debt.status === "voided" ? "Voided" : balance > 0 ? `NGN ${balance.toLocaleString()} left` : "Paid",
    };
  });
  const ledger = debts.map((debt) => {
    const balance = Math.max(0, Number(debt.amount) - Number(debt.paid));
    const customer = Array.isArray(debt.customers) ? debt.customers[0] : debt.customers;
    const payments = Array.isArray(debt.debt_payments) ? debt.debt_payments : [];
    return {
      id: debt.id,
      customerId: debt.customer_id,
      name: customer?.name || "Customer",
      note: debt.note || "",
      balance,
      amount: Number(debt.amount),
      paid: Number(debt.paid),
      phone: customer?.phone || null,
      shop: business.name,
      status: debt.status || "open",
      dueDate: debt.due_date || "",
      createdAt: debt.created_at,
      payments: payments
        .map((payment) => ({
          id: payment.id,
          amount: Number(payment.amount),
          kind: payment.kind || "later",
          createdAt: payment.created_at,
        }))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    };
  });

  return (
    <>
    <SavedList storageKey="bizflow-debts" title="Debts" subtitle="Saved for offline." items={saved} />
    <OfflineDebts debts={ledger.map((debt) => ({
      id: debt.id,
      name: debt.name,
      note: debt.note,
      balance: debt.balance,
      amount: debt.amount,
      paid: debt.paid,
      phone: debt.phone,
      shop: business.name,
    }))} />
    <LiveRefresh />
    <main className="min-w-0 overflow-x-hidden px-4 py-6 md:px-8">
      <div className="mx-auto w-full min-w-0 max-w-6xl">
        <DebtList debts={ledger} customers={customers} />
      </div>
    </main>
    </>
  );
}
