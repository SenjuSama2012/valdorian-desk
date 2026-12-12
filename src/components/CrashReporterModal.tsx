import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, Copy, ExternalLink, ShieldAlert, X } from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { useDeskToast } from "@/components/ui/toast";
import { useDesk, type CrashReportDto } from "@/desk";
import { formatIssueReportMarkdown, sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { FactionCorners, hasFactionSkin } from "@/faction/FactionSeam";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useLook } from "@/look";

type CrashReporterModalProps = {
  report: CrashReportDto | null;
  onDismiss: () => void;
};

function crashHeadline(report: CrashReportDto): string {
  switch (report.kind) {
    case "rust_panic":
      return "Valdorian Desk recovered from an unexpected crash";
    case "webkit_crash_loop":
      return "Embedded browser restarted repeatedly";
    case "webkit_process_terminated":
      return "Desktop view recovered from a crash";
  }
}

function crashExplanation(report: CrashReportDto): string {
  switch (report.kind) {
    case "rust_panic":
      return "Your workspace data is safe. A redacted crash summary was saved locally so you can inspect diagnostics or share a clean issue report.";
    case "webkit_crash_loop":
      return "A WebKitGTK rendering process restarted multiple times in a short window. On Linux with Wayland/NVIDIA, enabling Linux Compatibility Mode can stabilize rendering.";
    case "webkit_process_terminated":
      return "The desktop rendering engine stopped unexpectedly and recovered. You can copy a redacted report or review Diagnostics for details.";
  }
}

export function CrashReporterModal({ report, onDismiss }: CrashReporterModalProps) {
  const desk = useDesk();
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();
  const { paint } = useLook();

  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const [enablingCompat, setEnablingCompat] = useState(false);
  const [compatEnabledNotice, setCompatEnabledNotice] = useState(false);
  const [compatError, setCompatError] = useState<string | null>(null);

  const open = report !== null;

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const handleDismiss = useCallback(() => {
    const id = report?.id;
    onDismiss();
    if (id) {
      void desk.dismissCrashReport(id).catch(() => undefined);
    }
  }, [desk, onDismiss, report?.id]);

  useDismissLayer(
    "crash-reporter-modal",
    DISMISS_PRIORITY.blockingModal,
    open,
    handleDismiss,
    { occludesWebview: true },
  );

  if (!report || typeof document === "undefined") {
    return null;
  }

  const showLinuxCompat = report.isWebkitCrash && report.os === "linux";
  const safeDetail = sanitizeDiagnosticsText(report.detail).trim();
  const safeReason = report.reason ? sanitizeDiagnosticsText(report.reason).trim() : null;
  const framed = hasFactionSkin(paint);

  async function handleCopyReport() {
    if (!report) {
      return;
    }
    setCopying(true);
    try {
      const [lines, logPath] = await Promise.all([
        desk.readDeskLogs(80).catch((): string[] => []),
        desk.deskLogPath().catch(() => "(unavailable)"),
      ]);
      const markdown = formatIssueReportMarkdown({
        title: `Crash Report: ${report.kind} (v${report.appVersion})`,
        summary: [
          crashHeadline(report),
          `Kind: ${report.kind}`,
          `OS: ${report.os}`,
          `Occurred: ${report.occurredAt}`,
          report.slot ? `Slot: ${report.slot}` : null,
          safeReason ? `Reason: ${safeReason}` : null,
        ]
          .filter((item): item is string => item !== null)
          .join("\n"),
        steps: "Occurred during normal desktop usage (see redacted crash detail and recent logs below).",
        expected: "Valdorian Desk continues running without crashing.",
        actual: safeDetail || crashHeadline(report),
        appVersion: report.appVersion,
        logPath,
        lines,
      });
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      pushToast("Redacted issue report copied to clipboard.", "success");
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopied(false);
      }, 2500);
    } catch {
      pushToast("Could not copy redacted issue report to clipboard.", "error");
    } finally {
      setCopying(false);
    }
  }

  function handleOpenDiagnostics() {
    if (!report) {
      return;
    }
    const id = report.id;
    onDismiss();
    void desk.dismissCrashReport(id).catch(() => undefined);
    void navigate("/settings?section=diagnostics&severity=ERROR");
  }

  async function handleEnableLinuxCompat() {
    setEnablingCompat(true);
    setCompatError(null);
    try {
      await desk.setLinuxCompatMode(true);
      setCompatEnabledNotice(true);
      pushToast(
        "Linux Compatibility Mode enabled. Restart Valdorian Desk to apply.",
        "success",
      );
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err));
      setCompatError(msg || "Could not enable Linux Compatibility Mode.");
    } finally {
      setEnablingCompat(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={handleDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="crash-reporter-title"
        onClick={(event) => event.stopPropagation()}
        className={`relative flex max-h-[85vh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-card p-5 text-foreground shadow-2xl ${
          framed ? "faction-framed" : ""
        }`}
      >
        {framed ? <FactionCorners paint={paint} /> : null}

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300">
              <AlertTriangle size={18} aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                  Crash Recovery
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  v{report.appVersion} · {report.os}
                </span>
              </div>
              <h2 id="crash-reporter-title" className="text-base font-semibold tracking-tight">
                {crashHeadline(report)}
              </h2>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={handleDismiss}
            aria-label="Dismiss crash report"
          >
            <X size={14} aria-hidden="true" />
          </Button>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {crashExplanation(report)}
        </p>

        <div className="space-y-2 rounded-[var(--desk-radius)] border border-border/80 bg-background/70 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span>
              <strong className="text-foreground">Captured:</strong>{" "}
              <span className="font-mono">{report.occurredAt}</span>
            </span>
            {report.slot ? (
              <span>
                <strong className="text-foreground">Surface:</strong>{" "}
                <span className="font-mono">{report.slot}</span>
              </span>
            ) : null}
            {safeReason ? (
              <span>
                <strong className="text-foreground">Reason:</strong>{" "}
                <span className="font-mono">{safeReason}</span>
              </span>
            ) : null}
          </div>
          {safeDetail ? (
            <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded border border-border/60 bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
              {safeDetail}
            </pre>
          ) : null}
        </div>

        {compatEnabledNotice ? (
          <div
            role="status"
            className="rounded-[var(--desk-radius)] border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300"
          >
            Linux Compatibility Mode enabled. Restart Valdorian Desk for the change to take effect.
          </div>
        ) : null}

        {compatError ? (
          <div
            role="alert"
            className="rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {compatError}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleCopyReport()}
              disabled={copying}
            >
              {copied ? (
                <>
                  <Check size={13} className="mr-1.5 text-emerald-500" aria-hidden="true" />
                  Copied Report
                </>
              ) : (
                <>
                  <Copy size={13} className="mr-1.5" aria-hidden="true" />
                  {copying ? "Copying…" : "Copy Redacted Issue Report"}
                </>
              )}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleOpenDiagnostics}>
              <ExternalLink size={13} className="mr-1.5" aria-hidden="true" />
              Open Diagnostics
            </Button>
            {showLinuxCompat ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void handleEnableLinuxCompat()}
                disabled={enablingCompat || compatEnabledNotice}
              >
                <ShieldAlert size={13} className="mr-1.5" aria-hidden="true" />
                {enablingCompat
                  ? "Enabling…"
                  : compatEnabledNotice
                    ? "Compatibility Mode On"
                    : "Enable Linux Compatibility Mode"}
              </Button>
            ) : null}
          </div>
          <Button type="button" size="sm" onClick={handleDismiss}>
            Dismiss
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
