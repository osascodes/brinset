// Next refuses a server action once the multipart body passes 1 MB and does not
// return an action payload. One account then sees "An unexpected response was
// received from the server." Another sees the redacted server error, which the
// form used to show as "Could not add the product."
export const SERVER_ACTION_BODY_LIMIT_BYTES = 1024 * 1024;
export const MAX_PRODUCT_PHOTO_BYTES = 12_000_000;
export const SAFE_PRODUCT_PHOTO_BYTES = 700_000;

const directMessages = new Set([
  "This photo is too large. Choose a smaller one and try again.",
  "Could not use that photo. Remove it, or choose a smaller JPEG.",
  "Could not upload the photo.",
  "Create your business first",
  "Only the owner can change products",
  "Your access to this business is not active",
  "Missing product",
  "Invalid product",
  "Product name is required",
  "Price cannot be negative",
  "Cost price cannot be negative",
  "Stock cannot be negative",
]);

export function productPhotoMessage(size: number) {
  if (!Number.isFinite(size) || size < 0) return "Choose a photo and try again.";
  if (size > MAX_PRODUCT_PHOTO_BYTES) return "This photo is too large. Choose a smaller one and try again.";
  return null;
}

export function productPhotoNeedsShrink(size: number) {
  return Number.isFinite(size) && size > SAFE_PRODUCT_PHOTO_BYTES;
}

export function startProductSubmit(inFlight: boolean) {
  return !inFlight;
}

function errorParts(error: unknown) {
  if (!error || typeof error !== "object") {
    return { code: "", message: error instanceof Error ? error.message.trim() : "" };
  }
  const record = error as { code?: unknown; message?: unknown };
  const code = typeof record.code === "string" ? record.code : "";
  const message = error instanceof Error
    ? error.message.trim()
    : typeof record.message === "string"
      ? record.message.trim()
      : "";
  return { code, message };
}

export function productWriteMessage(error: unknown, fallback: string) {
  const { code, message } = errorParts(error);
  if (/body exceeded \d/i.test(message)) return "This photo is too large. Choose a smaller one and try again.";
  if (/unexpected response was received from the server/i.test(message)) {
    return "The product was not saved. Try again without a photo, or use a smaller photo.";
  }
  if (code === "42501" || /permission denied|row-level security/i.test(message)) {
    return "You do not have permission to add this product.";
  }
  const plain = message.replace(/\.$/, "");
  if (directMessages.has(plain)) return plain;
  if (!message || /server components render|minified react error/i.test(message)) return fallback;
  if (/password authentication|stack trace|syntax error|relation "|pg_|duplicate key value/i.test(message)) return fallback;
  return message.length > 180 ? fallback : message;
}

export async function prepareProductPhoto(file: File): Promise<{ file: File } | { error: string }> {
  const blocked = productPhotoMessage(file.size);
  if (blocked) return { error: blocked };
  if (!productPhotoNeedsShrink(file.size)) return { file };
  if (typeof document === "undefined") {
    return { error: "This photo is too large. Choose a smaller one and try again." };
  }
  try {
    const shrunk = await shrinkProductPhoto(file);
    if (shrunk.size > SAFE_PRODUCT_PHOTO_BYTES) {
      return { error: "This photo is too large. Choose a smaller one and try again." };
    }
    return { file: shrunk };
  } catch {
    return { error: "Could not use that photo. Remove it, or choose a smaller JPEG." };
  }
}

function loadImage(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read the photo"));
    };
    image.src = url;
  });
}

async function shrinkProductPhoto(file: File) {
  const image = await loadImage(file);
  const maxEdge = 1600;
  const longest = Math.max(image.width, image.height) || 1;
  const scale = Math.min(1, maxEdge / longest);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not read the photo");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  let quality = 0.82;
  let blob: Blob | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= SAFE_PRODUCT_PHOTO_BYTES) break;
    quality = Math.max(0.45, quality - 0.12);
  }
  if (!blob) throw new Error("Could not read the photo");
  const base = file.name.replace(/\.[^.]+$/, "") || "product";
  return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
}
