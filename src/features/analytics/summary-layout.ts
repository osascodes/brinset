export const analyticsSummaryGridClass = "mt-5 grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-3";

export function analyticsSummaryColumns(viewport: "mobile" | "tablet" | "desktop") {
  return viewport === "desktop" ? 3 : 2;
}
