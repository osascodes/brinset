"use client";

import { useRef, useState } from "react";
import { selectBusinessAction } from "@/features/business/actions";
import { actionMessage, isNextRedirect, showPending } from "@/lib/action-message";

export default function WorkspaceChoice({
  businessId,
  name,
  role,
  current,
}: {
  businessId: string;
  name: string;
  role: string;
  current: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const submitting = useRef(false);

  return (
    <form
      onSubmit={(event) => {
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        submitting.current = true;
        showPending(() => {
          setPending(true);
          setErrorMessage("");
        });
      }}
      action={async (formData) => {
        try {
          const result = await selectBusinessAction(formData);
          if (result?.ok === false) {
            setErrorMessage(result.message);
            submitting.current = false;
            setPending(false);
          }
        } catch (error: unknown) {
          if (isNextRedirect(error)) return;
          setErrorMessage(actionMessage(error, "Could not open that business."));
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      <input type="hidden" name="businessId" value={businessId} />
      <button type="submit" disabled={pending} className="flex w-full items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-4 text-left hover:border-[#635BFF] hover:bg-[#635BFF]/5 disabled:opacity-70 dark:border-[#222222] dark:bg-[#0D0D0D]">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#635BFF]/10 text-sm font-semibold text-[#635BFF]">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{name}</span>
          <span className="mt-0.5 block text-sm text-zinc-500">{pending ? "Opening…" : role}</span>
        </span>
        {current && !pending ? <span className="shrink-0 rounded-full bg-[#635BFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#635BFF]">Current</span> : null}
      </button>
      {errorMessage ? <p className="mt-2 text-sm text-rose-600">{errorMessage}</p> : null}
    </form>
  );
}
