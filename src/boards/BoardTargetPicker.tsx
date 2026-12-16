import { useEffect, useMemo, useRef, useState } from "react";
import {
  errorMessage,
  useDesk,
  type BoardCard,
  type BoardColumn,
  type BoardGroup,
  type BoardRecord,
  type DeskHost,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";

/**
 * Adds a board card and optionally writes its description, identifying the newly created card
 * deterministically via the highest `card.id` matching `column_id === columnId`.
 */
export async function createBoardCardWithDescription(
  host: DeskHost,
  boardId: number,
  columnId: number,
  title: string,
  description?: string,
): Promise<BoardCard | null> {
  const cleanTitle = title.trim();
  if (cleanTitle.length === 0) {
    return null;
  }
  const after = await host.addBoardCard(boardId, columnId, cleanTitle);
  const inColumn = after.filter((card) => card.column_id === columnId);
  let created: BoardCard | null = null;
  for (const card of inColumn) {
    if (created === null || card.id > created.id) {
      created = card;
    }
  }
  const cleanDesc = description?.trim() ?? "";
  if (created && cleanDesc.length > 0) {
    await host.setBoardCardDescription(created.id, cleanDesc);
  }
  return created;
}

export type BoardTargetPickerProps = {
  /** Optional pre-loaded boards list; if omitted, loads via `useDesk().listBoards()`. */
  boards?: readonly BoardRecord[];
  /** Optional pre-loaded board groups; if omitted, loads via `useDesk().listBoardGroups()`. */
  groups?: readonly BoardGroup[];
  initialBoardId?: number | null;
  initialColumnId?: number | null;
  refreshTick?: number;
  layout?: "inline" | "stacked";
  disabled?: boolean;
  submitLabel?: string;
  submitting?: boolean;
  boardAriaLabel?: string;
  columnAriaLabel?: string;
  onSelectionChange?: (
    boardId: number | null,
    columnId: number | null,
    boardName: string | null,
    loading: boolean,
  ) => void;
  onSubmit?: (boardId: number, columnId: number, boardName: string) => void | Promise<void>;
  onError?: (message: string) => void;
};

/**
 * Reusable cascading Board + Column selector with a monotonic `listColumns` sequence guard.
 * Intentionally renders NO `<form>` tag so it nests safely inside parent forms (e.g. `Home.tsx`).
 */
export function BoardTargetPicker({
  boards: externalBoards,
  groups: externalGroups,
  initialBoardId = null,
  initialColumnId = null,
  refreshTick = 0,
  layout = "stacked",
  disabled = false,
  submitLabel,
  submitting = false,
  boardAriaLabel = "Target board",
  columnAriaLabel = "Target column",
  onSelectionChange,
  onSubmit,
  onError,
}: BoardTargetPickerProps) {
  const desk = useDesk();
  const [loadedBoards, setLoadedBoards] = useState<BoardRecord[]>([]);
  const [loadedGroups, setLoadedGroups] = useState<BoardGroup[]>([]);
  const [boardsLoading, setBoardsLoading] = useState(externalBoards === undefined);
  const [columns, setColumns] = useState<BoardColumn[]>([]);
  const [columnsLoading, setColumnsLoading] = useState(false);
  const [boardId, setBoardId] = useState<number | null>(initialBoardId);
  const [columnId, setColumnId] = useState<number | null>(initialColumnId);
  const [localError, setLocalError] = useState<string | null>(null);

  const boards = externalBoards ?? loadedBoards;
  const groups = externalGroups ?? loadedGroups;
  const columnSeqRef = useRef(0);
  const initialColRef = useRef<number | null>(initialColumnId);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // Load boards when not externally supplied
  useEffect(() => {
    if (externalBoards !== undefined) {
      setBoardsLoading(false);
      return;
    }
    let cancelled = false;
    setBoardsLoading(true);
    desk
      .listBoards()
      .then((rows) => {
        if (cancelled) {
          return;
        }
        setLoadedBoards(rows);
        setLocalError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        const msg = sanitizeDiagnosticsText(errorMessage(err));
        setLocalError(msg);
        onErrorRef.current?.(msg);
      })
      .finally(() => {
        if (!cancelled) {
          setBoardsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, externalBoards, refreshTick]);

  // Load board groups when not externally supplied
  useEffect(() => {
    if (externalGroups !== undefined) {
      return;
    }
    let cancelled = false;
    desk
      .listBoardGroups()
      .then((rows) => {
        if (!cancelled) {
          setLoadedGroups(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedGroups([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, externalGroups, refreshTick]);

  const groupedBoards = useMemo(() => {
    const orderedGroups = [...groups].sort((a, b) => a.position - b.position || a.id - b.id);
    const groupIds = new Set(orderedGroups.map((g) => g.id));
    const sections: Array<{ key: string; label: string; items: BoardRecord[] }> = [];

    for (const group of orderedGroups) {
      const items = boards.filter((b) => b.group_id === group.id);
      if (items.length > 0) {
        sections.push({ key: `group-${group.id}`, label: group.name, items });
      }
    }

    const ungrouped = boards.filter((b) => !groupIds.has(b.group_id));
    if (ungrouped.length > 0) {
      sections.push({ key: "ungrouped", label: "Ungrouped", items: ungrouped });
    }
    return sections;
  }, [boards, groups]);

  // Keep selected boardId valid against available boards
  useEffect(() => {
    if (boardsLoading) {
      return;
    }
    if (boards.length === 0) {
      setBoardId(null);
      setColumns([]);
      setColumnId(null);
      return;
    }
    setBoardId((current) => {
      if (current !== null && boards.some((b) => b.id === current)) {
        return current;
      }
      if (initialBoardId !== null && boards.some((b) => b.id === initialBoardId)) {
        return initialBoardId;
      }
      return boards[0]?.id ?? null;
    });
  }, [boards, boardsLoading, initialBoardId]);

  // Cascading columns fetch with monotonic sequence guard
  useEffect(() => {
    const seq = ++columnSeqRef.current;
    if (boardId === null) {
      setColumns([]);
      setColumnId(null);
      setColumnsLoading(false);
      return;
    }
    setColumnsLoading(true);
    setColumns([]);
    setColumnId(null);
    desk
      .listColumns(boardId)
      .then((cols) => {
        if (seq !== columnSeqRef.current) {
          return;
        }
        setColumns(cols);
        const preferred = initialColRef.current;
        initialColRef.current = null;
        const resolved =
          preferred !== null && cols.some((c) => c.id === preferred)
            ? preferred
            : (cols[0]?.id ?? null);
        setColumnId(resolved);
        setLocalError(null);
      })
      .catch((err: unknown) => {
        if (seq !== columnSeqRef.current) {
          return;
        }
        const msg = sanitizeDiagnosticsText(errorMessage(err));
        setLocalError(msg);
        onErrorRef.current?.(msg);
      })
      .finally(() => {
        if (seq === columnSeqRef.current) {
          setColumnsLoading(false);
        }
      });
  }, [desk, boardId, refreshTick]);

  const loading = boardsLoading || columnsLoading;
  const boardName = boards.find((b) => b.id === boardId)?.name ?? null;

  useEffect(() => {
    onSelectionChangeRef.current?.(boardId, columnId, boardName, loading);
  }, [boardId, columnId, boardName, loading]);

  if (boardsLoading) {
    return <p className="text-[11px] text-muted-foreground">Loading boards…</p>;
  }

  if (boards.length === 0) {
    return (
      <p className="text-[11px] text-muted-foreground">
        {localError ? localError : "No boards yet. Create a board in Boards first."}
      </p>
    );
  }

  const wrapperClass =
    layout === "inline" ? "flex flex-wrap items-center gap-1.5" : "grid grid-cols-2 gap-1.5";
  const selectClass =
    "min-w-0 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary disabled:opacity-50";

  return (
    <div className="space-y-1.5">
      <div className={wrapperClass}>
        <select
          aria-label={boardAriaLabel}
          value={boardId ?? ""}
          disabled={disabled || submitting}
          onChange={(event) => {
            const next = Number(event.currentTarget.value);
            if (Number.isInteger(next)) {
              setBoardId(next);
            }
          }}
          className={selectClass}
        >
          {groupedBoards.map((section) => (
            <optgroup key={section.key} label={section.label}>
              {section.items.map((board) => (
                <option key={board.id} value={board.id}>
                  {board.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <select
          aria-label={columnAriaLabel}
          value={columnId ?? ""}
          disabled={disabled || submitting || columnsLoading || columns.length === 0}
          onChange={(event) => {
            const next = Number(event.currentTarget.value);
            if (Number.isInteger(next)) {
              setColumnId(next);
            }
          }}
          className={selectClass}
        >
          {columnsLoading ? (
            <option value="">Loading columns…</option>
          ) : columns.length === 0 ? (
            <option value="">No columns</option>
          ) : (
            columns.map((col) => (
              <option key={col.id} value={col.id}>
                {col.name}
              </option>
            ))
          )}
        </select>

        {onSubmit && submitLabel ? (
          <button
            type="button"
            disabled={
              disabled || submitting || loading || boardId === null || columnId === null
            }
            onClick={() => {
              if (boardId !== null && columnId !== null) {
                void onSubmit(boardId, columnId, boardName ?? "Board");
              }
            }}
            className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {submitting ? "Saving…" : submitLabel}
          </button>
        ) : null}
      </div>

      {localError ? (
        <p role="alert" className="text-[11px] text-destructive">
          {localError}
        </p>
      ) : null}
    </div>
  );
}
