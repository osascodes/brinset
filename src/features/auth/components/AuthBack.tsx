"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";

export default function AuthBack({ href, label = "Back" }: { href: string; label: string }) {
  const router = useRouter();

  function go() {
    const state = window.history.state as { idx?: number } | null;
    const hasAppHistory = typeof state?.idx === "number" ? state.idx > 0 : window.history.length > 1;
    if (hasAppHistory) router.back();
    else router.replace(href);
  }

  return (
    <button type="button" onClick={go} className="inline-flex items-center gap-1 text-sm font-medium text-zinc-500 hover:text-zinc-950">
      <ChevronLeft className="h-4 w-4" />
      {label.replace(/^←\s*/, "")}
    </button>
  );
}
