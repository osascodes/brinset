"use client";

import { useEffect, useId, useRef, useState } from "react";
import { archiveCustomerAction, restoreCustomerAction, updateCustomerAction } from "@/features/customers/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function CustomerEditor({
  customerId,
  name,
  phone,
  archived,
  canManageArchive,
}: {
  customerId: string;
  name: string;
  phone: string | null;
  archived: boolean;
  canManageArchive: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [saved, setSaved] = useState("");

  const run = async (action: (formData: FormData) => Promise<void>, formData: FormData) => {
    setErrorMessage("");
    setSaved("");
    setPending(true);
    try {
      await action(formData);
      setSaved(archived ? "Customer restored." : confirming ? "Customer archived." : "Customer updated.");
      setEditing(false);
      setConfirming(false);
    } catch (error: unknown) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save this customer.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="mt-5 space-y-3">
      {errorMessage ? <p className="text-sm text-red-600">{errorMessage}</p> : null}
      {saved ? <p className="text-sm text-emerald-700">{saved}</p> : null}
      {archived ? (
        <p className="text-sm text-zinc-500">Archived customers stay on this page with their sales, debts, and payments. They are hidden from new sales and debts.</p>
      ) : editing ? (
        <form
          className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4"
          action={(formData) => run(updateCustomerAction, formData)}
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
            <Button type="submit" className="h-11 bg-[#635BFF] text-white hover:bg-[#5146ff]" disabled={pending}>{pending ? "Saving..." : "Save"}</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={() => { setErrorMessage(""); setSaved(""); setEditing(true); }}>Edit details</Button>
          {canManageArchive ? (
            <Button type="button" variant="outline" className="h-11 text-rose-700" onClick={() => { setErrorMessage(""); setSaved(""); setConfirming(true); }}>Archive</Button>
          ) : null}
        </div>
      )}
      {archived && canManageArchive ? (
        <Button type="button" className="h-11 bg-[#635BFF] text-white hover:bg-[#5146ff]" onClick={() => { setErrorMessage(""); setSaved(""); setConfirming(true); }}>Restore customer</Button>
      ) : null}
      {confirming ? (
        <ArchiveConfirm
          name={name}
          restore={archived}
          pending={pending}
          onCancel={() => { if (!pending) setConfirming(false); }}
          onConfirm={() => {
            const formData = new FormData();
            formData.set("id", customerId);
            void run(archived ? restoreCustomerAction : archiveCustomerAction, formData);
          }}
        />
      ) : null}
    </div>
  );
}

function ArchiveConfirm({
  name,
  restore,
  pending,
  onCancel,
  onConfirm,
}: {
  name: string;
  restore: boolean;
  pending: boolean;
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
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button ref={cancelRef} type="button" className="h-12 rounded-xl border border-zinc-300 text-sm font-semibold text-zinc-700 disabled:opacity-50" disabled={pending} onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className={`h-12 rounded-xl text-sm font-semibold text-white disabled:opacity-60 ${restore ? "bg-[#635BFF] hover:bg-[#5146ff]" : "bg-rose-600 hover:bg-rose-700"}`}
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? (restore ? "Restoring..." : "Archiving...") : restore ? "Restore customer" : "Archive customer"}
          </button>
        </div>
      </div>
    </div>
  );
}
