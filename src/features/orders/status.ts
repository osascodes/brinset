const progressStatuses = ["pending", "packed", "out", "cancelled"] as const;

export function orderStatusUpdate(status: string): "complete" | "progress" | null {
  if (status === "done") return "complete";
  if ((progressStatuses as readonly string[]).includes(status)) return "progress";
  return null;
}
