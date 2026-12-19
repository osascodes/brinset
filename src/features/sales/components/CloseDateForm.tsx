"use client";

import { useRef, useState } from "react";
import { closeDateControls } from "@/features/sales/close-date";
import { showPending } from "@/lib/action-message";

export default function CloseDateForm({ dateValue }: { dateValue: string }) {
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  const controls = closeDateControls(pending);

  return (
    <form
      className="mt-5 flex items-center gap-2"
      onSubmit={(event) => {
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        submitting.current = true;
        showPending(() => setPending(true));
      }}
    >
      <input type="date" name="date" defaultValue={dateValue} disabled={controls.dateDisabled} className="h-11 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950" />
      <button disabled={controls.submitDisabled} className="h-11 rounded-xl bg-[#635BFF] px-4 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Loading…" : "View"}</button>
    </form>
  );
}
