export const analyticsSummaryGridClass = "mt-5 grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-3";

export const analyticsChartsGridClass = "mt-5 grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(17rem,1fr)]";

export function analyticsSummaryColumns(viewport: "mobile" | "tablet" | "desktop") {
  return viewport === "desktop" ? 3 : 2;
}
