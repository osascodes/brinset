import Link from "next/link";
import BackLink from "@/components/dashboard/BackLink";
import { notFound, redirect } from "next/navigation";
import { getCurrentBusiness } from "@/features/business/queries";
import { getCustomerHistory } from "@/features/customers/history";
import CustomerEditor from "@/features/customers/components/CustomerEditor";
import CustomerHistoryTabs from "@/features/customers/components/CustomerHistoryTabs";
import { paymentRecordTitle } from "@/features/customers/rules";
import { formatLagosDateTime } from "@/lib/dates";

export default async function CustomerHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  const { id } = await params;
  const history = await getCustomerHistory(id);
  if (!history) notFound();

  const archived = Boolean(history.customer.archived_at);
  const phone = history.customer.phone?.replace(/\D/g, "").replace(/^0/, "234");

  return (
    <main className="px-4 py-8 md:px-8">
      <div className="mx-auto max-w-3xl">
        <BackLink href="/customers" label="Customers" />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-zinc-950">{history.customer.name}</h1>
          {archived ? <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-600">Archived</span> : null}
        </div>
        <p className="mt-1 text-sm text-zinc-400">{history.customer.phone || "No phone"}</p>
        <div className="mt-4 flex items-center gap-3">
          <p className={history.owed > 0 ? "text-sm text-amber-300" : "text-sm text-emerald-300"}>
            {history.owed > 0 ? `Owes ₦${history.owed.toLocaleString()}` : "Nothing owed"}
          </p>
          {phone ? (
            <a href={`https://wa.me/${phone}`} target="_blank" className="text-sm text-violet-300">WhatsApp</a>
          ) : null}
        </div>
        <CustomerEditor
          customerId={history.customer.id}
          name={history.customer.name}
          phone={history.customer.phone}
          archived={archived}
          canManageArchive={business.role === "owner"}
        />

        <CustomerHistoryTabs
          purchaseCount={history.sales.length}
          debtCount={history.debts.length}
          purchases={
            <div className="space-y-3">
              {history.sales.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-zinc-200 px-4 py-6 text-sm text-zinc-500">No linked sales yet. Pick this customer when recording a sale.</p>
              ) : (
                history.sales.map((sale) => (
                  <Link key={sale.id} href={`/sales/${sale.id}`} className="block rounded-2xl border border-zinc-200 bg-white p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-zinc-950">{(sale.sale_items ?? []).map((item) => `${item.quantity} x ${item.name}`).join(", ") || "Sale"}</p>
                        <p className="mt-1 text-xs text-zinc-500">{formatLagosDateTime(sale.created_at)}</p>
                        {sale.status === "voided" ? <p className="mt-1 text-xs text-zinc-500">Voided</p> : null}
                      </div>
                      <p className="text-sm text-zinc-950">₦{Number(sale.total).toLocaleString()}</p>
                    </div>
                  </Link>
                ))
              )}
            </div>
          }
          debts={
            <div className="space-y-3">
              {history.debts.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-zinc-200 px-4 py-6 text-sm text-zinc-500">No debts.</p>
              ) : (
                history.debts.map((debt) => {
                  const left = Math.max(0, Number(debt.amount) - Number(debt.paid));
                  const voided = debt.status === "voided";
                  return (
                    <div key={debt.id} className="rounded-2xl border border-zinc-200 bg-white p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-zinc-950">{debt.note || "Debt"}</p>
                          <p className="mt-1 text-xs text-zinc-500">{formatLagosDateTime(debt.created_at)}</p>
                        </div>
                        <p className={voided ? "text-sm text-zinc-500" : left > 0 ? "text-sm text-amber-300" : "text-sm text-emerald-300"}>
                          {voided ? "Voided" : left > 0 ? `₦${left.toLocaleString()} left` : "Paid"}
                        </p>
                      </div>
                      <div className="mt-3 space-y-2">
                        {debt.payments.length === 0 ? (
                          <p className="text-sm text-zinc-500">No payments recorded.</p>
                        ) : (
                          debt.payments.map((payment) => (
                            <div key={payment.id} className="flex items-start justify-between gap-3 text-sm">
                              <div>
                                <p className="text-zinc-950">{paymentRecordTitle(payment.kind)}</p>
                                <p className="text-xs text-zinc-500">{formatLagosDateTime(payment.created_at)}</p>
                              </div>
                              <p className="text-zinc-950">₦{Number(payment.amount).toLocaleString()}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          }
        />
      </div>
    </main>
  );
}
