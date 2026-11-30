"use client";

import { useEffect, useRef, useState } from "react";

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

export default function OfflineReady() {
  const [offline, setOffline] = useState(false);
  const [back, setBack] = useState(false);
  const wasOfflineRef = useRef(false);
  const backTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let probeController: AbortController | null = null;

    const verifyAndSetOffline = async () => {
      if (navigator.onLine) {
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
        if (!reachable && !navigator.onLine) {
          wasOfflineRef.current = true;
          setOffline(true);
        } else {
          wasOfflineRef.current = false;
          setOffline(false);
        }
      } finally {
        window.clearTimeout(timeout);
      }
    };

    const goOffline = () => {
      void verifyAndSetOffline();
    };

    const goOnline = () => {
      probeController?.abort();
      probeController = null;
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

    // Only probe initial state if navigator.onLine claims false (prevents false
    // positives on public pages while preserving cold-load offline detection)
    if (!navigator.onLine) {
      void verifyAndSetOffline();
    }

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      active = false;
      probeController?.abort();
      if (backTimerRef.current !== null) {
        window.clearTimeout(backTimerRef.current);
      }
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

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
