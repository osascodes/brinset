"use client";

import { useRef, useState } from "react";
import { toPng } from "html-to-image";
import { showPending } from "@/lib/action-message";

export default function ShareReceiptButton({ receiptNo }: { receiptNo: string }) {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [saved, setSaved] = useState("");
  const lock = useRef(false);

  const share = async () => {
    if (lock.current) return;
    const receipt = document.getElementById("receipt-card");
    if (!receipt) {
      setErrorMessage("Could not find the receipt.");
      return;
    }
    lock.current = true;
    showPending(() => {
      setPending(true);
      setErrorMessage("");
      setSaved("");
    });
    try {
      const dataUrl = await toPng(receipt, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: "#ffffff",
      });
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const file = new File([blob], `receipt-${receiptNo}.png`, { type: "image/png" });

      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `Receipt ${receiptNo}` });
        setSaved("Receipt shared.");
        return;
      }

      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `receipt-${receiptNo}.png`;
      link.click();
      setSaved("Receipt downloaded.");
    } catch (error: unknown) {
      if (error instanceof Error && error.name === "AbortError") return;
      setErrorMessage("Could not share the receipt. Try again.");
    } finally {
      lock.current = false;
      setPending(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={share}
        disabled={pending}
        className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-lg border border-zinc-300 text-sm font-semibold text-zinc-950 disabled:opacity-60 print:hidden"
      >
        {pending ? "Preparing receipt…" : "Share receipt on WhatsApp"}
      </button>
      {errorMessage ? <p className="mt-2 text-sm text-rose-600 print:hidden">{errorMessage}</p> : null}
      {saved ? <p className="mt-2 text-sm text-emerald-700 print:hidden">{saved}</p> : null}
    </div>
  );
}
