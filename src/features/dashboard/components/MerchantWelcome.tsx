"use client";
import CtaArrow from "@/components/CtaArrow";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, PackagePlus, Store, Users } from "lucide-react";
import { acknowledgeGuideAction, dismissGuideAction, markWelcomeSeenAction } from "@/features/dashboard/actions";
import { actionMessage, showPending } from "@/lib/action-message";

export function MerchantWelcomeModal({ shop, preview = false }: { shop: string; preview?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const submitting = useRef(false);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-[#0D0D0D]">
        <p className="text-3xl" aria-hidden="true">🎉</p>
        <h2 className="mt-3 text-2xl font-semibold">Welcome to Brinset!</h2>
        <p className="mt-2 text-sm font-medium text-[#635BFF]">{shop}</p>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-[#A3A3A3]">
          Your business workspace has been created successfully. Everything you need to manage and grow your business is now in one place.
        </p>
        <p className="mt-3 rounded-lg bg-[#635BFF]/10 px-3 py-2 text-sm font-medium text-[#635BFF]">Your business workspace is ready.</p>
        {errorMessage ? <p className="mt-3 text-sm text-rose-600">{errorMessage}</p> : null}
        <button
          type="button"
          disabled={pending}
          className="mt-5 h-11 w-full rounded-lg bg-[#635BFF] text-sm font-semibold text-white disabled:opacity-60"
          onClick={async () => {
            if (submitting.current) return;
            submitting.current = true;
            showPending(() => {
              setPending(true);
              setErrorMessage("");
            });
            try {
              if (!preview) {
                const result = await markWelcomeSeenAction();
                if (!result.ok) {
                  setErrorMessage(result.message);
                  submitting.current = false;
                  setPending(false);
                  return;
                }
              }
              setOpen(false);
              router.replace("/dashboard");
            } catch (error: unknown) {
              setErrorMessage(actionMessage(error, "Could not continue. Try again."));
              submitting.current = false;
              setPending(false);
            }
          }}
        >
          {pending ? "Opening dashboard…" : <>Go to my dashboard <CtaArrow /></>}
        </button>
      </div>
    </div>
  );
}

export function MerchantGuide({
  hasProducts,
  hasStorefront,
  hasStaff,
  preview = false,
}: {
  businessId?: string;
  hasProducts: boolean;
  hasStorefront: boolean;
  hasStaff: boolean;
  preview?: boolean;
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState(false);
  const [pending, setPending] = useState<"ack" | "dismiss" | "">("");
  const [errorMessage, setErrorMessage] = useState("");
  const submitting = useRef(false);
  const requiredDone = [hasProducts, hasStorefront].filter(Boolean).length;
  const complete = requiredDone === 2;
  if (!preview && hidden) return null;

  const tasks = [
    { done: hasProducts, icon: PackagePlus, label: "Add your first products", text: "Add products and their prices to your inventory.", href: "/inventory", optional: false },
    { done: hasStorefront, icon: Store, label: "Set up your online storefront", text: "Customize your shop information.", href: "/settings", optional: false },
    { done: hasStaff, icon: Users, label: "Invite your staff", text: "Invite your team to help manage your business.", href: "/staff", optional: true },
  ];

  const go = (href: string) => {
    window.dispatchEvent(new Event("brinset-pause-refresh"));
    router.push(href);
  };

  if (complete) {
    return (
      <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
        <div className="flex items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
            <Check className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold">You’re all set!</h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-[#A3A3A3]">Your business setup is complete. You’re ready to manage your business with Brinset.</p>
            {errorMessage ? <p className="mt-2 text-sm text-rose-600">{errorMessage}</p> : null}
            <button
              type="button"
              disabled={pending !== ""}
              onClick={async () => {
                if (submitting.current) return;
                submitting.current = true;
                showPending(() => {
                  setPending("ack");
                  setErrorMessage("");
                });
                try {
                  if (!preview) {
                    const result = await acknowledgeGuideAction();
                    if (!result.ok) {
                      setErrorMessage(result.message);
                      submitting.current = false;
                      setPending("");
                      return;
                    }
                  }
                  setHidden(true);
                } catch (error: unknown) {
                  setErrorMessage(actionMessage(error, "Could not save that. Try again."));
                  submitting.current = false;
                  setPending("");
                }
              }}
              className="mt-3 h-9 rounded-lg bg-[#635BFF] px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {pending === "ack" ? "Saving…" : "Got it"}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Get your business started</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-[#A3A3A3]">Complete these steps to get the most out of Brinset.</p>
        </div>
        <button
          type="button"
          disabled={pending !== ""}
          onClick={async () => {
            if (submitting.current) return;
            submitting.current = true;
            showPending(() => {
              setPending("dismiss");
              setErrorMessage("");
            });
            try {
              if (!preview) {
                const result = await dismissGuideAction();
                if (!result.ok) {
                  setErrorMessage(result.message);
                  submitting.current = false;
                  setPending("");
                  return;
                }
              }
              setHidden(true);
            } catch (error: unknown) {
              setErrorMessage(actionMessage(error, "Could not dismiss the guide. Try again."));
              submitting.current = false;
              setPending("");
            }
          }}
          className="text-xs text-zinc-400 disabled:opacity-60"
        >
          {pending === "dismiss" ? "Dismissing…" : "Dismiss"}
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between text-sm">
        <span className="text-zinc-500">Setup progress</span>
        <span className="font-semibold">{requiredDone} of 2 completed</span>
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-zinc-100 dark:bg-[#222222]">
        <div className="h-1.5 rounded-full bg-[#635BFF]" style={{ width: `${(requiredDone / 2) * 100}%` }} />
      </div>
      {errorMessage ? <p className="mt-3 text-sm text-rose-600">{errorMessage}</p> : null}
      <div className="mt-3 divide-y divide-zinc-100 dark:divide-[#222222]">
        {tasks.map((task) => (
          <button key={task.label} type="button" onClick={() => go(task.href)} className="flex w-full items-center justify-between gap-3 py-3 text-left">
            <span className="flex items-start gap-3">
              <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${task.done ? "bg-emerald-500/15 text-emerald-600" : "bg-zinc-100 text-zinc-500 dark:bg-[#141414]"}`}>
                {task.done ? <Check className="h-4 w-4" /> : <task.icon className="h-4 w-4" />}
              </span>
              <span>
                <span className="block text-sm font-semibold">
                  {task.label}
                  {task.optional ? <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-[#141414]">Optional</span> : null}
                </span>
                <span className="mt-0.5 block text-xs text-zinc-500 dark:text-[#737373]">{task.text}</span>
              </span>
            </span>
            <span className="shrink-0 text-sm font-semibold text-[#635BFF]">Open <CtaArrow /></span>
          </button>
        ))}
      </div>
    </section>
  );
}
