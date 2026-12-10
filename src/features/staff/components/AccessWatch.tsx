"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";

export default function AccessWatch({ userId }: { userId: string }) {
  const router = useRouter();

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, 8000);
    let supabase: ReturnType<typeof createBrowserSupabase> | null = null;
    try {
      supabase = createBrowserSupabase();
      supabase
        .channel(`staff-access-${userId}`)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "staff_members", filter: `user_id=eq.${userId}` }, refresh)
        .subscribe();
    } catch {
      supabase = null;
    }
    return () => {
      window.clearInterval(timer);
      if (supabase) void supabase.removeAllChannels();
    };
  }, [router, userId]);

  return null;
}
