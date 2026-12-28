import { NextResponse } from "next/server";
import { applyReference, rememberWebhook, webhookAlreadyHandled } from "@/features/billing/engine";
import { verifyPaystackSignature } from "@/features/billing/signature";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  const raw = await request.text();
  const valid = verifyPaystackSignature({
    rawBody: raw,
    classicHeader: request.headers.get("x-paystack-signature"),
    modernHeader: request.headers.get("paystack-signature"),
    secret,
    webhookSecret: process.env.PAYSTACK_WEBHOOK_SECRET,
  });
  if (!valid) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  let payload: { event?: string; data?: { id?: number | string; reference?: string } };
  try {
    payload = JSON.parse(raw) as { event?: string; data?: { id?: number | string; reference?: string } };
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const event = payload.event || "";
  const reference = payload.data?.reference || "";
  if ((event !== "charge.success" && event !== "charge.failed") || !reference) {
    return NextResponse.json({ received: true, ignored: true });
  }
  if (await webhookAlreadyHandled(event, reference, payload.data?.id)) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const result = await applyReference(reference);
  if (!result.ok && result.retryable) return NextResponse.json({ error: result.message }, { status: 500 });
  const remembered = await rememberWebhook(event, reference, payload.data?.id);
  if (remembered.missing) return NextResponse.json({ error: "Could not record the event." }, { status: 500 });
  return NextResponse.json({ received: true, duplicate: remembered.duplicate, ok: result.ok });
}
