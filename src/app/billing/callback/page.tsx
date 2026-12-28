import Link from "next/link";
import { confirmPlanPaymentAction } from "@/features/billing/actions";

export default async function BillingCallbackPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string }>;
}) {
  const { reference } = await searchParams;
  let plan = "";
  let purpose = "";
  let errorMessage = "";

  if (!reference) {
    errorMessage = "Payment reference is missing.";
  } else {
    const result = await confirmPlanPaymentAction(reference);
    if (!result.ok) errorMessage = result.message;
    else {
      plan = result.plan;
      purpose = result.purpose;
    }
  }

  const cardUpdate = !errorMessage && purpose === "update_method";

  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-6 text-zinc-950">
      <div className="w-full max-w-md text-center">
        <h1 className="text-3xl font-semibold">{errorMessage ? "Payment not confirmed" : cardUpdate ? "Card updated" : "Plan updated"}</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-600">
          {errorMessage || (cardUpdate
            ? "Paystack confirmed the card check. This was not a subscription charge and did not start another billing cycle."
            : `Your shop is now on ${plan === "pro" ? "Pro" : "Starter"}.`)}
        </p>
        <Link href="/settings" className="mt-8 inline-flex h-12 w-full items-center justify-center rounded-lg bg-[#635BFF] text-sm font-semibold text-white">
          Back to settings
        </Link>
      </div>
    </main>
  );
}
