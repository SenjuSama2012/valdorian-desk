import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  GripVertical,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useDeskToast } from "@/components/ui/toast";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  errorMessage,
  useDesk,
  type BoardCard,
  type BoardColumn,
  type BoardTemplate,
  type DeskHost,
} from "../desk";
import type { ColumnAccentId } from "../desk/types";
import {
  BUILT_IN_BOARD_TEMPLATES,
  MAX_COLUMN_NAME_LEN,
  MAX_TEMPLATE_COLUMNS,
} from "./boardTemplates";
import {
  COLUMN_ACCENT_OPTIONS,
  columnAccentToWire,
  normalizeColumnAccentId,
} from "./columnAccents";

function isColumnAccentId(value: string): value is ColumnAccentId {
  return COLUMN_ACCENT_OPTIONS.some((opt) => opt.id === value);
}

export type DraftColumn = {
  draftKey: string;
  existingId: number | null;
  originalName: string | null;
  name: string;
  originalAccent: ColumnAccentId;
  accent: ColumnAccentId;
  markedForDelete: boolean;
  moveDestinationKey: string | null;
  isNew: boolean;
};

export type EditColumnsDeskSlice = Pick<
  DeskHost,
  | "createColumn"
  | "moveBoardCard"
  | "deleteColumn"
  | "renameColumn"
  | "moveColumn"
  | "setColumnAccent"
  | "listColumns"
>;

export function createInitialDraftColumns(columns: readonly BoardColumn[]): DraftColumn[] {
  return [...columns]
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((col) => {
      const accent = normalizeColumnAccentId(col.accent);
      return {
        draftKey: `existing:${col.id}`,
        existingId: col.id,
        originalName: col.name,
        name: col.name,
        originalAccent: accent,
        accent,
        markedForDelete: false,
        moveDestinationKey: null,
        isNew: false,
      };
    });
}

/**
 * Non-destructive Append/Merge: appends any template column names not already present
 * (case-insensitive) among surviving draft columns.
 */
export function mergeTemplateColumns(
  draft: readonly DraftColumn[],
  templateColumns: readonly string[],
  nextKeyStart: number,
): { nextDraft: DraftColumn[]; addedCount: number; nextKey: number } {
  const existingNames = new Set(
    draft
      .filter((col) => !col.markedForDelete)
      .map((col) => col.name.trim().toLowerCase())
      .filter((n) => n.length > 0),
  );
  let keyCounter = nextKeyStart;
  const additions: DraftColumn[] = [];
  for (const rawName of templateColumns) {
    const clean = rawName.trim();
    if (clean.length === 0) {
      continue;
    }
    const lower = clean.toLowerCase();
    if (existingNames.has(lower)) {
      continue;
    }
    if (draft.filter((c) => !c.markedForDelete).length + additions.length >= MAX_TEMPLATE_COLUMNS) {
      break;
    }
    existingNames.add(lower);
    additions.push({
      draftKey: `new:${keyCounter}`,
      existingId: null,
      originalName: null,
      name: clean.slice(0, MAX_COLUMN_NAME_LEN),
      originalAccent: "neutral",
      accent: "neutral",
      markedForDelete: false,
      moveDestinationKey: null,
      isNew: true,
    });
    keyCounter += 1;
  }
  return {
    nextDraft: additions.length > 0 ? [...draft, ...additions] : [...draft],
    addedCount: additions.length,
    nextKey: keyCounter,
  };
}

/**
 * Reorder a surviving column within the surviving sequence by delta (-1 left/up, +1 right/down),
 * keeping deleted columns in place relative to the array while moving surviving positions cleanly.
 */
