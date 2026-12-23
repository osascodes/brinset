"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createCustomerAction, createDebtAction, recordPaymentAction } from "@/features/debts/actions";
import { paymentFieldControls, resolvePaymentSubmission } from "@/features/debts/payment";
import { actionMessage, showPending } from "@/lib/action-message";
import { lagosDateKey, resolveDueDate } from "@/lib/dates";
import { enqueueDebtPayment, readDebtQueue, writeDebtQueue } from "@/features/debts/offline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Customer = { id: string; name: string; phone: string | null };

export function DebtForm({ customers, onRecorded }: { customers: Customer[]; onRecorded?: () => void }) {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [saved, setSaved] = useState(false);
  const [adding, setAdding] = useState(false);
  const [list, setList] = useState(customers);
  const [selected, setSelected] = useState("");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [dueMode, setDueMode] = useState<"none" | "today" | "tomorrow" | "custom">("none");
  const [dueDate, setDueDate] = useState("");
  const submitting = useRef(false);

  const addCustomer = async () => {
    if (submitting.current) return;
    submitting.current = true;
    showPending(() => {
      setErrorMessage("");
      setSavingCustomer(true);
    });
    try {
      const form = new FormData();
      form.set("name", newName);
      form.set("phone", newPhone);
      const created = await createCustomerAction(form);
      if (!created.ok) {
        setErrorMessage(created.message);
        return;
      }
      setList((current) => current.some((item) => item.id === created.id) ? current : [...current, { id: created.id, name: created.name, phone: newPhone || null }]);
      setSelected(created.id);
      setNewName("");
      setNewPhone("");
      setAdding(false);
    } catch (error: unknown) {
      setErrorMessage(actionMessage(error, "Could not save the customer."));
    } finally {
      submitting.current = false;
      setSavingCustomer(false);
    }
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        submitting.current = true;
        showPending(() => {
          setErrorMessage("");
          setSaved(false);
          setPending(true);
        });
      }}
      action={async (formData) => {
        try {
          const due = resolveDueDate(String(formData.get("due_mode") || dueMode), String(formData.get("due_date") || dueDate), lagosDateKey());
          if (!due.ok) {
            setErrorMessage(due.message);
            return;
          }
          formData.set("due_mode", dueMode);
          formData.set("due_date", due.dueDate || "");
          const result = await createDebtAction(formData);
          if (!result.ok) {
            setErrorMessage(result.message);
            return;
          }
          setSaved(true);
          onRecorded?.();
          router.refresh();
          window.setTimeout(() => setSaved(false), 2000);
        } catch (error: unknown) {
          setErrorMessage(actionMessage(error, "Could not save the debt."));
        } finally {
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      {errorMessage ? <p className="text-sm text-rose-600">{errorMessage}</p> : null}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-zinc-600">Customer</Label>
          <button type="button" onClick={() => setAdding((value) => !value)} className="text-xs font-medium text-[#635BFF]">{adding ? "Cancel" : "Add new"}</button>
        </div>
        {adding ? (
          <div className="space-y-2 rounded-xl border border-zinc-200 p-3">
            <Input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Enter customer name" />
            <Input value={newPhone} onChange={(event) => setNewPhone(event.target.value)} placeholder="Phone, optional" />
            <Button type="button" onClick={addCustomer} className="h-9 w-full bg-[#635BFF] text-white" disabled={savingCustomer || pending}>{savingCustomer ? "Saving customer…" : "Save customer"}</Button>
          </div>
        ) : null}
        <select name="customer_id" required value={selected} onChange={(event) => setSelected(event.target.value)} className="h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950">
          <option value="">Select a customer</option>
          {list.map((customer) => (
            <option key={customer.id} value={customer.id}>{customer.name}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Amount</Label>
        <Input name="amount" type="number" min="1" step="0.01" required />
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Note</Label>
        <Input name="note" placeholder="Add a note" />
      </div>
      <div className="space-y-2">
        <Label className="text-zinc-600">Due date</Label>
        <input type="hidden" name="due_mode" value={dueMode} />
        <input type="hidden" name="due_date" value={dueMode === "custom" ? dueDate : ""} />
        <div className="grid grid-cols-2 gap-2">
          {(["none", "today", "tomorrow", "custom"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setDueMode(mode)}
              className={`h-10 rounded-lg border text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${dueMode === mode ? "border-[#635BFF] bg-[#635BFF] text-white" : "border-zinc-200 text-zinc-700"}`}
            >
              {mode === "none" ? "No date" : mode === "today" ? "Due today" : mode === "tomorrow" ? "Due tomorrow" : "Pick a date"}
            </button>
          ))}
        </div>
        {dueMode === "custom" ? (
          <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} required />
        ) : null}
      </div>
      <Button type="submit" className="w-full bg-[#635BFF] text-white" disabled={pending || savingCustomer || list.length === 0}>{pending ? "Saving debt…" : saved ? "Debt recorded" : "Save debt"}</Button>
    </form>
  );
}

export function PaymentForm({ debtId, name = "Customer", balance, onPaid, variant = "inline" }: { debtId: string; name?: string; balance: number; onPaid?: (amount: number) => void; variant?: "inline" | "stack" }) {
  const [notice, setNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [paid, setPaid] = useState(false);
  const submitting = useRef(false);
  const captured = useRef("");
  const stacked = variant === "stack";
  const controls = paymentFieldControls(pending);

  return (
    <form
      className={stacked ? "space-y-4" : "mt-3 flex flex-wrap items-center gap-2"}
      onSubmit={(event) => {
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        const field = event.currentTarget.elements.namedItem("payment");
        captured.current = field instanceof HTMLInputElement ? field.value : "";
        submitting.current = true;
        showPending(() => {
          setNotice("");
          setErrorMessage("");
          setPaid(false);
          setPending(true);
        });
      }}
      action={async (formData) => {
        try {
          const decision = resolvePaymentSubmission(formData, captured.current, balance);
          if (!decision.ok) {
            setErrorMessage(decision.message);
            return;
          }
          const payment = decision.amount;
          if (!navigator.onLine) {
            const paymentId = crypto.randomUUID();
            writeDebtQueue(enqueueDebtPayment(readDebtQueue(), { id: paymentId, debtId, name, payment }));
            setPaid(true);
            onPaid?.(payment);
            setNotice("Saved on this phone.");
            window.setTimeout(() => setPaid(false), 2000);
            return;
          }
          const result = await recordPaymentAction(formData);
          if (!result.ok) {
            setErrorMessage(result.message);
            return;
          }
          setPaid(true);
          onPaid?.(payment);
          window.setTimeout(() => setPaid(false), 2000);
        } catch (error: unknown) {
          setPaid(false);
          setErrorMessage(actionMessage(error, "Could not record the payment."));
        } finally {
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      <input type="hidden" name="debt_id" value={debtId} />
      {stacked ? (
        <div className="space-y-1.5">
          <Label htmlFor={`payment-${debtId}`}>Payment amount</Label>
          <Input id={`payment-${debtId}`} name="payment" type="number" min="0.01" max={balance} step="0.01" placeholder="0" className="h-11" readOnly={controls.amountReadOnly} disabled={controls.amountDisabled} required />
          <p className="text-xs text-zinc-500">Outstanding ₦{balance.toLocaleString("en-NG")}. This payment is dated when it is saved.</p>
        </div>
      ) : (
        <Input name="payment" type="number" min="0.01" step="0.01" placeholder="Payment" className="h-9" readOnly={controls.amountReadOnly} disabled={controls.amountDisabled} />
      )}
      <Button type="submit" className={stacked ? "h-11 w-full bg-[#635BFF] text-white hover:bg-[#5146ff]" : "h-9 bg-[#635BFF] text-white hover:bg-[#5146ff]"} disabled={balance <= 0 || controls.submitDisabled}>{pending ? "Recording payment…" : paid ? "Payment recorded" : "Record payment"}</Button>
      {errorMessage ? <p className="text-xs text-rose-600">{errorMessage}</p> : null}
      {notice ? <p className="text-xs text-zinc-500">{notice}</p> : null}
    </form>
  );
}
