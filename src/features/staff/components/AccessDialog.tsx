"use client";

import { useEffect, useId, useRef } from "react";

type ConfirmKind = "pause" | "resume" | "revoke";

const copy: Record<ConfirmKind, { title: string; message: string; confirm: string; pending: string }> = {
  pause: {
    title: "Pause staff access?",
    message: "This staff member will immediately lose access to your business workspace. Their existing sales and activity records will remain unchanged.",
    confirm: "Pause access",
    pending: "Pausing…",
  },
  resume: {
    title: "Restore staff access?",
    message: "This will restore the staff member’s previous access and permissions to your business workspace.",
    confirm: "Resume access",
    pending: "Restoring…",
  },
  revoke: {
    title: "Revoke staff access?",
    message: "This will permanently end this staff member’s access to your business. They will need a new invitation to join again. Their existing records will remain intact.",
    confirm: "Revoke access",
    pending: "Revoking…",
  },
};

const mark: Record<ConfirmKind, string> = {
  pause: "bg-amber-50 text-amber-900 dark:bg-[#2a1d08] dark:text-[#f5c16c]",
  resume: "bg-[#635BFF]/10 text-[#635BFF]",
  revoke: "bg-rose-50 text-rose-700 dark:bg-[#2a1216] dark:text-[#fda4af]",
};

export default function AccessDialog({
  kind,
  name,
  pending,
  onCancel,
  onConfirm,
}: {
  kind: ConfirmKind;
  name: string;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = copy[kind];
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onCancel, pending]);

  const confirmClass = kind === "revoke"
    ? "bg-rose-600 text-white hover:bg-rose-700"
    : kind === "pause"
      ? "bg-amber-600 text-white hover:bg-amber-700"
      : "bg-[#635BFF] text-white hover:bg-[#5146ff]";

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pb-24 pt-6 sm:p-6" role="presentation">
      <button type="button" className="absolute inset-0 bg-zinc-950/50" aria-label="Close dialog" disabled={pending} onClick={onCancel} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-[400px] rounded-3xl border border-zinc-200 bg-white p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${mark[kind]}`} aria-hidden="true">
            {kind === "pause" ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 7v10M15 7v10" strokeLinecap="round" /></svg>
            ) : kind === "resume" ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 6v12l10-6-10-6Z" strokeLinejoin="round" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="8" /><path d="M8.5 12h7" strokeLinecap="round" /></svg>
            )}
          </span>
          <div className="min-w-0 pt-0.5">
            <p className="truncate text-xs font-medium text-zinc-500">{name}</p>
            <h2 id={titleId} className="mt-0.5 text-lg font-semibold leading-snug tracking-tight text-zinc-950">{dialog.title}</h2>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-zinc-600">{dialog.message}</p>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button
            ref={cancelRef}
            type="button"
            className="h-12 rounded-xl border border-zinc-300 text-sm font-semibold text-zinc-700 disabled:opacity-50"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`h-12 rounded-xl text-sm font-semibold disabled:opacity-60 ${confirmClass}`}
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? dialog.pending : dialog.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
