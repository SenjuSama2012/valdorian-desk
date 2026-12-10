import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "../components/ui/button";
import {
  useDesk,
  errorMessage,
  type BoardColumn,
  type BoardRecord,
} from "../desk";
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
  const [title, setTitle] = useState(() => defaultCardTitleFromReply(content));
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [columns, setColumns] = useState<BoardColumn[]>([]);
  const [boardId, setBoardId] = useState<number | null>(null);
  const [columnId, setColumnId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useDismissLayer(
    "conclave-board-drop-picker",
    DISMISS_PRIORITY.boardOverlay,
    variant === "popover",
    onCancel,
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    desk
      .listBoards()
      .then(async (loaded) => {
        if (cancelled) {
          return;
        }
        setBoards(loaded);
        const first = loaded[0] ?? null;
        setBoardId(first?.id ?? null);
        if (first) {
          const cols = await desk.listColumns(first.id);
          if (!cancelled) {
            setColumns(cols);
            setColumnId(cols[0]?.id ?? null);
          }
        } else {
          setColumns([]);
          setColumnId(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          onError?.(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onError]);

  async function selectBoard(nextBoardId: number) {
    setBoardId(nextBoardId);
    try {
      const cols = await desk.listColumns(nextBoardId);
      setColumns(cols);
      setColumnId(cols[0]?.id ?? null);
    } catch (err: unknown) {
      onError?.(errorMessage(err));
    }
  }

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
      const before = await desk.listBoardCards(boardId);
      const beforeIds = new Set(before.map((card) => card.id));
      const after = await desk.addBoardCard(boardId, columnId, cleanTitle);
      const created =
        after.find((card) => !beforeIds.has(card.id)) ??
        [...after].sort((a, b) => b.id - a.id)[0] ??
        null;
      const body = content.trim();
      if (created && body.length > 0) {
        await desk.setBoardCardDescription(created.id, body);
      }
      const boardName = boards.find((item) => item.id === boardId)?.name ?? "Board";
      onSaved(boardId, created?.id ?? null, boardName);
    } catch (err: unknown) {
      onError?.(errorMessage(err));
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

      {loading ? (
        <p className="text-[11px] text-muted-foreground">Loading boards…</p>
      ) : boards.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">No boards exist yet.</p>
      ) : (
        <>
          <input
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
            placeholder="Card title…"
            aria-label="New card title"
            className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label="Target board"
              value={boardId ?? ""}
              onChange={(event) => void selectBoard(Number(event.currentTarget.value))}
              className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
            >
              {boards.map((board) => (
                <option key={board.id} value={board.id}>
                  {board.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Target column"
              value={columnId ?? ""}
              onChange={(event) => setColumnId(Number(event.currentTarget.value))}
              className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
            >
              {columns.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[11px]"
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || title.trim().length === 0 || columnId === null}
              className="h-6 px-2.5 text-[11px]"
              onClick={() => void submit()}
            >
              {saving ? "Adding…" : variant === "popover" ? "Create Card" : "Add Card"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
