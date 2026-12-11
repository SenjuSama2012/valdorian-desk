import type { DeskClient, DeskHost } from "./desk";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";

export {
  extractLogCategories,
  filterDeskLogEntries,
  formatIssueReportMarkdown,
  formatLogsAsMarkdown,
  MAX_ISSUE_LOG_CHARS,
  MAX_ISSUE_LOG_LINES,
  parseDeskLogEntries,
  safeFence,
  sanitizeDiagnosticsText,
  type DeskLogEntry,
  type DeskLogFilterOptions,
  type IssueReportInput,
  type LogLevel,
  type LogLevelFilter,
  type SystemHealthSummary,
} from "./diagnosticsFormat";

export const DIAGNOSTICS_DEDUPE_WINDOW_MS = 5_000;
export const DIAGNOSTICS_MAX_PER_MINUTE = 20;
export const DIAGNOSTICS_RATE_WINDOW_MS = 60_000;
export const VERBOSE_TIMING_STORAGE_KEY = "valdorian.diagnostics.verboseTiming.v1";

export type ErrorBridgeGate = {
  shouldEmit(source: string, message: string, nowMs?: number): boolean;
  reset(): void;
};

/**
 * Pure sliding-window deduplication (5s per `(source, message)`) and rate cap (20/min)
 * for global frontend error capture.
 */
export function createErrorBridgeGate(options?: {
  dedupeWindowMs?: number;
  maxPerMinute?: number;
  rateWindowMs?: number;
}): ErrorBridgeGate {
  const dedupeWindowMs = options?.dedupeWindowMs ?? DIAGNOSTICS_DEDUPE_WINDOW_MS;
  const maxPerMinute = options?.maxPerMinute ?? DIAGNOSTICS_MAX_PER_MINUTE;
  const rateWindowMs = options?.rateWindowMs ?? DIAGNOSTICS_RATE_WINDOW_MS;

  const lastSeenByKey = new Map<string, number>();
  let emittedTimestamps: number[] = [];

  return {
    shouldEmit(source: string, message: string, nowMs: number = Date.now()): boolean {
      const key = `${source}\0${message}`;
      const previous = lastSeenByKey.get(key);
      if (previous !== undefined && nowMs - previous < dedupeWindowMs) {
        return false;
      }

      const windowCutoff = nowMs - rateWindowMs;
      emittedTimestamps = emittedTimestamps.filter((ts) => ts > windowCutoff);
      if (emittedTimestamps.length >= maxPerMinute) {
        return false;
      }

      // Prune stale dedupe entries periodically to keep memory bounded
      if (lastSeenByKey.size > 200) {
        const dedupeCutoff = nowMs - dedupeWindowMs;
        for (const [entryKey, ts] of lastSeenByKey.entries()) {
          if (ts <= dedupeCutoff) {
            lastSeenByKey.delete(entryKey);
          }
        }
      }

      lastSeenByKey.set(key, nowMs);
      emittedTimestamps.push(nowMs);
      return true;
    },
    reset(): void {
      lastSeenByKey.clear();
      emittedTimestamps = [];
    },
  };
}

let unreadErrorCount = 0;
const unreadListeners = new Set<(count: number) => void>();

function notifyUnreadListeners(): void {
  for (const listener of unreadListeners) {
    try {
      listener(unreadErrorCount);
    } catch {
      // Never let a subscriber failure cascade into the error bridge.
    }
  }
}

export function getUnreadErrorCount(): number {
  return unreadErrorCount;
}

export function subscribeUnreadErrors(listener: (count: number) => void): () => void {
  unreadListeners.add(listener);
  return () => {
    unreadListeners.delete(listener);
  };
}

export function clearUnreadErrors(): void {
  if (unreadErrorCount === 0) {
    return;
  }
  unreadErrorCount = 0;
  notifyUnreadListeners();
}

export function recordUnreadError(): void {
  unreadErrorCount += 1;
  notifyUnreadListeners();
}

let diagnosticsAppLocked = false;

export function setDiagnosticsAppLocked(locked: boolean): void {
  diagnosticsAppLocked = locked;
}

export function isDiagnosticsAppLocked(): boolean {
  return diagnosticsAppLocked;
}

export function readVerboseTimingEnabled(): boolean {
  if (typeof localStorage === "undefined") {
    return false;
  }
  const raw = localStorage.getItem(VERBOSE_TIMING_STORAGE_KEY);
  return raw === "true" || raw === "1" || raw === "on";
}

export function writeVerboseTimingEnabled(enabled: boolean): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  localStorage.setItem(VERBOSE_TIMING_STORAGE_KEY, enabled ? "true" : "false");
}

const defaultBridgeGate = createErrorBridgeGate();
let reportingInFlight = false;

function dispatchFrontendError(
  host: DeskClient,
  source: string,
  rawMessage: string,
  rawStack: string | null,
  gate: ErrorBridgeGate,
): void {
  if (diagnosticsAppLocked || reportingInFlight) {
    return;
  }
  const message = sanitizeDiagnosticsText(rawMessage);
  const stack = rawStack !== null ? sanitizeDiagnosticsText(rawStack) : null;
  if (!gate.shouldEmit(source, message)) {
    return;
  }

  recordUnreadError();
  reportingInFlight = true;
  try {
    void host
      .logFrontendError("ERROR", source, message, stack)
      .catch(() => {})
      .finally(() => {
        reportingInFlight = false;
      });
  } catch {
    reportingInFlight = false;
  }
}

export function reportDeskError(
  host: DeskClient,
  source: string,
  err: unknown,
  gate: ErrorBridgeGate = defaultBridgeGate,
): void {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const rawStack = err instanceof Error ? (err.stack ?? null) : null;
  dispatchFrontendError(host, source, rawMessage, rawStack, gate);
}

/** Install global window error + unhandledrejection listeners and return a cleanup function. */
export function installGlobalErrorHandlers(host: DeskClient | DeskHost): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const gate = createErrorBridgeGate();

  const syncLockState = () => {
    void host
      .authGetStatus()
      .then((status) => {
        setDiagnosticsAppLocked(status.is_locked);
      })
      .catch(() => {});
  };
  syncLockState();
  const unsubAuth =
    "subscribe" in host && typeof host.subscribe === "function"
      ? host.subscribe("auth-updated", syncLockState)
      : () => undefined;

  const onError = (event: ErrorEvent) => {
    const err = event.error;
    const rawMessage =
      err instanceof Error ? err.message : event.message || "Uncaught window error";
    const rawStack =
      err instanceof Error
        ? (err.stack ?? null)
        : `${event.filename}:${event.lineno}:${event.colno}`;
    dispatchFrontendError(host, "window", rawMessage, rawStack, gate);
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    reportDeskError(host, "promise", event.reason, gate);
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    unsubAuth();
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
