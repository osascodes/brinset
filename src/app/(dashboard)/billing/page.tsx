import { redirect } from "next/navigation";
import { getCurrentBusiness } from "@/features/business/queries";
import { getBillingDesk } from "@/features/billing/queries";
import BillingDesk from "@/features/billing/components/BillingDesk";

export default async function BillingPage() {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  if (business.role !== "owner") redirect("/dashboard");
  const desk = await getBillingDesk(business.id);

  return (
    <main className="px-4 py-8 md:px-8">
      <div className="mx-auto max-w-3xl">
        <header>
          <h1 className="text-2xl font-semibold text-zinc-950">Billing</h1>
          <p className="mt-2 text-sm text-zinc-500">Plan, card, and payments for {business.name}. A card is charged only after you confirm.</p>
        </header>
        <div className="mt-6">
          <BillingDesk desk={desk} />
        </div>
      </div>
    </main>
  );
}
