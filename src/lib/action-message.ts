import { flushSync } from "react-dom";

export function actionMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message.trim() : "";
  if (!message || /server components render|minified react error/i.test(message)) return fallback;
  return message;
}

export function isNextRedirect(error: unknown) {
  if (!error || typeof error !== "object" || !("digest" in error)) return false;
  return String(error.digest || "").startsWith("NEXT_REDIRECT");
}

// Server actions run inside startTransition, which hides setState until the
// request finishes. Commit the pending label before that transition starts.
export function showPending(apply: () => void) {
  flushSync(apply);
}
