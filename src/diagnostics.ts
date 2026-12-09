import { desk } from "./desk";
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

let installed = false;

export function reportDeskError(source: string, err: unknown): void {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const rawStack = err instanceof Error ? (err.stack ?? null) : null;
  const message = sanitizeDiagnosticsText(rawMessage);
  const stack = rawStack !== null ? sanitizeDiagnosticsText(rawStack) : null;
  void desk.logFrontendError("ERROR", source, message, stack).catch(() => undefined);
}

/** Install global window error + unhandledrejection listeners once. */
export function installGlobalErrorHandlers(): void {
  if (installed || typeof window === "undefined") {
    return;
  }
  installed = true;
  window.addEventListener("error", (event) => {
    const err = event.error;
    const rawMessage =
      err instanceof Error ? err.message : event.message || "Uncaught window error";
    const rawStack =
      err instanceof Error
        ? (err.stack ?? null)
        : `${event.filename}:${event.lineno}:${event.colno}`;
    const message = sanitizeDiagnosticsText(rawMessage);
    const stack = rawStack !== null ? sanitizeDiagnosticsText(rawStack) : null;
    void desk.logFrontendError("ERROR", "window", message, stack).catch(() => undefined);
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportDeskError("promise", event.reason);
  });
}
