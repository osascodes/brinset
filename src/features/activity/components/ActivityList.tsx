import Link from "next/link";
import { Box, HandCoins, ReceiptText, ShoppingBag, ShoppingCart, UserPlus, Users, Wallet, XCircle } from "lucide-react";
import type { ActivityItem, ActivityType } from "@/features/activity/queries";
import { formatLagosTime, lagosDateKey } from "@/lib/dates";

function iconFor(type: ActivityType) {
  if (type === "sale") return { Icon: ShoppingCart, wrap: "bg-emerald-500/15 text-emerald-600" };
  if (type === "credit") return { Icon: ShoppingCart, wrap: "bg-amber-500/15 text-amber-600" };
  if (type === "void") return { Icon: XCircle, wrap: "bg-rose-500/15 text-rose-500" };
  if (type === "payment") return { Icon: Wallet, wrap: "bg-[#635BFF]/15 text-[#635BFF]" };
  if (type === "debt") return { Icon: HandCoins, wrap: "bg-amber-500/15 text-amber-500" };
  if (type === "expense") return { Icon: ReceiptText, wrap: "bg-rose-500/15 text-rose-500" };
  if (type === "product") return { Icon: Box, wrap: "bg-emerald-500/15 text-emerald-500" };
  if (type === "order") return { Icon: ShoppingBag, wrap: "bg-[#635BFF]/15 text-[#635BFF]" };
  if (type === "customer") return { Icon: UserPlus, wrap: "bg-sky-500/15 text-sky-500" };
  return { Icon: Users, wrap: "bg-zinc-500/15 text-zinc-400" };
}

function dayLabel(value: string) {
  const key = lagosDateKey(new Date(value));
  const today = lagosDateKey(new Date());
  const yesterday = lagosDateKey(new Date(Date.now() - 86400000));
  const time = formatLagosTime(value);
  if (key === today) return `Today, ${time}`;
  if (key === yesterday) return `Yesterday, ${time}`;
  const date = new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
  return `${date}, ${time}`;
}

function groupLabel(value: string) {
  const key = lagosDateKey(new Date(value));
  const today = lagosDateKey(new Date());
  const yesterday = lagosDateKey(new Date(Date.now() - 86400000));
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return new Date(value).toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
}

export default function ActivityList({ items, empty = "No activity for this filter." }: { items: ActivityItem[]; empty?: string }) {
  if (items.length === 0) return <p className="py-6 text-sm text-zinc-500 dark:text-[#737373]">{empty}</p>;

  const groups = items.reduce<{ label: string; items: ActivityItem[] }[]>((list, item) => {
    const label = groupLabel(item.createdAt);
    const current = list[list.length - 1];
    if (!current || current.label !== label) list.push({ label, items: [item] });
    else current.items.push(item);
    return list;
  }, []);

  return (
    <div>
      {groups.map((group) => (
        <section key={group.label} className="mt-4">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-[#737373]">{group.label}</p>
          <div className="divide-y divide-zinc-100 dark:divide-[#222222]">
            {group.items.map((item) => {
              const { Icon, wrap } = iconFor(item.type);
              const incoming = item.type === "sale" || item.type === "payment";
              const credit = item.type === "credit";
              const itemLine = item.type === "sale" || item.type === "void" || item.type === "credit";
              const body = (
                <>
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${wrap}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{item.title}</p>
                    {item.customer ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">Customer: {item.customer}</p> : null}
                    {item.actor ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">{item.actor}</p> : null}
                    {item.detail && itemLine ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">Items: {item.detail}</p> : null}
                    {item.detail && !itemLine ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">{item.detail}</p> : null}
                    {item.status ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-[#A3A3A3]">{item.status}</p> : null}
                    {item.amount !== null ? (
                      <p className={`mt-1 text-sm font-semibold ${incoming ? "text-emerald-500" : credit ? "text-amber-600 dark:text-amber-400" : "text-zinc-500 dark:text-[#A3A3A3]"}`}>₦{item.amount.toLocaleString()}</p>
                    ) : null}
                    <p className="mt-0.5 text-xs text-zinc-400 dark:text-[#737373]">{dayLabel(item.createdAt)}</p>
                  </div>
                </>
              );
              const rowClass = "flex items-start gap-3 py-3 text-inherit active:opacity-70";
              if (item.href) {
                return (
                  <Link key={item.id} href={item.href} className={rowClass}>
                    {body}
                  </Link>
                );
              }
              return (
                <div key={item.id} className={rowClass}>
                  {body}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
