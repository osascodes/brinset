"use client";

import { useEffect, useRef, useState } from "react";
import { createExpenseAction } from "@/features/expenses/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import { readCostQueue, writeCostQueue } from "@/features/expenses/offline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const categories = ["Stock", "Rent", "Transport", "Ads", "Other"];

export default function ExpenseForm({ offlineMode = false, onQueued }: { offlineMode?: boolean; onQueued?: () => void } = {}) {
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    const clear = () => {
      if (readCostQueue().length === 0) setNotice("");
    };
    window.addEventListener("bizflow-costs-synced", clear);
    return () => window.removeEventListener("bizflow-costs-synced", clear);
  }, []);

  return (
    <form
      className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5"
      id="expense-form"
      onSubmit={(event) => {
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        submitting.current = true;
        showPending(() => {
          setErrorMessage("");
          setNotice("");
          setSaved(false);
          setPending(true);
        });
      }}
      action={async (formData) => {
        try {
          if (offlineMode || !navigator.onLine) {
            const title = String(formData.get("title") || "").trim();
            const category = String(formData.get("category") || "Other");
            const amount = Number(formData.get("amount") || 0);
            if (!title) {
              setErrorMessage("Enter what you spent on");
              return;
            }
            if (amount <= 0) {
              setErrorMessage("Amount must be more than 0");
              return;
            }
            writeCostQueue([...readCostQueue(), { id: crypto.randomUUID(), title, category, amount }]);
            onQueued?.();
            setNotice("Saved on this phone. It will send when the network returns.");
            (document.activeElement as HTMLElement | null)?.blur();
            const form = document.getElementById("expense-form") as HTMLFormElement | null;
            form?.reset();
            return;
          }
          const result = await createExpenseAction(formData);
          if (!result.ok) {
            setErrorMessage(result.message);
            return;
          }
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
          (document.getElementById("expense-form") as HTMLFormElement | null)?.reset();
        } catch (error: unknown) {
          setErrorMessage(actionMessage(error, "Could not save the expense."));
        } finally {
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      {errorMessage ? <p className="text-sm text-red-400">{errorMessage}</p> : null}
      {notice ? <p className="text-sm text-zinc-500">{notice}</p> : null}
      {saved ? <p className="text-sm text-emerald-700">Expense saved successfully.</p> : null}
      <div className="space-y-1.5">
        <Label className="text-zinc-600">What did you spend on?</Label>
        <Input name="title" placeholder="Enter expense name" required />
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Category</Label>
        <select name="category" className="h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950">
          {categories.map((category) => (
            <option key={category} value={category}>{category}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Amount</Label>
        <Input name="amount" type="number" min="1" step="0.01" required />
      </div>
      <Button type="submit" className="w-full bg-[#635BFF] text-white" disabled={pending}>{pending ? (offlineMode ? "Saving offline…" : "Saving expense…") : saved ? "Expense saved" : offlineMode ? "Save offline" : "Save expense"}</Button>
    </form>
  );
}
