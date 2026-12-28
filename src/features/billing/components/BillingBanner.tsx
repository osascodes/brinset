import Link from "next/link";
import { readAccessDecision } from "@/features/billing/gate";

export default async function BillingBanner({ businessId, role }: { businessId: string; role: string }) {
  const decision = await readAccessDecision(businessId);
  if (!decision || decision.tone === "ok") return null;
  const tone = decision.tone === "blocked"
    ? "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-100"
    : "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100";
  return (
    <div className="px-4 pt-4 md:px-8">
      <div className={`rounded-2xl border px-4 py-3 text-sm ${tone}`}>
        <p className="font-semibold">{decision.label}</p>
        <p className="mt-1 leading-6">{decision.reason}</p>
        {role === "owner" ? <Link href="/billing" className="mt-2 inline-flex font-semibold text-[#635BFF]">Open billing</Link> : null}
      </div>
    </div>
  );
}
