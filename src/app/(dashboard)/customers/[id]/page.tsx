import BackLink from "@/components/dashboard/BackLink";
import { notFound, redirect } from "next/navigation";
import { getCurrentBusiness } from "@/features/business/queries";
import { getCustomerHistory } from "@/features/customers/history";
import CustomerEditor from "@/features/customers/components/CustomerEditor";
import CustomerHistoryTabs from "@/features/customers/components/CustomerHistoryTabs";
import ActivityList from "@/features/activity/components/ActivityList";
import { customerDebtItems, customerPurchaseItems } from "@/features/customers/activity";

export default async function CustomerHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  const { id } = await params;
  const history = await getCustomerHistory(id);
  if (!history) notFound();

  const archived = Boolean(history.customer.archived_at);
  const digits = history.customer.phone?.replace(/\D/g, "") || "";
  const whatsapp = digits ? `https://wa.me/${digits.replace(/^0/, "234")}` : null;
  const purchases = customerPurchaseItems({ sales: history.sales, debts: history.debts });
  const debts = customerDebtItems({ sales: history.sales, debts: history.debts });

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
          purchases={<ActivityList items={purchases} empty="No linked sales yet. Pick this customer when recording a sale." />}
          debts={<ActivityList items={debts} empty="No debts." />}
        />
      </div>
    </main>
  );
}