export function moveSurvivingColumnByDelta(
  draft: readonly DraftColumn[],
  draftKey: string,
  delta: -1 | 1,
): DraftColumn[] {
  const survivingIndices: number[] = [];
  for (let i = 0; i < draft.length; i += 1) {
    const item = draft[i];
    if (item && !item.markedForDelete) {
      survivingIndices.push(i);
    }
  }
  const posInSurviving = survivingIndices.findIndex(
    (idx) => draft[idx]?.draftKey === draftKey,
  );
  if (posInSurviving < 0) {
    return [...draft];
  }
  const targetPosInSurviving = posInSurviving + delta;
  if (targetPosInSurviving < 0 || targetPosInSurviving >= survivingIndices.length) {
    return [...draft];
  }
  const fromIdx = survivingIndices[posInSurviving];
  const toIdx = survivingIndices[targetPosInSurviving];
  if (fromIdx === undefined || toIdx === undefined) {
    return [...draft];
  }
  const copy = [...draft];
  const fromItem = copy[fromIdx];
  const toItem = copy[toIdx];
  if (!fromItem || !toItem) {
    return [...draft];
  }
  copy[fromIdx] = toItem;
  copy[toIdx] = fromItem;
  return copy;
}

/**
 * Reorder a surviving column by dragging `sourceKey` onto `targetKey`.
 */
export function reorderSurvivingColumnByKey(
  draft: readonly DraftColumn[],
  sourceKey: string,
  targetKey: string,
): DraftColumn[] {
  if (sourceKey === targetKey) {
    return [...draft];
  }
  const surviving = draft.filter((c) => !c.markedForDelete);
  const deleted = draft.filter((c) => c.markedForDelete);
  const fromIdx = surviving.findIndex((c) => c.draftKey === sourceKey);
  const toIdx = surviving.findIndex((c) => c.draftKey === targetKey);
  if (fromIdx < 0 || toIdx < 0) {
    return [...draft];
  }
  const nextSurviving = [...surviving];
  const removed = nextSurviving.splice(fromIdx, 1);
  const moved = removed[0];
  if (!moved) {
    return [...draft];
  }
  nextSurviving.splice(toIdx, 0, moved);
  return [...nextSurviving, ...deleted];
}

export function countCardsByColumnId(allCards: readonly BoardCard[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const card of allCards) {
    counts.set(card.column_id, (counts.get(card.column_id) ?? 0) + 1);
  }
  return counts;
}

export function validateEditColumnsDraft(
  draft: readonly DraftColumn[],
  cardCounts: ReadonlyMap<number, number>,
): string | null {
  const surviving = draft.filter((c) => !c.markedForDelete);
  if (surviving.length < 1) {
    return "A board must keep at least one column.";
  }
  const survivingKeys = new Set(surviving.map((c) => c.draftKey));
  for (const col of surviving) {
    const clean = col.name.trim();
    if (clean.length === 0) {
      return "Every column needs a name.";
    }
    if (clean.length > MAX_COLUMN_NAME_LEN) {
      return `Column names must be ${MAX_COLUMN_NAME_LEN} characters or fewer.`;
    }
  }
  for (const col of draft) {
    if (!col.markedForDelete || col.existingId === null) {
      continue;
    }
    const count = cardCounts.get(col.existingId) ?? 0;
    if (count > 0) {
      if (!col.moveDestinationKey || !survivingKeys.has(col.moveDestinationKey)) {
        return `Choose a surviving destination column for the ${count} card${count === 1 ? "" : "s"} in "${col.originalName ?? col.name}".`;
      }
    }
  }
  return null;
}

/**
 * Executes column edits in strict card-safe order:
 * (1) Create newly added columns first (so they have DB IDs and satisfy total > 1),
 * (2) Move all non-deleted cards (open + archived) out of columns marked for deletion via moveBoardCard,
 * (3) Delete marked columns,
 * (4) Rename and reorder surviving columns,
 * (5) Flush changed or non-neutral newly created column accents (per-column errors are reported as warnings).
 */
