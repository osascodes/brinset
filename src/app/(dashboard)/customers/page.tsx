import { getAuthState } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import { getCustomers, getArchivedCustomers } from "@/features/customers/queries";
import CustomerForm from "@/features/customers/components/CustomerForm";
import CustomerList from "@/features/customers/components/CustomerList";
import SavedList from "@/components/SavedList";
import Link from "next/link";
import { redirect } from "next/navigation";

export default async function CustomersPage() {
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
    if (offline) return <SavedList storageKey="bizflow-customers" title="Customers" subtitle="Last saved customers." offline />;
    redirect("/onboarding");
  }
  const customers = await getCustomers();
  const archived = business.role === "owner" ? await getArchivedCustomers() : [];
  const saved = customers.map((customer) => ({
    id: customer.id,
    title: customer.name,
    detail: `${customer.phone || "No phone"} · owes NGN ${customer.owed.toLocaleString()}`,
    href: `/customers/${customer.id}`,
  }));

  return (
    <>
      <SavedList storageKey="bizflow-customers" title="Customers" subtitle="Saved for offline." items={saved} />
      <main className="px-4 py-8 md:px-8">
        <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[320px_1fr]">
          <div>
            <h1 className="text-2xl font-semibold text-zinc-950">Customers</h1>
            <p className="mt-2 text-sm text-zinc-400">People who buy from you. Debt shows here if they still owe.</p>
            <div className="mt-6">
              <CustomerForm />
            </div>
          </div>
          <CustomerList customers={customers} />
          {archived.length > 0 ? (
            <div className="lg:col-start-2">
              <h2 className="text-sm font-semibold text-zinc-950">Archived</h2>
              <p className="mt-1 text-sm text-zinc-500">Hidden from new sales and debts. Their records stay available.</p>
              <div className="mt-3 space-y-2">
                {archived.map((customer) => (
                  <Link key={customer.id} href={`/customers/${customer.id}`} className="block rounded-2xl border border-zinc-200 bg-white px-4 py-3">
                    <p className="font-semibold text-zinc-950">{customer.name}</p>
                    <p className="mt-1 text-sm text-zinc-500">{customer.phone || "No phone"}</p>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </>
  );
}
