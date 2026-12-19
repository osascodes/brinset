"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { archiveCustomerAction, restoreCustomerAction, updateCustomerAction } from "@/features/customers/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import { toast } from "@/components/Toast";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type CustomerAction = (formData: FormData) => Promise<{ ok: true } | { ok: false; message: string }>;

export default function CustomerEditor({
  customerId,
  name,
  phone,
  owed,
  whatsapp,
  archived,
  canManageArchive,
}: {
  customerId: string;
  name: string;
  phone: string | null;
  owed: number;
  whatsapp: string | null;
  archived: boolean;
  canManageArchive: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [saved, setSaved] = useState("");
  const submitting = useRef(false);

  const run = async (action: CustomerAction, formData: FormData, success: string) => {
    if (submitting.current) return;
    submitting.current = true;
    showPending(() => {
      setErrorMessage("");
      setSaved("");
      setPending(true);
    });
    try {
      const result = await action(formData);
      if (!result.ok) {
        setErrorMessage(result.message);
        toast(result.message, "error");
        return;
      }
      setSaved(success);
      toast(success);
      setEditing(false);
      setConfirming(false);
      router.refresh();
    } catch (error: unknown) {
      const message = actionMessage(error, "Could not save this customer.");
      setErrorMessage(message);
      toast(message, "error");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <section className="mt-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">{name}</h1>
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${archived ? "bg-zinc-100 text-zinc-600" : "bg-emerald-50 text-emerald-800"}`}>{archived ? "Archived" : "Active"}</span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">{phone || "No phone"}</p>
        </div>
        {!archived && canManageArchive ? (
          <div className="relative shrink-0">
            <button type="button" aria-label="More customer actions" aria-expanded={menu} className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 text-zinc-600" onClick={() => setMenu((value) => !value)}>
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menu ? (
              <div className="absolute right-0 z-20 mt-2 w-44 rounded-xl border border-zinc-200 bg-white p-1 shadow-lg">
                <button type="button" className="h-10 w-full rounded-lg px-3 text-left text-sm font-semibold text-rose-700 hover:bg-rose-50" onClick={() => { setMenu(false); setErrorMessage(""); setSaved(""); setConfirming(true); }}>Archive customer</button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="mt-4 rounded-xl bg-[#F4F4F9] px-4 py-3">
        <p className="text-xs font-medium text-zinc-500">Outstanding</p>
        <p className={`mt-1 text-2xl font-semibold ${owed > 0 ? "text-amber-700" : "text-emerald-700"}`}>{owed > 0 ? `₦${owed.toLocaleString()}` : "Nothing owed"}</p>
      </div>
      <div className="mt-4 space-y-3">
      {errorMessage ? <p className="text-sm text-red-600" role="alert">{errorMessage}</p> : null}
      {saved ? <p className="text-sm text-emerald-700" role="status">{saved}</p> : null}
      {archived ? (
        <p className="text-sm text-zinc-500">Archived customers stay on this page with their sales, debts, and payments. They are hidden from new sales and debts.</p>
      ) : editing ? (
        <form
          className="space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run(updateCustomerAction, new FormData(event.currentTarget), "Customer updated.");
          }}
        >
          <input type="hidden" name="id" value={customerId} />
          <div className="space-y-1.5">
            <Label className="text-zinc-600">Name</Label>
            <Input name="name" defaultValue={name} required />
          </div>
          <div className="space-y-1.5">
            <Label className="text-zinc-600">Phone</Label>
            <Input name="phone" defaultValue={phone || ""} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="submit" className="h-11 bg-[#635BFF] text-white hover:bg-[#5146ff]" disabled={pending}>{pending ? "Saving customer…" : "Save"}</Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          {whatsapp ? (
            <a href={whatsapp} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#128C7E] text-sm font-semibold text-white">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-white" aria-hidden="true"><path d="M20.5 3.5A11 11 0 0 0 2.1 17.2L1 23l5.9-1.1A11 11 0 0 0 20.5 3.5zm-8.5 17a9.1 9.1 0 0 1-4.6-1.3l-.3-.2-3.5.7.7-3.4-.2-.3A9.1 9.1 0 1 1 12 20.5zm5-6.8c-.3-.1-1.6-.8-1.8-.9s-.4-.1-.6.1-.7.9-.8 1-.3.2-.6.1a7.4 7.4 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.4-.5.2-.3a.5.5 0 0 0 0-.5c0-.1-.6-1.4-.8-1.9s-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 2.9 2.9 0 0 0-.9 2.2 5 5 0 0 0 1.1 2.7 11.5 11.5 0 0 0 4.4 3.9 15 15 0 0 0 1.5.6 3.6 3.6 0 0 0 1.7.1 2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.6-.3z"/></svg>
              WhatsApp
            </a>
          ) : (
            <button type="button" disabled className="inline-flex h-12 items-center justify-center rounded-xl bg-zinc-100 text-sm font-semibold text-zinc-400">WhatsApp</button>
          )}
          <Button type="button" variant="outline" className="h-12" onClick={() => { setErrorMessage(""); setSaved(""); setMenu(false); setEditing(true); }}>Edit details</Button>
        </div>
      )}
      {archived && canManageArchive ? (
        <Button type="button" className="h-11 bg-[#635BFF] text-white hover:bg-[#5146ff]" disabled={pending} onClick={() => { setErrorMessage(""); setSaved(""); setConfirming(true); }}>{pending ? "Restoring…" : "Restore customer"}</Button>
      ) : null}
      {confirming ? (
        <ArchiveConfirm
          name={name}
          restore={archived}
          pending={pending}
          errorMessage={errorMessage}
          onCancel={() => { if (!pending) setConfirming(false); }}
          onConfirm={() => {
            const formData = new FormData();
            formData.set("id", customerId);
            void run(archived ? restoreCustomerAction : archiveCustomerAction, formData, archived ? "Customer restored." : "Customer archived.");
          }}
        />
      ) : null}
      </div>
    </section>
  );
}

function ArchiveConfirm({
  name,
  restore,
  pending,
  errorMessage,
  onCancel,
  onConfirm,
}: {
  name: string;
  restore: boolean;
  pending: boolean;
  errorMessage: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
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

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pb-24 pt-6 sm:p-6" role="presentation">
      <button type="button" className="absolute inset-0 bg-zinc-950/50" aria-label="Close dialog" disabled={pending} onClick={onCancel} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative w-full max-w-[400px] rounded-3xl border border-zinc-200 bg-white p-5 shadow-xl sm:p-6">
        <h2 id={titleId} className="text-lg font-semibold text-zinc-950">{restore ? "Restore this customer?" : "Archive this customer?"}</h2>
        <p className="mt-1 text-sm text-zinc-500">{name}</p>
        <p className="mt-4 text-sm leading-6 text-zinc-600">
          {restore
            ? "They can be chosen again for new sales and debts. Existing records will stay unchanged."
            : "They will be hidden from new sales and debts. Their sales, debts, and payments will stay on this page."}
        </p>
        {errorMessage ? <p className="mt-3 text-sm text-rose-600" role="alert">{errorMessage}</p> : null}
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button ref={cancelRef} type="button" className="h-12 rounded-xl border border-zinc-300 text-sm font-semibold text-zinc-700 disabled:opacity-50" disabled={pending} onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className={`h-12 rounded-xl text-sm font-semibold text-white disabled:opacity-60 ${restore ? "bg-[#635BFF] hover:bg-[#5146ff]" : "bg-rose-600 hover:bg-rose-700"}`}
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? (restore ? "Restoring…" : "Archiving…") : restore ? "Restore customer" : "Archive customer"}
          </button>
        </div>
      </div>
    </div>
  );
}