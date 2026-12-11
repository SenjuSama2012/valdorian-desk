import { useState } from "react";
import { Check, Pencil, Square, X } from "lucide-react";
import type { QueuedPrompt } from "./turnRegistryReducer";

export function QueuedPromptsBar({
  prompts,
  paused,
  onUpdate,
  onRemove,
  onStopAndClearQueue,
}: {
  prompts: readonly QueuedPrompt[];
  paused: boolean;
  onUpdate: (promptId: string, content: string) => void;
  onRemove: (promptId: string) => void;
  onStopAndClearQueue?: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  if (prompts.length === 0) {
    return null;
  }

  return (
    <div
      className="mb-1.5 space-y-1 rounded-[var(--desk-radius)] border border-border/80 bg-muted/40 p-2"
      aria-label="Queued follow-up messages"
    >
      <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="truncate font-medium">
          Queued follow-ups ({prompts.length}/10)
          {paused ? " · Paused (edit or send manually)" : " · Auto-sends when turn finishes"}
        </span>
        {onStopAndClearQueue ? (
          <button
            type="button"
            onClick={onStopAndClearQueue}
            aria-label="Stop and clear queue"
            className="inline-flex shrink-0 items-center gap-1 rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive transition-colors hover:bg-destructive/20"
          >
            <Square size={9} aria-hidden="true" />
            <span>Stop &amp; Clear Queue</span>
          </button>
        ) : null}
      </div>
      <div className="flex flex-col gap-1">
        {prompts.map((item) => {
          const isEditing = editingId === item.id;
          if (isEditing) {
            return (
              <div key={item.id} className="flex items-center gap-1">
                <input
                  type="text"
                  aria-label="Edit queued follow-up message"
                  value={editingText}
                  autoFocus
                  onChange={(e) => setEditingText(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const clean = editingText.trim();
                      if (clean.length > 0) {
                        onUpdate(item.id, clean);
                      }
                      setEditingId(null);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setEditingId(null);
                    }
                  }}
                  className="min-w-0 flex-1 rounded border border-primary bg-background px-2 py-0.5 text-[11px] text-foreground outline-none"
                />
                <button
                  type="button"
                  aria-label="Save queued message"
                  onClick={() => {
                    const clean = editingText.trim();
                    if (clean.length > 0) {
                      onUpdate(item.id, clean);
                    }
                    setEditingId(null);
                  }}
                  className="rounded p-1 text-primary hover:bg-accent"
                >
                  <Check size={11} aria-hidden="true" />
                </button>
              </div>
            );
          }
          return (
            <div
              key={item.id}
              className="flex items-center justify-between gap-1.5 rounded border border-border/70 bg-background/80 px-2 py-1 text-[11px] text-foreground"
            >
              <span className="min-w-0 flex-1 truncate">{item.content}</span>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  title="Edit queued message"
                  aria-label="Edit queued message"
                  onClick={() => {
                    setEditingId(item.id);
                    setEditingText(item.content);
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Pencil size={10} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="Remove queued message"
                  aria-label="Remove queued message"
                  onClick={() => onRemove(item.id)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
