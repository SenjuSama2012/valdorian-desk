import { useState, type ReactNode } from "react";
import { Check, Copy, Pencil, Plus, RefreshCw } from "lucide-react";

export function MessageActionBar({
  role,
  content,
  canRetry,
  busy,
  onRetry,
  onEditInComposer,
  onSendToCard,
  extraActions,
}: {
  role: string;
  content: string;
  canRetry?: boolean;
  busy?: boolean;
  onRetry?: () => void;
  onEditInComposer?: () => void;
  onSendToCard?: () => void;
  extraActions?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const isUser = role === "user";

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in preview.
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      {extraActions}
      <button
        type="button"
        title={isUser ? "Copy message" : "Copy Markdown"}
        onClick={() => void handleCopy()}
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        {copied ? <Check size={10} aria-hidden="true" /> : <Copy size={10} aria-hidden="true" />}
        <span>{copied ? "Copied" : isUser ? "Copy" : "Copy MD"}</span>
      </button>

      {isUser && onEditInComposer ? (
        <button
          type="button"
          title="Load into composer to edit & re-send"
          onClick={onEditInComposer}
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Pencil size={10} aria-hidden="true" />
          <span>Edit</span>
        </button>
      ) : null}

      {!isUser && canRetry && onRetry ? (
        <button
          type="button"
          title="Retry latest response"
          disabled={busy}
          onClick={onRetry}
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
        >
          <RefreshCw size={10} aria-hidden="true" />
          <span>Retry</span>
        </button>
      ) : null}

      {!isUser && onSendToCard ? (
        <button
          type="button"
          title="Send to Board Card"
          onClick={onSendToCard}
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Plus size={10} aria-hidden="true" />
          <span>Card</span>
        </button>
      ) : null}
    </div>
  );
}
