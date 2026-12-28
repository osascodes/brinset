import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { accessDestination, type AccessMembership } from "@/features/staff/status";
import { BUSINESS_COOKIE, parseBusinessId } from "@/features/business/selection";

const appPrefixes = [
  "/dashboard",
  "/onboarding",
  "/inventory",
  "/sales",
  "/customers",
  "/debts",
  "/expenses",
  "/storefront",
  "/analytics",
  "/activity",
  "/staff",
  "/notifications",
  "/settings",
  "/account",
  "/close",
  "/features",
  "/billing",
  "/businesses",
];

function mapAccess(data: unknown): AccessMembership[] {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    const status = record.status;
    const kind = record.kind;
    if (status !== "active" && status !== "paused" && status !== "revoked") return [];
    if (kind !== "owner" && kind !== "staff") return [];
    if (typeof record.business_id !== "string") return [];
    return [{
      businessId: record.business_id,
      businessName: typeof record.business_name === "string" && record.business_name ? record.business_name : "your business",
      role: typeof record.role === "string" ? record.role : kind,
      kind,
      status,
    }];
  });
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({
    request,
  });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  let user = null;
  let authFailed = false;
  try {
    const result = await supabase.auth.getUser();
    user = result.data.user;
    authFailed = Boolean(result.error);
  } catch {
    authFailed = true;
  }

  const hasSession = request.cookies.getAll().some((cookie) =>
    cookie.name.includes("auth-token") || cookie.name.startsWith("sb-")
  );
  const path = request.nextUrl.pathname;
  const isAuthRoute =
    path.startsWith("/login") ||
    path.startsWith("/register") ||
    path.startsWith("/forgot-password") ||
    path.startsWith("/reset-password");
  const isAppRoute = appPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) && !path.startsWith("/billing/callback");
  const isAccessRoute = path.startsWith("/access");

  if (!user && (isAppRoute || isAccessRoute) && !(authFailed && hasSession)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    return NextResponse.redirect(redirectUrl);
  }

  let destination: string | null = null;
  if (user && !authFailed) {
    const access = await supabase.rpc("my_access");
    const selected = parseBusinessId(request.cookies.get(BUSINESS_COOKIE)?.value);
    if (!access.error) destination = accessDestination(mapAccess(access.data), path, selected);
  }

  const redirectTo = (pathname: string) => {
    if (pathname === path) return response;
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = pathname;
    redirectUrl.search = pathname === "/dashboard" && path.startsWith("/access") ? "?restored=1" : "";
    const redirectResponse = NextResponse.redirect(redirectUrl);
    response.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    return redirectResponse;
  };

  const passwordRoute = path.startsWith("/forgot-password") || path.startsWith("/reset-password");
  if (user && isAuthRoute && !passwordRoute) {
    const next = destination === "/businesses" || destination?.startsWith("/access") ? destination : "/dashboard";
    return redirectTo(next);
  }

  if (user && destination && (isAppRoute || path.startsWith("/start") || isAccessRoute)) {
    return redirectTo(destination);
  }

  return response;
}
