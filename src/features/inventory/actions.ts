"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { productSchema } from "./schema";
import { revalidatePath } from "next/cache";

async function uploadProductImage(supabase: Awaited<ReturnType<typeof createServerSupabase>>, businessId: string, file: File) {
  const safeName = file.name.replace(/[^a-zA-Z0-9.]/g, "-");
  const path = `${businessId}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage
    .from("product-images")
    .upload(path, file, { contentType: file.type || "image/jpeg" });
  if (error) throw new Error(error.message);
  return supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

export async function createProductAction(formData: FormData) {
  const parsed = productSchema.safeParse({
    name: formData.get("name"),
    price: formData.get("price"),
    cost_price: formData.get("cost_price"),
    stock: formData.get("stock"),
    description: formData.get("description") || undefined,
    category: formData.get("category") || undefined,
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || "Invalid product");
  }

  const business = await getCurrentBusiness();
  if (!business) throw new Error("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) throw new Error(blocked);
  if (business.role !== "owner") throw new Error("Only the owner can change products");

  const supabase = await createServerSupabase();
  const file = formData.get("image");
  const imageUrl = file instanceof File && file.size > 0
    ? await uploadProductImage(supabase, business.id, file)
    : null;

  const { error } = await supabase.from("products").insert({
    business_id: business.id,
    name: parsed.data.name,
    price: parsed.data.price,
    cost_price: business.role === "owner" ? parsed.data.cost_price ?? null : null,
    stock: parsed.data.stock,
    description: parsed.data.description || null,
    category: parsed.data.category?.trim() || null,
    image_url: imageUrl,
  });

  if (error) throw new Error(error.message);

  revalidatePath("/inventory");
  revalidatePath("/dashboard");
}

export async function updateProductAction(formData: FormData) {
  const id = String(formData.get("id") || "");
  const parsed = productSchema.safeParse({
    name: formData.get("name"),
    price: formData.get("price"),
    cost_price: formData.get("cost_price"),
    stock: formData.get("stock"),
    description: formData.get("description") || undefined,
    category: formData.get("category") || undefined,
    low_stock_at: formData.get("low_stock_at") || undefined,
  });
  if (!id) throw new Error("Missing product");
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || "Invalid product");

  const business = await getCurrentBusiness();
  if (!business) throw new Error("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) throw new Error(blocked);
  if (business.role !== "owner") throw new Error("Only the owner can change products");

  const supabase = await createServerSupabase();
  const file = formData.get("image");
  const updates: { name: string; price: number; cost_price?: number | null; stock: number; description: string | null; category: string | null; low_stock_at?: number; image_url?: string } = {
    name: parsed.data.name,
    price: parsed.data.price,
    stock: parsed.data.stock,
    description: parsed.data.description || null,
    category: parsed.data.category?.trim() || null,
    ...(business.role === "owner" ? { cost_price: parsed.data.cost_price ?? null } : {}),
    ...(parsed.data.low_stock_at !== undefined ? { low_stock_at: parsed.data.low_stock_at } : {}),
  };

  if (file instanceof File && file.size > 0) {
    updates.image_url = await uploadProductImage(supabase, business.id, file);
  }

  const { error } = await supabase
    .from("products")
    .update(updates)
    .eq("id", id)
    .eq("business_id", business.id);

  if (error) throw new Error(error.message);
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
}

export async function deleteProductAction(formData: FormData) {
  const id = String(formData.get("id") || "");
  const business = await getCurrentBusiness();
  if (!business || !id) throw new Error("Missing product");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) throw new Error(blocked);
  if (business.role !== "owner") throw new Error("Only the owner can change products");

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("products")
    .delete()
    .eq("id", id)
    .eq("business_id", business.id);

  if (error) throw new Error(error.message);
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
}
