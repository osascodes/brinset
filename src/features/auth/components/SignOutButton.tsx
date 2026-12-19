"use client";

import { useState } from "react";
import { logoutAction } from "@/features/auth/actions";
import { actionMessage, showPending } from "@/lib/action-message";

function redirectDigest(error: unknown) {
  return typeof error === "object" && error && "digest" in error ? String((error as { digest?: string }).digest) : "";
}

export default function SignOutButton({
  idle,
  pendingLabel = "Signing out…",
  className,
}: {
  idle: string;
  pendingLabel?: string;
  className: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return (
    <div>
      <button
        type="button"
        className={`${className} disabled:opacity-60`}
        disabled={pending}
        onClick={async () => {
          if (pending) return;
          showPending(() => {
            setPending(true);
            setError("");
          });
          try {
            const result = await logoutAction();
            if (result?.ok === false) {
              setError(result.message);
              setPending(false);
            }
          } catch (caught) {
            if (redirectDigest(caught).startsWith("NEXT_REDIRECT")) return;
            setError(actionMessage(caught, "Could not sign out. Try again."));
            setPending(false);
          }
        }}
      >
        {pending ? pendingLabel : idle}
      </button>
      {error ? <p className="mt-2 text-center text-sm text-rose-600" role="alert">{error}</p> : null}
    </div>
  );
}
