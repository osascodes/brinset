import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getAuthState } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import { getAnalytics } from "@/features/analytics/queries";

export default async function TopProductsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; range?: string }> }) {
  const { offline, user } = await getAuthState();
  let business = null;
  try {
    business = await getCurrentBusiness();
  } catch {
    business = null;
  }
  if (!business) {
    if (!offline && user) redirect("/onboarding");
    redirect("/login");
  }
  if (business.role !== "owner") redirect("/dashboard");

  const params = await searchParams;
  const analytics = await getAnalytics(params.from, params.to, params.range);
  const products = analytics.topProducts;
  const max = Math.max(...products.map((product) => product.quantity), 1);
  const back = new URLSearchParams();
  if (params.range) back.set("range", params.range);
  if (params.from) back.set("from", params.from);
  if (params.to) back.set("to", params.to);

  return (
    <main className="w-full overflow-x-hidden px-4 py-6 pb-24 md:px-8">
      <div className="mx-auto w-full max-w-3xl">
        <Link href={`/analytics${back.toString() ? `?${back}` : ""}`} className="inline-flex items-center gap-1 text-sm font-medium text-[#635BFF]">
          <ChevronLeft className="h-4 w-4" /> Back to Analytics
        </Link>
        <h1 className="mt-3 text-3xl font-semibold">Top-selling products</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-[#A3A3A3]">Ranked by units sold for the selected period.</p>
        <section className="mt-5 rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#0D0D0D]">
          {products.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-[#737373]">No products sold in this period.</p>
          ) : (
            <div className="space-y-4">
              {products.map((product, index) => (
                <div key={product.name} className="flex items-center gap-3">
                  <span className="w-5 shrink-0 text-sm font-semibold text-zinc-400">{index + 1}</span>
                  {product.image ? (
                    <img src={product.image} alt="" className="h-10 w-10 rounded-xl object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#635BFF]/10 text-xs font-semibold text-[#635BFF]">{product.name.slice(0, 1)}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <p className="truncate font-medium">{product.name}</p>
                      <p className="shrink-0 text-zinc-500 dark:text-[#A3A3A3]">{product.quantity} sold</p>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-[#222222]">
                      <div className="h-full rounded-full bg-[#635BFF]" style={{ width: `${Math.round((product.quantity / max) * 100)}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
