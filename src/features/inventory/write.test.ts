import assert from "node:assert/strict";
import test from "node:test";
import { productSchema } from "./schema.ts";
import {
  MAX_PRODUCT_PHOTO_BYTES,
  SAFE_PRODUCT_PHOTO_BYTES,
  SERVER_ACTION_BODY_LIMIT_BYTES,
  productPhotoMessage,
  productPhotoNeedsShrink,
  productWriteMessage,
  startProductSubmit,
} from "./write.ts";

test("photos larger than the server action body must be shrunk before submit", () => {
  assert.ok(SAFE_PRODUCT_PHOTO_BYTES < SERVER_ACTION_BODY_LIMIT_BYTES);
  assert.equal(productPhotoNeedsShrink(SAFE_PRODUCT_PHOTO_BYTES), false);
  assert.equal(productPhotoNeedsShrink(SERVER_ACTION_BODY_LIMIT_BYTES), true);
  assert.equal(productPhotoNeedsShrink(2_400_000), true);
  assert.equal(productPhotoMessage(2_400_000), null);
  assert.equal(productPhotoMessage(MAX_PRODUCT_PHOTO_BYTES), null);
  assert.equal(
    productPhotoMessage(MAX_PRODUCT_PHOTO_BYTES + 1),
    "This photo is too large. Choose a smaller one and try again.",
  );
  assert.equal(productPhotoMessage(-1), "Choose a photo and try again.");
});

test("the two reported product failures are the oversized action body", () => {
  const fallback = "Could not add the product.";
  assert.equal(
    productWriteMessage(new Error("An unexpected response was received from the server."), fallback),
    "The product was not saved. Try again without a photo, or use a smaller photo.",
  );
  assert.equal(
    productWriteMessage(
      new Error("An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details."),
      fallback,
    ),
    fallback,
  );
  assert.equal(
    productWriteMessage(new Error("Body exceeded 1 MB limit.\nTo configure the body size limit for Server Actions, see: https://nextjs.org/docs"), fallback),
    "This photo is too large. Choose a smaller one and try again.",
  );
});

test("database failures stay understandable and do not leak internals", () => {
  const fallback = "Could not add the product.";
  assert.equal(
    productWriteMessage({ code: "42501", message: "permission denied for table products" }, fallback),
    "You do not have permission to add this product.",
  );
  assert.equal(
    productWriteMessage({ message: 'new row violates row-level security policy for table "products"' }, fallback),
    "You do not have permission to add this product.",
  );
  assert.equal(productWriteMessage({ message: "Product name is required" }, fallback), "Product name is required");
  assert.equal(productWriteMessage({ message: "Could not upload the photo." }, fallback), "Could not upload the photo.");
  assert.equal(
    productWriteMessage({ message: "password authentication failed for user postgres" }, fallback),
    fallback,
  );
  assert.equal(productWriteMessage({ message: "" }, fallback), fallback);
});

test("a second submit while the first is in flight is ignored", () => {
  assert.equal(startProductSubmit(false), true);
  assert.equal(startProductSubmit(true), false);
});

test("a normal product still passes the existing field rules", () => {
  const parsed = productSchema.safeParse({
    name: "Ankara gown",
    price: "25000",
    cost_price: "12000",
    stock: "4",
    description: "Blue, size 12",
    category: "Dresses",
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.name, "Ankara gown");
    assert.equal(parsed.data.price, 25000);
    assert.equal(parsed.data.cost_price, 12000);
    assert.equal(parsed.data.stock, 4);
  }

  const missing = productSchema.safeParse({ name: "A", price: "10", stock: "1" });
  assert.equal(missing.success, false);
});
