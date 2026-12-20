"use client";

import { useEffect, useState } from "react";
import { recordSaleAction } from "@/features/sales/actions";
import { readQueue, writeQueue } from "@/features/sales/offline";
import { queuedSaleFormData, queuedSaleRemains } from "@/features/sales/sync-queue";
import { emitSyncPhase } from "@/features/dashboard/home-sync";

export default function SyncSales() {
  const [left, setLeft] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const send = async () => {
      if (!navigator.onLine) return;
      const queue = readQueue();
      setLeft(queue.length);
      if (queue.length === 0) return;
      emitSyncPhase("syncing");
      const remaining = [];
      for (const sale of queue) {
        const formData = queuedSaleFormData(sale);
        try {
          const result = await recordSaleAction(formData);
          if (queuedSaleRemains(result)) remaining.push(sale);
        } catch {
          remaining.push(sale);
        }
      }
      writeQueue(remaining);
      setLeft(remaining.length);
      emitSyncPhase(remaining.length === 0 ? "idle" : "attention");
      if (remaining.length === 0) {
        setMessage("Offline sales sent.");
        window.setTimeout(() => setMessage(""), 2500);
      } else {
        setMessage(`${remaining.length} sale(s) still waiting.`);
      }
    };
    send();
    window.addEventListener("online", send);
    return () => window.removeEventListener("online", send);
  }, []);

  if (!message && left === 0) return null;
  return <p className="border-b border-zinc-200 bg-amber-500/10 px-4 py-2 text-center text-xs text-amber-200">{message || `${left} offline sale(s) waiting.`}</p>;
}
