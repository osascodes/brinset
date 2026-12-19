"use client";

import { useRef, useState } from "react";
import { createCustomerAction } from "@/features/customers/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import { toast } from "@/components/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function CustomerForm() {
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const submitting = useRef(false);

  return (
    <form
      id="customer-form"
      className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5"
      onSubmit={(event) => {
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        submitting.current = true;
        showPending(() => {
          setErrorMessage("");
          setPending(true);
        });
      }}
      action={async (formData) => {
        try {
          const result = await createCustomerAction(formData);
          if (!result.ok) {
            setErrorMessage(result.message);
            toast(result.message, "error");
            return;
          }
          setSaved(true);
          toast("Customer added.");
          window.setTimeout(() => setSaved(false), 2000);
          (document.getElementById("customer-form") as HTMLFormElement | null)?.reset();
        } catch (error: unknown) {
          const message = actionMessage(error, "Could not add customer.");
          setErrorMessage(message);
          toast(message, "error");
        } finally {
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      {errorMessage ? <p className="text-sm text-red-400">{errorMessage}</p> : null}
      {saved ? <p className="text-sm text-emerald-700">Customer added successfully.</p> : null}
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Name</Label>
        <Input name="name" placeholder="Chioma" required />
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Phone</Label>
        <Input name="phone" placeholder="08012345678" required />
      </div>
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Adding customer…" : saved ? "Customer added" : "Add customer"}</Button>
    </form>
  );
}
