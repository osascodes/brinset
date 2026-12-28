export const THEME_KEY = "brinset-theme";
export type ThemePreference = "light" | "dark" | "system";

export const APP_PREFIXES = [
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
  "/access",
  "/businesses",
];

export function isAppPath(pathname: string) {
  return APP_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean) {
  if (preference === "system") return systemDark ? "dark" : "light";
  return preference;
}

export const themeBootScript = `(function(){try{var path=location.pathname;var app=${JSON.stringify(APP_PREFIXES)}.some(function(prefix){return path===prefix||path.indexOf(prefix+"/")===0;});if(!app){document.documentElement.classList.remove("dark");return;}var pref=localStorage.getItem("${THEME_KEY}")||"light";var system=window.matchMedia("(prefers-color-scheme: dark)").matches;var dark=pref==="dark"||(pref==="system"&&system);document.documentElement.classList.toggle("dark",dark);document.documentElement.style.colorScheme=dark?"dark":"light";}catch(e){}})();`;
