export const analyticsRangeOptions = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "custom", label: "Custom date range" },
];

function formatRange(from: string, to: string) {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (from === to) return start.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
  return `${start.toLocaleDateString("en-NG", { day: "numeric", month: "short" })} – ${end.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}`;
}

export function chartRangeLabel(range: string, from: string, to: string) {
  if (range === "custom") {
    if (!from || !to) return "Custom date range";
    return formatRange(from, to);
  }
  return analyticsRangeOptions.find((option) => option.id === range)?.label || "Last 7 days";
}
