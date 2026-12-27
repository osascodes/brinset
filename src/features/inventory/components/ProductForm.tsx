"use client";

import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { productSchema } from "@/features/inventory/schema";
import { createProductAction } from "@/features/inventory/actions";
import { showPending } from "@/lib/action-message";
import { prepareProductPhoto, productWriteMessage, startProductSubmit } from "@/features/inventory/write";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type FormData = z.infer<typeof productSchema>;

export default function ProductForm({ canEditCost = false }: { canEditCost?: boolean }) {
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [image, setImage] = useState<File | null>(null);
  const submitting = useRef(false);
  const photoInput = useRef<HTMLInputElement>(null);

  const form = useForm<z.input<typeof productSchema>, unknown, FormData>({
    resolver: zodResolver(productSchema),
    defaultValues: { name: "", price: 0, cost_price: undefined, stock: 0, description: "", category: "" },
  });

  const onSubmit = async (data: FormData) => {
    showPending(() => {
      setErrorMessage("");
      setSaved(false);
      setPending(true);
    });
    try {
      const formData = new FormData();
      formData.append("name", data.name);
      formData.append("price", String(data.price));
      if (data.cost_price !== undefined) formData.append("cost_price", String(data.cost_price));
      formData.append("stock", String(data.stock));
      formData.append("description", data.description || "");
      formData.append("category", data.category || "");
      if (image) {
        const prepared = await prepareProductPhoto(image);
        if ("error" in prepared) {
          setErrorMessage(prepared.error);
          return;
        }
        formData.append("image", prepared.file);
      }
      const result = await createProductAction(formData);
      if (!result.ok) {
        setErrorMessage(result.message);
        return;
      }
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
      form.reset({ name: "", price: 0, cost_price: undefined, stock: 0, description: "", category: "" });
      setImage(null);
      if (photoInput.current) photoInput.current.value = "";
    } catch (error: unknown) {
      setErrorMessage(productWriteMessage(error, "Could not add the product."));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        if (!startProductSubmit(submitting.current)) {
          event.preventDefault();
          return;
        }
        submitting.current = true;
        void form.handleSubmit(onSubmit, () => {
          submitting.current = false;
        })(event);
      }}
      className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5"
    >
      {errorMessage ? (
        <div className="rounded-md border border-red-500 bg-red-500/10 p-3 text-sm text-red-400">{errorMessage}</div>
      ) : null}
      {saved ? <p className="text-sm text-emerald-700">Product saved successfully.</p> : null}
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Product</Label>
        <Input {...form.register("name")} placeholder="Enter product name" />
        {form.formState.errors.name ? <p className="text-xs text-red-400">{form.formState.errors.name.message}</p> : null}
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Category</Label>
        <Input {...form.register("category")} list="product-categories" placeholder="Dresses, Phones, Food" />
        <datalist id="product-categories">
          <option value="Dresses" />
          <option value="Shoes" />
          <option value="Bags" />
          <option value="Phones" />
          <option value="Accessories" />
          <option value="Cosmetics" />
          <option value="Food" />
          <option value="Drinks" />
        </datalist>
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Description</Label>
        <Input {...form.register("description")} placeholder="Size, color, or short details" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-zinc-600">Selling Price</Label>
          <Input {...form.register("price")} type="number" min="0" step="0.01" placeholder="Sell for" />
        </div>
        {canEditCost ? (
          <div className="space-y-1.5">
            <Label className="text-zinc-600">Cost Price</Label>
            <Input {...form.register("cost_price")} type="number" min="0" step="0.01" placeholder="Optional" />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label className="text-zinc-600">Stock</Label>
          <Input {...form.register("stock")} type="number" min="0" step="1" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label className="text-zinc-600">Photo</Label>
        <Input ref={photoInput} type="file" accept="image/*" onChange={(event) => setImage(event.target.files?.[0] || null)} />
      </div>
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Adding product…" : saved ? "Product added" : "Add product"}</Button>
    </form>
  );
}
