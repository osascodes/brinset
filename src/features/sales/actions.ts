"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { getCurrentBusiness } from "@/features/business/queries";
import { refuseInactiveAccess } from "@/features/staff/access";
import { revalidatePath } from "next/cache";

export async function recordSaleAction(formData: FormData) {
  try {
    const raw = String(formData.get("items") || "");
    let items: { product_id: string; quantity: number }[] = [];
    try {
      items = JSON.parse(raw);
    } catch {
      items = [];
    }

    if (!Array.isArray(items) || items.length === 0) return { error: "Add at least one item" };

    const paymentMode = String(formData.get("payment_mode") || (formData.get("on_credit") === "on" ? "unpaid" : "paid"));
    const customerId = String(formData.get("customer_id") || "");
    const discount = Number(formData.get("discount") || 0);
    const received = Number(formData.get("amount_received") || 0);
    const dueMode = String(formData.get("due_mode") || "none");
    const submittedDue = String(formData.get("due_date") || "");
    if (!["paid", "partial", "unpaid"].includes(paymentMode)) return { error: "Choose a payment option" };
    if ((paymentMode === "unpaid" || paymentMode === "partial") && !customerId) return { error: "Pick a customer for a credit sale" };
    if (!Number.isFinite(discount) || discount < 0) return { error: "Discount must be a valid amount" };
    if (!Number.isFinite(received) || received < 0) return { error: "Amount received must be a valid amount" };
    if (items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)) return { error: "Quantity must be a whole number" };

    const submissionKey = String(formData.get("submission_key") || "").trim();
    if (!submissionKey) return { error: "Missing submission key. Try again." };

    const business = await getCurrentBusiness();
    if (!business) return { error: "Create your business first" };
    const blocked = await refuseInactiveAccess(business.id);
    if (blocked) return { error: blocked };

    const dueDate = dueMode === "none" ? null : /^\d{4}-\d{2}-\d{2}$/.test(submittedDue) ? submittedDue : null;
    if (dueMode !== "none" && !dueDate) return { error: "Choose a valid due date" };
    const snapshot = {
      items,
      payment_mode: paymentMode,
      customer_id: customerId || null,
      discount,
      amount_received: paymentMode === "partial" ? received : 0,
      due_date: dueDate,
    };

    const supabase = await createServerSupabase();
    const productIds = [...new Set(items.map((item) => item.product_id))];
    const { data: pricedProducts, error: priceError } = await supabase
      .from("products")
      .select("id, price")
      .eq("business_id", business.id)
      .in("id", productIds);
    if (priceError) return { error: priceError.message };
    const prices = new Map((pricedProducts ?? []).map((product) => [product.id, Number(product.price)]));
    if (productIds.some((id) => !prices.has(id))) return { error: "Product not found" };
    const expectedSubtotal = items.reduce((sum, item) => sum + prices.get(item.product_id)! * item.quantity, 0);
    if (discount > expectedSubtotal) return { error: "Discount cannot be more than the total" };
    const expectedTotal = expectedSubtotal - discount;
    if (paymentMode === "partial" && (received <= 0 || received >= expectedTotal)) {
      return { error: "Amount received must be more than 0 and less than the total" };
    }

    const { data: saleId, error: saleCreateError } = await supabase.rpc("record_cart_sale_once", {
      p_business_id: business.id,
      p_items: items,
      p_key: submissionKey,
      p_snapshot: snapshot,
    });
    if (saleCreateError || !saleId) return { error: saleCreateError?.message || "Could not record the sale" };

    const { data: saleState, error: saleError } = await supabase
      .from("sales")
      .select("total, discount, customer_id, status")
      .eq("id", saleId)
      .eq("business_id", business.id)
      .single();
    if (saleError || !saleState) return { error: saleError?.message || "Could not read the sale" };
    if (saleState.status === "voided") return { error: "This sale is voided" };

    const existingDiscount = Number(saleState.discount || 0);
    if (discount > 0 && existingDiscount === 0) {
      const { error: discountError } = await supabase.rpc("apply_sale_discount", {
        p_sale_id: saleId,
        p_discount: discount,
      });
      if (discountError) return { error: discountError.message };
    } else if (existingDiscount > 0 && Math.abs(existingDiscount - discount) > 0.009) {
      return { error: "This submission already has a different discount" };
    }

    if (customerId && !saleState.customer_id) {
      const { error: linkError } = await supabase.rpc("set_sale_customer", {
        p_sale_id: saleId,
        p_customer_id: customerId,
      });
      if (linkError) return { error: linkError.message };
    } else if (customerId && saleState.customer_id && saleState.customer_id !== customerId) {
      return { error: "This submission already belongs to a different customer" };
    }

    if (paymentMode === "unpaid" || paymentMode === "partial") {
      const { data: priced, error: pricedError } = await supabase
        .from("sales")
        .select("total")
        .eq("id", saleId)
        .eq("business_id", business.id)
        .single();
      if (pricedError || !priced) return { error: pricedError?.message || "Could not read the sale total" };
      if (paymentMode === "partial" && (received <= 0 || received >= Number(priced.total))) {
        return { error: "Amount received must be more than 0 and less than the total" };
      }

      const { data: debtId, error: debtError } = await supabase.rpc("attach_sale_credit", {
        p_sale_id: saleId,
        p_customer_id: customerId,
        p_amount: priced.total,
        p_note: paymentMode === "partial" ? "Shop sale, partly paid" : "Shop sale on credit",
        p_received: paymentMode === "partial" ? received : 0,
        p_due_date: dueDate,
      });
      if (debtError || !debtId) return { error: debtError?.message || "Could not add the debt" };
    }

    revalidatePath("/sales");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    revalidatePath("/activity");
    revalidatePath("/debts");
    revalidatePath("/customers");
    return { error: "" };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : "Could not record the sale" };
  }
}

export async function voidSaleAction(formData: FormData) {
  const id = String(formData.get("id") || "");
  const reason = String(formData.get("reason") || "").trim();
  if (!id) return { error: "Sale not found" };
  if (!reason) return { error: "Add a reason for voiding this sale" };
  const business = await getCurrentBusiness();
  if (!business) return { error: "Create your business first" };
  const blocked = await refuseInactiveAccess(business.id);
  if (blocked) return { error: blocked };
  if (business.role !== "owner") return { error: "Only the owner can void a sale" };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("void_sale", { p_sale_id: id, p_reason: reason });
  if (error) return { error: error.message };

  revalidatePath("/sales");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/analytics");
  revalidatePath("/debts");
  revalidatePath("/customers");
  revalidatePath("/close");
  return { error: "", result: data };
}
