"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, Box, Receipt, Scale, ShoppingCart, Store, Users, Wallet } from "lucide-react";

const features = [
  { icon: ShoppingCart, title: "Sales Management", text: "Record and manage business sales." },
  { icon: Box, title: "Smart Inventory", text: "Track products and stock levels." },
  { icon: Store, title: "Online Storefront", text: "Give customers a place to browse your products." },
  { icon: Receipt, title: "WhatsApp Receipts", text: "Share receipts and order details through WhatsApp." },
  { icon: Scale, title: "Debt Ledger", text: "Keep track of outstanding customer balances." },
  { icon: Users, title: "Customer Management", text: "Keep customer records organised." },
  { icon: BarChart3, title: "Business Analytics", text: "Understand sales and business performance." },
  { icon: Wallet, title: "Expense Tracking", text: "Monitor business expenses." },
];

export function MerchantWelcomeModal({ shop }: { shop: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const key = `brinset-welcome-${shop}`;
    if (!localStorage.getItem(key)) setOpen(true);
  }, [shop]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-[#0D0D0D]">
        <p className="text-3xl" aria-hidden="true">🎉</p>
        <h2 className="mt-3 text-2xl font-semibold">Welcome to Brinset!</h2>
        <p className="mt-2 text-sm font-medium text-[#635BFF]">{shop}</p>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-[#A3A3A3]">
          Your business workspace has been created successfully. Everything you need to manage and grow your business is now in one place.
        </p>
        <p className="mt-3 rounded-lg bg-[#635BFF]/10 px-3 py-2 text-sm font-medium text-[#635BFF]">Your business workspace is ready.</p>
        <button
          type="button"
          className="mt-5 h-11 w-full rounded-lg bg-[#635BFF] text-sm font-semibold text-white"
          onClick={() => {
            localStorage.setItem(`brinset-welcome-${shop}`, "1");
            setOpen(false);
            router.replace("/dashboard");
          }}
        >
          Go to my dashboard →
        </button>
      </div>
    </div>
  );
}

export function MerchantGuide({
  businessId,
  hasProducts,
  hasStorefront,
  hasDetails,
  hasStaff,
}: {
  businessId: string;
  hasProducts: boolean;
  hasStorefront: boolean;
  hasDetails: boolean;
  hasStaff: boolean;
}) {
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    setDismissed(localStorage.getItem(`brinset-guide-${businessId}`) === "1");
  }, [businessId]);
  if (dismissed) return null;

  const tasks = [
    { done: hasProducts, label: "Add your first products", href: "/inventory" },
    { done: hasStorefront, label: "Set up your online storefront", href: "/settings" },
    { done: hasDetails, label: "Configure your business details", href: "/settings" },
    { done: hasStaff, label: "Invite staff (optional)", href: "/staff" },
  ];
  const required = tasks.slice(0, 3);
  const done = required.filter((task) => task.done).length;

  return (
    <div className="mb-6 space-y-4">
      <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Everything your business needs</h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-[#A3A3A3]">Explore the tools available in your Brinset workspace.</p>
          </div>
          <button type="button" onClick={() => { localStorage.setItem(`brinset-guide-${businessId}`, "1"); setDismissed(true); }} className="text-xs text-zinc-400">Dismiss</button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {features.map((item) => (
            <div key={item.title} className="rounded-lg bg-zinc-50 p-3 dark:bg-[#141414]">
              <item.icon className="h-4 w-4 text-[#635BFF]" />
              <p className="mt-2 text-sm font-semibold">{item.title}</p>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#737373]">{item.text}</p>
            </div>
          ))}
        </div>
        <a href="/settings" className="mt-4 block rounded-lg bg-[#635BFF]/10 p-3 text-sm">
          <span className="font-semibold text-[#635BFF]">Set up your online storefront</span>
          <span className="mt-1 block text-zinc-600 dark:text-[#A3A3A3]">Make your shop yours. Add your business logo, upload a hero image, update your shop information and customise how customers see your storefront.</span>
          <span className="mt-2 block font-semibold text-[#635BFF]">Go to Settings →</span>
        </a>
      </section>
      <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Get your business started</h2>
          <p className="text-sm text-zinc-500">{done} of 3 completed</p>
        </div>
        <div className="mt-3 space-y-2">
          {tasks.map((task) => (
            <a key={task.label} href={task.href} className="flex items-center justify-between rounded-lg px-2 py-2 text-sm hover:bg-zinc-50 dark:hover:bg-[#141414]">
              <span className={task.done ? "text-zinc-400 line-through" : ""}>{task.label}</span>
              <span className="text-xs text-[#635BFF]">{task.done ? "Done" : "Open"}</span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
