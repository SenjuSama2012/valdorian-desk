import { useEffect, useRef, useState } from "react";
import { ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage, type ApprovalRequestPayload } from "@/desk";

function riskBadgeClass(risk: string): string {
  const lower = risk.trim().toLowerCase();
  if (lower === "high" || lower === "critical") {
    return "border-destructive/50 bg-destructive/15 text-destructive";
  }
  if (lower === "low") {
    return "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  }
  return "border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-200";
}

export function ApprovalCard({
  approval,
  onRespond,
}: {
  approval: ApprovalRequestPayload;
  onRespond: (decision: "once" | "deny") => Promise<void>;
}) {
  const denyButtonRef = useRef<HTMLButtonElement | null>(null);
  const [submitting, setSubmitting] = useState<"once" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Safe default focus on Deny so accidental Enter/Space never approves execution.
  useEffect(() => {
    denyButtonRef.current?.focus();
  }, [approval.approval_id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const canApproveOnce = approval.choices.includes("once");
  const remainingSecs = Math.max(0, Math.ceil((approval.expires_at_ms - nowMs) / 1000));
  const commandLines = approval.command.length > 0 ? approval.command.split("\n").length : 0;
  const commandBytes = new TextEncoder().encode(approval.command).length;

  async function submit(decision: "once" | "deny") {
    if (submitting !== null) {
      return;
    }
    setError(null);
    setSubmitting(decision);
    try {
      await onRespond(decision);
    } catch (err: unknown) {
      setError(errorMessage(err));
      setSubmitting(null);
    }
  }

  return (
    <div
      role="region"
      aria-label={`Approval request from ${approval.agent_name}`}
      className="w-full rounded-[var(--desk-radius)] border-2 border-amber-500/70 bg-amber-500/10 p-3 text-xs text-foreground shadow-sm"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200">
          <ShieldAlert size={14} className="shrink-0" aria-hidden="true" />
          <span className="truncate">
            {approval.agent_name} · {approval.host_label} · {approval.tool}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${riskBadgeClass(approval.risk)}`}
          >
            {approval.risk || "medium"}
          </span>
          <span className="font-mono text-[10px] text-muted-foreground">
            {remainingSecs > 0 ? `${remainingSecs}s` : "Expiring…"}
          </span>
        </div>
      </div>

      {approval.description.trim().length > 0 ? (
        <p className="mb-2 whitespace-pre-wrap break-words text-[11px] text-foreground/90">
          {approval.description}
        </p>
      ) : null}

      {approval.command.length > 0 ? (
        <div className="mb-2.5 overflow-hidden rounded border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border bg-muted/60 px-2 py-1 font-mono text-[10px] text-muted-foreground">
            <span>Exact command</span>
            <span>
              {commandLines} {commandLines === 1 ? "line" : "lines"} · {commandBytes} bytes
            </span>
          </div>
          <pre className="max-h-64 overflow-y-auto p-2.5 whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-foreground">
            {approval.command}
          </pre>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mb-2 text-[11px] text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          ref={denyButtonRef}
          type="button"
          size="sm"
          variant="destructive"
          disabled={submitting !== null}
          onClick={() => void submit("deny")}
          className="h-7 gap-1 px-2.5 text-xs"
        >
          <ShieldOff size={12} aria-hidden="true" />
          {submitting === "deny" ? "Denying…" : "Deny"}
        </Button>
        {canApproveOnce ? (
          <Button
            type="button"
            size="sm"
            variant="default"
            disabled={submitting !== null}
            onClick={() => void submit("once")}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <ShieldCheck size={12} aria-hidden="true" />
            {submitting === "once" ? "Approving…" : "Approve Once"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
