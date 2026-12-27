"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { productSchema } from "./schema";
import { productPhotoMessage, productWriteMessage } from "./write";
import { revalidatePath } from "next/cache";

type ProductResult = { ok: true } | { ok: false; message: string };

function fail(message: string): ProductResult {
  return { ok: false, message };
}

async function uploadProductImage(supabase: Awaited<ReturnType<typeof createServerSupabase>>, businessId: string, file: File) {
  const safeName = file.name.replace(/[^a-zA-Z0-9.]/g, "-");
  const path = `${businessId}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage
    .from("product-images")
    .upload(path, file, { contentType: file.type || "image/jpeg" });
  if (error) return { error: error.message || "Could not upload the photo." };
  const url = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
  if (!url) return { error: "Could not upload the photo." };
  return { url };
}

export async function createProductAction(formData: FormData): Promise<ProductResult> {
  try {
    return await createProduct(formData);
  } catch (error) {
    return fail(productWriteMessage(error, "Could not add the product."));
  }
}

async function createProduct(formData: FormData): Promise<ProductResult> {
  const parsed = productSchema.safeParse({
    name: formData.get("name"),
    price: formData.get("price"),
    cost_price: formData.get("cost_price"),
    stock: formData.get("stock"),
    description: formData.get("description") || undefined,
    category: formData.get("category") || undefined,
  });

  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message || "Invalid product");
  }

  const business = await getCurrentBusiness();
  if (!business) return fail("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return fail(blocked);
  if (business.role !== "owner") return fail("Only the owner can change products");

  const supabase = await createServerSupabase();
  const file = formData.get("image");
  let imageUrl: string | null = null;
  if (file instanceof File && file.size > 0) {
    const photoError = productPhotoMessage(file.size);
    if (photoError) return fail(photoError);
    const uploaded = await uploadProductImage(supabase, business.id, file);
    if ("error" in uploaded) return fail(uploaded.error || "Could not upload the photo.");
    imageUrl = uploaded.url;
  }

  // Do not chain .select(). PostgREST would send RETURNING *, and that fails
  // with "permission denied for table products" after cost_price was removed
  // from the authenticated SELECT grant. The default insert uses RETURNING 1.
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

  if (error) return fail(productWriteMessage(error, "Could not add the product."));

  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function updateProductAction(formData: FormData): Promise<ProductResult> {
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
  if (!id) return fail("Missing product");
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid product");

  const business = await getCurrentBusiness();
  if (!business) return fail("Create your business first");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return fail(blocked);
  if (business.role !== "owner") return fail("Only the owner can change products");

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
    const photoError = productPhotoMessage(file.size);
    if (photoError) return fail(photoError);
    const uploaded = await uploadProductImage(supabase, business.id, file);
    if ("error" in uploaded) return fail(uploaded.error || "Could not upload the photo.");
    updates.image_url = uploaded.url;
  }

  const { error } = await supabase
    .from("products")
    .update(updates)
    .eq("id", id)
    .eq("business_id", business.id);

  if (error) return fail(error.message || "Could not update the product.");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function deleteProductAction(formData: FormData): Promise<ProductResult> {
  const id = String(formData.get("id") || "");
  const business = await getCurrentBusiness();
  if (!business || !id) return fail("Missing product");
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return fail(blocked);
  if (business.role !== "owner") return fail("Only the owner can change products");

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("products")
    .delete()
    .eq("id", id)
    .eq("business_id", business.id);

  if (error) return fail(error.message || "Could not delete the product.");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  return { ok: true };
}
