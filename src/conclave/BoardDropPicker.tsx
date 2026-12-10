import { useCallback, useId, useState } from "react";
import { X } from "lucide-react";
import {
  BoardTargetPicker,
  createBoardCardWithDescription,
} from "@/boards/BoardTargetPicker";
import { Button } from "@/components/ui/button";
import { errorMessage, useDesk } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { defaultCardTitleFromReply } from "./homelabModel";

export type BoardDropPickerProps = {
  content: string;
  variant: "popover" | "inline";
  onCancel: () => void;
  onSaved: (boardId: number, cardId: number | null, boardName: string) => void;
  onError?: (message: string) => void;
};

/** Shared "Send to Board Card" picker used by ChatRoom (popover) and AgentDrawer (inline). */
export function BoardDropPicker({
  content,
  variant,
  onCancel,
  onSaved,
  onError,
}: BoardDropPickerProps) {
  const desk = useDesk();
  const pickerId = useId();
  const [title, setTitle] = useState(() => defaultCardTitleFromReply(content));
  const [boardId, setBoardId] = useState<number | null>(null);
  const [columnId, setColumnId] = useState<number | null>(null);
  const [boardName, setBoardName] = useState<string>("Board");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useDismissLayer(
    `conclave-board-drop-picker-${pickerId}`,
    DISMISS_PRIORITY.boardOverlay,
    variant === "popover",
    onCancel,
  );

  const handleSelectionChange = useCallback(
    (
      nextBoardId: number | null,
      nextColumnId: number | null,
      nextBoardName: string | null,
      isLoading: boolean,
    ) => {
      setBoardId(nextBoardId);
      setColumnId(nextColumnId);
      setBoardName(nextBoardName ?? "Board");
      setLoading(isLoading);
    },
    [],
  );

  async function submit() {
    if (boardId === null || columnId === null) {
      return;
    }
    const cleanTitle = title.trim();
    if (cleanTitle.length === 0) {
      return;
    }
    setSaving(true);
    try {
      const created = await createBoardCardWithDescription(
        desk,
        boardId,
        columnId,
        cleanTitle,
        content,
      );
      onSaved(boardId, created?.id ?? null, boardName);
    } catch (err: unknown) {
      onError?.(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setSaving(false);
    }
  }

  const containerClass =
    variant === "popover"
      ? "absolute right-0 top-full z-30 mt-1 w-72 space-y-2 rounded-[var(--desk-radius)] border border-border bg-card p-3 text-xs shadow-lg"
      : "w-full space-y-2 rounded-[var(--desk-radius)] border border-border bg-card p-2.5 text-[11px] shadow-sm";

  return (
    <div
      role={variant === "popover" ? "dialog" : undefined}
      aria-label={variant === "popover" ? "Send reply to board" : undefined}
      className={containerClass}
    >
      {variant === "popover" ? (
        <div className="flex items-center justify-between">
          <span className="font-semibold text-foreground">Send to Board</span>
          <button
            type="button"
            aria-label="Close board picker"
            className="rounded p-0.5 text-muted-foreground hover:bg-accent"
            onClick={onCancel}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <input
        type="text"
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        placeholder="Card title…"
        aria-label="Card title"
        className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
      />

      <BoardTargetPicker
        layout="stacked"
        disabled={saving}
        onSelectionChange={handleSelectionChange}
        onError={onError}
      />

      <div className="flex items-center justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-6 px-2.5 text-[11px]"
          disabled={loading || saving || boardId === null || columnId === null || title.trim().length === 0}
          onClick={() => void submit()}
        >
          {saving ? "Adding…" : "Add card"}
        </Button>
      </div>
    </div>
  );
}
