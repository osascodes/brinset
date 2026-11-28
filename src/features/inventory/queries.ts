import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";

export type ProductRow = {
  id: string;
  name: string;
  price: number;
  stock: number;
  low_stock_at: number;
  image_url?: string | null;
  description?: string | null;
  category?: string | null;
  cost_price?: number | null;
};

export async function getProducts(): Promise<ProductRow[]> {
  const business = await getCurrentBusiness();
  if (!business) return [];

  const supabase = await createServerSupabase();
  if (business.role === "owner") {
    const { data } = await supabase.rpc("get_owner_products", { p_business_id: business.id });
    return (data ?? []) as ProductRow[];
  }

  const { data } = await supabase
    .from("products")
    .select("id, name, price, stock, low_stock_at, image_url, description, category")
    .eq("business_id", business.id)
    .order("created_at", { ascending: false });
  return (data ?? []) as ProductRow[];
}

export async function getLowStockCount() {
  const products = await getProducts();
  return products.filter((product) => product.stock <= product.low_stock_at).length;
}

export async function getLowStock() {
  const products = await getProducts();
  return products
    .filter((product) => product.stock <= product.low_stock_at)
    .map((product) => ({ id: product.id, name: product.name, stock: product.stock }));
}
