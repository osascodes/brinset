import { createHmac, timingSafeEqual } from "node:crypto";

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

export function verifyClassicSignature(rawBody: string, header: string | null, secret: string) {
  if (!header || !secret) return false;
  const digest = createHmac("sha512", secret).update(rawBody).digest("hex");
  return safeEqual(digest, header.trim().toLowerCase());
}

export function verifyModernSignature(rawBody: string, header: string | null, webhookSecret: string, nowMs: number) {
  if (!header || !webhookSecret) return false;
  const parts = header.split(",").map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2);
  const signatures = parts
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3))
    .map((value) => value.includes(":") ? value.slice(value.indexOf(":") + 1) : value);
  if (!timestamp || signatures.length === 0 || !/^\d+$/.test(timestamp)) return false;
  const stamp = Number(timestamp) * 1000;
  if (Math.abs(nowMs - stamp) > 300_000) return false;
  const digest = createHmac("sha512", webhookSecret).update(`${timestamp}.${rawBody}`).digest("hex");
  return signatures.some((signature) => safeEqual(digest, signature.trim().toLowerCase()));
}

export function verifyPaystackSignature(input: {
  rawBody: string;
  classicHeader: string | null;
  modernHeader: string | null;
  secret: string;
  webhookSecret?: string | null;
  nowMs?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  if (verifyClassicSignature(input.rawBody, input.classicHeader, input.secret)) return true;
  return verifyModernSignature(input.rawBody, input.modernHeader, input.webhookSecret || "", nowMs);
}
