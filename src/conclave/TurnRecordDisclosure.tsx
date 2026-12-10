import { useState } from "react";
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Wrench,
} from "lucide-react";
import type { PersistedToolCall } from "@/desk";

function formatDuration(ms: number | null | undefined): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
    return null;
  }
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  const secs = Math.round(ms / 1000);
  if (secs < 60) {
    return `${secs}s`;
  }
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

function ToolCallRow({ call }: { call: PersistedToolCall }) {
  const [open, setOpen] = useState(false);
  const hasSummary = Boolean(call.summary && call.summary.trim().length > 0);
  const dur = formatDuration(call.duration_ms);
  const icon =
    call.status === "error" ? (
      <AlertCircle size={11} className="shrink-0 text-destructive" aria-hidden="true" />
    ) : call.status === "running" ? (
      <Loader2 size={11} className="shrink-0 animate-spin text-primary" aria-hidden="true" />
    ) : (
      <CheckCircle2 size={11} className="shrink-0 text-emerald-500" aria-hidden="true" />
    );

  return (
    <div className="rounded border border-border/60 bg-background/60">
      <button
        type="button"
        disabled={!hasSummary}
        aria-expanded={hasSummary ? open : undefined}
        onClick={() => hasSummary && setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-[10px] hover:bg-accent/50 disabled:cursor-default disabled:hover:bg-transparent"
      >
        <span className="flex min-w-0 items-center gap-1.5 font-mono text-foreground">
          {icon}
          <Wrench size={10} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">{call.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
          {dur ? <span className="font-mono">{dur}</span> : null}
          {hasSummary ? (
            open ? (
              <ChevronDown size={10} aria-hidden="true" />
            ) : (
              <ChevronRight size={10} aria-hidden="true" />
            )
          ) : null}
        </span>
      </button>
      {open && hasSummary ? (
        <pre className="max-h-48 overflow-y-auto border-t border-border/50 px-2 py-1.5 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-muted-foreground">
          {call.summary}
        </pre>
      ) : null}
    </div>
  );
}

export function TurnRecordDisclosure({
  reasoning,
  toolCalls,
  promptTokens,
  completionTokens,
  elapsedMs,
  stopped,
}: {
  reasoning?: string | null;
  toolCalls?: readonly PersistedToolCall[];
  promptTokens?: number | null;
  completionTokens?: number | null;
  elapsedMs?: number | null;
  stopped?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const cleanReasoning = reasoning?.trim() ?? "";
  const calls = toolCalls ?? [];
  const hasReasoning = cleanReasoning.length > 0;
  const hasTools = calls.length > 0;
  const hasDetails = hasReasoning || hasTools;
  const hasTokens =
    (typeof promptTokens === "number" && promptTokens > 0) ||
    (typeof completionTokens === "number" && completionTokens > 0);

  if (!hasDetails && !stopped && !hasTokens) {
    return null;
  }

  const dur = formatDuration(elapsedMs);
  const summaryParts: string[] = [];
  if (hasReasoning || dur) {
    summaryParts.push(dur ? `Thought for ${dur}` : "Thought process");
  }
  if (hasTools) {
    summaryParts.push(`${calls.length} ${calls.length === 1 ? "tool" : "tools"}`);
  }
  if (summaryParts.length === 0) {
    summaryParts.push("Turn details");
  }

  return (
    <div className="mb-2 rounded-[var(--desk-radius)] border border-border/70 bg-muted/35 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-left font-medium hover:text-foreground"
          >
            {expanded ? (
              <ChevronDown size={11} aria-hidden="true" />
            ) : (
              <ChevronRight size={11} aria-hidden="true" />
            )}
            <Brain size={11} className="text-primary" aria-hidden="true" />
            <span>{summaryParts.join(" · ")}</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Brain size={11} className="text-muted-foreground" aria-hidden="true" />
            <span>{summaryParts.join(" · ")}</span>
          </span>
        )}
        <div className="flex items-center gap-1.5">
          {stopped ? (
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
              Interrupted
            </span>
          ) : null}
          {hasTokens ? (
            <span className="font-mono text-[10px] opacity-80">
              {promptTokens ?? 0} in · {completionTokens ?? 0} out
            </span>
          ) : null}
        </div>
      </div>

      {expanded && hasDetails ? (
        <div className="space-y-2 border-t border-border/60 px-2.5 py-2">
          {hasReasoning ? (
            <div className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-muted-foreground">
              {cleanReasoning}
            </div>
          ) : null}
          {hasTools ? (
            <div className="space-y-1">
              {calls.map((call) => (
                <ToolCallRow key={call.id} call={call} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
