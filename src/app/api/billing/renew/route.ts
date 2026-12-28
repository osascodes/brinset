import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runBillingCycle } from "@/features/billing/engine";

export const runtime = "nodejs";

function authorized(request: Request) {
  const expected = process.env.CRON_SECRET || process.env.BILLING_CRON_SECRET || "";
  if (!expected) return false;
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : (request.headers.get("x-billing-cron-secret") || "").trim();
  const left = Buffer.from(token);
  const right = Buffer.from(expected);
  if (left.length === 0 || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function run(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await runBillingCycle();
  return NextResponse.json(result, { status: result.ok ? 200 : 503 });
}

export function GET(request: Request) {
  return run(request);
}

export function POST(request: Request) {
  return run(request);
}
