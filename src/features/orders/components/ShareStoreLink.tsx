"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { showPending } from "@/lib/action-message";

export default function ShareStoreLink({ name, slug }: { name: string; slug: string }) {
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const path = `/store/${slug}`;

  const copy = async () => {
    if (copying) return;
    showPending(() => {
      setCopying(true);
      setErrorMessage("");
    });
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
        setCopying(false);
      }, 2000);
    } catch {
      setErrorMessage("Could not copy the link. Try again.");
      setCopying(false);
    }
  };

  const share = () => {
    const url = `${window.location.origin}${path}`;
    const opened = window.open(`https://wa.me/?text=${encodeURIComponent(`Shop at ${name}: ${url}`)}`, "_blank");
    setErrorMessage(opened ? "" : "Could not open WhatsApp. Allow pop-ups and try again.");
  };

  return (
    <div className="mt-5 rounded-2xl border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-zinc-500">Store link</p>
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Active</span>
      </div>
      <p className="mt-1 text-lg font-semibold">{name}</p>
      <p className="mt-1 text-sm text-zinc-500">{path}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={copy} disabled={copying} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-zinc-200 text-sm font-semibold disabled:opacity-60">
          <Copy className="h-4 w-4" /> {copying && !copied ? "Copying…" : copied ? "Copied" : "Copy"}
        </button>
        <button type="button" onClick={share} className="inline-flex h-11 items-center justify-center whitespace-nowrap rounded-lg bg-[#635BFF] px-3 text-xs font-semibold text-white">
          Share on WhatsApp
        </button>
      </div>
      {errorMessage ? <p className="mt-2 text-sm text-rose-600">{errorMessage}</p> : null}
    </div>
  );
}
