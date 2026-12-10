import type { DeskClient } from "./desk";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";

export {
  filterDeskLogEntries,
  formatIssueReportMarkdown,
  formatLogsAsMarkdown,
  MAX_ISSUE_LOG_CHARS,
  MAX_ISSUE_LOG_LINES,
  parseDeskLogEntries,
  safeFence,
  sanitizeDiagnosticsText,
  type DeskLogEntry,
  type IssueReportInput,
  type LogLevel,
  type LogLevelFilter,
} from "./diagnosticsFormat";

export function reportDeskError(host: DeskClient, source: string, err: unknown): void {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const rawStack = err instanceof Error ? (err.stack ?? null) : null;
  const message = sanitizeDiagnosticsText(rawMessage);
  const stack = rawStack !== null ? sanitizeDiagnosticsText(rawStack) : null;
  void host.logFrontendError("ERROR", source, message, stack).catch(() => undefined);
}

/** Install global window error + unhandledrejection listeners and return a cleanup function. */
export function installGlobalErrorHandlers(host: DeskClient): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const onError = (event: ErrorEvent) => {
    const err = event.error;
    const rawMessage =
      err instanceof Error ? err.message : event.message || "Uncaught window error";
    const rawStack =
      err instanceof Error
        ? (err.stack ?? null)
        : `${event.filename}:${event.lineno}:${event.colno}`;
    const message = sanitizeDiagnosticsText(rawMessage);
    const stack = rawStack !== null ? sanitizeDiagnosticsText(rawStack) : null;
    void host.logFrontendError("ERROR", "window", message, stack).catch(() => undefined);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    reportDeskError(host, "promise", event.reason);
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