export async function executeEditColumnsCommit(
  desk: EditColumnsDeskSlice,
  boardId: number,
  draft: readonly DraftColumn[],
  existingColumns: readonly BoardColumn[],
  allCards: readonly BoardCard[],
  onAccentWarning?: (message: string) => void,
): Promise<BoardColumn[]> {
  const cardCounts = countCardsByColumnId(allCards);
  const validationError = validateEditColumnsDraft(draft, cardCounts);
  if (validationError !== null) {
    throw new Error(validationError);
  }

  const surviving = draft.filter((c) => !c.markedForDelete);
  const deleted = draft.filter((c) => c.markedForDelete && c.existingId !== null);

  const knownIds = new Set<number>(existingColumns.map((c) => c.id));
  const resolvedIdByDraftKey = new Map<string, number>();
  for (const col of surviving) {
    if (col.existingId !== null) {
      resolvedIdByDraftKey.set(col.draftKey, col.existingId);
    }
  }

  // (1) Create newly added columns first
  for (const col of surviving) {
    if (col.existingId !== null) {
      continue;
    }
    const afterCreate = await desk.createColumn(boardId, col.name.trim());
    const created = afterCreate.find((c) => !knownIds.has(c.id));
    if (!created) {
      throw new Error(`Failed to resolve newly created column "${col.name.trim()}".`);
    }
    knownIds.add(created.id);
    resolvedIdByDraftKey.set(col.draftKey, created.id);
  }

  // (2) Move all non-deleted cards (open + archived) out of deleted columns
  for (const col of deleted) {
    if (col.existingId === null) {
      continue;
    }
    const cardsInCol = allCards.filter((card) => card.column_id === col.existingId);
    if (cardsInCol.length === 0) {
      continue;
    }
    const destId = col.moveDestinationKey
      ? resolvedIdByDraftKey.get(col.moveDestinationKey)
      : undefined;
    if (destId === undefined) {
      throw new Error(
        `Missing destination column for cards in "${col.originalName ?? col.name}".`,
      );
    }
    for (const card of cardsInCol) {
      await desk.moveBoardCard(card.id, destId, 0);
    }
  }

  // (3) Delete marked columns
  for (const col of deleted) {
    if (col.existingId !== null) {
      await desk.deleteColumn(col.existingId);
    }
  }

  // (4) Rename and reorder surviving columns
  for (const col of surviving) {
    const cleanName = col.name.trim();
    if (col.existingId !== null && col.originalName !== cleanName) {
      await desk.renameColumn(col.existingId, cleanName);
    }
  }

  for (let idx = 0; idx < surviving.length; idx += 1) {
    const col = surviving[idx];
    if (!col) {
      continue;
    }
    const colId = resolvedIdByDraftKey.get(col.draftKey);
    if (colId !== undefined) {
      await desk.moveColumn(colId, idx);
    }
  }

  // (5) Flush changed column accents (and non-neutral accents on newly created columns)
  const accentFailures: string[] = [];
  for (const col of surviving) {
    const shouldWrite =
      col.existingId !== null ? col.accent !== col.originalAccent : col.accent !== "neutral";
    if (!shouldWrite) {
      continue;
    }
    const colId = resolvedIdByDraftKey.get(col.draftKey);
    if (colId === undefined) {
      continue;
    }
    try {
      await desk.setColumnAccent(colId, columnAccentToWire(col.accent));
    } catch (err: unknown) {
      const label = col.name.trim() || "column";
      accentFailures.push(`${label}: ${sanitizeDiagnosticsText(errorMessage(err))}`);
    }
  }
  if (accentFailures.length > 0 && onAccentWarning) {
    onAccentWarning(
      `Columns saved, but ${accentFailures.length} accent update${accentFailures.length === 1 ? "" : "s"} failed (${accentFailures.join("; ")}).`,
    );
  }

  return desk.listColumns(boardId);
}

type EditColumnsModalProps = {
  boardId: number;
  boardName: string;
  columns: readonly BoardColumn[];
  openCards: readonly BoardCard[];
  onClose: () => void;
  onApplied: (nextColumns: BoardColumn[]) => Promise<void> | void;
};

