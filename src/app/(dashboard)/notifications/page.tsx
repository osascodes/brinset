import Link from "next/link";
import BackLink from "@/components/dashboard/BackLink";
import { ShoppingBag } from "lucide-react";
import { redirect } from "next/navigation";
import { getCurrentBusiness } from "@/features/business/queries";
import { getNotifications } from "@/features/notifications/queries";
import MarkAlertsSeen from "@/features/notifications/components/MarkAlertsSeen";

function waPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0")) return `234${digits.slice(1)}`;
  return digits;
}

export default async function NotificationsPage() {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  if (business.role !== "owner") redirect("/dashboard");
  const items = await getNotifications();
  const lowStock = items.filter((item) => item.id.startsWith("stock-"));
  const orders = items.filter((item) => item.id.startsWith("order-"));
  const stockMessage = [
    `Low stock at ${business.name}:`,
    ...lowStock.map((item) => `- ${item.title}. ${item.detail}`),
  ].join("\n");
  const orderMessage = [
    `New orders at ${business.name}:`,
    ...orders.map((item) => `- ${item.title}. ${item.detail}`),
  ].join("\n");
  const phone = business.phone ? waPhone(business.phone) : "";

  return (
    <main className="px-4 py-8 md:px-8">
      <MarkAlertsSeen />
      <div className="mx-auto max-w-3xl">
        <BackLink href="/dashboard" label="Home" />
        <h1 className="mt-3 text-2xl font-semibold text-zinc-950">Alerts</h1>
        <p className="mt-2 text-sm text-zinc-400">Low stock, new store orders, and unpaid debts.</p>
        {phone && (lowStock.length > 0 || orders.length > 0) ? (
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            {orders.length > 0 ? (
              <a href={`https://wa.me/${phone}?text=${encodeURIComponent(orderMessage)}`} target="_blank" className="inline-flex h-11 items-center justify-center rounded-lg bg-[#635BFF] px-5 text-sm font-semibold text-white">
                Send orders to WhatsApp
              </a>
            ) : null}
            {lowStock.length > 0 ? (
              <a href={`https://wa.me/${phone}?text=${encodeURIComponent(stockMessage)}`} target="_blank" className="inline-flex h-11 items-center justify-center rounded-lg border border-zinc-300 px-5 text-sm font-semibold text-zinc-950">
                Send low stock to WhatsApp
              </a>
            ) : null}
          </div>
        ) : !phone && items.length > 0 ? (
          <p className="mt-6 text-sm text-amber-300">Add the shop phone in Settings to send alerts on WhatsApp.</p>
        ) : null}
        <div className="mt-6 space-y-3">
          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-200 p-6 text-sm text-zinc-500">Nothing needs attention.</div>
          ) : (
            items.map((item) => (
              <Link key={item.id} href={item.href} className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4">
                {item.id.startsWith("order-") ? <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#635BFF]/10 text-[#635BFF]"><ShoppingBag className="h-4 w-4" /></span> : null}
                <div>
                  <h2 className="font-semibold text-zinc-950">{item.title}</h2>
                  <p className="mt-1 whitespace-pre-line text-sm text-zinc-400">{item.detail}</p>
                </div>
              </Link>
            ))
          )}
        </div>
      </div>
    </main>
  );
}
