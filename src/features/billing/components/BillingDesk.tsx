"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import {
  cancelRenewalAction,
  resumeRenewalAction,
  retryRenewalAction,
  schedulePlanAction,
  startPlanPaymentAction,
  updatePaymentMethodAction,
} from "@/features/billing/actions";
import type { BillingDeskData } from "@/features/billing/queries";

type Desk = BillingDeskData;
type Plan = "starter" | "pro";

export default function BillingDesk({ desk }: { desk: Desk }) {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [pending, setPending] = useState("");
  const [confirm, setConfirm] = useState<null | { kind: "pay" | "schedule" | "card" | "cancel"; plan?: Plan }>(null);
  const submitting = useRef(false);

  const run = async (key: string, work: () => Promise<void>) => {
    if (submitting.current) return;
    submitting.current = true;
    setPending(key);
    setErrorMessage("");
    setSuccessMessage("");
    try {
      await work();
    } catch {
      setErrorMessage("Something went wrong. Try again.");
    } finally {
      submitting.current = false;
      setPending("");
    }
  };

  const pay = (plan: Plan) => run(`pay-${plan}`, async () => {
    const formData = new FormData();
    formData.set("plan", plan);
    const result = await startPlanPaymentAction(formData);
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    window.location.href = result.url;
  });

  const schedule = (plan: Plan | "clear") => run(`schedule-${plan}`, async () => {
    const formData = new FormData();
    formData.set("plan", plan);
    const result = await schedulePlanAction(formData);
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    setConfirm(null);
    setSuccessMessage(result.message);
    router.refresh();
  });

  const updateCard = () => run("card", async () => {
    const result = await updatePaymentMethodAction();
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    window.location.href = result.url;
  });

  const retry = () => run("retry", async () => {
    const result = await retryRenewalAction();
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    setSuccessMessage(result.message);
    router.refresh();
  });

  const cancel = () => run("cancel", async () => {
    const result = await cancelRenewalAction();
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    setConfirm(null);
    setSuccessMessage(result.message);
    router.refresh();
  });

  const resume = () => run("resume", async () => {
    const result = await resumeRenewalAction();
    if (!result.ok) {
      setErrorMessage(result.message);
      return;
    }
    setSuccessMessage(result.message);
    router.refresh();
  });

  const choose = (plan: Plan) => {
    if (desk.phase === "needs_checkout") setConfirm({ kind: "pay", plan });
    else setConfirm({ kind: "schedule", plan });
  };

  const tone = desk.decision.tone === "blocked"
    ? "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-100"
    : desk.decision.tone === "warning"
      ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
      : "border-zinc-200 bg-white text-zinc-950";

  return (
    <div className="space-y-4">
      {!desk.ready ? (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">Billing storage is not available yet. Apply the subscription migration before taking payments.</p>
      ) : null}
      {!desk.paystackReady ? (
        <p className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-sm text-zinc-600">Paystack is not configured, so a card cannot be charged from this environment.</p>
      ) : null}

      <section className={`rounded-2xl border p-5 ${tone}`}>
        <p className="text-sm text-zinc-500">Current plan</p>
        <h2 className="mt-1 text-2xl font-semibold">{desk.decision.label}</h2>
        <p className="mt-2 text-sm leading-6">{desk.decision.reason}</p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-zinc-500">Status</dt>
            <dd className="font-medium">{desk.decision.label}{desk.decision.daysLeft !== null ? ` · ${desk.decision.daysLeft} day${desk.decision.daysLeft === 1 ? "" : "s"} left` : ""}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Monthly price</dt>
            <dd className="font-medium">{desk.decision.featurePlan === "starter" ? desk.prices.starter : desk.decision.featurePlan === "pro" || desk.decision.status === "trial_active" ? desk.prices.pro : "Not billing yet"}</dd>
          </div>
          {desk.trialEndLabel && desk.decision.status === "trial_active" ? (
            <div>
              <dt className="text-zinc-500">Trial ends</dt>
              <dd className="font-medium">{desk.trialEndLabel}</dd>
            </div>
          ) : null}
          {desk.nextChargeLabel ? (
            <div>
              <dt className="text-zinc-500">Next billing date</dt>
              <dd className="font-medium">{desk.nextChargeLabel}</dd>
            </div>
          ) : null}
          {desk.periodEndLabel && desk.decision.status === "cancelled" ? (
            <div>
              <dt className="text-zinc-500">Access until</dt>
              <dd className="font-medium">{desk.periodEndLabel}</dd>
            </div>
          ) : null}
          {desk.decision.pendingPlan ? (
            <div>
              <dt className="text-zinc-500">Next plan</dt>
              <dd className="font-medium">{desk.decision.pendingPlan === "pro" ? "Pro" : "Starter"} · {desk.decision.pendingPlan === "pro" ? desk.prices.pro : desk.prices.starter}</dd>
            </div>
          ) : null}
        </dl>
        {desk.decision.status === "past_due" ? (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={retry} disabled={pending !== ""} className="h-11 rounded-lg bg-[#635BFF] px-4 text-sm font-semibold text-white disabled:opacity-60">{pending === "retry" ? "Retrying…" : "Retry payment"}</button>
            <button type="button" onClick={() => setConfirm({ kind: "card" })} disabled={pending !== ""} className="h-11 rounded-lg border border-zinc-300 px-4 text-sm font-semibold disabled:opacity-60">Update card</button>
          </div>
        ) : null}
        {desk.recoveryLabel && (desk.decision.status === "past_due" || desk.decision.restricted) ? (
          <p className="mt-3 text-sm">Recovery deadline: {desk.recoveryLabel}. After that, paid features pause. Records stay in the shop.</p>
        ) : null}
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        {(["starter", "pro"] as Plan[]).map((plan) => {
          const selected = desk.decision.featurePlan === plan || (desk.decision.status === "trial_active" && plan === "pro" && !desk.decision.pendingPlan);
          const pendingPlan = desk.decision.pendingPlan === plan;
          return (
            <article key={plan} className={`rounded-2xl border bg-white p-5 ${selected || pendingPlan ? "border-[#635BFF]" : "border-zinc-200"}`}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">{plan === "pro" ? "Pro" : "Starter"}</h3>
                {selected ? <span className="rounded-full bg-[#635BFF]/10 px-2 py-1 text-xs font-semibold text-[#635BFF]">Current</span> : null}
                {pendingPlan ? <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Next bill</span> : null}
              </div>
              <p className="mt-3 text-3xl font-semibold">{plan === "pro" ? desk.prices.pro : desk.prices.starter}</p>
              <p className="text-sm text-zinc-500">per month</p>
              <ul className="mt-4 space-y-2 text-sm text-zinc-600">
                {(plan === "pro" ? desk.features.pro : desk.features.starter).map((item) => (
                  <li key={item} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#635BFF]" />{item}</li>
                ))}
              </ul>
              <button type="button" onClick={() => choose(plan)} disabled={pending !== "" || (selected && !desk.decision.pendingPlan && desk.phase !== "needs_checkout")} className="mt-5 h-11 w-full rounded-lg bg-[#635BFF] text-sm font-semibold text-white disabled:opacity-50">
                {selected && desk.phase !== "needs_checkout" ? "Current plan" : desk.phase === "needs_checkout" ? `Choose ${plan === "pro" ? "Pro" : "Starter"}` : `Switch to ${plan === "pro" ? "Pro" : "Starter"} next bill`}
              </button>
            </article>
          );
        })}
      </section>

      {confirm?.kind === "pay" && confirm.plan ? (
        <section className="rounded-2xl border border-[#635BFF]/40 bg-white p-5" role="dialog" aria-modal="true" aria-labelledby="pay-title">
          <h3 id="pay-title" className="text-base font-semibold">Confirm {confirm.plan === "pro" ? "Pro" : "Starter"}</h3>
          <p className="mt-2 text-sm leading-6 text-zinc-600">{confirm.plan === "pro" ? desk.disclosures.pro : desk.disclosures.starter}</p>
          <p className="mt-2 text-sm text-zinc-500">Paystack opens a secure card checkout. Brinset never sees the card number or CVV.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => pay(confirm.plan as Plan)} disabled={pending !== ""} className="h-11 rounded-lg bg-[#635BFF] px-4 text-sm font-semibold text-white disabled:opacity-60">{pending.startsWith("pay") ? "Opening Paystack…" : "Continue to Paystack"}</button>
            <button type="button" onClick={() => setConfirm(null)} disabled={pending !== ""} className="h-11 rounded-lg border border-zinc-300 px-4 text-sm font-semibold">Back</button>
          </div>
        </section>
      ) : null}

      {confirm?.kind === "schedule" && confirm.plan ? (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5">
          <h3 className="text-base font-semibold">Change the next bill to {confirm.plan === "pro" ? "Pro" : "Starter"}</h3>
          <p className="mt-2 text-sm leading-6 text-zinc-600">
            Nothing is charged now. On {desk.billDate}, Brinset charges {confirm.plan === "pro" ? desk.prices.pro : desk.prices.starter} only. The other plan is not charged in the same cycle.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => schedule(confirm.plan as Plan)} disabled={pending !== ""} className="h-11 rounded-lg bg-[#635BFF] px-4 text-sm font-semibold text-white disabled:opacity-60">{pending.startsWith("schedule") ? "Saving…" : "Schedule this plan"}</button>
            <button type="button" onClick={() => setConfirm(null)} className="h-11 rounded-lg border border-zinc-300 px-4 text-sm font-semibold">Back</button>
          </div>
        </section>
      ) : null}

      <section className="rounded-2xl border border-zinc-200 bg-white p-5">
        <h3 className="text-base font-semibold">Payment method</h3>
        {desk.card ? (
          <p className="mt-2 text-sm text-zinc-600">{desk.card.brand} ending {desk.card.last4}{desk.card.exp ? ` · expires ${desk.card.exp}` : ""}{desk.card.reusable ? "" : " · cannot renew automatically"}</p>
        ) : (
          <p className="mt-2 text-sm text-zinc-500">No card saved. A card is only stored after Paystack confirms it can be charged again.</p>
        )}
        {confirm?.kind === "card" ? (
          <div className="mt-3">
            <p className="text-sm leading-6 text-zinc-600">{desk.disclosures.card}</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={updateCard} disabled={pending !== ""} className="h-11 rounded-lg bg-[#635BFF] px-4 text-sm font-semibold text-white disabled:opacity-60">{pending === "card" ? "Opening Paystack…" : "Continue to Paystack"}</button>
              <button type="button" onClick={() => setConfirm(null)} className="h-11 rounded-lg border border-zinc-300 px-4 text-sm font-semibold">Back</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm({ kind: "card" })} disabled={pending !== ""} className="mt-4 h-11 rounded-lg border border-zinc-300 px-4 text-sm font-semibold disabled:opacity-60">Update payment method</button>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-5">
        <h3 className="text-base font-semibold">Billing history</h3>
        {desk.invoices.length === 0 ? <p className="mt-2 text-sm text-zinc-500">No payments yet.</p> : (
          <ul className="mt-3 divide-y divide-zinc-100">
            {desk.invoices.map((invoice) => (
              <li key={invoice.id} className="py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{invoice.purpose} · {invoice.plan}</p>
                    <p className="text-zinc-500">{invoice.createdAt}{invoice.paidAt ? ` · paid ${invoice.paidAt}` : ""}</p>
                    {invoice.reference ? <p className="text-xs text-zinc-400">{invoice.reference}</p> : null}
                    {invoice.failureReason ? <p className="text-rose-600">{invoice.failureReason}</p> : null}
                    {invoice.nextRetryAt && invoice.status === "Failed" ? <p className="text-zinc-500">Next retry {invoice.nextRetryAt} · attempt {invoice.attemptCount}</p> : null}
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">{invoice.amount}</p>
                    <p className={invoice.status === "Paid" ? "text-emerald-600" : invoice.status === "Failed" ? "text-rose-600" : "text-amber-600"}>{invoice.status}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {desk.notices.length > 0 ? (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5">
          <h3 className="text-base font-semibold">Billing notices</h3>
          <ul className="mt-3 space-y-3">
            {desk.notices.map((notice) => (
              <li key={notice.title + notice.body} className="text-sm">
                <p className="font-medium">{notice.title}</p>
                <p className="text-zinc-500">{notice.body}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {desk.canResume ? (
        <button type="button" onClick={resume} disabled={pending !== ""} className="h-11 w-full rounded-lg bg-[#635BFF] text-sm font-semibold text-white disabled:opacity-60">{pending === "resume" ? "Resuming…" : "Resume renewal"}</button>
      ) : null}
      {desk.canCancel ? (
        confirm?.kind === "cancel" ? (
          <section className="rounded-2xl border border-zinc-200 bg-white p-5">
            <h3 className="text-base font-semibold">Cancel renewal</h3>
            <p className="mt-2 text-sm leading-6 text-zinc-600">
              {desk.periodEndLabel ? `Access stays until ${desk.periodEndLabel}. ` : ""}Brinset will not charge this shop again after you confirm. Products, customers, sales, and records stay where they are.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={cancel} disabled={pending !== ""} className="h-11 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-60">{pending === "cancel" ? "Cancelling…" : "Confirm cancellation"}</button>
              <button type="button" onClick={() => setConfirm(null)} className="h-11 rounded-lg border border-zinc-300 px-4 text-sm font-semibold">Keep renewal</button>
            </div>
          </section>
        ) : (
          <button type="button" onClick={() => setConfirm({ kind: "cancel" })} className="h-11 w-full rounded-lg border border-zinc-300 text-sm font-semibold">Cancel renewal</button>
        )
      ) : null}
      {desk.decision.restricted ? (
        <p className="text-sm text-zinc-500">Paid features are paused. You can still open billing and choose a plan. Nothing in the shop is deleted.</p>
      ) : null}
      {errorMessage ? <p className="text-sm text-rose-600">{errorMessage}</p> : null}
      {successMessage ? <p className="text-sm text-emerald-600">{successMessage}</p> : null}
    </div>
  );
}
