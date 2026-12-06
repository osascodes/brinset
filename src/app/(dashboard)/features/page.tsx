import { BarChart3, Box, ReceiptText, Scale, ShoppingCart, Store, Users, Wallet } from "lucide-react";
import { getCurrentBusiness } from "@/features/business/queries";
import { redirect } from "next/navigation";
import BackLink from "@/components/dashboard/BackLink";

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

export default async function FeatureGuidePage() {
  const business = await getCurrentBusiness();
  if (!business) redirect("/login");

  return (
    <main className="min-h-screen bg-zinc-50 px-4 py-6 pb-24 text-zinc-950 dark:bg-[#000000] dark:text-white md:px-8">
      <div className="mx-auto max-w-3xl">
        <BackLink href="/dashboard" label="Home" />
        <h1 className="mt-3 text-2xl font-semibold text-zinc-950 dark:text-white">Feature guide</h1>
        <!--broken--> className="text-2xl font-semibold text-zinc-950 dark:text-white">Feature guide</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-[#A3A3A3]">Explore the tools available in your Brinset workspace.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
          {features.map((item) => (
            <div key={item.title} className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
              <item.icon className="h-5 w-5 text-[#635BFF]" />
              <p className="mt-2 text-sm font-semibold text-zinc-950 dark:text-white">{item.title}</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-[#737373]">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
