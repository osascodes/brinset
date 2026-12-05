"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, Box, Check, ReceiptText, Scale, ShoppingCart, Store, Users, Wallet } from "lucide-react";

const features = [
  { icon: ShoppingCart, title: "Sales Management", text: "Record and manage business sales." },
  { icon: Box, title: "Smart Inventory", text: "Track products and stock levels." },
  { icon: Store, title: "Online Storefront", text: "Give customers a place to browse your products." },
  { icon: ReceiptText, title: "Receipt Management", text: "Create, print and share customer receipts." },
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
  hasStaff,
}: {
  businessId: string;
  hasProducts: boolean;
  hasStorefront: boolean;
  hasStaff: boolean;
}) {
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    setDismissed(localStorage.getItem(`brinset-guide-${businessId}`) === "1");
  }, [businessId]);
  if (dismissed) return null;

  const requiredDone = [hasProducts, hasStorefront].filter(Boolean).length;
  const complete = requiredDone === 2;
  const tasks = [
    { done: hasProducts, label: "Add your first products", text: "Add products and their prices to your inventory.", href: "/inventory", optional: false },
    { done: hasStorefront, label: "Set up your online storefront", text: "Customize your shop and business information.", href: "/settings", optional: false },
    { done: hasStaff, label: "Invite your staff", text: "Invite your team to help manage your business.", href: "/staff", optional: true },
  ];

  return (
    <div className="mb-6 space-y-3">
      <Link href="/settings" className="block rounded-xl border border-[#635BFF]/20 bg-[#635BFF]/10 p-4">
        <p className="font-semibold text-[#635BFF]">Make your storefront yours</p>
        <p className="mt-1 text-sm text-zinc-600 dark:text-[#A3A3A3]">Customize your business logo, hero image, shop information and storefront appearance from Settings.</p>
        <span className="mt-2 inline-block text-sm font-semibold text-[#635BFF]">Go to Settings →</span>
      </Link>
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
      </section>
      <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Get your business started</h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-[#A3A3A3]">Complete these steps to get the most out of Brinset.</p>
          </div>
          <p className="text-sm font-semibold text-[#635BFF]">{complete ? "You’re all set!" : `${requiredDone} of 2 completed`}</p>
        </div>
        <div className="mt-3 space-y-2">
          {tasks.map((task) => (
            <Link key={task.label} href={task.href} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-100 px-3 py-3 dark:border-[#222222]">
              <span className="flex items-start gap-2">
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${task.done ? "bg-emerald-500 text-white" : "border border-zinc-300 dark:border-[#333]"}`}>
                  {task.done ? <Check className="h-3 w-3" /> : null}
                </span>
                <span>
                  <span className="block text-sm font-semibold">{task.label}{task.optional ? <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-[#141414]">Optional</span> : null}</span>
                  <span className="mt-0.5 block text-xs text-zinc-500 dark:text-[#737373]">{task.text}</span>
                </span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-[#635BFF]">Open →</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
