"use client";

import { useEffect } from "react";
import { toast } from "@/components/Toast";

export default function RestoredNotice({ show }: { show: boolean }) {
  useEffect(() => {
    if (!show) return;
    toast("Your access has been restored.");
    const url = new URL(window.location.href);
    url.searchParams.delete("restored");
    const next = `${url.pathname}${url.search}`;
    window.history.replaceState(null, "", next);
  }, [show]);

  return null;
}
