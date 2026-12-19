"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { logoutAction } from "@/features/auth/actions";
import { recheckAccessAction } from "@/features/staff/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import AccessWatch from "./AccessWatch";

function redirectDigest(error: unknown) {
  return typeof error === "object" && error && "digest" in error ? String((error as { digest?: string }).digest) : "";
}

export default function AccessHold({
  mode,
  userId,
  businessName,
  others,
}: {
  mode: "paused" | "revoked";
  userId: string;
  businessName: string;
  others: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"check" | "signout" | null>(null);
  const [note, setNote] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  const flight = useRef(0);
  const paused = mode === "paused";
  const initial = businessName.trim().slice(0, 1).toUpperCase() || "B";

  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-50 px-4 py-8 text-zinc-950">
      <AccessWatch userId={userId} />
      <div className="w-full max-w-[26rem]">
        <div className="mb-7 flex justify-center">
          <img src="/brinset-logo.png" alt="Brinset" className="h-9 w-auto object-contain" />
        </div>
        <section className="overflow-hidden rounded-[28px] border border-zinc-200 bg-white shadow-sm">
          <div className={`h-1 ${paused ? "bg-amber-400" : "bg-rose-400"}`} />
          <div className="px-5 py-6 sm:px-6 sm:py-7">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${paused ? "bg-amber-50 text-amber-900 dark:bg-[#2a1d08] dark:text-[#f5c16c]" : "bg-rose-50 text-rose-800 dark:bg-[#2a1216] dark:text-[#fda4af]"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${paused ? "bg-amber-500" : "bg-rose-500"}`} aria-hidden="true" />
              {paused ? "Paused" : "Revoked"}
            </span>

            <h1 className="mt-5 text-[1.7rem] font-semibold leading-[1.15] tracking-tight">
              {paused ? "Your access is paused" : "Business access ended"}
            </h1>
            <p className="mt-3 text-[15px] leading-6 text-zinc-600 [overflow-wrap:anywhere]">
              {paused ? (
                <>Your access to <span className="font-semibold text-zinc-950">{businessName}</span> has been temporarily paused by the business owner.</>
              ) : (
                <>Your membership with <span className="font-semibold text-zinc-950">{businessName}</span> has been ended by the business owner. You no longer have access to this workspace.</>
              )}
            </p>

            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-zinc-200 bg-zinc-100 px-3.5 py-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#635BFF]/10 text-sm font-semibold text-[#635BFF]">
                {initial}
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Business</p>
                <p className="truncate text-sm font-semibold text-zinc-950">{businessName}</p>
              </div>
            </div>

            {others.length ? (
              <div className="mt-3">
                <p className="text-xs text-zinc-500">{paused ? "Also paused" : "Also ended"}</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {others.map((name) => (
                    <li key={name} className="max-w-full truncate rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700">{name}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <p className="mt-4 text-sm leading-6 text-zinc-500">
              {paused
                ? "Access stays unavailable until the owner restores it. Your account and past sales remain intact."
                : "Please contact your business owner if you believe this was a mistake. A new invitation is required to join again."}
            </p>

            <div className="mt-6 space-y-2.5">
              {paused ? (
                <button
                  type="button"
                  className="h-12 w-full rounded-xl bg-[#635BFF] text-sm font-semibold text-white hover:bg-[#5146ff] disabled:opacity-60"
                  disabled={busy !== null}
                  onClick={async () => {
                    if (busy) return;
                    const ticket = flight.current + 1;
                    flight.current = ticket;
                    showPending(() => {
                      setBusy("check");
                      setNote(null);
                    });
                    let leaving = false;
                    try {
                      const result = await recheckAccessAction();
                      if (flight.current !== ticket) return;
                      if (!result.ok) {
                        setNote({ tone: "error", text: result.message });
                        return;
                      }
                      if ("destination" in result && result.destination) {
                        leaving = true;
                        router.replace(result.destination);
                        return;
                      }
                      setNote({ tone: "warn", text: "Still paused. Ask the owner to restore access." });
                    } catch (error) {
                      if (flight.current !== ticket) return;
                      setNote({ tone: "error", text: actionMessage(error, "Could not check access. Try again.") });
                    } finally {
                      if (flight.current === ticket && !leaving) setBusy(null);
                    }
                  }}
                >
                  {busy === "check" ? "Checking…" : "Check access again"}
                </button>
              ) : null}
              <button
                type="button"
                className="h-12 w-full rounded-xl border border-zinc-300 text-sm font-semibold text-zinc-800 disabled:opacity-60"
                disabled={busy !== null}
                onClick={async () => {
                  if (busy) return;
                  const ticket = flight.current + 1;
                  flight.current = ticket;
                  showPending(() => {
                    setBusy("signout");
                    setNote(null);
                  });
                  try {
                    const result = await logoutAction();
                    if (flight.current !== ticket) return;
                    if (result?.ok === false) {
                      setNote({ tone: "error", text: result.message });
                      setBusy(null);
                    }
                  } catch (error) {
                    if (redirectDigest(error).startsWith("NEXT_REDIRECT")) return;
                    if (flight.current !== ticket) return;
                    setNote({ tone: "error", text: actionMessage(error, "Could not sign out. Try again.") });
                    setBusy(null);
                  }
                }}
              >
                {busy === "signout" ? "Signing out…" : "Sign out"}
              </button>
            </div>
            {note ? (
              <p className={`mt-3 text-center text-sm leading-5 ${note.tone === "error" ? "text-rose-700" : "text-amber-900 dark:text-[#f5c16c]"}`} role="status">{note.text}</p>
            ) : null}
            {paused ? <p className="mt-5 text-center text-sm leading-6 text-zinc-500">Please contact your business owner if you need assistance.</p> : null}
          </div>
        </section>
      </div>
    </main>
  );
}
