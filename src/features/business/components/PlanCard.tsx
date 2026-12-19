"use client";

import { useRef, useState } from "react";
import { startPlanPaymentAction } from "@/features/billing/actions";
import { actionMessage, showPending } from "@/lib/action-message";

export default function PlanCard({
  plan,
  trialEnds,
}: {
  plan?: string | null;
  trialEnds?: string | null;
}) {
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState("");
  const submitting = useRef(false);
  const daysLeft = trialEnds
    ? Math.max(0, Math.ceil((new Date(trialEnds).getTime() - Date.now()) / 86400000))
    : null;
  const label = plan === "pro" ? "Pro" : plan === "starter" ? "Starter" : "Free trial";

  const pay = async (next: "starter" | "pro") => {
    if (submitting.current) return;
    submitting.current = true;
    showPending(() => {
      setErrorMessage("");
      setPending(next);
    });
    try {
      const formData = new FormData();
      formData.set("plan", next);
      const result = await startPlanPaymentAction(formData);
      if (!result.ok) {
        setErrorMessage(result.message);
        submitting.current = false;
        setPending("");
        return;
      }
      window.location.href = result.url;
    } catch (error: unknown) {
      setErrorMessage(actionMessage(error, "Could not start payment."));
      submitting.current = false;
      setPending("");
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5">
      <h2 className="text-base font-semibold text-zinc-950">Subscription & Plan</h2>
      <p className="mt-1 text-sm text-zinc-500">Your current plan and how to change it.</p>
      <p className="mt-4 text-sm text-zinc-500">Current plan</p>
      <p className="mt-1 text-lg font-semibold text-zinc-950">{label}</p>
      {plan !== "starter" && plan !== "pro" && daysLeft !== null ? (
        <p className="mt-1 text-sm text-zinc-600">{daysLeft} days of Pro left on the free trial</p>
      ) : null}
      <p className="mt-3 text-sm text-zinc-400">The plan changes only after Paystack confirms the payment.</p>
      {errorMessage ? <p className="mt-3 text-sm text-red-400">{errorMessage}</p> : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => pay("starter")} disabled={pending !== ""} className="h-11 rounded-lg border border-zinc-300 text-sm font-semibold text-zinc-950">
          {pending === "starter" ? "Opening Paystack…" : "Starter · ₦5,000"}
        </button>
        <button type="button" onClick={() => pay("pro")} disabled={pending !== ""} className="h-11 rounded-lg bg-[#635BFF] text-sm font-semibold text-white">
          {pending === "pro" ? "Opening Paystack…" : "Pro · ₦10,000"}
        </button>
      </div>
    </div>
  );
}
