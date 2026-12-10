import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";

type ClipboardWriter = {
  writeText: (text: string) => Promise<void>;
};

let clearTimer: ReturnType<typeof setTimeout> | null = null;
let pendingClear = false;
let retryListenersInstalled = false;
let activeWriter: ClipboardWriter | null = null;

function resolveClipboardWriter(override?: ClipboardWriter): ClipboardWriter | null {
  if (override) {
    return override;
  }
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    return navigator.clipboard;
  }
  return null;
}

function uninstallRetryListeners(): void {
  if (!retryListenersInstalled || typeof window === "undefined") {
    return;
  }
  window.removeEventListener("focus", handleWindowRetry);
  if (typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityRetry);
  }
  retryListenersInstalled = false;
}

async function attemptClearNow(): Promise<void> {
  const writer = resolveClipboardWriter(activeWriter ?? undefined);
  if (!writer) {
    pendingClear = false;
    uninstallRetryListeners();
    return;
  }
  try {
    await writer.writeText("");
    pendingClear = false;
    uninstallRetryListeners();
  } catch {
    // Window is likely unfocused (NotAllowedError); retry automatically on focus/visibility.
    pendingClear = true;
    installRetryListeners();
  }
}

function handleWindowRetry(): void {
  if (pendingClear) {
    void attemptClearNow();
  }
}

function handleVisibilityRetry(): void {
  if (pendingClear && typeof document !== "undefined" && !document.hidden) {
    void attemptClearNow();
  }
}

function installRetryListeners(): void {
  if (retryListenersInstalled || typeof window === "undefined") {
    return;
  }
  retryListenersInstalled = true;
  window.addEventListener("focus", handleWindowRetry);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityRetry);
  }
}

export type CopySecretResult = {
  ok: boolean;
  expiresAtMs: number;
  error?: string;
};

/**
 * Copies a secret string to the clipboard and schedules a module-scoped 60s auto-clear
 * that survives component unmounts and retries on focus/visibility if initially blocked.
 */
export async function copySecretWithAutoClear(
  secret: string,
  ttlMs = 60_000,
  options?: { writer?: ClipboardWriter; now?: () => number },
): Promise<CopySecretResult> {
  const nowFn = options?.now ?? Date.now;
  const writer = resolveClipboardWriter(options?.writer);
  if (!writer) {
    return {
      ok: false,
      expiresAtMs: 0,
      error: "Clipboard access is unavailable in this environment.",
    };
  }
  try {
    await writer.writeText(secret);
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      expiresAtMs: 0,
      error: sanitizeDiagnosticsText(raw) || "Could not write to clipboard.",
    };
  }

  activeWriter = writer;
  pendingClear = false;
  uninstallRetryListeners();
  if (clearTimer !== null) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }

  const safeTtl = Math.max(1, Math.floor(ttlMs));
  const expiresAtMs = nowFn() + safeTtl;
  clearTimer = setTimeout(() => {
    clearTimer = null;
    void attemptClearNow();
  }, safeTtl);

  return { ok: true, expiresAtMs };
}

/** Immediately clears any pending secret from the clipboard (e.g. when Local App Lock engages). */
export async function clearSecretClipboardNow(writerOverride?: ClipboardWriter): Promise<void> {
  if (clearTimer !== null) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  if (writerOverride) {
    activeWriter = writerOverride;
  }
  await attemptClearNow();
}

/** Test-only helper to inspect pending retry state and reset module timers cleanly. */
export function _resetClipboardGuardForTests(): void {
  if (clearTimer !== null) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  pendingClear = false;
  activeWriter = null;
  uninstallRetryListeners();
}

export function _isClipboardClearPendingForTests(): boolean {
  return pendingClear;
}
