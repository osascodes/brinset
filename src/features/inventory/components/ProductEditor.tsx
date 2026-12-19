"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateProductAction, deleteProductAction } from "@/features/inventory/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import { readStockQueue, writeStockQueue } from "@/features/inventory/offline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Product = {
  id: string;
  name: string;
  price: number;
  cost_price?: number | null;
  stock: number;
  image_url?: string | null;
  description?: string | null;
  category?: string | null;
  low_stock_at: number;
};

export default function ProductEditor({ product, onStock, canEdit = false, canEditCost = false }: { product: Product; onStock?: (stock: number) => void; canEdit?: boolean; canEditCost?: boolean }) {
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [shownStock, setShownStock] = useState(product.stock);
  const [addAmount, setAddAmount] = useState("");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const busy = useRef(false);
  const router = useRouter();

  return (
    <div className="flex flex-1 items-start justify-between gap-3">
      <div>
        <h2 className="font-semibold text-zinc-950">{product.name}</h2>
        <p className="mt-1 text-sm text-zinc-400">₦{Number(product.price).toLocaleString()}</p>
        {canEdit ? (
          <button type="button" onClick={() => setOpen((value) => !value)} className="mt-2 text-xs font-medium text-[#635BFF]">
            {open ? "Close" : "Edit"}
          </button>
        ) : null}
        {notice ? <p className="mt-1 text-xs text-zinc-500">{notice}</p> : null}
      </div>
      <div className="text-right">
        <p className={shownStock <= product.low_stock_at ? "text-sm text-amber-300" : "text-sm text-zinc-600"}>
          {shownStock} in stock
        </p>
        {canEdit ? <form
          className="mt-2 flex items-center gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy.current) return;
            const amount = Number(addAmount);
            if (!Number.isInteger(amount) || amount < 1) {
              setErrorMessage("Enter how many you added");
              return;
            }
            const next = shownStock + amount;
            busy.current = true;
            showPending(() => {
              setErrorMessage("");
              setAdding(true);
            });
            try {
              const formData = new FormData();
              formData.set("id", product.id);
              formData.set("name", product.name);
              formData.set("price", String(product.price));
              if (product.cost_price != null) formData.set("cost_price", String(product.cost_price));
              formData.set("stock", String(next));
              formData.set("description", product.description || "");
              formData.set("category", product.category || "");
              formData.set("low_stock_at", String(product.low_stock_at));
              const result = await updateProductAction(formData);
              if (!result.ok) {
                setErrorMessage(result.message);
                return;
              }
              setShownStock(next);
              onStock?.(next);
              setAddAmount("");
            } catch (error: unknown) {
              setErrorMessage(actionMessage(error, "Could not add stock."));
            } finally {
              busy.current = false;
              setAdding(false);
            }
          }}
        >
          <input
            value={addAmount}
            onChange={(event) => setAddAmount(event.target.value)}
            inputMode="numeric"
            placeholder="Qty"
            className="h-9 w-16 rounded-lg border border-zinc-300 bg-white px-2 text-sm text-zinc-950 outline-none"
          />
          <button type="submit" disabled={adding || deleting || saving} className="h-9 rounded-lg bg-white px-3 text-xs font-semibold text-zinc-950">
            {adding ? "Adding…" : "Add"}
          </button>
        </form> : null}
      </div>
      {open ? (
        <div className="surface-raised absolute inset-x-4 top-full z-10 mt-2 space-y-2 rounded-2xl border border-zinc-300 bg-white p-3">
          <form
            className="space-y-2"
            onSubmit={(event) => {
              if (busy.current) {
                event.preventDefault();
                return;
              }
              busy.current = true;
              showPending(() => {
                setErrorMessage("");
                setNotice("");
                setSaved(false);
                setSaving(true);
              });
            }}
            action={async (formData) => {
              const stock = Number(formData.get("stock") || 0);
              const saveLocally = () => {
                if (stock < 0 || !Number.isInteger(stock)) {
                  setErrorMessage("Stock must be a whole number");
                  return false;
                }
                const queue = readStockQueue().filter((item) => item.productId !== product.id);
                writeStockQueue([...queue, {
                  id: crypto.randomUUID(),
                  productId: product.id,
                  name: String(formData.get("name") || product.name),
                  price: Number(formData.get("price") || product.price),
                  stock,
                  description: String(formData.get("description") || ""),
                }]);
                setShownStock(stock);
                onStock?.(stock);
                setNotice("Saved on this phone. It will send when the network returns.");
                setOpen(false);
                return true;
              };
              try {
                if (!navigator.onLine) {
                  saveLocally();
                  return;
                }
                const result = await updateProductAction(formData);
                if (!result.ok) {
                  if (!navigator.onLine || /failed to fetch|network/i.test(result.message)) {
                    saveLocally();
                    return;
                  }
                  setErrorMessage(result.message);
                  return;
                }
                setShownStock(stock);
                onStock?.(stock);
                setSaved(true);
                window.setTimeout(() => setSaved(false), 2000);
              } catch (error: unknown) {
                const message = actionMessage(error, "Could not update the product.");
                if (!navigator.onLine || /failed to fetch|network/i.test(message)) {
                  saveLocally();
                  return;
                }
                setErrorMessage(message);
              } finally {
                busy.current = false;
                setSaving(false);
              }
            }}
          >
            <input type="hidden" name="id" value={product.id} />
            {errorMessage ? <p className="text-xs text-red-400">{errorMessage}</p> : null}
            {notice ? <p className="text-xs text-zinc-500">{notice}</p> : null}
            <Input name="name" defaultValue={product.name} />
            <Input name="category" defaultValue={product.category || ""} placeholder="Category, optional" />
            <Input name="description" defaultValue={product.description || ""} placeholder="Description" />
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs text-zinc-400">Selling Price</Label>
                <Input name="price" type="number" min="0" step="0.01" defaultValue={product.price} />
              </div>
              {canEditCost ? (
                <div className="space-y-1">
                  <Label className="text-xs text-zinc-400">Cost Price</Label>
                  <Input name="cost_price" type="number" min="0" step="0.01" defaultValue={product.cost_price ?? ""} placeholder="Optional" />
                </div>
              ) : null}
            </div>
            <Input name="stock" type="number" min="0" step="1" defaultValue={product.stock} />
            <div className="space-y-1">
              <Label className="text-xs text-zinc-400">Warn me when stock is</Label>
              <Input name="low_stock_at" type="number" min="0" step="1" defaultValue={product.low_stock_at} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-zinc-400">Replace photo</Label>
              <Input name="image" type="file" accept="image/*" />
            </div>
            <Button type="submit" className="h-9 w-full bg-[#635BFF] text-white" disabled={saving || deleting || adding}>{saving ? "Saving product…" : saved ? "Saved" : "Save"}</Button>
          </form>
          {canEdit ? (
            <Button
              type="button"
              className="h-9 w-full bg-white text-red-600 hover:bg-zinc-200"
              disabled={saving || deleting}
              onClick={async () => {
                if (busy.current) return;
                busy.current = true;
                showPending(() => {
                  setDeleting(true);
                  setErrorMessage("");
                  setNotice("");
                });
                try {
                  const formData = new FormData();
                  formData.set("id", product.id);
                  const result = await deleteProductAction(formData);
                  if (!result.ok) {
                    setErrorMessage(result.message);
                    return;
                  }
                  setNotice("Product deleted.");
                  setOpen(false);
                  router.refresh();
                } catch (error: unknown) {
                  setErrorMessage(actionMessage(error, "Could not delete the product."));
                } finally {
                  busy.current = false;
                  setDeleting(false);
                }
              }}
            >
              {deleting ? "Deleting product…" : "Delete product"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
