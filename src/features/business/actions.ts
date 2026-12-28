"use server";

import { cookies } from "next/headers";
import { createServerSupabase } from "@/lib/supabase/server";
import { BUSINESS_COOKIE, businessCookieOptions, parseBusinessId } from "@/features/business/selection";
import { loadMyAccess } from "@/features/staff/access";
import { activeWorkspaces } from "@/features/staff/status";

import { onboardingSchema } from "./schema";
import { getCurrentBusiness } from "./queries";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { trialEndFrom } from "@/features/billing/policy";
import { proFeatureBlock } from "@/features/billing/gate";

type BusinessFailure = { ok: false; message: string };

function slugify(value: string) {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40);
  return `${base || "shop"}-${Math.random().toString(36).slice(2, 7)}`;
}

function clean(value: FormDataEntryValue | null) {
  const text = String(value || "").trim();
  return text || null;
}

function fail(message: string): BusinessFailure {
  return { ok: false, message };
}

async function upload(supabase: Awaited<ReturnType<typeof createServerSupabase>>, businessId: string, file: File, prefix: string) {
  const safeName = file.name.replace(/[^a-zA-Z0-9.]/g, "-");
  const path = `${businessId}/${prefix}-${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type || "image/jpeg" });
  if (error) return { error: error.message || "Could not upload the image." };
  const url = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
  if (!url) return { error: "Could not upload the image." };
  return { url };
}

export async function createBusinessAction(formData: FormData): Promise<BusinessFailure> {
  const parsed = onboardingSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
    category: formData.get("category"),
  });

  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message || "Invalid business details");
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return fail("You must be signed in");

  const { data: existing } = await supabase
    .from("businesses")
    .select("id")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (existing) {
    revalidatePath("/", "layout");
    redirect("/dashboard");
  }

  const trialEnds = trialEndFrom(new Date());
  const { data: created, error } = await supabase.from("businesses").insert({
    owner_id: user.id,
    name: parsed.data.name,
    phone: parsed.data.phone,
    category: parsed.data.category,
    slug: slugify(parsed.data.name),
    plan: "trial",
    trial_ends_at: trialEnds,
  }).select("id").single();

  if (error?.code === "23505") {
    revalidatePath("/", "layout");
    redirect("/dashboard");
  }
  if (error || !created) return fail(error?.message || "Could not create the business");

  const store = await cookies();
  store.set(BUSINESS_COOKIE, created.id, businessCookieOptions());
  revalidatePath("/", "layout");
  redirect("/dashboard?welcome=1");
}

export async function updateBusinessAction(formData: FormData): Promise<{ ok: true; slug: string } | BusinessFailure> {
  const parsed = onboardingSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
    category: formData.get("category"),
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid business details");

  const business = await getCurrentBusiness();
  if (!business) return fail("Create your business first");
  if (business.role !== "owner") return fail("Only the owner can edit shop details");

  const nextSlug = slugify(parsed.data.name);
  const supabase = await createServerSupabase();
  const logo = formData.get("logo");
  const hero = formData.get("hero");
  const brandingTouched = (logo instanceof File && logo.size > 0)
    || (hero instanceof File && hero.size > 0)
    || clean(formData.get("store_headline")) !== (business.store_headline || null)
    || clean(formData.get("store_description")) !== (business.store_description || null)
    || clean(formData.get("instagram")) !== (business.instagram || null)
    || clean(formData.get("tiktok")) !== (business.tiktok || null)
    || clean(formData.get("website")) !== (business.website || null);
  if (brandingTouched) {
    const blocked = await proFeatureBlock(business.id, "branding");
    if (blocked) return fail(blocked);
  }
  let logoUrl = business.logo_url || null;
  let heroUrl = business.hero_url || null;

  if (logo instanceof File && logo.size > 0) {
    const uploaded = await upload(supabase, business.id, logo, "logo");
    if ("error" in uploaded) return fail(uploaded.error || "Could not upload the image.");
    logoUrl = uploaded.url;
  }
  if (hero instanceof File && hero.size > 0) {
    const uploaded = await upload(supabase, business.id, hero, "hero");
    if ("error" in uploaded) return fail(uploaded.error || "Could not upload the image.");
    heroUrl = uploaded.url;
  }

  const { data, error } = await supabase
    .from("businesses")
    .update({
      name: parsed.data.name,
      phone: parsed.data.phone,
      category: parsed.data.category,
      slug: nextSlug,
      logo_url: logoUrl,
      hero_url: heroUrl,
      store_headline: clean(formData.get("store_headline")),
      store_description: clean(formData.get("store_description")),
      address: clean(formData.get("address")),
      instagram: clean(formData.get("instagram")),
      tiktok: clean(formData.get("tiktok")),
      website: clean(formData.get("website")),
    })
    .eq("id", business.id)
    .select("slug")
    .single();

  if (error || !data) return fail(error?.message || "Could not save the shop.");
  revalidatePath("/dashboard");
  revalidatePath("/storefront");
  revalidatePath("/settings");
  revalidatePath(`/store/${business.slug}`);
  revalidatePath(`/store/${nextSlug}`);
  return { ok: true, slug: data.slug };
}

export async function choosePlanAction(): Promise<BusinessFailure> {
  return fail("Choose a plan from Billing. The plan changes only after Paystack confirms payment.");
}

export async function selectBusinessAction(formData: FormData): Promise<BusinessFailure> {
  const id = parseBusinessId(String(formData.get("businessId") || ""));
  if (!id) return fail("Choose a business.");
  const chosen = activeWorkspaces(await loadMyAccess()).find((row) => row.businessId === id);
  if (!chosen) return fail("That workspace is not available.");
  const store = await cookies();
  store.set(BUSINESS_COOKIE, chosen.businessId, businessCookieOptions());
  revalidatePath("/", "layout");
  redirect("/dashboard");
}
