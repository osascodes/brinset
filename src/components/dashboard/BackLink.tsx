"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";

export default function BackLink({ href, label = "Back" }: { href: string; label?: string }) {
  const router = useRouter();

  function goBack() {
    const state = window.history.state as { idx?: number } | null;
    const hasAppHistory = typeof state?.idx === "number" ? state.idx > 0 : window.history.length > 1;
    if (hasAppHistory) router.back();
    else router.replace(href);
  }

  return (
    <button type="button" onClick={goBack} className="inline-flex items-center gap-1 text-sm font-medium text-zinc-600 hover:text-zinc-950 active:opacity-70 dark:text-[#A3A3A3] dark:hover:text-white">
      <ChevronLeft className="h-4 w-4" />
      {label}
    </button>
  );
}
