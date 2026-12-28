import Link from "next/link";

export default function PlanCard({
  plan,
  trialEnds,
}: {
  plan?: string | null;
  trialEnds?: string | null;
}) {
  const trialLabel = trialEnds
    ? new Date(trialEnds).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })
    : null;
  const label = plan === "pro" ? "Pro" : plan === "starter" ? "Starter" : "Free trial";

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5">
      <h2 className="text-base font-semibold text-zinc-950">Subscription & Plan</h2>
      <p className="mt-1 text-sm text-zinc-500">Your current plan. Payments and card updates happen in Billing.</p>
      <p className="mt-4 text-sm text-zinc-500">Current plan</p>
      <p className="mt-1 text-lg font-semibold text-zinc-950">{label}</p>
      {plan !== "starter" && plan !== "pro" && trialLabel ? (
        <p className="mt-1 text-sm text-zinc-600">Pro access until {trialLabel}</p>
      ) : null}
      <p className="mt-3 text-sm text-zinc-400">A plan changes only after Paystack confirms the payment.</p>
      <Link href="/billing" className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#635BFF] text-sm font-semibold text-white">
        Manage billing
      </Link>
    </div>
  );
}
