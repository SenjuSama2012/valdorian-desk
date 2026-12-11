import { AlertTriangle, RotateCcw } from "lucide-react";
import { isHighContextUsage } from "./conversationModel";

export function SessionBadge({
  label,
  model,
  turns,
  promptTokens,
  completionTokens,
  onNewSession,
  busy = false,
}: {
  label: string;
  model: string | null;
  turns: number;
  promptTokens: number;
  completionTokens: number;
  onNewSession?: () => void;
  busy?: boolean;
}) {
  const totalTokens = promptTokens + completionTokens;
  const showTokens = promptTokens > 0 || completionTokens > 0;
  const highContext = isHighContextUsage(promptTokens, completionTokens);

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>
        {label}
        {model ? ` · ${model}` : ""}
        {` · ${turns} ${turns === 1 ? "turn" : "turns"}`}
        {showTokens ? ` · ${totalTokens.toLocaleString()} tokens` : ""}
      </span>
      {highContext ? (
        <span
          role="status"
          className="inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300"
          title="Context window usage exceeds 80,000 tokens. Consider starting a new session."
        >
          <AlertTriangle size={10} aria-hidden="true" />
          <span>High context (&gt;80k)</span>
        </span>
      ) : null}
      {highContext && onNewSession ? (
        <button
          type="button"
          disabled={busy}
          onClick={onNewSession}
          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-amber-500/50 bg-background px-2 py-0.5 text-[10px] font-medium text-amber-800 transition-colors hover:bg-amber-500/15 disabled:opacity-40 dark:text-amber-300"
        >
          <RotateCcw size={10} aria-hidden="true" />
          <span>New Session</span>
        </button>
      ) : null}
    </div>
  );
}
