export function actionMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message.trim() : "";
  if (!message || /server components render|minified react error/i.test(message)) return fallback;
  return message;
}

export function isNextRedirect(error: unknown) {
  if (!error || typeof error !== "object" || !("digest" in error)) return false;
  return String(error.digest || "").startsWith("NEXT_REDIRECT");
}
