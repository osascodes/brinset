import { planAmountKobo, type PaidPlan } from "@/features/billing/policy";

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

async function paystack(secret: string, path: string, init?: RequestInit) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const body = await response.json().catch(() => null) as PaystackBody | null;
  return { ok: response.ok && body?.status !== false, body };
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
  if (!result.ok || !charge) {
    return { ok: false as const, message: result.body?.message || "Could not verify the payment.", charge };
  }
  return { ok: true as const, charge };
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
  if (planAmountKobo(input.plan) === null) return { ok: false as const, message: "Pick a plan.", charge: null, paused: false };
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
  if (charge?.paused) {
    return { ok: false as const, message: "The bank needs the customer to confirm this payment.", charge, paused: true };
  }
  if (!result.ok || !charge) {
    return { ok: false as const, message: result.body?.message || charge?.gatewayResponse || "The charge failed.", charge, paused: false };
  }
  return { ok: true as const, charge, paused: false };
}
