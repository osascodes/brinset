import { classifyPaystackResponse, planAmountKobo, type PaidPlan } from "@/features/billing/policy";

export type PaystackAuthorization = {
  authorizationCode: string;
  reusable: boolean;
  brand: string | null;
  last4: string | null;
  expMonth: string | null;
  expYear: string | null;
  bank: string | null;
  channel: string | null;
  signature: string | null;
  customerCode: string | null;
  email: string;
};

export type VerifiedCharge = {
  status: string;
  amount: number;
  currency: string;
  reference: string;
  transactionId: string | null;
  paidAt: string | null;
  gatewayResponse: string;
  businessId: string | null;
  plan: string | null;
  purpose: string | null;
  invoiceId: string | null;
  authorization: PaystackAuthorization | null;
  paused: boolean;
  authorizationUrl: string | null;
};

type PaystackBody = {
  status?: boolean;
  message?: string;
  data?: Record<string, unknown>;
};

type PaystackCall = {
  ok: boolean;
  body: PaystackBody | null;
  uncertain: boolean;
  notFound: boolean;
};

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function metadataOf(data: Record<string, unknown> | undefined) {
  const metadata = data?.metadata;
  if (!metadata || typeof metadata !== "object") return {};
  return metadata as Record<string, unknown>;
}

function readAuthorization(data: Record<string, unknown> | undefined, fallbackEmail: string | null): PaystackAuthorization | null {
  const authorization = data?.authorization;
  if (!authorization || typeof authorization !== "object") return null;
  const row = authorization as Record<string, unknown>;
  const code = text(row.authorization_code);
  if (!code) return null;
  const customer = data?.customer && typeof data.customer === "object" ? data.customer as Record<string, unknown> : {};
  return {
    authorizationCode: code,
    reusable: row.reusable === true,
    brand: text(row.brand) || text(row.card_type),
    last4: text(row.last4),
    expMonth: text(row.exp_month),
    expYear: text(row.exp_year),
    bank: text(row.bank),
    channel: text(row.channel),
    signature: text(row.signature),
    customerCode: text(customer.customer_code),
    email: text(customer.email) || fallbackEmail || "",
  };
}

export function readCharge(body: PaystackBody | null, fallbackEmail: string | null): VerifiedCharge | null {
  const data = body?.data;
  if (!data) return null;
  const metadata = metadataOf(data);
  const reference = text(data.reference);
  if (!reference) return null;
  return {
    status: text(data.status) || (body?.status === false ? "failed" : ""),
    amount: Number(data.amount || 0),
    currency: text(data.currency) || "",
    reference,
    transactionId: data.id === undefined || data.id === null ? null : String(data.id),
    paidAt: text(data.paid_at) || text(data.paidAt),
    gatewayResponse: text(data.gateway_response) || text(body?.message) || "",
    businessId: text(metadata.business_id),
    plan: text(metadata.plan),
    purpose: text(metadata.purpose),
    invoiceId: text(metadata.invoice_id),
    authorization: readAuthorization(data, fallbackEmail),
    paused: data.paused === true,
    authorizationUrl: text(data.authorization_url),
  };
}

async function paystack(secret: string, path: string, init?: RequestInit): Promise<PaystackCall> {
  let response: Response;
  try {
    response = await fetch(`https://api.paystack.co${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
    });
  } catch {
    return { ok: false, body: null, uncertain: true, notFound: false };
  }
  const body = await response.json().catch(() => null) as PaystackBody | null;
  const message = body?.message || "";
  const kind = classifyPaystackResponse({
    threw: false,
    httpStatus: response.status,
    parsed: body !== null,
    message,
  });
  if (kind === "uncertain") return { ok: false, body, uncertain: true, notFound: false };
  if (kind === "not_found") return { ok: false, body, uncertain: false, notFound: true };
  return { ok: response.ok && body?.status !== false, body, uncertain: false, notFound: false };
}

export async function initializeCheckout(input: {
  secret: string;
  email: string;
  amountKobo: number;
  callbackUrl: string;
  plan: PaidPlan | null;
  businessId: string;
  invoiceId: string;
  purpose: string;
}) {
  const result = await paystack(input.secret, "/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: input.email,
      amount: input.amountKobo,
      currency: "NGN",
      callback_url: input.callbackUrl,
      channels: ["card"],
      metadata: {
        business_id: input.businessId,
        plan: input.plan,
        invoice_id: input.invoiceId,
        purpose: input.purpose,
      },
    }),
  });
  const data = result.body?.data;
  const url = text(data?.authorization_url);
  const reference = text(data?.reference);
  if (!result.ok || !url || !reference) {
    return { ok: false as const, message: result.body?.message || "Could not start payment." };
  }
  return { ok: true as const, url, reference };
}

export async function verifyTransaction(secret: string, reference: string, fallbackEmail: string | null) {
  const safe = encodeURIComponent(reference);
  const result = await paystack(secret, `/transaction/verify/${safe}`);
  const charge = readCharge(result.body, fallbackEmail);
  if (result.uncertain) return { ok: false as const, uncertain: true, notFound: false, message: "Could not verify the payment.", charge: null };
  if (result.notFound) return { ok: false as const, uncertain: false, notFound: true, message: result.body?.message || "Transaction reference not found.", charge: null };
  if (!result.ok || !charge) {
    return { ok: false as const, uncertain: false, notFound: false, message: result.body?.message || "Could not verify the payment.", charge };
  }
  return { ok: true as const, uncertain: false, notFound: false, charge };
}

export async function chargeAuthorization(input: {
  secret: string;
  authorizationCode: string;
  email: string;
  amountKobo: number;
  reference: string;
  plan: PaidPlan;
  businessId: string;
  invoiceId: string;
  purpose: string;
}) {
  if (planAmountKobo(input.plan) === null) return { ok: false as const, message: "Pick a plan.", charge: null, paused: false, uncertain: false };
  const result = await paystack(input.secret, "/transaction/charge_authorization", {
    method: "POST",
    body: JSON.stringify({
      authorization_code: input.authorizationCode,
      email: input.email,
      amount: input.amountKobo,
      currency: "NGN",
      reference: input.reference,
      metadata: {
        business_id: input.businessId,
        plan: input.plan,
        invoice_id: input.invoiceId,
        purpose: input.purpose,
      },
    }),
  });
  const charge = readCharge(result.body, input.email);
  if (result.uncertain) {
    return { ok: false as const, message: "The payment result is not confirmed yet.", charge, paused: false, uncertain: true };
  }
  if (charge?.paused) {
    return { ok: false as const, message: "The bank needs the customer to confirm this payment.", charge, paused: true, uncertain: false };
  }
  if (!result.ok || !charge) {
    return { ok: false as const, message: result.body?.message || charge?.gatewayResponse || "The charge failed.", charge, paused: false, uncertain: false };
  }
  return { ok: true as const, charge, paused: false, uncertain: false };
}

export async function refundCharge(secret: string, reference: string) {
  const result = await paystack(secret, "/refund", {
    method: "POST",
    body: JSON.stringify({ transaction: reference }),
  });
  if (result.uncertain) return { ok: false as const, uncertain: true, message: "The refund result is not confirmed yet." };
  if (!result.ok) return { ok: false as const, uncertain: false, message: result.body?.message || "Paystack did not refund the payment." };
  return { ok: true as const, uncertain: false, message: "Refund requested." };
}
