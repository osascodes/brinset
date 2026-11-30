import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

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
];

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
  const isAppRoute = appPrefixes.some((prefix) => path.startsWith(prefix));

  // Offline or Supabase unreachable should not kick out a signed-in user.
  if (!user && isAppRoute && !(authFailed && hasSession)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    return NextResponse.redirect(redirectUrl);
  }

  const passwordRoute = path.startsWith("/forgot-password") || path.startsWith("/reset-password");
  if (user && isAuthRoute && !passwordRoute) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/dashboard";
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}
