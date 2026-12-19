import Link from "next/link";
import BackLink from "@/components/dashboard/BackLink";
import { notFound, redirect } from "next/navigation";
import { getCurrentBusiness } from "@/features/business/queries";
import { getCustomerHistory } from "@/features/customers/history";
import CustomerEditor from "@/features/customers/components/CustomerEditor";
import CustomerHistoryTabs from "@/features/customers/components/CustomerHistoryTabs";
import ActivityList from "@/features/activity/components/ActivityList";
import { customerActivityItems } from "@/features/customers/activity";
import { paymentRecordTitle } from "@/features/customers/rules";
import { formatLagosDateTime } from "@/lib/dates";

export default async function CustomerHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  const { id } = await params;
  const history = await getCustomerHistory(id);
  if (!history) notFound();

  const archived = Boolean(history.customer.archived_at);
  const digits = history.customer.phone?.replace(/\D/g, "") || "";
  const whatsapp = digits ? `https://wa.me/${digits.replace(/^0/, "234")}` : null;
  const activity = customerActivityItems({ sales: history.sales, debts: history.debts });

  return (
    <main className="px-4 py-8 md:px-8">
      <div className="mx-auto max-w-3xl">
        <BackLink href="/customers" label="Customers" />
        <CustomerEditor
          customerId={history.customer.id}
          name={history.customer.name}
          phone={history.customer.phone}
          owed={history.owed}
          whatsapp={whatsapp}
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

        <section className="mt-8">
          <h2 className="text-lg font-semibold text-zinc-950">Activity</h2>
          <ActivityList items={activity} empty="No activity for this customer yet." />
        </section>
      </div>
    </main>
  );
}
