"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export default function LiveRefresh({ seconds = 8 }: { seconds?: number }) {
  const router = useRouter();
  const paused = useRef(false);

  useEffect(() => {
    const pause = () => {
      paused.current = true;
      window.setTimeout(() => {
        paused.current = false;
      }, 4000);
    };
    const tick = () => {
      if (paused.current) return;
      if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    };
    const id = window.setInterval(tick, seconds * 1000);
    window.addEventListener("brinset-pause-refresh", pause);
    window.addEventListener("online", tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("brinset-pause-refresh", pause);
      window.removeEventListener("online", tick);
    };
  }, [router, seconds]);

  return null;
}
