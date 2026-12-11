import { useEffect, useState } from "react";
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Wrench,
} from "lucide-react";
import type { ApprovalRequestPayload, PersistedToolCall } from "@/desk";
import { ApprovalCard } from "./ApprovalCard";
import { ChatMessageBody } from "./ChatMessageBody";
import { formatToolPreview } from "./conversationModel";

function formatElapsed(startedAt: number | null, now: number): string {
  if (startedAt === null) {
    return "0s";
  }
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (secs < 60) {
    return `${secs}s`;
  }
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function LiveToolRow({ tool }: { tool: PersistedToolCall }) {
  const [open, setOpen] = useState(false);
  const preview = formatToolPreview(tool.summary);
  const statusLabel =
    tool.status === "error" ? "error" : tool.status === "ok" ? "ok" : "running";

  return (
    <div className="rounded border border-border/60 bg-background/70">
      <button
        type="button"
        disabled={preview === null}
        aria-expanded={preview !== null ? open : undefined}
        onClick={() => preview !== null && setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-[10px] hover:bg-accent/50 disabled:cursor-default disabled:hover:bg-transparent"
      >
        <span className="flex min-w-0 items-center gap-1.5 font-mono text-foreground">
          {tool.status === "error" ? (
            <AlertCircle size={10} className="shrink-0 text-destructive" aria-hidden="true" />
          ) : tool.status === "ok" ? (
            <CheckCircle2 size={10} className="shrink-0 text-emerald-500" aria-hidden="true" />
          ) : (
            <Loader2 size={10} className="shrink-0 animate-spin text-primary" aria-hidden="true" />
          )}
          <span className="truncate">{tool.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
          <span
            className={`rounded px-1 py-0.25 font-mono text-[9px] uppercase ${
              tool.status === "error"
                ? "bg-destructive/15 text-destructive"
                : tool.status === "ok"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-primary/15 text-primary"
            }`}
          >
            {statusLabel}
          </span>
          {preview !== null ? (
            open ? (
              <ChevronDown size={10} aria-hidden="true" />
            ) : (
              <ChevronRight size={10} aria-hidden="true" />
            )
          ) : null}
        </span>
      </button>
      {open && preview !== null ? (
        <div className="border-t border-border/50 px-2 py-1 font-mono text-[10px] leading-relaxed text-muted-foreground break-words">
          {preview}
        </div>
      ) : null}
    </div>
  );
}

export function LiveTurnBubble({
  speaker,
  live,
  reasoning,
  tools,
  statusText,
  pendingApproval,
  onRespondApproval,
  startedAt,
  onPreview,
}: {
  speaker: string;
  live: string;
  reasoning: string;
  tools: readonly PersistedToolCall[];
  statusText?: string | null;
  pendingApproval?: ApprovalRequestPayload | null;
  onRespondApproval?: (decision: "once" | "deny") => Promise<void>;
  startedAt: number | null;
  onPreview?: (lang: string, content: string) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [showReasoning, setShowReasoning] = useState(false);
  const [showAllTools, setShowAllTools] = useState(false);

  useEffect(() => {
    if (startedAt === null) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const trimmedReasoning = reasoning.trim();
  const activeTool =
    [...tools].reverse().find((t) => t.status === "running") ??
    (tools.length > 0 ? tools[tools.length - 1] : null);
  const phaseLabel = pendingApproval
    ? "Waiting for approval…"
    : statusText && statusText.trim().length > 0
      ? statusText.trim()
      : live.trim().length > 0
        ? "Writing…"
        : activeTool
          ? `Running ${activeTool.name}…`
          : trimmedReasoning.length > 0
            ? "Reasoning…"
            : "Thinking…";

  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="flex w-full items-center justify-between gap-2 px-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary">
          <Loader2 size={11} className="animate-spin" aria-hidden="true" />
          <span>{speaker}</span>
          <span className="font-normal text-muted-foreground">· {phaseLabel}</span>
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {formatElapsed(startedAt, now)}
        </span>
      </div>

      {tools.length > 0 ? (
        tools.length < 2 ? (
          <div className="w-full" aria-label="Tool activity">
            {tools.map((tool) => (
              <LiveToolRow key={tool.id} tool={tool} />
            ))}
          </div>
        ) : (
          <div
            className="w-full rounded-[var(--desk-radius)] border border-border/70 bg-muted/40 text-[11px] text-muted-foreground"
            aria-label="Tool activity"
          >
            <button
              type="button"
              aria-expanded={showAllTools}
              onClick={() => setShowAllTools((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-medium hover:text-foreground"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                {showAllTools ? (
                  <ChevronDown size={11} aria-hidden="true" />
                ) : (
                  <ChevronRight size={11} aria-hidden="true" />
                )}
                <Wrench size={11} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">
                  {tools.length} tool calls
                  {activeTool ? ` · ${activeTool.name}` : ""}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[10px] opacity-75">
                {showAllTools ? "Hide" : "Expand"}
              </span>
            </button>
            {showAllTools ? (
              <div className="flex max-h-48 flex-col gap-1 overflow-y-auto border-t border-border/60 px-2 py-1.5">
                {tools.map((tool) => (
                  <LiveToolRow key={tool.id} tool={tool} />
                ))}
              </div>
            ) : null}
          </div>
        )
      ) : null}

      {trimmedReasoning.length > 0 ? (
        <div className="w-full rounded-[var(--desk-radius)] border border-border/70 bg-muted/40 text-[11px] text-muted-foreground">
          <button
            type="button"
            onClick={() => setShowReasoning((prev) => !prev)}
            className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-medium hover:text-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              {showReasoning ? (
                <ChevronDown size={11} aria-hidden="true" />
              ) : (
                <ChevronRight size={11} aria-hidden="true" />
              )}
              <Brain size={11} className="text-primary" aria-hidden="true" />
              <span>Live thinking</span>
            </span>
            <span className="font-mono text-[10px] opacity-75">
              {showReasoning ? "Hide" : "Expand"}
            </span>
          </button>
          {showReasoning ? (
            <div className="max-h-48 overflow-y-auto border-t border-border/60 px-2.5 py-2 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed">
              {trimmedReasoning}
            </div>
          ) : (
            <div className="line-clamp-2 border-t border-border/50 px-2.5 py-1.5 font-mono text-[10px] italic opacity-80">
              {trimmedReasoning.split("\n").slice(-2).join(" ")}
            </div>
          )}
        </div>
      ) : null}

      {pendingApproval && onRespondApproval ? (
        <ApprovalCard approval={pendingApproval} onRespond={onRespondApproval} />
      ) : null}

      {live.length > 0 && (tools.length > 0 || trimmedReasoning.length > 0) ? (
        <div
          role="separator"
          aria-label="Response"
          className="flex w-full items-center gap-2 pt-0.5"
        >
          <span className="flex-1 border-t border-border/60" />
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Response
          </span>
          <span className="flex-1 border-t border-border/60" />
        </div>
      ) : null}

      {live.length > 0 ? (
        <div className="w-full rounded-[var(--desk-radius)] border border-primary/40 bg-background/90 px-3 py-2 text-xs text-foreground shadow-xs">
          <ChatMessageBody content={live} onPreview={onPreview} />
        </div>
      ) : null}
    </div>
  );
}
