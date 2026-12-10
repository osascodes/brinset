export const BUSINESS_COOKIE = "brinset-business";

const businessIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseBusinessId(value: string | null | undefined) {
  const id = String(value || "").trim();
  return businessIdPattern.test(id) ? id : null;
}

export function businessCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 400,
  };
}
