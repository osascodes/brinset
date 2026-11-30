"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

async function checkNetworkReachable(signal: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch("/manifest.webmanifest", {
      method: "HEAD",
      cache: "no-store",
      signal,
    });
    return res.ok;
  } catch {
    return false;
  }
}

const PUBLIC_PREFIXES = ["/", "/pricing", "/login", "/register", "/start", "/join", "/store", "/terms", "/forgot-password"];

function isPublicPage(path: string) {
  if (path === "/") return true;
  return PUBLIC_PREFIXES.some((prefix) => prefix !== "/" && (path === prefix || path.startsWith(prefix + "/")));
}

export default function OfflineReady() {
  const pathname = usePathname();
  const [offline, setOffline] = useState(false);
  const [back, setBack] = useState(false);
  const wasOfflineRef = useRef(false);
  const backTimerRef = useRef<number | null>(null);
  const offlineTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    // A service worker that claims the page fights Next.js hot reload and
    // reloads localhost in a loop. Register only in production.
    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((reg) => reg.unregister());
      });
      return;
    }

    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    let probeController: AbortController | null = null;

    const clearOfflineTimer = () => {
      if (offlineTimerRef.current !== null) {
        window.clearTimeout(offlineTimerRef.current);
        offlineTimerRef.current = null;
      }
    };

    const verifyAndSetOffline = async () => {
      if (navigator.onLine) {
        clearOfflineTimer();
        setOffline(false);
        wasOfflineRef.current = false;
        return;
      }

      probeController?.abort();
      const controller = new AbortController();
      probeController = controller;
      const timeout = window.setTimeout(() => controller.abort(), 2500);

      try {
        const reachable = await checkNetworkReachable(controller.signal);
        if (!active || probeController !== controller) return;
        if (reachable || navigator.onLine) {
          clearOfflineTimer();
          wasOfflineRef.current = false;
          setOffline(false);
          return;
        }
        clearOfflineTimer();
        offlineTimerRef.current = window.setTimeout(() => {
          if (!active || navigator.onLine) return;
          wasOfflineRef.current = true;
          setOffline(true);
        }, 800);
      } finally {
        window.clearTimeout(timeout);
      }
    };

    const goOnline = () => {
      probeController?.abort();
      probeController = null;
      clearOfflineTimer();
      setOffline(false);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setBack(true);
        if (backTimerRef.current !== null) {
          window.clearTimeout(backTimerRef.current);
        }
        backTimerRef.current = window.setTimeout(() => {
          setBack(false);
          backTimerRef.current = null;
        }, 2500);
      }
    };

    if (!navigator.onLine) {
      void verifyAndSetOffline();
    }

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", verifyAndSetOffline);
    return () => {
      active = false;
      probeController?.abort();
      clearOfflineTimer();
      if (backTimerRef.current !== null) {
        window.clearTimeout(backTimerRef.current);
      }
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", verifyAndSetOffline);
    };
  }, []);

  if (isPublicPage(pathname || "/")) return null;

  if (offline) {
    return (
      <div className="fixed inset-x-0 top-0 z-50 bg-zinc-800 px-4 py-2 text-center text-sm font-medium text-white">
        Offline. Showing the last saved page.
      </div>
    );
  }

  if (back) {
    return (
      <div className="fixed inset-x-0 top-0 z-50 bg-[#635BFF] px-4 py-2 text-center text-sm font-medium text-white">
        Back online. Sending saved items.
      </div>
    );
  }

  return null;
}
