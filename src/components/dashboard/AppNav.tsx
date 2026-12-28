"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AppearancePreference from "@/features/settings/components/AppearancePreference";
import { makeLensMap } from "@/components/dashboard/glass-lens";
import {
  Activity,
  BookOpen,
  CalendarDays,
  CreditCard,
  BarChart3,
  Bell,
  Box,
  ChevronRight,
  Home,
  MoreHorizontal,
  ReceiptText,
  Settings,
  ShoppingBag,
  Store,
  Users,
  Wallet,
  X,
} from "lucide-react";

const primary = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/sales", label: "Sales", icon: ReceiptText },
  { href: "/inventory", label: "Products", icon: Box },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
];

const moreOwner = [
  { href: "/storefront", label: "Store", icon: Store },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/expenses", label: "Expenses", icon: Wallet },
  { href: "/debts", label: "Debts", icon: ShoppingBag },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/features", label: "Feature guide", icon: BookOpen },
  { href: "/close", label: "Close of day", icon: CalendarDays },
  { href: "/staff", label: "Staff", icon: Users },
  { href: "/billing", label: "Billing", icon: CreditCard },
  { href: "/settings", label: "Settings", icon: Settings },
];

const moreStaff = [
  { href: "/storefront", label: "Store", icon: Store },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/debts", label: "Debts", icon: ShoppingBag },
];
const staffPrimary = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/sales", label: "Sales", icon: ReceiptText },
  { href: "/inventory", label: "Products", icon: Box },
  { href: "/activity", label: "Activity", icon: Activity },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppNav({ role = "owner", alertCount = 0, canSwitch = false }: { role?: string; alertCount?: number; canSwitch?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const more = role === "owner" ? moreOwner : moreStaff;
  const main = role === "owner" ? primary : staffPrimary;
  const links = [...main, ...more];
  const moreActive = more.some((item) => isActive(pathname, item.href));
  const hidden = pathname.startsWith("/onboarding");
  const [lensMap, setLensMap] = useState("");

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (hidden) return;
    const nav = navRef.current;
    if (!nav) return;
    let last = "";
    const apply = () => {
      const { width, height } = nav.getBoundingClientRect();
      if (width < 40 || height < 20) return;
      const url = makeLensMap(width, height);
      if (!url || url === last) return;
      last = url;
      setLensMap(url);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [hidden]);

  if (hidden) return null;

  return (
    <>
      <aside className="hidden w-60 shrink-0 border-r border-zinc-200 bg-white p-4 md:block">
        <nav className="flex flex-col gap-1">
          {links.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium active:opacity-70 ${
                  active ? "bg-[#635BFF] text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
                {item.href === "/notifications" && alertCount > 0 ? (
                  <span className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${active ? "bg-white text-[#635BFF]" : "bg-[#635BFF] text-white"}`}>{alertCount}</span>
                ) : null}
              </Link>
            );
          })}
          {canSwitch ? (
            <Link href="/businesses" className="mt-3 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-[#635BFF] hover:bg-[#635BFF]/5 active:opacity-70">
              <Store className="h-4 w-4" />
              Switch business
            </Link>
          ) : null}
        </nav>
      </aside>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
        <svg width="0" height="0" aria-hidden="true" className="absolute">
          <filter id="brinset-glass-refract" x="-8%" y="-35%" width="116%" height="170%" colorInterpolationFilters="sRGB">
            <feImage href={lensMap || undefined} xlinkHref={lensMap || undefined} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale="22" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
        <nav ref={navRef} data-lens={lensMap ? "on" : undefined} aria-label="Primary" className="brinset-glass-nav pointer-events-auto mx-auto flex h-[68px] max-w-lg items-center gap-1 rounded-full px-1.5">
          <span className="brinset-glass-plate" aria-hidden="true" />
          {main.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                aria-current={active ? "page" : undefined}
                className={`relative z-[1] flex h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full text-[11px] font-medium leading-none transition-colors duration-200 active:scale-[0.98] ${active ? "bg-[rgba(99,91,255,0.16)] text-[#635BFF] dark:bg-white/15 dark:text-[#C9C4FF]" : "text-[#71717A] dark:text-[#D4D4D8]"}`}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            className={`relative z-[1] flex h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full text-[11px] font-medium leading-none transition-colors duration-200 active:scale-[0.98] ${moreActive || open ? "bg-[rgba(99,91,255,0.16)] text-[#635BFF] dark:bg-white/15 dark:text-[#C9C4FF]" : "text-[#71717A] dark:text-[#D4D4D8]"}`}
          >
            <MoreHorizontal className="h-5 w-5" />
            More
          </button>
        </nav>
      </div>

      {open ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button type="button" className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} aria-label="Close menu" />
          <div className="surface-raised absolute inset-x-4 bottom-[calc(68px+max(0.75rem,env(safe-area-inset-bottom))+0.5rem)] rounded-3xl bg-white p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-lg font-semibold">More</p>
              <button type="button" onClick={() => setOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-100" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1">
              {more.map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} prefetch onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-2xl px-2 py-3 active:opacity-70">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#635BFF]/10 text-[#635BFF]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="flex-1 text-sm font-medium">{item.label}</span>
                    {item.href === "/notifications" && alertCount > 0 ? (
                      <span className="rounded-full bg-[#635BFF] px-1.5 py-0.5 text-[10px] font-semibold text-white">{alertCount}</span>
                    ) : null}
                    <ChevronRight className="h-4 w-4 text-zinc-400" />
                  </Link>
                );
              })}
              {canSwitch ? (
                <Link href="/businesses" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-2xl px-2 py-3 active:opacity-70">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#635BFF]/10 text-[#635BFF]">
                    <Store className="h-4 w-4" />
                  </span>
                  <span className="flex-1 text-sm font-medium">Switch business</span>
                  <ChevronRight className="h-4 w-4 text-zinc-400" />
                </Link>
              ) : null}
              {role !== "owner" ? <div className="pt-3"><AppearancePreference /></div> : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
