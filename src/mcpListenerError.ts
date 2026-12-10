export function listenerErrorMessage(payload: unknown): string | null {
  if (typeof payload !== "string") {
    return null;
  }
  const text = payload.trim();
  if (text.length === 0) {
    return null;
  }
  return text;
}
