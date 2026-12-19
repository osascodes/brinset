"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { updateBusinessAction } from "@/features/business/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import { businessCategories } from "@/features/business/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Business = {
  name: string;
  phone: string;
  category: string;
  slug: string;
  logo_url?: string | null;
  hero_url?: string | null;
  store_headline?: string | null;
  store_description?: string | null;
  address?: string | null;
  instagram?: string | null;
  tiktok?: string | null;
  website?: string | null;
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-zinc-600">{label}</Label>
      {children}
    </div>
  );
}

export default function BusinessEditor({ business }: { business: Business }) {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState("");
  const [slug, setSlug] = useState(business.slug);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const submitting = useRef(false);

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        if (submitting.current) {
          event.preventDefault();
          return;
        }
        submitting.current = true;
        showPending(() => {
          setErrorMessage("");
          setSaved(false);
          setPending(true);
        });
      }}
      action={async (formData) => {
        try {
          const result = await updateBusinessAction(formData);
          if (!result.ok) {
            setErrorMessage(result.message);
            return;
          }
          setSlug(result.slug);
          setSaved(true);
          router.refresh();
          window.setTimeout(() => setSaved(false), 2000);
        } catch (error: unknown) {
          setErrorMessage(actionMessage(error, "Could not save the shop."));
        } finally {
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      <section className="rounded-2xl border border-zinc-200 bg-white p-5">
        <h2 className="text-base font-semibold text-zinc-950">Business Profile</h2>
        <p className="mt-1 text-sm text-zinc-500">The shop details used across Brinset and your storefront link.</p>
        <div className="mt-4 space-y-3">
          <Field label="Business name">
            <Input name="name" defaultValue={business.name} required />
          </Field>
          <Field label="Phone number">
            <Input name="phone" defaultValue={business.phone} required />
          </Field>
          <Field label="Shop address">
            <Input name="address" defaultValue={business.address || ""} placeholder="12 Allen Avenue, Ikeja" />
          </Field>
          <Field label="Business category">
            <select name="category" defaultValue={business.category} className="h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950">
              {businessCategories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </Field>
          <div>
            <p className="text-sm text-zinc-500">Storefront link</p>
            <Link href={`/store/${slug}`} className="mt-1 inline-flex text-sm font-medium text-[#635BFF]">/store/{slug}</Link>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-5">
        <h2 className="text-base font-semibold text-zinc-950">Storefront</h2>
        <p className="mt-1 text-sm text-zinc-500">What customers see on your public shop.</p>
        <div className="mt-4 space-y-3">
          <div className="flex gap-3">
            {business.logo_url ? <img src={business.logo_url} alt="Store logo" className="h-16 w-16 rounded-2xl object-cover" /> : null}
            {business.hero_url ? <img src={business.hero_url} alt="Store hero" className="h-16 w-28 rounded-2xl object-cover" /> : null}
          </div>
          <Field label="Store logo">
            <Input name="logo" type="file" accept="image/*" />
          </Field>
          <Field label="Hero image, optional">
            <Input name="hero" type="file" accept="image/*" />
          </Field>
          <Field label="Hero headline">
            <Input name="store_headline" defaultValue={business.store_headline || ""} placeholder="Your shop headline" />
          </Field>
          <Field label="Hero description">
            <Input name="store_description" defaultValue={business.store_description || ""} placeholder="A short description of your shop." />
          </Field>
          <Field label="Instagram">
            <Input name="instagram" defaultValue={business.instagram || ""} placeholder="https://instagram.com/yourshop" />
          </Field>
          <Field label="TikTok">
            <Input name="tiktok" defaultValue={business.tiktok || ""} placeholder="https://tiktok.com/@yourshop" />
          </Field>
          <Field label="Website">
            <Input name="website" defaultValue={business.website || ""} placeholder="https://yourshop.com" />
          </Field>
        </div>
      </section>

      {errorMessage ? <p className="text-sm text-red-500">{errorMessage}</p> : null}
      <Button type="submit" className="h-11 w-full bg-[#635BFF] text-white hover:opacity-90" disabled={pending}>
        {pending ? "Saving shop…" : saved ? "Saved" : "Save shop details"}
      </Button>
    </form>
  );
}
