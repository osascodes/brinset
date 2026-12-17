"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { orderStatusUpdate } from "@/features/orders/status";
import { revalidatePath } from "next/cache";

function orderNumber() {
  return `BF-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export async function placeCartAction(input: {
  businessId: string;
  slug: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  items: { productId: string; productName: string; quantity: number }[];
}) {
  if (input.customerName.trim().length < 2) return { error: "Name is required" };
  if (input.customerPhone.trim().length < 10) return { error: "Phone is required" };
  if (input.deliveryAddress.trim().length < 5) return { error: "Delivery address is required" };
  if (input.items.length === 0) return { error: "Add a product first" };

  const supabase = await createServerSupabase();
  const number = orderNumber();
  const rows = input.items.map((item) => ({
    business_id: input.businessId,
    product_id: item.productId,
    product_name: item.productName,
    quantity: item.quantity,
    customer_name: input.customerName.trim(),
    customer_phone: input.customerPhone.trim(),
    delivery_address: input.deliveryAddress.trim(),
    order_number: number,
  }));

  const { error } = await supabase.from("orders").insert(rows);
  if (error) return { error: "Could not send the order. Try again." };
  revalidatePath(`/store/${input.slug}`);
  revalidatePath("/storefront");
  return { orderNumber: number };
}

export async function updateOrderStatusAction(formData: FormData) {
  const orderId = String(formData.get("order_id") || "");
  const status = String(formData.get("status") || "");
  const command = orderStatusUpdate(status);
  if (!orderId || !command) return { error: "Invalid order" };

  const business = await getCurrentBusiness();
  if (!business) return { error: "Create your business first" };
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return { error: blocked };

  const supabase = await createServerSupabase();
  const { data: order, error: readError } = await supabase
    .from("orders")
    .select("id, order_number, product_id, product_name, quantity")
    .eq("id", orderId)
    .eq("business_id", business.id)
    .single();
  if (readError || !order) return { error: readError?.message || "Order not found" };

  if (command === "complete") {
    const { error: completeError } = await supabase.rpc("complete_store_order", { p_order_id: orderId });
    if (completeError) return { error: completeError.message };
  } else {
    const { error } = await supabase.rpc("set_store_order_status", { p_order_id: orderId, p_status: status });
    if (error) return { error: error.message };
  }

  revalidatePath("/storefront");
  revalidatePath("/sales");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/analytics");
  return { error: "" };
}
