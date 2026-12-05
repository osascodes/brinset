"use client";

import { useState } from "react";
import { MerchantGuide, MerchantWelcomeModal } from "@/features/dashboard/components/MerchantWelcome";

const isDev = process.env.NODE_ENV === "development";

type Preview = "0" | "1" | "2" | "dismissed" | null;

export default function DevPreview({ shop }: { shop: string }) {
  const [preview, setPreview] = useState<Preview>(null);
  const [welcome, setWelcome] = useState(0);
  if (!isDev) return null;

  return (
    <>
      <div className="mt-3 rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
        <p className="font-semibold">Development preview — not saved</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => setPreview("0")} className="rounded-md bg-white px-2 py-1 font-semibold dark:bg-[#141414]">0 of 2</button>
          <button type="button" onClick={() => setPreview("1")} className="rounded-md bg-white px-2 py-1 font-semibold dark:bg-[#141414]">1 of 2</button>
          <button type="button" onClick={() => setPreview("2")} className="rounded-md bg-white px-2 py-1 font-semibold dark:bg-[#141414]">2 of 2</button>
          <button type="button" onClick={() => setPreview("dismissed")} className="rounded-md bg-white px-2 py-1 font-semibold dark:bg-[#141414]">Dismissed</button>
          <button type="button" onClick={() => setWelcome((value) => value + 1)} className="rounded-md bg-white px-2 py-1 font-semibold dark:bg-[#141414]">Preview welcome message</button>
          <button type="button" onClick={() => setPreview(null)} className="rounded-md px-2 py-1 font-semibold">Reset</button>
        </div>
        {preview ? <p className="mt-2">Previewing: {preview === "dismissed" ? "dismissed (hidden)" : preview + " of 2"}</p> : null}
      </div>
      {preview && preview !== "dismissed" && preview !== "2" ? (
        <MerchantGuide preview hasProducts={preview === "1"} hasStorefront={false} hasStaff={false} />
      ) : null}
      {preview === "2" || preview === "dismissed" ? <p className="mt-2 text-xs text-zinc-500">Checklist hidden in this preview state.</p> : null}
      {welcome > 0 ? <MerchantWelcomeModal key={welcome} shop={shop} preview /> : null}
    </>
  );
}
