import LiveRefresh from "@/components/LiveRefresh";
import { getAuthState } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import { getProducts } from "@/features/inventory/queries";
import ProductForm from "@/features/inventory/components/ProductForm";
import StockList from "@/features/inventory/components/StockList";
import OfflineStock from "@/features/inventory/components/OfflineStock";
import SavedList from "@/components/SavedList";
import { redirect } from "next/navigation";

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const { offline } = await getAuthState();
  let business = null;
  try {
    business = await getCurrentBusiness();
  } catch {
    business = null;
  }
  if (!business) {
    if (!offline) {
      const { user } = await getAuthState();
      if (user) redirect("/onboarding");
      redirect("/login");
    }
    if (offline) {
      return (
        <>
          <LiveRefresh />
          <main className="min-w-0 overflow-x-hidden px-4 py-8 md:px-8">
            <div className="mx-auto max-w-3xl">
              <h1 className="text-2xl font-semibold text-zinc-950">Stock</h1>
              <p className="mt-2 text-sm text-zinc-500">Offline. Stock changes stay on this phone until the network returns.</p>
              <OfflineStock />
            </div>
          </main>
        </>
      );
    }
    redirect("/onboarding");
  }

  const { focus } = await searchParams;
  const products = await getProducts();
  const saved = products.map((product) => ({
    id: product.id,
    title: product.name,
    detail: `NGN ${Number(product.price).toLocaleString()} · ${product.stock} left`,
  }));

  return (
    <>
      <SavedList storageKey="bizflow-stock" title="Stock" subtitle="Saved for offline." items={saved} />
      <OfflineStock products={products.map((product) => ({
        id: product.id,
        name: product.name,
        price: Number(product.price),
        stock: Number(product.stock),
        description: product.description || null,
      }))} />
      <LiveRefresh />
      <main className="min-w-0 overflow-x-hidden px-4 py-8 md:px-8">
        <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-6 lg:grid-cols-[320px_1fr]">
          <div>
            <h1 className="text-2xl font-semibold text-zinc-950">Stock</h1>
            <p className="mt-2 text-sm text-zinc-400">{business.role === "owner" ? "Add what you sell. Tap Edit if the name, price, or stock is wrong." : "View available products and stock."}</p>
            {business.role === "owner" ? (
              <div className="mt-6">
                <ProductForm canEditCost />
              </div>
            ) : null}
          </div>
          <StockList products={products} highlightLow={focus === "low"} canEdit={business.role === "owner"} canEditCost={business.role === "owner"} />
        </div>
      </main>
    </>
  );
}