export function EditColumnsModal({
  boardId,
  boardName,
  columns,
  openCards,
  onClose,
  onApplied,
}: EditColumnsModalProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const titleId = useId();
  const restoreFocusRef = useRef<HTMLElement | null>(
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const nextNewKeyRef = useRef(1);

  const [draft, setDraft] = useState<DraftColumn[]>(() => createInitialDraftColumns(columns));
  const [archivedCards, setArchivedCards] = useState<BoardCard[]>([]);
  const [archivedLoaded, setArchivedLoaded] = useState(false);
  const [archivedLoadError, setArchivedLoadError] = useState<string | null>(null);
  const [archivedReloadTick, setArchivedReloadTick] = useState(0);
  const [customTemplates, setCustomTemplates] = useState<BoardTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("builtin:classic-kanban");
  const [newColumnName, setNewColumnName] = useState("");
  const [mergeNote, setMergeNote] = useState<string | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setArchivedLoaded(false);
    setArchivedLoadError(null);
    void desk
      .listArchivedBoardCards(boardId)
      .then((archived) => {
        if (cancelled) {
          return;
        }
        setArchivedCards(archived);
        setArchivedLoaded(true);
        setArchivedLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        setArchivedCards([]);
        setArchivedLoaded(false);
        setArchivedLoadError(sanitizeDiagnosticsText(errorMessage(err)));
      });
    return () => {
      cancelled = true;
    };
  }, [boardId, desk, archivedReloadTick]);

  useEffect(() => {
    let cancelled = false;
    void desk
      .listBoardTemplates()
      .then((templates) => {
        if (!cancelled) {
          setCustomTemplates(templates);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCustomTemplates([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk]);

  function handleClose() {
    if (applying) {
      return;
    }
    const prevEl = restoreFocusRef.current;
    onClose();
    if (prevEl && prevEl.isConnected) {
      window.requestAnimationFrame(() => prevEl.focus());
    }
  }

  useDismissLayer(
    `edit-columns-modal-${boardId}`,
    DISMISS_PRIORITY.blockingModal,
    true,
    handleClose,
    { occludesWebview: true },
  );

  const allCards = useMemo(() => {
    const byId = new Map<number, BoardCard>();
    for (const c of openCards) {
      byId.set(c.id, c);
    }
    for (const c of archivedCards) {
      byId.set(c.id, c);
    }
    return [...byId.values()];
  }, [openCards, archivedCards]);

  const cardCounts = useMemo(() => countCardsByColumnId(allCards), [allCards]);
  const survivingColumns = useMemo(
    () => draft.filter((col) => !col.markedForDelete),
    [draft],
  );
  const validationError = useMemo(
    () => validateEditColumnsDraft(draft, cardCounts),
    [draft, cardCounts],
  );

  const templateChoices = useMemo(() => {
    const builtins = BUILT_IN_BOARD_TEMPLATES.filter((t) => t.columns.length > 0).map((t) => ({
      value: `builtin:${t.id}`,
      label: `${t.name} (${t.columns.join(" → ")})`,
      columns: t.columns,
    }));
    const customs = customTemplates
      .filter((t) => t.columns.length > 0)
      .map((t) => ({
        value: `custom:${t.id}`,
        label: `Custom: ${t.name} (${t.columns.join(" → ")})`,
        columns: t.columns,
      }));
    return [...builtins, ...customs];
  }, [customTemplates]);

  function handleMergeTemplate() {
    const chosen = templateChoices.find((t) => t.value === selectedTemplateId);
    if (!chosen) {
      return;
    }
    const result = mergeTemplateColumns(draft, chosen.columns, nextNewKeyRef.current);
    nextNewKeyRef.current = result.nextKey;
    setDraft(result.nextDraft);
    setError(null);
    if (result.addedCount === 0) {
      setMergeNote("All columns from that template are already on this board.");
    } else {
      setMergeNote(
        `Appended ${result.addedCount} new column${result.addedCount === 1 ? "" : "s"} to the preview.`,
      );
    }
  }

  function handleAddBlankColumn() {
    const clean = newColumnName.trim();
    if (!clean) {
      return;
    }
    if (survivingColumns.length >= MAX_TEMPLATE_COLUMNS) {
      setError(`A board can have at most ${MAX_TEMPLATE_COLUMNS} columns.`);
      return;
    }
    const key = `new:${nextNewKeyRef.current}`;
    nextNewKeyRef.current += 1;
    setDraft((prev) => [
      ...prev,
      {
        draftKey: key,
        existingId: null,
        originalName: null,
        name: clean.slice(0, MAX_COLUMN_NAME_LEN),
        originalAccent: "neutral",
        accent: "neutral",
        markedForDelete: false,
        moveDestinationKey: null,
        isNew: true,
      },
    ]);
    setNewColumnName("");
    setError(null);
    setMergeNote(null);
  }

  function handleMarkDelete(draftKey: string) {
    setDraft((prev) => {
      const target = prev.find((c) => c.draftKey === draftKey);
      if (!target) {
        return prev;
      }
      // If it's a newly added unsaved column, just remove it from draft directly.
      if (target.existingId === null) {
        return prev.filter((c) => c.draftKey !== draftKey);
      }
      if (!archivedLoaded || archivedLoadError !== null) {
        return prev;
      }
      const nextSurviving = prev.filter(
        (c) => !c.markedForDelete && c.draftKey !== draftKey,
      );
      if (nextSurviving.length < 1) {
        return prev;
      }
      return prev.map((c) => {
        if (c.draftKey === draftKey) {
          return {
            ...c,
            markedForDelete: true,
            moveDestinationKey: null,
          };
        }
        // If another deleted column was pointing at this column as destination, clear it.
        if (c.moveDestinationKey === draftKey) {
          return { ...c, moveDestinationKey: null };
        }
        return c;
      });
    });
    setError(null);
  }

  function handleRestoreDeleted(draftKey: string) {
    setDraft((prev) =>
      prev.map((c) =>
        c.draftKey === draftKey
          ? { ...c, markedForDelete: false, moveDestinationKey: null }
          : c,
      ),
    );
    setError(null);
  }

  const hasExistingDeleteMarked = useMemo(
    () => draft.some((col) => col.markedForDelete && col.existingId !== null),
    [draft],
  );
  const canApplyChanges =
    !applying &&
    validationError === null &&
    (archivedLoaded || (archivedLoadError !== null && !hasExistingDeleteMarked));

  async function handleApply() {
    if (!canApplyChanges) {
      return;
    }
    setApplying(true);
    setError(null);
    try {
      const nextCols = await executeEditColumnsCommit(
        desk,
        boardId,
        draft,
        columns,
        allCards,
        (warning) => pushToast(warning, "error"),
      );
      await onApplied(nextCols);
      const prevEl = restoreFocusRef.current;
      onClose();
      if (prevEl && prevEl.isConnected) {
        window.requestAnimationFrame(() => prevEl.focus());
      }
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setApplying(false);
    }
  }

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Layers className="size-4 text-primary" aria-hidden="true" />
            <div>
              <h2 id={titleId} className="text-sm font-semibold text-foreground">
                Edit Columns — {boardName}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Reorder in the preview strip, merge a template, or safely migrate cards before deleting a column.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={applying}
            aria-label="Close edit columns modal"
            onClick={handleClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Live Mini-Board Preview Strip */}
          <section aria-label="Live mini-board preview">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Live Board Preview ({survivingColumns.length} column{survivingColumns.length === 1 ? "" : "s"})
              </span>
              <span className="text-[10px] text-muted-foreground">
                Drag cards or use ← / → to reorder
              </span>
            </div>
            <div className="flex gap-2 overflow-x-auto rounded-md border border-border/80 bg-muted/30 p-2.5">
              {survivingColumns.map((col, idx) => {
                const count =
                  col.existingId !== null ? (cardCounts.get(col.existingId) ?? 0) : 0;
                const isDragOver = dragOverKey === col.draftKey && draggingKey !== col.draftKey;
                return (
                  <div
                    key={col.draftKey}
                    data-col-accent={col.accent === "neutral" ? undefined : col.accent}
                    draggable={!applying}
                    onDragStart={(e) => {
                      setDraggingKey(col.draftKey);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", col.draftKey);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragOverKey !== col.draftKey) {
                        setDragOverKey(col.draftKey);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverKey === col.draftKey) {
                        setDragOverKey(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const source = draggingKey ?? e.dataTransfer.getData("text/plain");
                      if (source && source !== col.draftKey) {
                        setDraft((prev) =>
                          reorderSurvivingColumnByKey(prev, source, col.draftKey),
                        );
                      }
                      setDraggingKey(null);
                      setDragOverKey(null);
                    }}
                    onDragEnd={() => {
                      setDraggingKey(null);
                      setDragOverKey(null);
                    }}
                    className={[
                      "flex w-36 shrink-0 cursor-grab flex-col justify-between rounded-md border bg-card p-2 shadow-xs transition-opacity active:cursor-grabbing",
                      col.accent !== "neutral" ? "border-t-2 border-t-[var(--col-accent)]" : "",
                      col.isNew
                        ? "border-primary/60 ring-1 ring-primary/20"
                        : "border-border",
                      isDragOver ? "ring-2 ring-primary" : "",
                      draggingKey === col.draftKey ? "opacity-50" : "",
                    ].join(" ")}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-foreground">
                        <GripVertical
                          className="size-3 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span className="truncate">{col.name.trim() || "Untitled"}</span>
                      </span>
                      {col.isNew ? (
                        <span className="shrink-0 rounded bg-primary/15 px-1 py-0.5 text-[9px] font-semibold text-primary">
                          +New
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                        {count} card{count === 1 ? "" : "s"}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={applying || idx === 0}
                          aria-label={`Move ${col.name || "column"} left`}
                          onClick={() =>
                            setDraft((prev) =>
                              moveSurvivingColumnByDelta(prev, col.draftKey, -1),
                            )
                          }
                          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowLeft className="size-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={applying || idx === survivingColumns.length - 1}
                          aria-label={`Move ${col.name || "column"} right`}
                          onClick={() =>
                            setDraft((prev) =>
                              moveSurvivingColumnByDelta(prev, col.draftKey, 1),
                            )
                          }
                          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowRight className="size-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Insert Template (Non-Destructive Append/Merge) */}
          <section className="rounded-md border border-border/80 bg-muted/20 p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Insert Template (Non-Destructive Append / Merge)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Board template preset"
                disabled={applying}
                value={selectedTemplateId}
                onChange={(e) => {
                  setSelectedTemplateId(e.currentTarget.value);
                  setMergeNote(null);
                }}
                className="min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              >
                {templateChoices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={applying || templateChoices.length === 0}
                onClick={handleMergeTemplate}
                className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20 disabled:opacity-40"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Merge Columns
              </button>
            </div>
            {mergeNote ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">{mergeNote}</p>
            ) : null}
          </section>

          {/* Column Rows Editor */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Columns
              </span>
              <span className="text-[11px] text-muted-foreground">
                {archivedLoadError
                  ? "Archived card counts unavailable"
                  : archivedLoaded
                    ? "Counts include open & archived cards"
                    : "Loading archived counts..."}
              </span>
            </div>

            {archivedLoadError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="font-medium">
                      Could not load archived cards — deleting existing columns is disabled to keep
                      archived cards safe.
                    </p>
                    <p className="text-[11px] opacity-90">{archivedLoadError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => setArchivedReloadTick((n) => n + 1)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/50 bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-accent disabled:opacity-40"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  Retry
                </button>
              </div>
            ) : null}

            <div className="space-y-1.5">
              {draft.map((col) => {
                const totalCards =
                  col.existingId !== null ? (cardCounts.get(col.existingId) ?? 0) : 0;
                const survivingIdx = survivingColumns.findIndex(
                  (c) => c.draftKey === col.draftKey,
                );
                const deleteBlockedByArchiveLoad =
                  col.existingId !== null && (!archivedLoaded || archivedLoadError !== null);
                const canDelete = survivingColumns.length > 1 && !deleteBlockedByArchiveLoad;
                if (col.markedForDelete) {
                  return (
                    <div
                      key={col.draftKey}
                      className="rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                          <span className="font-medium text-foreground line-through">
                            {col.originalName ?? col.name}
                          </span>
                          <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                            Will delete · {totalCards} card{totalCards === 1 ? "" : "s"}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={applying}
                          onClick={() => handleRestoreDeleted(col.draftKey)}
                          className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] text-foreground hover:bg-accent disabled:opacity-40"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                          Restore
                        </button>
                      </div>
                      {totalCards > 0 ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <label
                            htmlFor={`move-dest-${col.draftKey}`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-300"
                          >
                            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                            Move {totalCards} card{totalCards === 1 ? "" : "s"} (open + archived) to:
                          </label>
                          <select
                            id={`move-dest-${col.draftKey}`}
                            disabled={applying}
                            value={col.moveDestinationKey ?? ""}
                            onChange={(e) => {
                              const dest = e.currentTarget.value || null;
                              setDraft((prev) =>
                                prev.map((item) =>
                                  item.draftKey === col.draftKey
                                    ? { ...item, moveDestinationKey: dest }
                                    : item,
                                ),
                              );
                            }}
                            className="rounded border border-amber-500/40 bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                          >
                            <option value="">Choose destination column...</option>
                            {survivingColumns.map((dest) => (
                              <option key={dest.draftKey} value={dest.draftKey}>
                                {dest.name.trim() || "Untitled"}
                                {dest.isNew ? " (+New)" : ""}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}
                    </div>
                  );
                }

                return (
                  <div
                    key={col.draftKey}
                    className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5"
                  >
                    <input
                      type="text"
                      maxLength={MAX_COLUMN_NAME_LEN}
                      disabled={applying}
                      aria-label={`Column name for ${col.originalName ?? "new column"}`}
                      value={col.name}
                      onChange={(e) => {
                        const val = e.currentTarget.value;
                        setDraft((prev) =>
                          prev.map((item) =>
                            item.draftKey === col.draftKey ? { ...item, name: val } : item,
                          ),
                        );
                      }}
                      className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-foreground focus:border-border focus:bg-card focus:outline-none"
                    />
                    <select
                      disabled={applying}
                      aria-label={`Accent color for ${col.name || "column"}`}
                      value={col.accent}
                      onChange={(e) => {
                        const raw = e.currentTarget.value;
                        if (!isColumnAccentId(raw)) {
                          return;
                        }
                        setDraft((prev) =>
                          prev.map((item) =>
                            item.draftKey === col.draftKey ? { ...item, accent: raw } : item,
                          ),
                        );
                      }}
                      className="shrink-0 rounded border border-border bg-card px-1.5 py-0.5 text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    >
                      {COLUMN_ACCENT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {col.isNew ? (
                      <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        +New
                      </span>
                    ) : (
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                        {totalCards}
                      </span>
                    )}
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={applying || survivingIdx <= 0}
                        aria-label={`Move ${col.name || "column"} up`}
                        onClick={() =>
                          setDraft((prev) =>
                            moveSurvivingColumnByDelta(prev, col.draftKey, -1),
                          )
                        }
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowUp className="size-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={applying || survivingIdx >= survivingColumns.length - 1}
                        aria-label={`Move ${col.name || "column"} down`}
                        onClick={() =>
                          setDraft((prev) =>
                            moveSurvivingColumnByDelta(prev, col.draftKey, 1),
                          )
                        }
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowDown className="size-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={applying || !canDelete}
                        title={
                          deleteBlockedByArchiveLoad
                            ? "Retry loading archived cards before deleting an existing column"
                            : canDelete
                              ? "Mark column for deletion"
                              : "At least one column must remain on the board"
                        }
                        aria-label={`Delete ${col.name || "column"}`}
                        onClick={() => handleMarkDelete(col.draftKey)}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Add Blank Column */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={MAX_COLUMN_NAME_LEN}
                disabled={applying}
                value={newColumnName}
                onChange={(e) => setNewColumnName(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddBlankColumn();
                  }
                }}
                placeholder="Add new column name..."
                className="min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                type="button"
                disabled={applying || newColumnName.trim().length === 0}
                onClick={handleAddBlankColumn}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-40"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Add Column
              </button>
            </div>
          </section>

          {error ? (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </div>
          ) : validationError ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              {validationError}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button
            type="button"
            disabled={applying}
            onClick={handleClose}
            className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canApplyChanges}
            onClick={() => void handleApply()}
            className="rounded-md bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {applying ? "Applying..." : "Apply Changes"}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
