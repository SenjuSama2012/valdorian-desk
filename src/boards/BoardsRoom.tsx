import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  Bell,
  Bot,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Copy,
  Focus,
  GitMerge,
  GitPullRequest,
  Loader2,
  PanelLeft,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  DISMISS_PRIORITY,
  useDismissLayer,
  useHasBlockingModal,
  useHasOpenOverlay,
} from "@/hooks/use-global-shortcuts";
import { useDeskToast } from "@/components/ui/toast";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { isEditableKeyboardEvent } from "@/home/homeModel";
import { Markdown } from "../markdown";
import {
  appendCardTemplate,
  applyCardTemplateSwitch,
  cardTemplatePlaceholder,
  cardTemplates,
  isUntouchedCardTemplate,
} from "../BoardKeys";
import {
  useRoomUiActions,
  useRoomUiSelector,
  type ColumnSortMode,
} from "../desk/roomUiState";
import type { BulkCardPatch, ColumnAccentId } from "../desk/types";
import { ColumnAccentPopover } from "./ColumnAccentPopover";
import { columnAccentToWire } from "./columnAccents";
import { EditColumnsModal } from "./EditColumnsModal";
import { BulkActionDock } from "./BulkActionDock";
import {
  applyRangeSelection,
  exceedsMarqueeDeadzone,
  intersectMarqueeRect,
  normalizeMarqueeRect,
  pruneSelection,
  toggleCardSelection,
  type CardRectEntry,
  type MarqueeRect,
  type SelectionAnchor,
} from "./boardSelection";
import { DeskContextMenuWrapper, type DeskContextAction } from "../components/ui/context-menu";
import { useCommandUndo } from "../desk/commandUndo";
import { formatEntityLink } from "../desk/entityLinks";
import { BoardPane } from "../BoardPane";
import { ConfirmDialog } from "../ConfirmDialog";
import { FactionBookmark, FactionCorners, FactionWatermark, hasFactionSkin } from "../faction/FactionSeam";
import { useLook } from "../look";
import { useOpenAgentDrawer, usePublishScope } from "../conclave/deskScope";
import {
  formatStoredDate,
  formatStoredTime,
  readDateStyle,
  readMilitaryTime,
  type DateStyle,
} from "../dates";
import {
  useDesk,
  errorMessage,
  type AgentPulse,
  type AssigneeOption,
  type BoardCard,
  type BoardColumn,
  type BoardGroup,
  type BoardRecord,
  type CardDiabloLine,
  type CardEventRecord,
  type ForgejoRefStatus,
} from "../desk";
import { readDiabloDatePrompt } from "../diabloSync";
import {
  UNASSIGNED_FILTER_VALUE,
  beginColumnRenameCommit,
  buildCardAgentPrompt,
  buildHermesMirrorPrompt,
  countMarkdownChecklists,
  formatRelativeAgo,
  cadenceLabel,
  historyLine,
  parseDateFilterMode,
  pickCardAfterRemoval,
  toggleMarkdownCheckboxAtLine,
  type BoardDateFilterMode,
  type BoardSort,
  type BoardSortDir,
} from "./boardModel";
import {
  COLUMN_SORT_OPTIONS,
  INITIAL_INSPECTOR_STATE,
  buildViewSearch,
  canNavigateInspectorCard,
  cardAssigneesList,
  closeInspector,
  collectCrossBoardIdsKey,
  computeBoardProjection,
  describeConfirmRequest,
  encodeCardDragPayload,
  encodeColumnDragPayload,
  extractUniqueForgejoRefs,
  forgejoStatusClasses,
  formatForgejoStatusLabel,
  groupBoardsForTransfer,
  invalidateForgejoRef,
  localNow,
  lookupForgejoRefStatus,
  navigateInspectorAdjacent,
  openInspectorCard,
  parseSortAxis,
  planCardPlacement,
  pruneArchiveSelection,
  releaseInFlightForgejoRefs,
  reloadInspectorFromCard,
  resolveAssignedAgents,
  resolveBoardKeyAction,
  resolveCardSlotDrop,
  resolveColumnDrop,
  resolvePostCompletionPanelAction,
  resolveRecentCards,
  resolveViewFromSearch,
  selectInspectorCardId,
  selectPendingForgejoRefs,
  setColumnCollapsed,
  setInspectorModeTransition,
  shouldPromptQueueForDiablo,
  sortColumnCards,
  syncInspectorWithCard,
  toggleAllArchiveSelection,
  toggleArchiveSelection,
  toggleFocusedColumn,
  validateNewCardDraft,
  validateReminderLead,
  type BoardConfirmRequest,
  type BoardView,
  type InspectorState,
} from "./boardController";
import { AssigneePicker } from "./AssigneePicker";
import { LinkedDocChip } from "./LinkedDocChip";
import { CardDate, CardTime, PriorityEntry } from "./CardPickers";
import { useBoardsWorkspace } from "./useBoardsWorkspace";

export { COLUMN_SORT_OPTIONS, sortColumnCards };

const PULSE_META: Record<AgentPulse, { label: string; badgeClass: string; dotClass: string }> = {
  running: {
    label: "Running",
    badgeClass: "bg-primary/15 text-primary border-primary/30",
    dotClass: "bg-primary animate-pulse",
  },
  blocked: {
    label: "Blocked",
    badgeClass: "bg-destructive/15 text-destructive border-destructive/30",
    dotClass: "bg-destructive",
  },
  needs_review: {
    label: "Needs Review",
    badgeClass: "bg-accent text-accent-foreground border-border",
    dotClass: "bg-foreground",
  },
  done: {
    label: "Done",
    badgeClass: "bg-muted text-foreground border-border",
    dotClass: "bg-primary",
  },
  idle: {
    label: "Idle",
    badgeClass: "bg-muted text-muted-foreground border-border",
    dotClass: "bg-muted-foreground",
  },
};

function ColumnSortPopover({
  columnId,
  columnName,
  mode,
  onSelect,
}: {
  columnId: number;
  columnName: string;
  mode: ColumnSortMode;
  onSelect: (mode: ColumnSortMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useDismissLayer(
    `column-sort-${columnId}`,
    DISMISS_PRIORITY.contextMenu,
    open,
    () => setOpen(false),
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && event.target instanceof Node && !ref.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const activeBadge = COLUMN_SORT_OPTIONS.find((opt) => opt.mode === mode)?.badge ?? "";

  return (
    <div ref={ref} className="relative inline-flex">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Sort ${columnName}`}
        title={mode === "manual" ? `Sort ${columnName}` : `Sorted: ${activeBadge}`}
        onClick={() => setOpen((prev) => !prev)}
        className={
          mode !== "manual"
            ? "inline-flex items-center gap-0.5 rounded bg-primary/15 px-1 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/25"
            : "rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        }
      >
        <ArrowUpDown size={12} strokeWidth={1.6} aria-hidden="true" />
        {activeBadge ? <span>{activeBadge}</span> : null}
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={`Sort options for ${columnName}`}
          className="absolute right-0 top-full z-40 mt-1 w-36 rounded-md border border-border bg-popover p-1 text-xs text-popover-foreground shadow-lg"
        >
          {COLUMN_SORT_OPTIONS.map((opt) => {
            const active = opt.mode === mode;
            return (
              <button
                key={opt.mode}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onSelect(opt.mode);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs ${
                  active ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/60"
                }`}
              >
                <span>{opt.label}</span>
                {active ? <Check size={12} className="text-primary" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function TransferCardPopover({
  card,
  boards,
  groups,
  currentBoardId,
  onTransferred,
}: {
  card: BoardCard;
  boards: readonly BoardRecord[];
  groups: readonly BoardGroup[];
  currentBoardId: number | null;
  onTransferred: (targetBoard: BoardRecord) => Promise<void> | void;
}) {
  const desk = useDesk();
  const [open, setOpen] = useState(false);
  const { otherBoards, sections: groupedBoards, firstGroupedBoardId } = useMemo(
    () => groupBoardsForTransfer(boards, groups, currentBoardId),
    [boards, groups, currentBoardId],
  );
  const [targetBoardId, setTargetBoardId] = useState<number | null>(firstGroupedBoardId);
  const [targetColumns, setTargetColumns] = useState<BoardColumn[]>([]);
  const [targetColumnId, setTargetColumnId] = useState<number | null>(null);
  const [loadingCols, setLoadingCols] = useState(false);
  const [moving, setMoving] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const effectiveBoardId =
    targetBoardId !== null && otherBoards.some((b) => b.id === targetBoardId)
      ? targetBoardId
      : firstGroupedBoardId;

  useDismissLayer(
    `transfer-card-${card.id}`,
    DISMISS_PRIORITY.contextMenu,
    open,
    () => setOpen(false),
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && event.target instanceof Node && !ref.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (!open || effectiveBoardId === null) {
      return;
    }
    let cancelled = false;
    setLoadingCols(true);
    setTransferError(null);
    void desk
      .listColumns(effectiveBoardId)
      .then((cols) => {
        if (cancelled) return;
        const sorted = [...cols].sort((a, b) => a.position - b.position || a.id - b.id);
        setTargetColumns(sorted);
        setTargetColumnId(sorted[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setTargetColumns([]);
        setTargetColumnId(null);
        setTransferError(sanitizeDiagnosticsText(errorMessage(err)));
      })
      .finally(() => {
        if (!cancelled) setLoadingCols(false);
      });
    return () => {
      cancelled = true;
    };
  }, [desk, effectiveBoardId, open]);

  async function handleMove() {
    if (moving || effectiveBoardId === null || targetColumnId === null) {
      return;
    }
    const targetBoard = otherBoards.find((b) => b.id === effectiveBoardId);
    if (!targetBoard) {
      return;
    }
    setMoving(true);
    setTransferError(null);
    try {
      await desk.moveBoardCardToBoard(card.id, effectiveBoardId, targetColumnId);
      setOpen(false);
      await onTransferred(targetBoard);
    } catch (err: unknown) {
      setTransferError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setMoving(false);
    }
  }

  return (
    <div ref={ref} className="relative inline-flex">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Transfer to Board..."
        onClick={() => {
          setTransferError(null);
          setOpen((prev) => !prev);
        }}
        className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
      >
        <ArrowRightLeft size={12} strokeWidth={1.5} aria-hidden="true" />
        Transfer
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Transfer card to another board"
          className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-foreground">Transfer to Board</span>
            <button
              type="button"
              aria-label="Close transfer popover"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
          {otherBoards.length === 0 ? (
            <p className="rounded bg-muted/60 px-2.5 py-2 text-[11px] text-muted-foreground">
              Create another board to transfer cards
            </p>
          ) : (
            <div className="space-y-2">
              <div className="space-y-1">
                <label htmlFor={`transfer-board-${card.id}`} className="text-[11px] text-muted-foreground">
                  Target Board
                </label>
                <select
                  id={`transfer-board-${card.id}`}
                  disabled={moving}
                  value={effectiveBoardId ?? ""}
                  onChange={(e) => setTargetBoardId(Number(e.currentTarget.value))}
                  className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
                >
                  {groupedBoards.map((section) => (
                    <optgroup key={section.key} label={section.label}>
                      {section.boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor={`transfer-col-${card.id}`} className="text-[11px] text-muted-foreground">
                  Target Column
                </label>
                <select
                  id={`transfer-col-${card.id}`}
                  disabled={moving || loadingCols || targetColumns.length === 0}
                  value={targetColumnId ?? ""}
                  onChange={(e) => setTargetColumnId(Number(e.currentTarget.value))}
                  className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground disabled:opacity-50"
                >
                  {loadingCols ? (
                    <option value="">Loading columns...</option>
                  ) : targetColumns.length === 0 ? (
                    <option value="">No columns on board</option>
                  ) : (
                    targetColumns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              {transferError ? (
                <p role="alert" className="rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
                  {transferError}
                </p>
              ) : null}
              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={moving}
                  onClick={() => setOpen(false)}
                  className="rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={moving || loadingCols || effectiveBoardId === null || targetColumnId === null}
                  onClick={() => void handleMove()}
                  className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
                >
                  {moving ? "Moving..." : "Move Card"}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function ForgejoBadgePill({
  forgejoRef,
  status,
  onOpenUrl,
}: {
  forgejoRef: string;
  status: ForgejoRefStatus | undefined;
  onOpenUrl: (url: string) => void;
}) {
  if (status) {
    const label = formatForgejoStatusLabel(status);
    return (
      <button
        type="button"
        title={status.title}
        aria-label={`Open ${forgejoRef}: ${status.title}`}
        onClick={(event) => {
          event.stopPropagation();
          onOpenUrl(status.url);
        }}
        className={`inline-flex max-w-[160px] items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${forgejoStatusClasses(status)}`}
      >
        {status.is_pr && status.merged ? (
          <GitMerge size={11} className="shrink-0" aria-hidden="true" />
        ) : (
          <GitPullRequest size={11} className="shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">{label}</span>
      </button>
    );
  }
  return (
    <span
      title={forgejoRef}
      className="inline-flex max-w-[160px] items-center gap-1 rounded border border-border/70 bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
    >
      <GitPullRequest size={11} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{forgejoRef}</span>
    </span>
  );
}

function ForgejoRefEditor({
  cardTitle,
  initialRef,
  onSave,
}: {
  cardTitle: string;
  initialRef: string | null;
  onSave: (nextRef: string | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initialRef ?? "");
  const [busy, setBusy] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const normalizedDraft = draft.trim();
  const normalizedInitial = (initialRef ?? "").trim();
  const isDirty = normalizedDraft !== normalizedInitial;

  async function commit(nextValue: string | null) {
    if (busy) return;
    setBusy(true);
    setValidationError(null);
    try {
      await onSave(nextValue);
    } catch (err: unknown) {
      setValidationError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1 border-t border-border pt-2">
      <label className="block space-y-1">
        <span className="block font-medium text-muted-foreground">Forgejo Issue / PR</span>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            disabled={busy}
            maxLength={140}
            placeholder="owner/repo#123"
            aria-label={`Forgejo Issue or PR for ${cardTitle}`}
            aria-invalid={validationError !== null}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
              if (validationError !== null) {
                setValidationError(null);
              }
            }}
            onBlur={() => {
              if (isDirty) {
                void commit(normalizedDraft.length > 0 ? normalizedDraft : null);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (isDirty) {
                  void commit(normalizedDraft.length > 0 ? normalizedDraft : null);
                }
              }
            }}
            className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none disabled:opacity-50"
          />
          {isDirty ? (
            <button
              type="button"
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void commit(normalizedDraft.length > 0 ? normalizedDraft : null)}
              className="shrink-0 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
            >
              {busy ? "Saving…" : "Save"}
            </button>
          ) : null}
          {normalizedInitial.length > 0 || normalizedDraft.length > 0 ? (
            <button
              type="button"
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setDraft("");
                setValidationError(null);
                if (normalizedInitial.length > 0) {
                  void commit(null);
                }
              }}
              aria-label={`Clear Forgejo reference for ${cardTitle}`}
              className="shrink-0 rounded border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              Clear
            </button>
          ) : null}
        </div>
      </label>
      {validationError ? (
        <p role="alert" className="text-[11px] text-destructive">
          {validationError}
        </p>
      ) : null}
    </div>
  );
}

export function BoardsRoom() {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const { registerUndo } = useCommandUndo();
  const { paint } = useLook();
  const location = useLocation();
  const navigate = useNavigate();
  const openAgentDrawer = useOpenAgentDrawer();
  const columnSortById = useRoomUiSelector((s) => s.columnSortById);
  const recentlyTouchedCards = useRoomUiSelector((s) => s.recentlyTouchedCards);
  const { setColumnSort, touchRecentCard } = useRoomUiActions();

  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth <= 640 : false,
  );
  const [desktopPaneOpen, setDesktopPaneOpen] = useState(true);
  const [compactPaneOpen, setCompactPaneOpen] = useState(false);
  const compactPaneTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onResize = () => {
      const compact = window.innerWidth <= 640;
      setIsCompactViewport(compact);
      if (!compact) {
        setCompactPaneOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const closeCompactPane = useCallback(() => {
    setCompactPaneOpen(false);
    window.setTimeout(() => {
      compactPaneTriggerRef.current?.focus();
    }, 0);
  }, []);

  useDismissLayer(
    "boards-compact-pane",
    DISMISS_PRIORITY.agentDrawer,
    isCompactViewport && compactPaneOpen,
    closeCompactPane,
    { occludesWebview: true },
  );

  const [due, setDue] = useState<BoardCard[]>([]);
  const [view, setView] = useState<BoardView>(() => resolveViewFromSearch(location.search));
  useEffect(() => {
    setView(resolveViewFromSearch(location.search));
  }, [location.search]);
  const [titleQuery, setTitleQuery] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [roster, setRoster] = useState<AssigneeOption[]>([]);
  const [sortAxis, setSortAxis] = useState<BoardSort>("priority");
  const [sortDirection, setSortDirection] = useState<BoardSortDir>("asc");
  const [dateMode, setDateMode] = useState<BoardDateFilterMode>("any");
  const [dateDay, setDateDay] = useState("");
  const [swimlanesOpen, setSwimlanesOpen] = useState(false);
  const [focusedColumnId, setFocusedColumnId] = useState<number | null>(null);
  const [draggingCardId, setDraggingCardId] = useState<number | null>(null);

  const [dateStyle] = useState<DateStyle>(() => readDateStyle());
  const [military] = useState(() => readMilitaryTime());

  // Inline column & card drafts
  const [addingComposerKey, setAddingComposerKey] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState("");
  const [newCardDescription, setNewCardDescription] = useState("");
  const [newCardPriority, setNewCardPriority] = useState("");
  const [newCardAssignees, setNewCardAssignees] = useState<string[]>([]);
  const [newCardTemplateId, setNewCardTemplateId] = useState("");
  const [newCardSubmitting, setNewCardSubmitting] = useState(false);
  const [editingColumn, setEditingColumn] = useState<number | null>(null);
  const [columnDraft, setColumnDraft] = useState("");
  const columnInputRef = useRef<HTMLInputElement>(null);
  const committingColumnRef = useRef<number | null>(null);
  const closeColumnRafRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (closeColumnRafRef.current !== null) {
        cancelAnimationFrame(closeColumnRafRef.current);
      }
    },
    [],
  );
  const [newColumnOpen, setNewColumnOpen] = useState(false);
  const [newColumnName, setNewColumnName] = useState("");
  const [editColumnsOpen, setEditColumnsOpen] = useState(false);
  const [recentRailOpen, setRecentRailOpen] = useState(true);
  const [crossBoardCards, setCrossBoardCards] = useState<Record<number, BoardCard[]>>({});
  const [dropColumnId, setDropColumnId] = useState<number | null>(null);
  const [collapsedColumns, setCollapsedColumns] = useState<Record<number, boolean>>({});

  // Card Inspector slide-over state machine
  const [inspector, setInspector] = useState<InspectorState>(INITIAL_INSPECTOR_STATE);
  const panelId = inspector.panelId;
  const inspectorMode = inspector.mode;
  const editTitle = inspector.editTitle;
  const noteDraft = inspector.noteDraft;
  const externalUpdatePending = inspector.externalUpdatePending;
  const askAgentMenuOpen = inspector.askAgentMenuOpen;
  const panelIdRef = useRef<number | null>(panelId);
  panelIdRef.current = panelId;

  // Archive bulk selection
  const [archiveChecked, setArchiveChecked] = useState<number[]>([]);

  // Active-view card multi-select & marquee drag
  const [rawSelectedCardIds, setSelectedCardIds] = useState<ReadonlySet<number>>(() => new Set());
  const [selectionAnchor, setSelectionAnchor] = useState<SelectionAnchor | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState<{
    kind: "complete" | "archive";
    boardId: number;
    cardIds: number[];
    repeatingUndatedCount: number;
  } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const boardCanvasRef = useRef<HTMLDivElement | null>(null);
  const marqueeDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startContentX: number;
    startContentY: number;
    additive: boolean;
    baseSelection: ReadonlySet<number>;
    active: boolean;
  } | null>(null);
  const suppressCanvasClickRef = useRef(false);
  const hasOpenOverlay = useHasOpenOverlay();

  // Overlays & dialogs
  const [cursorId, setCursorId] = useState<number | null>(null);

  const {
    groups: boardGroups,
    boards: boardList,
    boardId,
    columns,
    cards,
    archived,
    loading: workspaceLoading,
    error,
    setColumns,
    setCards,
    setArchived,
    setError,
    refreshWorkspace,
  } = useBoardsWorkspace({
    search: location.search,
    locationState: location.state,
    onBoardSwitched: () => {
      setInspector((current) => closeInspector(current));
      setArchiveChecked([]);
      setSelectedCardIds(new Set());
      setSelectionAnchor(null);
      setBulkConfirm(null);
      setMarqueeRect(null);
      marqueeDragRef.current = null;
      setDiabloThreads({});
    },
    onDeepLinkCard: (deepCardId) => {
      setInspector((current) => selectInspectorCardId(current, deepCardId));
      setCursorId(deepCardId);
    },
  });

  const boardIdRef = useRef<number | null>(boardId);
  boardIdRef.current = boardId;
  const hasBlockingModal = useHasBlockingModal();
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<CardEventRecord[]>([]);
  const [diabloThreads, setDiabloThreads] = useState<Record<number, CardDiabloLine[]>>({});
  const [dispatchedIds, setDispatchedIds] = useState<Record<number, boolean>>({});
  const [diabloBusy, setDiabloBusy] = useState<number | null>(null);
  const [forgejoStatuses, setForgejoStatuses] = useState<Record<string, ForgejoRefStatus>>({});
  const forgejoRequestedRef = useRef<Set<string>>(new Set());

  const uniqueForgejoRefs = useMemo(() => extractUniqueForgejoRefs(cards), [cards]);

  useEffect(() => {
    let cancelled = false;
    const pendingRefs = selectPendingForgejoRefs(uniqueForgejoRefs, forgejoRequestedRef.current);
    if (pendingRefs.length === 0) {
      return;
    }
    const inFlight = new Set(pendingRefs);
    for (const ref of pendingRefs) {
      void desk
        .fetchForgejoRefStatus(ref)
        .then((status) => {
          inFlight.delete(ref);
          if (cancelled) return;
          setForgejoStatuses((current) => ({ ...current, [ref]: status }));
        })
        .catch(() => {
          inFlight.delete(ref);
          // Fall back cleanly to plain forgejo_ref pill without noisy toasts.
        });
    }
    return () => {
      cancelled = true;
      releaseInFlightForgejoRefs(forgejoRequestedRef.current, inFlight);
    };
  }, [desk, uniqueForgejoRefs]);

  const [queuePromptCard, setQueuePromptCard] = useState<BoardCard | null>(null);
  const [ask, setAsk] = useState<BoardConfirmRequest | null>(null);

  const boardNow = useRef<number | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const triggerCardRef = useRef<number | null>(null);

  boardNow.current = boardId;

  const openCard = [...(cards ?? []), ...archived].find((card) => card.id === panelId) ?? null;
  const checkboxQueueRef = useRef<Promise<void>>(Promise.resolve());
  const openCardDescRef = useRef<string>("");
  openCardDescRef.current = openCard?.description ?? "";

  const projection = useMemo(
    () =>
      computeBoardProjection({
        boardId,
        columns,
        cards,
        roster,
        view,
        titleQuery,
        dateMode,
        dateDay,
        assigneeFilter,
        sortAxis,
        sortDirection,
        columnSortById,
        swimlanesOpen,
        draggingCardId,
        focusedColumnId,
        collapsedColumns,
        openCard,
      }),
    [
      boardId,
      columns,
      cards,
      roster,
      view,
      titleQuery,
      dateMode,
      dateDay,
      assigneeFilter,
      sortAxis,
      sortDirection,
      columnSortById,
      swimlanesOpen,
      draggingCardId,
      focusedColumnId,
      collapsedColumns,
      openCard,
    ],
  );
  const {
    sheet,
    activeCards,
    completedCards,
    filteredCompletedCards,
    rosterBySlug,
    latestPulseIso,
    activeFocusedColumnId,
    swimlaneViews,
    openColumnCardIds,
    openColumnIndex,
    filter,
  } = projection;

  // Load assignee roster (agents + custom people/roles) and keep fresh on store-changed
  const refreshRoster = useCallback(() => {
    desk
      .listAssigneeRoster()
      .then((rows) => setRoster(rows))
      .catch(() => undefined);
  }, [desk]);

  useEffect(() => {
    refreshRoster();
    return desk.subscribe("store-changed", () => {
      refreshRoster();
    });
  }, [desk, refreshRoster]);

  // Sync Card Inspector drafts without clobbering active dirty edits on background refresh
  useEffect(() => {
    if (!openCard && panelId !== null && cards !== null) {
      pushToast("This card was removed externally.", "info");
    }
    setInspector((current) => syncInspectorWithCard(current, openCard, cards !== null).state);
  }, [openCard?.id, openCard?.title, openCard?.description, panelId, cards, pushToast]);

  // Reset to Preview when opening a card; focus title when entering Edit; restore card focus on close
  const closePanel = useCallback(() => {
    const returnId = triggerCardRef.current;
    setInspector((current) => closeInspector(current));
    if (returnId !== null) {
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-card="${returnId}"]`);
        el?.focus();
      }, 0);
    }
  }, []);

  useEffect(() => {
    if (panelId !== null) {
      triggerCardRef.current = panelId;
    }
  }, [panelId]);

  useEffect(() => {
    if (panelId !== null && inspectorMode === "edit") {
      window.setTimeout(() => {
        titleInputRef.current?.focus();
      }, 0);
    }
  }, [panelId, inspectorMode]);

  // Register overlays on Shell's deterministic Esc dismiss stack
  const closeAskAgentMenu = useCallback(
    () => setInspector((current) => ({ ...current, askAgentMenuOpen: false })),
    [],
  );
  const clearSelection = useCallback(() => {
    setSelectedCardIds(new Set());
    setSelectionAnchor(null);
  }, []);

  const abortMarquee = useCallback(() => {
    marqueeDragRef.current = null;
    setMarqueeRect(null);
  }, []);

  useEffect(() => {
    if (view !== "active") {
      clearSelection();
      setBulkConfirm(null);
      abortMarquee();
    }
  }, [abortMarquee, clearSelection, view]);

  const activeCardIds = useMemo(
    () =>
      new Set(
        (cards ?? [])
          .filter((c) => c.completed_at === null && c.archived_at === null)
          .map((c) => c.id),
      ),
    [cards],
  );
  const selectedCardIds = useMemo(
    () => pruneSelection(rawSelectedCardIds, activeCardIds),
    [activeCardIds, rawSelectedCardIds],
  );

  useEffect(() => {
    if (marqueeRect === null) {
      return;
    }
    const onBlur = () => abortMarquee();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [abortMarquee, marqueeRect]);

  useDismissLayer("ask-agent-menu", DISMISS_PRIORITY.contextMenu, askAgentMenuOpen, closeAskAgentMenu);
  useDismissLayer("card-inspector", DISMISS_PRIORITY.cardDetailPane, panelId !== null, closePanel);
  useDismissLayer(
    "card-selection",
    DISMISS_PRIORITY.cardSelection,
    view === "active" && selectedCardIds.size > 0,
    clearSelection,
  );
  useDismissLayer(
    "marquee-drag",
    DISMISS_PRIORITY.blockingModal,
    marqueeRect !== null,
    abortMarquee,
  );

  // Publish active card scope to Agent Drawer (dirty: false so shell doesn't duplicate inspector banner)
  usePublishScope(
    openCard === null
      ? null
      : {
          scopeType: "card",
          scopeId: String(openCard.id),
          label: openCard.title,
          dirty: false,
        },
  );

  // Due reminders for current board
  useEffect(() => {
    if (boardId === null) {
      return;
    }
    desk
      .dueBoardCards(localNow())
      .then((rows) => {
        if (boardNow.current === boardId) {
          setDue(rows.filter((card) => card.board_id === boardId));
        }
      })
      .catch(() => undefined);
  }, [boardId, cards, desk]);

  const openCardRevisionKey = useMemo(() => {
    if (!openCard) {
      return "";
    }
    return [
      openCard.id,
      openCard.column_id,
      openCard.position,
      openCard.title,
      openCard.description ?? "",
      openCard.card_type,
      openCard.card_date ?? "",
      openCard.at_time ?? "",
      openCard.completed_at ?? "",
      openCard.archived_at ?? "",
      openCard.diablo_marked_at ?? "",
      openCard.remind_minutes ?? "",
      openCard.cadence ?? "",
      openCard.assignee ?? "",
      openCard.assignees.join(","),
      openCard.priority ?? "",
      openCard.forgejo_ref ?? "",
      openCard.agent_pulse ?? "",
      openCard.pulse_note ?? "",
      openCard.pulse_updated_at ?? "",
    ].join("\0");
  }, [openCard]);

  // Card activity history & Diablo thread when inspector opens or the open card changes
  useEffect(() => {
    if (panelId === null) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    desk
      .listCardEvents(panelId)
      .then((rows) => {
        if (!cancelled) {
          setHistory(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHistory([]);
        }
      });
    desk
      .listCardDiabloLines(panelId)
      .then((lines) => {
        if (!cancelled) {
          setDiabloThreads((current) => ({ ...current, [panelId]: lines }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [panelId, openCardRevisionKey, desk]);

  function switchView(nextView: BoardView) {
    setView(nextView);
    void navigate(
      { pathname: "/boards", search: buildViewSearch(location.search, nextView) },
      { replace: true },
    );
  }

  const recentBoardIdsKey = useMemo(
    () => collectCrossBoardIdsKey(recentlyTouchedCards, boardId, boardList),
    [recentlyTouchedCards, boardId, boardList],
  );

  useEffect(() => {
    if (!recentBoardIdsKey) {
      return;
    }
    const targetIds = recentBoardIdsKey
      .split(",")
      .map((s) => Number(s))
      .filter((n) => Number.isSafeInteger(n) && n > 0);
    if (targetIds.length === 0) {
      return;
    }
    let cancelled = false;
    void Promise.all(
      targetIds.map((bId) =>
        desk
          .listBoardCards(bId)
          .then((list): readonly [number, BoardCard[]] => [bId, list])
          .catch((): readonly [number, BoardCard[]] => [bId, []]),
      ),
    ).then((pairs) => {
      if (cancelled) return;
      setCrossBoardCards((prev) => {
        const next = { ...prev };
        for (const [bId, list] of pairs) {
          next[bId] = list;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [desk, recentBoardIdsKey]);

  const resolvedRecentCards = useMemo(
    () =>
      resolveRecentCards(
        recentlyTouchedCards,
        boardList,
        boardId,
        cards,
        crossBoardCards,
      ),
    [boardList, boardId, cards, crossBoardCards, recentlyTouchedCards],
  );

  function openPanel(card: BoardCard) {
    setInspector((current) => openInspectorCard(current, card));
    touchRecentCard(card.board_id, card.id);
  }

  function openTopCardComposer(composerKey: string) {
    if (addingComposerKey === composerKey) {
      setAddingComposerKey(null);
      return;
    }
    setAddingComposerKey(composerKey);
    setNewCardTitle("");
    setNewCardDescription("");
    setNewCardPriority("");
    setNewCardAssignees([]);
    setNewCardTemplateId("");
  }

  function closeTopCardComposer() {
    setAddingComposerKey(null);
    setNewCardTitle("");
    setNewCardDescription("");
    setNewCardPriority("");
    setNewCardAssignees([]);
    setNewCardTemplateId("");
  }

  async function addCard(columnId: number) {
    if (boardId === null || newCardSubmitting) return;
    const draft = validateNewCardDraft({
      title: newCardTitle,
      description: newCardDescription,
      priorityRaw: newCardPriority,
      assignees: newCardAssignees,
    });
    if (!draft.ok) {
      if (draft.error) {
        setError(draft.error);
      }
      return;
    }
    setNewCardSubmitting(true);
    setError(null);
    try {
      const next = await desk.addBoardCardWithDetails(
        boardId,
        columnId,
        draft.title,
        draft.description,
        draft.priority,
        draft.assignees,
      );
      setCards(next);
      closeTopCardComposer();
      const created = next
        .filter((c) => c.column_id === columnId)
        .reduce<BoardCard | null>((best, card) => (!best || card.id > best.id ? card : best), null);
      if (created) {
        touchRecentCard(boardId, created.id);
        registerUndo({
          label: `Added card "${created.title}"`,
          undo: async () => {
            await archive(created.id, true);
          },
        });
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setNewCardSubmitting(false);
    }
  }

  async function saveTitle(id: number) {
    const trimmed = editTitle.trim();
    if (!openCard) return;
    if (trimmed.length === 0) {
      setInspector((current) => ({ ...current, editTitle: openCard.title }));
      return;
    }
    if (trimmed === openCard.title) return;
    setSaving(true);
    setError(null);
    try {
      setCards(await desk.updateBoardCard(id, trimmed));
      touchRecentCard(openCard.board_id, openCard.id);
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function saveDescription(id: number) {
    if (!openCard || noteDraft === (openCard.description ?? "")) return;
    setError(null);
    try {
      setCards(await desk.setBoardCardDescription(id, noteDraft));
      touchRecentCard(openCard.board_id, openCard.id);
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function placeCardWithDrop(
    cardId: number,
    sourceSwimId: string,
    columnId: number,
    dropIndex: number | null,
    targetSwimId: string,
    isAll: boolean,
  ) {
    const plan = planCardPlacement({
      cards: cards ?? [],
      cardId,
      sourceSwimId,
      columnId,
      dropIndex,
      targetSwimId,
      isAll,
      sortAxis,
      sortDirection,
    });
    if (!plan) {
      return;
    }

    setError(null);
    try {
      setCards(
        await desk.placeBoardCardWithAssignees(
          plan.cardId,
          plan.columnId,
          plan.dropIndex,
          plan.assignees,
          plan.priorityPatch,
          plan.shiftedPriorities,
        ),
      );
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function handleColumnDrop(
    raw: string,
    targetColumnId: number,
    targetSwimId: string,
    isAll: boolean,
  ) {
    const resolution = resolveColumnDrop(raw, targetColumnId, sheet, targetSwimId, isAll);
    if (!resolution) {
      return;
    }
    if (resolution.kind === "move-column") {
      void moveColumn(resolution.movingColumnId, resolution.targetIndex);
      return;
    }
    void placeCardWithDrop(
      resolution.cardId,
      resolution.sourceSwimId,
      resolution.columnId,
      resolution.dropIndex,
      resolution.targetSwimId,
      resolution.isAll,
    );
  }

  async function setCardAssignees(id: number, assignees: string[]) {
    setError(null);
    try {
      setCards(await desk.setBoardCardAssignees(id, assignees));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function handleCreateCustomAssignee(
    displayName: string,
    kind: "person" | "role",
  ): Promise<AssigneeOption | null> {
    const created = await desk.createBoardAssignee(displayName, kind);
    const nextRoster = await desk.listAssigneeRoster();
    setRoster(nextRoster);
    return (
      nextRoster.find((opt) => opt.slug.toLowerCase() === created.slug.toLowerCase()) ?? {
        slug: created.slug,
        display_name: created.display_name,
        kind: created.kind,
        agent_id: null,
        custom_id: created.id,
      }
    );
  }

  async function handleDeleteCustomAssignee(customId: number) {
    setError(null);
    try {
      await desk.deleteBoardAssignee(customId);
      refreshRoster();
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function handleToggleChecklist(lineIndex: number, checked: boolean) {
    if (!openCard) {
      return;
    }
    const targetCardId = openCard.id;
    checkboxQueueRef.current = checkboxQueueRef.current
      .then(async () => {
        const currentMd = openCardDescRef.current;
        const nextMd = toggleMarkdownCheckboxAtLine(currentMd, lineIndex, checked);
        if (nextMd === currentMd) {
          return;
        }
        openCardDescRef.current = nextMd;
        const nextCards = await desk.setBoardCardDescription(targetCardId, nextMd);
        setCards(nextCards);
      })
      .catch((err: unknown) => {
        setError(errorMessage(err));
      });
  }

  async function handlePinToFocus(cardId: number) {
    setError(null);
    try {
      await desk.setFocusPinnedCard(cardId);
      pushToast("Pinned to Focus.", "success");
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function moveColumn(id: number, index: number) {
    setError(null);
    try {
      setColumns(await desk.moveColumn(id, index));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function createColumn() {
    if (boardId === null) return;
    const name = newColumnName.trim();
    if (name.length === 0) return;
    setError(null);
    try {
      setColumns(await desk.createColumn(boardId, name));
      setNewColumnName("");
      setNewColumnOpen(false);
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function closeColumnEditorDeferred(id: number) {
    if (closeColumnRafRef.current !== null) {
      cancelAnimationFrame(closeColumnRafRef.current);
    }
    closeColumnRafRef.current = requestAnimationFrame(() => {
      closeColumnRafRef.current = null;
      setEditingColumn((current) => (current === id ? null : current));
      if (committingColumnRef.current === id) {
        committingColumnRef.current = null;
      }
    });
  }

  async function renameColumn(id: number) {
    const gate = beginColumnRenameCommit(committingColumnRef.current, id);
    if (!gate.allowed) {
      return;
    }
    committingColumnRef.current = gate.nextInFlightId;
    columnInputRef.current?.blur();
    const name = columnDraft.trim();
    if (name.length === 0) {
      closeColumnEditorDeferred(id);
      return;
    }
    setError(null);
    try {
      setColumns(await desk.renameColumn(id, name));
      closeColumnEditorDeferred(id);
    } catch (err: unknown) {
      committingColumnRef.current = null;
      setError(errorMessage(err));
    }
  }

  async function removeColumn(id: number) {
    setError(null);
    try {
      setColumns(await desk.deleteColumn(id));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function handleSetColumnAccent(columnId: number, accentId: ColumnAccentId) {
    const wire = columnAccentToWire(accentId);
    const prevColumns = columns;
    setColumns((cur) =>
      cur.map((col) => (col.id === columnId ? { ...col, accent: wire } : col)),
    );
    try {
      const updated = await desk.setColumnAccent(columnId, wire);
      setColumns(updated);
    } catch (err: unknown) {
      setColumns(prevColumns);
      pushToast(
        `Could not update column accent: ${sanitizeDiagnosticsText(errorMessage(err))}`,
        "error",
      );
    }
  }

  async function setCompleted(id: number, completed: boolean, skipUndoToast = false) {
    const card = (cards ?? []).find((item) => item.id === id);
    const prevCompleted = card ? card.completed_at !== null : !completed;
    if (completed && card && card.cadence !== null && card.card_date === null) {
      setError("This card repeats and has no date, so completing it finishes it.");
    } else {
      setError(null);
    }
    const startBoardId = boardId;
    const nextAfterComplete =
      panelId === id && view === "active" && completed
        ? pickCardAfterRemoval(openColumnCardIds, id)
        : undefined;
    try {
      const nextCards = await desk.setBoardCardCompleted(id, completed);
      setCards(nextCards);
      if (!skipUndoToast && card) {
        registerUndo({
          label: completed ? `Completed "${card.title}"` : `Reopened "${card.title}"`,
          undo: async () => {
            await setCompleted(id, prevCompleted, true);
          },
        });
      }
      const postAction = resolvePostCompletionPanelAction({
        completedCardId: id,
        currentPanelId: panelIdRef.current,
        startBoardId,
        currentBoardId: boardIdRef.current,
        nextAfterComplete,
        nextCards,
        filter,
      });
      if (postAction.kind === "select") {
        setInspector((current) => selectInspectorCardId(current, postAction.cardId));
      } else if (postAction.kind === "close") {
        closePanel();
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function archive(id: number, skipUndoToast = false) {
    if (boardId === null) return;
    const targetCard = (cards ?? []).find((item) => item.id === id);
    setError(null);
    try {
      const next = await desk.archiveBoardCard(id);
      setCards(next);
      setArchived(await desk.listArchivedBoardCards(boardId));
      if (panelId === id) {
        closePanel();
      }
      if (!skipUndoToast) {
        registerUndo({
          label: `Archived "${targetCard?.title ?? `card #${id}`}"`,
          undo: async () => {
            await restore(id);
          },
        });
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function restore(id: number) {
    if (boardId === null) return;
    setError(null);
    try {
      const next = await desk.restoreBoardCard(id);
      setCards(next);
      setArchived(await desk.listArchivedBoardCards(boardId));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function removeCard(id: number) {
    if (boardId === null) return;
    setError(null);
    try {
      await desk.deleteBoardCard(id);
      setArchived(await desk.listArchivedBoardCards(boardId));
      setArchiveChecked((current) => pruneArchiveSelection(current, id));
      if (panelId === id) {
        closePanel();
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function removeMany(ids: number[]) {
    if (boardId === null) return;
    setError(null);
    try {
      for (const id of ids) {
        await desk.deleteBoardCard(id);
      }
      setArchived(await desk.listArchivedBoardCards(boardId));
      setArchiveChecked([]);
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setDate(id: number, day: string) {
    const cardDate = day.length > 0 ? day : null;
    setError(null);
    try {
      const next = await desk.setBoardCardDate(id, cardDate);
      setCards(next);
      const updated = next.find((item) => item.id === id);
      if (shouldPromptQueueForDiablo(updated, cardDate, readDiabloDatePrompt(localStorage))) {
        if (updated) {
          setQueuePromptCard(updated);
        }
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setTime(id: number, at: string) {
    setError(null);
    try {
      setCards(await desk.setBoardCardTime(id, at.length > 0 ? at : null));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setType(id: number, cardType: "simple" | "advanced") {
    setError(null);
    try {
      setCards(await desk.setBoardCardType(id, cardType));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setPriority(id: number, priority: number | null) {
    setError(null);
    try {
      setCards(await desk.setBoardCardPriority(id, priority));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setCadence(id: number, cadence: BoardCard["cadence"]) {
    setError(null);
    try {
      setCards(await desk.setBoardCardCadence(id, cadence));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setReminder(id: number, minutes: string) {
    const validated = validateReminderLead(minutes);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setError(null);
    try {
      setCards(await desk.setBoardCardReminder(id, validated.leadMinutes));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setForgejoRef(id: number, forgejoRef: string | null) {
    const updated = await desk.setBoardCardForgejoRef(id, forgejoRef);
    invalidateForgejoRef(forgejoRequestedRef.current, updated.forgejo_ref);
    setCards((current) =>
      current ? current.map((item) => (item.id === updated.id ? updated : item)) : current,
    );
  }

  async function markForDiablo(id: number, marked: boolean) {
    setError(null);
    try {
      setCards(await desk.setBoardCardDiabloMark(id, marked));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function confirmDiablo(id: number) {
    if (diabloBusy !== null) return;
    setError(null);
    setDiabloBusy(id);
    try {
      const lines = await desk.confirmDiabloCard(id);
      setDiabloThreads((current) => ({ ...current, [id]: lines }));
      setDispatchedIds((current) => ({ ...current, [id]: true }));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setDiabloBusy(null);
    }
  }

  async function dismissReminder(id: number) {
    setError(null);
    try {
      setCards(await desk.dismissBoardCardReminder(id));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function cardContextActions(card: BoardCard): DeskContextAction[] {
    const deskLink = formatEntityLink({ kind: "card", id: card.id });
    return [
      {
        id: "copy-link",
        label: "Copy Desk Link",
        onSelect: () => {
          void navigator.clipboard?.writeText(deskLink);
          pushToast(`Copied ${deskLink}`, "info");
        },
      },
      {
        id: "pin-focus",
        label: "Pin to Focus",
        onSelect: () => {
          void desk.setFocusPinnedCard(card.id).then(
            () => pushToast(`Pinned "${card.title}" to Focus.`, "success"),
            (err: unknown) => pushToast(errorMessage(err), "error"),
          );
        },
      },
      {
        id: "send-hermes",
        label: "Send to Hermes",
        onSelect: () => {
          openAgentDrawer(
            `Help me with board card ${deskLink} ("${card.title}"):\n${card.description ?? ""}`.trim(),
          );
        },
      },
      {
        id: "archive-card",
        label: "Archive card",
        destructive: true,
        onSelect: () => {
          void archive(card.id);
        },
      },
    ];
  }

  const applyBulkUpdate = useCallback(
    async (
      targetBoardId: number,
      cardIds: number[],
      patch: BulkCardPatch,
      label: string,
      clearAfter: boolean,
    ) => {
      if (cardIds.length === 0) {
        return;
      }
      setBulkBusy(true);
      try {
        const res = await desk.bulkUpdateBoardCards(targetBoardId, cardIds, patch);
        if (boardIdRef.current === targetBoardId) {
          setCards(res.cards);
          if (clearAfter) {
            clearSelection();
          }
          if (
            (patch.kind === "archive" || (patch.kind === "set_completed" && patch.completed)) &&
            panelIdRef.current !== null &&
            cardIds.includes(panelIdRef.current)
          ) {
            closePanel();
          }
        }
        const suffix =
          res.skipped_count > 0 ? ` (${res.skipped_count} unchanged)` : "";
        pushToast(
          `Updated ${res.updated_count} card${res.updated_count === 1 ? "" : "s"} — ${label}${suffix}.`,
          "success",
        );
      } catch (err: unknown) {
        if (boardIdRef.current === targetBoardId) {
          setError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      } finally {
        setBulkBusy(false);
      }
    },
    [clearSelection, closePanel, desk, pushToast, setCards, setError],
  );

  // Board-local shortcuts (Ctrl+K, ?, Ctrl+Z, and Esc are handled globally by Shell)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const activeEl = document.activeElement;
      const focusInDrawerOrInspector =
        activeEl instanceof Element &&
        activeEl.closest("[data-agent-drawer], [data-card-inspector]") !== null;
      const action = resolveBoardKeyAction({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        isEditable: isEditableKeyboardEvent(event),
        panelId,
        inspectorMode,
        openColumnCardIds,
        hasConfirmDialog: ask !== null || bulkConfirm !== null,
        hasQueuePrompt: queuePromptCard !== null,
        hasBlockingModal: hasBlockingModal(),
        view,
        hasOpenOverlay: hasOpenOverlay(),
        focusInDrawerOrInspector,
      });
      if (action === "focus-filter") {
        event.preventDefault();
        filterRef.current?.focus();
      } else if (action === "select-all") {
        event.preventDefault();
        const visibleIds = new Set<number>();
        for (const swimView of swimlaneViews) {
          for (const colView of swimView.columns) {
            if (colView.isCollapsed) {
              continue;
            }
            for (const card of colView.cards) {
              visibleIds.add(card.id);
            }
          }
        }
        setSelectedCardIds(visibleIds);
      } else if (action === "enter-edit") {
        event.preventDefault();
        setInspector((current) => setInspectorModeTransition(current, "edit"));
      } else if (action === "prev-card" || action === "next-card") {
        event.preventDefault();
        const nextId = navigateInspectorAdjacent(
          inspector,
          openColumnCardIds,
          openCard,
          action === "prev-card" ? -1 : 1,
        );
        if (nextId !== null) {
          setInspector((current) => selectInspectorCardId(current, nextId));
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    ask,
    bulkConfirm,
    hasBlockingModal,
    hasOpenOverlay,
    inspector,
    inspectorMode,
    openCard,
    openColumnCardIds,
    panelId,
    queuePromptCard,
    swimlaneViews,
    view,
  ]);

  const panelLines = openCard ? (diabloThreads[openCard.id] ?? []) : [];
  const panelLatestDiablo = [...panelLines].reverse().find((l) => l.role !== "user") ?? null;
  const panelQueued = openCard !== null && openCard.diablo_marked_at !== null;
  const panelDispatched = openCard !== null && (dispatchedIds[openCard.id] || panelLines.length > 0);
  const panelThinking = openCard !== null && diabloBusy === openCard.id;
  const panelArchived = openCard !== null && openCard.archived_at !== null;

  const activeBoard = boardList.find((b) => b.id === boardId) ?? null;

  const desktopPaneToggle = (
    <button
      type="button"
      className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--desk-radius)*0.6)] text-muted-foreground hover:bg-accent hover:text-foreground"
      aria-expanded={desktopPaneOpen}
      aria-label={desktopPaneOpen ? "Collapse board list" : "Expand board list"}
      onClick={() => setDesktopPaneOpen((current) => !current)}
    >
      {desktopPaneOpen ? (
        <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <PanelLeft size={16} strokeWidth={1.5} aria-hidden="true" />
      )}
    </button>
  );

  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Desktop Boards Rail */}
      {!isCompactViewport ? (
        <aside
          className={
            desktopPaneOpen
              ? "flex w-56 shrink-0 flex-col border-r border-border bg-card/70"
              : "flex w-10 shrink-0 flex-col items-center border-r border-border bg-card/70 py-2"
          }
          aria-label="Boards"
        >
          {desktopPaneOpen ? (
            <BoardPane
              corner={desktopPaneToggle}
              groups={boardGroups}
              boards={boardList}
              onMutated={() => refreshWorkspace()}
            />
          ) : (
            desktopPaneToggle
          )}
        </aside>
      ) : null}

      {/* Compact (<= 640px) Boards Drawer */}
      {isCompactViewport && compactPaneOpen ? (
        <>
          <div
            className="fixed inset-0 z-30 bg-background/50 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={closeCompactPane}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Boards"
            className="fixed inset-y-0 left-0 z-40 flex w-64 max-w-[85vw] flex-col border-r border-border bg-card shadow-xl"
          >
            <BoardPane
              groups={boardGroups}
              boards={boardList}
              onMutated={() => refreshWorkspace()}
              onBoardSelected={closeCompactPane}
              corner={
                <button
                  type="button"
                  aria-label="Close board list"
                  onClick={closeCompactPane}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--desk-radius)*0.6)] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X size={15} strokeWidth={1.5} aria-hidden="true" />
                </button>
              }
            />
          </aside>
        </>
      ) : null}

    <main className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Unified Board Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/60 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          {isCompactViewport ? (
            <button
              ref={compactPaneTriggerRef}
              type="button"
              aria-expanded={compactPaneOpen}
              aria-label="Open board list"
              onClick={() => setCompactPaneOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <PanelLeft size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Boards</span>
            </button>
          ) : null}
        <div
          className="inline-flex rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background p-0.5"
          role="tablist"
          aria-label="Board views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === "active"}
            className={`rounded-[calc(var(--desk-radius)*0.45)] px-2.5 py-1 font-medium transition-colors ${
              view === "active"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => switchView("active")}
          >
            Active ({activeCards.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "completed"}
            className={`rounded-[calc(var(--desk-radius)*0.45)] px-2.5 py-1 font-medium transition-colors ${
              view === "completed"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => switchView("completed")}
          >
            Completed ({completedCards.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "archive"}
            className={`inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.45)] px-2.5 py-1 font-medium transition-colors ${
              view === "archive"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => switchView("archive")}
          >
            <Archive size={12} strokeWidth={1.5} aria-hidden="true" />
            Archive ({archived.length})
          </button>
        </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search
              size={13}
              className="pointer-events-none absolute left-2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={filterRef}
              value={titleQuery}
              onChange={(event) => setTitleQuery(event.currentTarget.value)}
              placeholder="Filter titles (/)"
              aria-label="Filter by title"
              className="w-40 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background py-1 pr-2 pl-7 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="inline-flex items-center gap-1">
            <select
              aria-label="Sort cards by"
              value={sortAxis}
              onChange={(event) => setSortAxis(parseSortAxis(event.currentTarget.value))}
              className="rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 py-1 text-xs text-foreground"
            >
              <option value="priority">Sort: Priority</option>
              <option value="date">Sort: Date</option>
              <option value="title">Sort: Title</option>
            </select>
            <button
              type="button"
              aria-label={sortDirection === "asc" ? "Ascending sort" : "Descending sort"}
              title={sortDirection === "asc" ? "Ascending" : "Descending"}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background hover:bg-accent"
              onClick={() => setSortDirection((d) => (d === "asc" ? "desc" : "asc"))}
            >
              {sortDirection === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
            </button>
          </div>

          {sortAxis === "date" ? (
            <div className="inline-flex items-center gap-1">
              <select
                aria-label="Filter by date"
                value={dateMode}
                onChange={(event) => setDateMode(parseDateFilterMode(event.currentTarget.value))}
                className="rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 py-1 text-xs"
              >
                <option value="any">Any date</option>
                <option value="on">On</option>
                <option value="before">Before</option>
                <option value="after">After</option>
                <option value="empty">No date</option>
              </select>
              {dateMode === "on" || dateMode === "before" || dateMode === "after" ? (
                <input
                  type="date"
                  aria-label="Filter date"
                  value={dateDay}
                  onChange={(event) => setDateDay(event.currentTarget.value)}
                  className="rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 py-1 text-xs"
                />
              ) : null}
            </div>
          ) : null}

          <select
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(event) => setAssigneeFilter(event.currentTarget.value)}
            className="max-w-[150px] rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 py-1 text-xs text-foreground"
          >
            <option value="">All assignees</option>
            <option value={UNASSIGNED_FILTER_VALUE}>Unassigned</option>
            {roster.map((opt) => (
              <option key={opt.slug} value={opt.slug}>
                {opt.kind === "agent" ? `Agent: ${opt.display_name}` : opt.display_name}
              </option>
            ))}
          </select>

          <button
            type="button"
            aria-pressed={swimlanesOpen}
            className={`inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border px-2.5 py-1 font-medium transition-colors ${
              swimlanesOpen
                ? "border-primary bg-accent text-accent-foreground"
                : "border-border bg-background text-foreground hover:bg-accent"
            }`}
            onClick={() => setSwimlanesOpen((open) => !open)}
          >
            <Columns3 size={13} strokeWidth={1.5} aria-hidden="true" />
            Swimlanes
          </button>

          {latestPulseIso ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-[calc(var(--desk-radius)*0.6)] border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary"
              title={`Last agent pulse: ${latestPulseIso}`}
            >
              <Activity size={12} aria-hidden="true" />
              Live Mirror · {formatRelativeAgo(latestPulseIso)}
            </span>
          ) : null}

          {activeBoard ? (
            <div className="inline-flex items-center overflow-hidden rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background">
              <button
                type="button"
                title="Ask Hermes to mirror its live Kanban workflow onto this board"
                onClick={() =>
                  openAgentDrawer(buildHermesMirrorPrompt(activeBoard, sheet))
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-xs text-foreground hover:bg-accent"
              >
                <Bot size={13} strokeWidth={1.5} aria-hidden="true" />
                Mirror
              </button>
              <button
                type="button"
                aria-label="Copy Hermes mirror prompt"
                title="Copy Hermes mirror prompt"
                onClick={() => {
                  const prompt = buildHermesMirrorPrompt(activeBoard, sheet);
                  void navigator.clipboard
                    .writeText(prompt)
                    .then(() => pushToast("Mirror prompt copied.", "success"))
                    .catch(() => setError("Could not copy mirror prompt."));
                }}
                className="border-l border-border px-1.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Copy size={12} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {view === "active" && activeBoard ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2.5 py-1 font-medium text-foreground hover:bg-accent"
              onClick={() => setEditColumnsOpen(true)}
            >
              <SlidersHorizontal size={13} strokeWidth={1.5} aria-hidden="true" />
              Edit Columns
            </button>
          ) : null}

          {view === "active" ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-primary px-2.5 py-1 font-medium text-primary-foreground"
              onClick={() => setNewColumnOpen(true)}
            >
              <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
              Column
            </button>
          ) : null}
        </div>
      </header>

      {resolvedRecentCards.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 bg-muted/20 px-4 py-1.5 text-[11px]">
          <button
            type="button"
            aria-expanded={recentRailOpen}
            onClick={() => setRecentRailOpen((open) => !open)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {recentRailOpen ? (
              <ChevronDown size={12} aria-hidden="true" />
            ) : (
              <ChevronRight size={12} aria-hidden="true" />
            )}
            <Clock size={11} aria-hidden="true" />
            Recent ({resolvedRecentCards.length})
          </button>
          {recentRailOpen
            ? resolvedRecentCards.map((item) => (
                <button
                  key={`${item.boardId}:${item.cardId}`}
                  type="button"
                  onClick={() => {
                    if (item.boardId === boardId) {
                      const localCard = (cards ?? []).find((c) => c.id === item.cardId);
                      if (localCard) {
                        openPanel(localCard);
                        return;
                      }
                    }
                    void navigate(`/boards?board=${item.boardId}&card=${item.cardId}`);
                  }}
                  className="inline-flex max-w-[220px] items-center gap-1 truncate rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-foreground transition-colors hover:border-primary/50 hover:bg-accent"
                  title={`${item.boardName} · ${item.title}`}
                >
                  <span className="truncate font-medium">{item.title}</span>
                  {item.boardId !== boardId ? (
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      · {item.boardName}
                    </span>
                  ) : null}
                </button>
              ))
            : null}
        </div>
      ) : null}

      {error ? (
        <div
          className="flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
          role="alert"
        >
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      ) : null}

      {due.length > 0 ? (
        <section
          className="flex flex-wrap items-center gap-2 border-b border-border bg-accent/40 px-4 py-1.5 text-xs"
          aria-label="Due reminders"
        >
          <Bell size={13} className="text-primary" aria-hidden="true" />
          <span className="font-medium">Due:</span>
          {due.map((card) => (
            <span
              key={card.id}
              className="inline-flex items-center gap-1.5 rounded border border-border bg-card px-2 py-0.5"
            >
              <button
                type="button"
                className="font-medium hover:underline"
                onClick={() => openPanel(card)}
              >
                {card.title}
              </button>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => void dismissReminder(card.id)}
              >
                Dismiss
              </button>
            </span>
          ))}
        </section>
      ) : null}

      {/* Main Content Stage */}
      <div
        className={
          view === "active" && !swimlanesOpen
            ? "flex min-h-0 flex-1 flex-col overflow-hidden"
            : "min-h-0 flex-1 overflow-auto"
        }
      >
        {(workspaceLoading || cards === null) && error === null ? (
          <div className="flex h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Opening board…
          </div>
        ) : boardId === null ? (
          <div className="relative flex h-64 flex-col items-center justify-center gap-2 overflow-hidden p-6 text-center text-xs text-muted-foreground">
            <FactionWatermark paint={paint} roomId="boards" />
            <Columns3 size={24} className="relative z-10 opacity-40" aria-hidden="true" />
            <p className="relative z-10 font-medium text-foreground">No boards yet</p>
            <p className="relative z-10 max-w-xs">
              Create a board in the Boards list to start organizing columns and cards.
            </p>
          </div>
        ) : view === "archive" ? (
          <section className="mx-auto max-w-3xl space-y-3 p-4" aria-label="Archive">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  className="rounded border border-border bg-card px-2.5 py-1 hover:bg-accent"
                  disabled={archived.length === 0}
                  onClick={() =>
                    setArchiveChecked((cur) => toggleAllArchiveSelection(cur, archived))
                  }
                >
                  {archiveChecked.length === archived.length && archived.length > 0
                    ? "Clear selection"
                    : "Select all"}
                </button>
                <button
                  type="button"
                  disabled={archiveChecked.length === 0}
                  className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-destructive disabled:opacity-40"
                  onClick={() => setAsk({ kind: "delete-many", ids: [...archiveChecked] })}
                >
                  Delete selected ({archiveChecked.length})
                </button>
              </div>
              <span className="text-xs text-muted-foreground">
                Archived cards stay safe until permanently deleted.
              </span>
            </div>

            {archived.length === 0 ? (
              <p className="rounded-[var(--desk-radius)] border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                Archive is empty.
              </p>
            ) : (
              <ul className="space-y-2">
                {archived.map((card) => (
                  <li
                    key={card.id}
                    className="flex items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-xs"
                  >
                    <label className="flex min-w-0 flex-1 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={archiveChecked.includes(card.id)}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setArchiveChecked((cur) =>
                            toggleArchiveSelection(cur, card.id, checked),
                          );
                        }}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">{card.title}</div>
                        {card.description ? (
                          <div className="truncate text-muted-foreground">{card.description}</div>
                        ) : null}
                      </div>
                    </label>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-accent"
                        onClick={() => void restore(card.id)}
                      >
                        <RotateCcw size={12} aria-hidden="true" />
                        Restore
                      </button>
                      <button
                        type="button"
                        className="rounded border border-destructive/40 px-2 py-1 text-destructive hover:bg-destructive/10"
                        onClick={() => setAsk({ kind: "delete-card", id: card.id, title: card.title })}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : view === "completed" ? (
          <section className="mx-auto max-w-3xl space-y-2 p-4" aria-label="Completed cards">
            {completedCards.length === 0 ? (
              <p className="rounded-[var(--desk-radius)] border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No completed cards yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {filteredCompletedCards.map((card) => {
                  const col = sheet.find((c) => c.id === card.column_id);
                  return (
                    <li
                      key={card.id}
                      className="flex items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-xs"
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => openPanel(card)}
                      >
                        <div className="truncate font-medium text-foreground line-through opacity-80">
                          {card.title}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {col?.name ?? "Column"}
                          {card.priority !== null ? ` · P${card.priority}` : ""}
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          className="rounded border border-border px-2 py-1 hover:bg-accent"
                          onClick={() => void setCompleted(card.id, false)}
                        >
                          Reopen
                        </button>
                        <button
                          type="button"
                          className="rounded border border-border px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                          onClick={() => void archive(card.id)}
                        >
                          Archive
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : (
          <div
            ref={boardCanvasRef}
            data-board-canvas="true"
            onPointerDown={(event) => {
              if (view !== "active" || event.button !== 0) {
                return;
              }
              const target = event.target;
              if (!(target instanceof Element)) {
                return;
              }
              // Only begin marquee from empty canvas/column backdrop — never steal clicks or DnD from cards/controls.
              if (
                target.closest(
                  "[data-card], button, input, textarea, select, a, [role='button'], [role='menu'], [draggable='true']",
                )
              ) {
                return;
              }
              const container = boardCanvasRef.current;
              if (!container) {
                return;
              }
              const rect = container.getBoundingClientRect();
              const startContentX = event.clientX - rect.left + container.scrollLeft;
              const startContentY = event.clientY - rect.top + container.scrollTop;
              container.setPointerCapture(event.pointerId);
              marqueeDragRef.current = {
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
                startContentX,
                startContentY,
                additive: event.shiftKey || event.ctrlKey || event.metaKey,
                baseSelection: selectedCardIds,
                active: false,
              };
            }}
            onPointerMove={(event) => {
              const drag = marqueeDragRef.current;
              const container = boardCanvasRef.current;
              if (!drag || drag.pointerId !== event.pointerId || !container) {
                return;
              }
              if (
                !drag.active &&
                !exceedsMarqueeDeadzone(
                  drag.startClientX,
                  drag.startClientY,
                  event.clientX,
                  event.clientY,
                )
              ) {
                return;
              }
              drag.active = true;
              const rect = container.getBoundingClientRect();
              const currentContentX = event.clientX - rect.left + container.scrollLeft;
              const currentContentY = event.clientY - rect.top + container.scrollTop;
              const nextMarquee = normalizeMarqueeRect(
                drag.startContentX,
                drag.startContentY,
                currentContentX,
                currentContentY,
              );
              setMarqueeRect(nextMarquee);

              const cardEls = container.querySelectorAll<HTMLElement>("[data-card]");
              const cardRects: CardRectEntry[] = [];
              for (const el of cardEls) {
                const rawId = Number(el.dataset.card);
                if (!Number.isFinite(rawId)) {
                  continue;
                }
                const cr = el.getBoundingClientRect();
                cardRects.push({
                  cardId: rawId,
                  left: cr.left - rect.left + container.scrollLeft,
                  top: cr.top - rect.top + container.scrollTop,
                  right: cr.right - rect.left + container.scrollLeft,
                  bottom: cr.bottom - rect.top + container.scrollTop,
                });
              }
              const hits = intersectMarqueeRect(nextMarquee, cardRects);
              const nextSet = drag.additive ? new Set(drag.baseSelection) : new Set<number>();
              for (const id of hits) {
                nextSet.add(id);
              }
              setSelectedCardIds(nextSet);
            }}
            onPointerUp={(event) => {
              const drag = marqueeDragRef.current;
              if (!drag || drag.pointerId !== event.pointerId) {
                return;
              }
              if (drag.active) {
                suppressCanvasClickRef.current = true;
              }
              abortMarquee();
            }}
            onPointerCancel={() => abortMarquee()}
            onLostPointerCapture={() => {
              if (marqueeDragRef.current) {
                abortMarquee();
              }
            }}
            onClick={(event) => {
              if (suppressCanvasClickRef.current) {
                suppressCanvasClickRef.current = false;
                return;
              }
              const target = event.target;
              if (
                view === "active" &&
                selectedCardIds.size > 0 &&
                target instanceof Element &&
                !target.closest("[data-card], button, input, textarea, select, a, [role='button']")
              ) {
                clearSelection();
              }
            }}
            className={
              swimlanesOpen
                ? "relative flex flex-col gap-5 p-4"
                : "relative flex min-h-0 flex-1 flex-col p-4"
            }
          >
            {marqueeRect ? (
              <div
                aria-hidden="true"
                style={{
                  left: marqueeRect.x,
                  top: marqueeRect.y,
                  width: marqueeRect.width,
                  height: marqueeRect.height,
                }}
                className="pointer-events-none absolute z-30 rounded-[calc(var(--desk-radius)*0.5)] border border-primary bg-primary/15"
              />
            ) : null}
            {swimlaneViews.map(({ swim, isAll, totalCount: swimCount, columns: projectedColumns }) => {
              return (
                <section
                  key={swim.id || "unassigned"}
                  className={isAll ? "flex min-h-0 flex-1 flex-col space-y-2" : "space-y-2"}
                >
                  {!isAll ? (
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <span>{swim.label}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal">
                        {swimCount}
                      </span>
                    </div>
                  ) : null}
                  <div
                    className={
                      isAll
                        ? "flex min-h-0 flex-1 items-start gap-4 overflow-x-auto pb-5"
                        : "flex items-start gap-4 overflow-x-auto pb-5"
                    }
                  >
                    {sheet.length === 0 && isAll ? (
                      <div className="flex w-[296px] shrink-0 flex-col items-start gap-2 rounded-[var(--desk-radius)] border border-dashed border-border bg-card/40 p-4 text-xs text-muted-foreground">
                        <p className="font-medium text-foreground">Blank board</p>
                        <p>Add your first column to start placing cards here.</p>
                        <button
                          type="button"
                          onClick={() => setNewColumnOpen(true)}
                          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
                        >
                          <Plus size={13} aria-hidden="true" />
                          Add first column
                        </button>
                      </div>
                    ) : null}
                    {projectedColumns.map(
                      ({
                        column,
                        sortMode: colSortMode,
                        cards: listed,
                        isCollapsed,
                        isDimmed,
                        showAdd,
                        composerKey,
                      }) => {
                      const composerOpen = showAdd && addingComposerKey === composerKey;
                      if (isCollapsed) {
                        return (
                          <section
                            key={column.id}
                            data-col-accent={column.accent ?? undefined}
                            aria-label={`${column.name} (collapsed)`}
                            className={[
                              "flex w-11 shrink-0 flex-col items-center gap-2 rounded-[var(--desk-radius)] border border-border bg-card/50 py-2.5 transition-opacity",
                              column.accent ? "border-l-2 border-l-[var(--col-accent)]" : "",
                              dropColumnId === column.id ? "ring-2 ring-primary/40" : "",
                              isDimmed ? "opacity-45 hover:opacity-85" : "",
                            ].join(" ")}
                            onDragOver={(event) => {
                              event.preventDefault();
                              if (dropColumnId !== column.id) {
                                setDropColumnId(column.id);
                              }
                            }}
                            onDragLeave={(event) => {
                              if (
                                event.relatedTarget instanceof Node &&
                                event.currentTarget.contains(event.relatedTarget)
                              ) {
                                return;
                              }
                              setDropColumnId((cur) => (cur === column.id ? null : cur));
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              setDropColumnId(null);
                              setDraggingCardId(null);
                              handleColumnDrop(
                                event.dataTransfer.getData("text/plain"),
                                column.id,
                                swim.id,
                                isAll,
                              );
                            }}
                          >
                            <button
                              type="button"
                              aria-label={`Expand ${column.name}`}
                              title={`Expand ${column.name}`}
                              className="flex flex-col items-center gap-2 text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                setCollapsedColumns((cur) =>
                                  setColumnCollapsed(cur, column.id, false),
                                )
                              }
                            >
                              <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
                              <span
                                className={[
                                  "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                                  column.accent
                                    ? "bg-[var(--col-accent-soft)] text-[var(--col-accent-ink)]"
                                    : "bg-muted",
                                ].join(" ")}
                              >
                                {listed.length}
                              </span>
                              <span
                                className="max-h-40 truncate text-[11px] font-semibold tracking-wide"
                                style={{ writingMode: "vertical-rl" }}
                              >
                                {column.name}
                              </span>
                            </button>
                          </section>
                        );
                      }
                      return (
                        <section
                          key={column.id}
                          data-col-accent={column.accent ?? undefined}
                          aria-label={column.name}
                          className={[
                            "relative flex w-[296px] shrink-0 flex-col rounded-[var(--desk-radius)] border border-border bg-card/70 p-2.5 transition-opacity",
                            column.accent ? "border-t-2 border-t-[var(--col-accent)]" : "",
                            isAll ? "max-h-full" : "",
                            hasFactionSkin(paint) ? "faction-framed" : "",
                            dropColumnId === column.id ? "ring-2 ring-primary/40" : "",
                            isDimmed ? "opacity-45 hover:opacity-85" : "",
                          ].join(" ")}
                          onDragOver={(event) => {
                            event.preventDefault();
                            if (dropColumnId !== column.id) {
                              setDropColumnId(column.id);
                            }
                          }}
                          onDragLeave={(event) => {
                            if (
                              event.relatedTarget instanceof Node &&
                              event.currentTarget.contains(event.relatedTarget)
                            ) {
                              return;
                            }
                            setDropColumnId((cur) => (cur === column.id ? null : cur));
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            setDropColumnId(null);
                            setDraggingCardId(null);
                            handleColumnDrop(
                              event.dataTransfer.getData("text/plain"),
                              column.id,
                              swim.id,
                              isAll,
                            );
                          }}
                        >
                          <FactionCorners paint={paint} />
                          <div
                            className="mb-2 flex items-center justify-between gap-1 px-1"
                            draggable={editingColumn !== column.id}
                            onDragStart={(event) => {
                              if (editingColumn === column.id) {
                                event.preventDefault();
                                return;
                              }
                              event.stopPropagation();
                              event.dataTransfer.setData(
                                "text/plain",
                                encodeColumnDragPayload(column.id),
                              );
                              event.dataTransfer.effectAllowed = "move";
                            }}
                          >
                            {editingColumn === column.id ? (
                              <form
                                className="flex flex-1 items-center gap-1"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void renameColumn(column.id);
                                }}
                              >
                                <input
                                  ref={columnInputRef}
                                  autoFocus
                                  value={columnDraft}
                                  onChange={(event) => setColumnDraft(event.currentTarget.value)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Escape") {
                                      event.preventDefault();
                                      committingColumnRef.current = column.id;
                                      columnInputRef.current?.blur();
                                      closeColumnEditorDeferred(column.id);
                                    }
                                  }}
                                  onBlur={() => void renameColumn(column.id)}
                                  aria-label={`Rename ${column.name}`}
                                  className="min-w-0 flex-1 rounded border border-primary bg-background px-1.5 py-0.5 text-xs font-semibold outline-none"
                                />
                              </form>
                            ) : (
                              <button
                                type="button"
                                className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-semibold text-foreground"
                                onClick={() => {
                                  setEditingColumn(column.id);
                                  setColumnDraft(column.name);
                                }}
                              >
                                <span className="truncate">{column.name}</span>
                                <span
                                  className={[
                                    "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                                    column.accent
                                      ? "bg-[var(--col-accent-soft)] text-[var(--col-accent-ink)]"
                                      : "bg-muted text-muted-foreground",
                                  ].join(" ")}
                                >
                                  {listed.length}
                                </span>
                              </button>
                            )}
                            <div className="flex shrink-0 items-center gap-0.5">
                              <ColumnAccentPopover
                                columnName={column.name}
                                accent={column.accent}
                                onSelect={(nextAccent) =>
                                  void handleSetColumnAccent(column.id, nextAccent)
                                }
                              />
                              <ColumnSortPopover
                                columnId={column.id}
                                columnName={column.name}
                                mode={colSortMode}
                                onSelect={(nextMode) => setColumnSort(column.id, nextMode)}
                              />
                              <button
                                type="button"
                                aria-pressed={activeFocusedColumnId === column.id}
                                aria-label={
                                  activeFocusedColumnId === column.id
                                    ? `Unfocus ${column.name}`
                                    : `Focus ${column.name}`
                                }
                                title={
                                  activeFocusedColumnId === column.id
                                    ? `Unfocus ${column.name}`
                                    : `Focus ${column.name}`
                                }
                                className={
                                  activeFocusedColumnId === column.id
                                    ? "rounded bg-primary/15 p-1 text-primary"
                                    : "rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                }
                                onClick={() =>
                                  setFocusedColumnId((cur) => toggleFocusedColumn(cur, column.id))
                                }
                              >
                                <Focus size={13} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Collapse ${column.name}`}
                                title={`Collapse ${column.name}`}
                                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                onClick={() =>
                                  setCollapsedColumns((cur) =>
                                    setColumnCollapsed(cur, column.id, true),
                                  )
                                }
                              >
                                <ChevronLeft size={13} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                              {showAdd ? (
                                <button
                                  type="button"
                                  aria-label={`Add card to ${column.name}`}
                                  aria-expanded={composerOpen}
                                  title={`Add card to ${column.name}`}
                                  className={
                                    composerOpen
                                      ? "rounded bg-primary/15 p-1 text-primary"
                                      : "rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                  }
                                  onClick={() => openTopCardComposer(composerKey)}
                                >
                                  <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                aria-label={`Remove ${column.name}`}
                                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                onClick={() => setAsk({ kind: "column", column })}
                              >
                                <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {composerOpen ? (
                            <form
                              className="mb-2.5 flex flex-col gap-2 rounded-[calc(var(--desk-radius)*0.75)] border border-primary/40 bg-background/90 p-2.5 shadow-sm"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void addCard(column.id);
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Escape") {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  closeTopCardComposer();
                                }
                              }}
                            >
                              <input
                                autoFocus
                                value={newCardTitle}
                                maxLength={200}
                                onChange={(event) => setNewCardTitle(event.currentTarget.value)}
                                placeholder="Card title"
                                aria-label={`New card title in ${column.name}`}
                                className="w-full rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                              />
                              <AutoGrowTextarea
                                value={newCardDescription}
                                maxLength={10000}
                                minHeightClassName="min-h-[84px]"
                                onChange={(event) => setNewCardDescription(event.currentTarget.value)}
                                onKeyDown={(event) => {
                                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                                    event.preventDefault();
                                    void addCard(column.id);
                                  }
                                }}
                                placeholder={cardTemplatePlaceholder(newCardTemplateId)}
                                aria-label={`New card description in ${column.name}`}
                                className="px-2 py-1.5 text-xs"
                              />
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={99}
                                  value={newCardPriority}
                                  onChange={(event) => setNewCardPriority(event.currentTarget.value)}
                                  placeholder="#Priority (1-99)"
                                  aria-label={`New card priority in ${column.name}`}
                                  className="w-28 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                                />
                                <AssigneePicker
                                  compact
                                  roster={roster}
                                  selected={newCardAssignees}
                                  onChange={setNewCardAssignees}
                                  onCreateCustom={handleCreateCustomAssignee}
                                  onDeleteCustom={handleDeleteCustomAssignee}
                                />
                                <div className="ml-auto flex flex-wrap items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNewCardTemplateId("");
                                      setNewCardDescription((cur) =>
                                        applyCardTemplateSwitch(cur, ""),
                                      );
                                    }}
                                    className={
                                      newCardTemplateId === ""
                                        ? "rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"
                                        : "rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent/50"
                                    }
                                  >
                                    Plain
                                  </button>
                                  {cardTemplates.map((t) => (
                                    <button
                                      key={t.id}
                                      type="button"
                                      onClick={() => {
                                        setNewCardTemplateId(t.id);
                                        setNewCardDescription((cur) =>
                                          applyCardTemplateSwitch(cur, t.id),
                                        );
                                      }}
                                      className={
                                        newCardTemplateId === t.id
                                          ? "rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"
                                          : "rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent/50"
                                      }
                                    >
                                      {t.name}
                                    </button>
                                  ))}
                                  {newCardTemplateId !== "" &&
                                  !isUntouchedCardTemplate(newCardDescription) ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setNewCardDescription((cur) =>
                                          appendCardTemplate(cur, newCardTemplateId),
                                        )
                                      }
                                      className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                    >
                                      Insert template
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={closeTopCardComposer}
                                  className="rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={newCardSubmitting || newCardTitle.trim().length === 0}
                                  className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-45"
                                >
                                  {newCardSubmitting ? "Adding…" : "Add"}
                                </button>
                              </div>
                            </form>
                          ) : null}

                          <ul
                            className={
                              isAll
                                ? "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5"
                                : "flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-0.5"
                            }
                          >
                            {listed.length === 0 ? (
                              <li className="px-2 py-3 text-center text-[11px] text-muted-foreground/80">
                                No cards in this column
                              </li>
                            ) : (
                              listed.map((card) => {
                                const cardDispatched =
                                  dispatchedIds[card.id] || (diabloThreads[card.id]?.length ?? 0) > 0;
                                const cardQueued = card.diablo_marked_at !== null;
                                const cardAssignees = cardAssigneesList(card);
                                const checklistStats = card.description
                                  ? countMarkdownChecklists(card.description)
                                  : { done: 0, total: 0 };
                                const pulseMeta = card.agent_pulse
                                  ? PULSE_META[card.agent_pulse]
                                  : null;
                                const forgejoEntry = lookupForgejoRefStatus(card, forgejoStatuses);
                                const isSelected = selectedCardIds.has(card.id);
                                return (
                                  <DeskContextMenuWrapper
                                    key={card.id}
                                    actions={cardContextActions(card)}
                                  >
                                  <li
                                    data-card={card.id}
                                    tabIndex={0}
                                    draggable
                                    className={[
                                      "group relative cursor-pointer rounded-[calc(var(--desk-radius)*0.75)] border p-2.5 text-xs shadow-xs transition-colors",
                                      isSelected
                                        ? "border-primary bg-primary/10 ring-2 ring-primary"
                                        : card.id === panelId || card.id === cursorId
                                          ? "border-primary bg-background ring-1 ring-primary/30"
                                          : "border-border bg-background hover:border-primary/50",
                                    ].join(" ")}
                                    onClick={(event) => {
                                      if (view === "active" && event.shiftKey) {
                                        event.preventDefault();
                                        const cellCardIds = listed.map((item) => item.id);
                                        const { nextSelection, nextAnchor } = applyRangeSelection({
                                          current: selectedCardIds,
                                          anchor: selectionAnchor,
                                          columnId: column.id,
                                          swimId: swim.id,
                                          clickedCardId: card.id,
                                          cellCardIds,
                                          additive: event.ctrlKey || event.metaKey,
                                        });
                                        setSelectedCardIds(nextSelection);
                                        setSelectionAnchor(nextAnchor);
                                        return;
                                      }
                                      if (view === "active" && (event.ctrlKey || event.metaKey)) {
                                        event.preventDefault();
                                        setSelectedCardIds((prev) =>
                                          toggleCardSelection(prev, card.id),
                                        );
                                        setSelectionAnchor({
                                          columnId: column.id,
                                          swimId: swim.id,
                                          cardId: card.id,
                                        });
                                        return;
                                      }
                                      if (selectedCardIds.size > 0) {
                                        clearSelection();
                                      }
                                      setCursorId(card.id);
                                      openPanel(card);
                                    }}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") {
                                        event.preventDefault();
                                        openPanel(card);
                                      }
                                    }}
                                    onDragStart={(event) => {
                                      setDraggingCardId(card.id);
                                      event.dataTransfer.setData(
                                        "text/plain",
                                        encodeCardDragPayload(card.id, swim.id, isAll),
                                      );
                                      event.dataTransfer.effectAllowed = "move";
                                    }}
                                    onDragEnd={() => setDraggingCardId(null)}
                                    onDragOver={(event) => event.preventDefault()}
                                    onDrop={(event) => {
                                      const raw = event.dataTransfer.getData("text/plain");
                                      if (raw.startsWith("column:")) {
                                        return;
                                      }
                                      event.preventDefault();
                                      event.stopPropagation();
                                      setDropColumnId(null);
                                      setDraggingCardId(null);
                                      const resolved = resolveCardSlotDrop(
                                        raw,
                                        column.id,
                                        card.id,
                                        cards ?? [],
                                        sortAxis,
                                        sortDirection,
                                        swim.id,
                                        isAll,
                                      );
                                      if (resolved) {
                                        void placeCardWithDrop(
                                          resolved.cardId,
                                          resolved.sourceSwimId,
                                          resolved.columnId,
                                          resolved.dropIndex,
                                          resolved.targetSwimId,
                                          resolved.isAll,
                                        );
                                      }
                                      }}
                                    >
                                      {isSelected ? (
                                        <span
                                          aria-hidden="true"
                                          className="pointer-events-none absolute -right-1.5 -top-1.5 inline-flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs"
                                        >
                                          <Check className="size-2.5" strokeWidth={2.5} />
                                        </span>
                                      ) : null}
                                      {isSelected ? <span className="sr-only">Selected. </span> : null}
                                      <div className="flex items-start justify-between gap-2">
                                      <span className="font-medium leading-snug text-foreground">
                                        {card.title}
                                      </span>
                                      <div onClick={(event) => event.stopPropagation()}>
                                        <PriorityEntry
                                          cardId={card.id}
                                          priority={card.priority}
                                          title={card.title}
                                          face
                                          onChange={(id, priority) => void setPriority(id, priority)}
                                        />
                                      </div>
                                    </div>

                                    {pulseMeta ? (
                                      <div className="mt-1.5 flex items-center gap-1.5">
                                        <span
                                          className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${pulseMeta.badgeClass}`}
                                        >
                                          <span
                                            className={`size-1.5 rounded-full ${pulseMeta.dotClass}`}
                                            aria-hidden="true"
                                          />
                                          {pulseMeta.label}
                                        </span>
                                        {card.pulse_note ? (
                                          <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                                            {card.pulse_note}
                                          </span>
                                        ) : null}
                                      </div>
                                    ) : null}

                                    {(card.card_type === "advanced" && card.card_date) ||
                                    card.cadence ||
                                    checklistStats.total > 0 ||
                                    (isAll && cardAssignees.length > 0) ||
                                    cardQueued ||
                                    cardDispatched ||
                                    Boolean(card.forgejo_ref?.trim()) ? (
                                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                        {card.card_type === "advanced" && card.card_date ? (
                                          <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5">
                                            <Calendar size={11} aria-hidden="true" />
                                            {formatStoredDate(card.card_date, dateStyle)}
                                          </span>
                                        ) : null}
                                        {checklistStats.total > 0 ? (
                                          <span
                                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                                              checklistStats.done === checklistStats.total
                                                ? "bg-primary/15 text-primary"
                                                : "bg-muted text-muted-foreground"
                                            }`}
                                          >
                                            <CheckSquare size={11} aria-hidden="true" />
                                            {checklistStats.done}/{checklistStats.total}
                                          </span>
                                        ) : null}
                                        {card.cadence ? (
                                          <span
                                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                                              card.card_date
                                                ? "bg-muted"
                                                : "bg-destructive/10 text-destructive"
                                            }`}
                                          >
                                            <Repeat size={11} aria-hidden="true" />
                                            {card.cadence}
                                          </span>
                                        ) : null}
                                        {isAll && cardAssignees.length > 0 ? (
                                          <>
                                            {cardAssignees.slice(0, 2).map((slug) => {
                                              const opt = rosterBySlug.get(slug.toLowerCase());
                                              return (
                                                <span
                                                  key={slug}
                                                  className="inline-flex items-center gap-0.5 rounded bg-accent/60 px-1.5 py-0.5 text-accent-foreground"
                                                >
                                                  {opt?.kind === "agent" ? (
                                                    <Bot size={10} aria-hidden="true" />
                                                  ) : null}
                                                  @{opt?.display_name ?? slug}
                                                </span>
                                              );
                                            })}
                                            {cardAssignees.length > 2 ? (
                                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                                                +{cardAssignees.length - 2}
                                              </span>
                                            ) : null}
                                          </>
                                        ) : null}
                                        {cardDispatched ? (
                                          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-primary">
                                            Hermes
                                          </span>
                                        ) : cardQueued ? (
                                          <span className="rounded bg-muted px-1.5 py-0.5">
                                            Queued
                                          </span>
                                        ) : null}
                                        {forgejoEntry ? (
                                          <ForgejoBadgePill
                                            forgejoRef={forgejoEntry.ref}
                                            status={forgejoEntry.status}
                                            onOpenUrl={(url) => {
                                              void desk.openExternalUrl(url);
                                            }}
                                          />
                                        ) : null}
                                      </div>
                                    ) : null}
                                    <FactionBookmark paint={paint} priority={card.priority} />
                                  </li>
                                  </DeskContextMenuWrapper>
                                );
                              })
                            )}
                          </ul>
                        </section>
                      );
                    })}

                    {/* Ghost '+ Add column' card on the right edge */}
                    {isAll ? (
                      <div
                        className={[
                          "w-[260px] shrink-0 transition-opacity",
                          activeFocusedColumnId !== null ? "opacity-45 hover:opacity-85" : "",
                        ].join(" ")}
                      >
                        {newColumnOpen ? (
                          <form
                            className="flex flex-col gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-3 text-xs"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void createColumn();
                            }}
                          >
                            <input
                              autoFocus
                              value={newColumnName}
                              onChange={(event) => setNewColumnName(event.currentTarget.value)}
                              placeholder="Column name…"
                              aria-label="New column name"
                              className="rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="submit"
                                disabled={newColumnName.trim().length === 0}
                                className="rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground disabled:opacity-40"
                              >
                                Add column
                              </button>
                              <button
                                type="button"
                                className="rounded border border-border px-2.5 py-1 hover:bg-accent"
                                onClick={() => {
                                  setNewColumnOpen(false);
                                  setNewColumnName("");
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="flex w-full items-center justify-center gap-1.5 rounded-[var(--desk-radius)] border border-dashed border-border bg-card/30 px-4 py-3 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:bg-card hover:text-foreground"
                            onClick={() => setNewColumnOpen(true)}
                          >
                            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
                            Add column
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Slide-Over Card Inspector (strictly scoped inside Boards so AgentDrawer stays unobstructed) */}
      {openCard ? (
        <>
          <div
            className="absolute inset-0 z-20 bg-background/40 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={closePanel}
          />
          <aside
            data-card-inspector="true"
            role="dialog"
            aria-modal="true"
            aria-labelledby="card-inspector-heading"
            className={`absolute inset-y-0 right-0 z-30 flex w-full max-w-[420px] flex-col border-l border-border bg-card shadow-xl ${hasFactionSkin(paint) ? "faction-framed" : ""}`}
          >
            <FactionCorners paint={paint} />
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <h2 id="card-inspector-heading" className="truncate text-sm font-semibold text-foreground">
                  {inspectorMode === "edit" ? "Edit Card" : "Card Preview"}
                </h2>
                <p className="truncate text-[11px] text-muted-foreground">
                  {openCard.board_name}
                  {columns.find((col) => col.id === openCard.column_id)
                    ? ` · ${columns.find((col) => col.id === openCard.column_id)?.name}`
                    : ""}
                  {panelDispatched ? " · Dispatched to Hermes" : panelQueued ? " · Queued for Hermes" : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {openColumnIndex >= 0 && openColumnCardIds.length > 0 ? (
                  <div className="flex items-center gap-0.5 rounded border border-border bg-background/70 px-1 py-0.5">
                    <button
                      type="button"
                      aria-label="Previous card in column"
                      title={
                        !canNavigateInspectorCard(inspector, openCard)
                          ? "Save or discard edits before switching cards"
                          : "Previous card (← / ↑)"
                      }
                      disabled={openColumnIndex <= 0 || !canNavigateInspectorCard(inspector, openCard)}
                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35"
                      onClick={() => {
                        const prevId = navigateInspectorAdjacent(
                          inspector,
                          openColumnCardIds,
                          openCard,
                          -1,
                        );
                        if (prevId !== null) {
                          setInspector((current) => selectInspectorCardId(current, prevId));
                        }
                      }}
                    >
                      <ChevronLeft size={13} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <span className="px-1 font-mono text-[10px] text-muted-foreground">
                      {openColumnIndex + 1} / {openColumnCardIds.length}
                    </span>
                    <button
                      type="button"
                      aria-label="Next card in column"
                      title={
                        !canNavigateInspectorCard(inspector, openCard)
                          ? "Save or discard edits before switching cards"
                          : "Next card (→ / ↓)"
                      }
                      disabled={
                        openColumnIndex >= openColumnCardIds.length - 1 ||
                        !canNavigateInspectorCard(inspector, openCard)
                      }
                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35"
                      onClick={() => {
                        const nextId = navigateInspectorAdjacent(
                          inspector,
                          openColumnCardIds,
                          openCard,
                          1,
                        );
                        if (nextId !== null) {
                          setInspector((current) => selectInspectorCardId(current, nextId));
                        }
                      }}
                    >
                      <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
                {inspectorMode === "preview" && !panelArchived ? (
                  <>
                    <TransferCardPopover
                      card={openCard}
                      boards={boardList}
                      groups={boardGroups}
                      currentBoardId={boardId}
                      onTransferred={async (targetBoard) => {
                        const transferredTitle = openCard.title;
                        const transferredId = openCard.id;
                        closePanel();
                        if (boardId !== null) {
                          setCards(await desk.listBoardCards(boardId));
                        }
                        touchRecentCard(targetBoard.id, transferredId);
                        pushToast(`Moved "${transferredTitle}" to ${targetBoard.name}.`, "success", {
                          actionLabel: "Jump to Board",
                          onAction: () => {
                            void navigate(`/boards?board=${targetBoard.id}&card=${transferredId}`);
                          },
                        });
                      }}
                    />
                    <button
                      type="button"
                      title="Pin this card to Focus"
                      aria-label="Pin to Focus"
                      className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
                      onClick={() => void handlePinToFocus(openCard.id)}
                    >
                      <Pin size={12} strokeWidth={1.5} aria-hidden="true" />
                      Focus
                    </button>
                  </>
                ) : null}
                {inspectorMode === "preview" ? (
                  <button
                    type="button"
                    title="Edit card (E)"
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
                    onClick={() =>
                      setInspector((current) => setInspectorModeTransition(current, "edit"))
                    }
                  >
                    <Pencil size={12} strokeWidth={1.5} aria-hidden="true" />
                    Edit
                  </button>
                ) : (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground hover:bg-accent/80"
                    onClick={() =>
                      setInspector((current) => setInspectorModeTransition(current, "preview"))
                    }
                  >
                    Done
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close card inspector"
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={closePanel}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </header>

            {externalUpdatePending ? (
              <div
                role="status"
                className="flex items-center justify-between gap-2 border-b border-primary/30 bg-primary/10 px-4 py-2 text-xs text-foreground"
              >
                <span>Updated externally while editing.</span>
                <button
                  type="button"
                  onClick={() =>
                    setInspector((current) => reloadInspectorFromCard(current, openCard))
                  }
                  className="rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                >
                  Reload
                </button>
              </div>
            ) : null}

            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              {inspectorMode === "preview" ? (
                <>
                  {/* Preview: Title & Priority */}
                  <div className="flex items-start justify-between gap-2">
                    <h3
                      title="Double-click to edit"
                      onDoubleClick={() =>
                        setInspector((current) => setInspectorModeTransition(current, "edit"))
                      }
                      className="min-w-0 flex-1 cursor-text text-base font-semibold leading-snug text-foreground"
                    >
                      {openCard.title}
                    </h3>
                    <PriorityEntry
                      cardId={openCard.id}
                      priority={openCard.priority}
                      title={openCard.title}
                      face={false}
                      align="right"
                      onChange={(id, priority) => void setPriority(id, priority)}
                    />
                  </div>

                  {/* Preview: Metadata Strip */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {openCard.completed_at !== null ? (
                      <span className="inline-flex items-center gap-1 rounded bg-primary/15 px-2 py-0.5 font-medium text-primary">
                        <Check size={11} aria-hidden="true" />
                        Completed
                      </span>
                    ) : null}
                    {panelArchived ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-medium text-muted-foreground">
                        <Archive size={11} aria-hidden="true" />
                        Archived
                      </span>
                    ) : null}
                    {cardAssigneesList(openCard).length === 0 ? (
                      <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">
                        Unassigned
                      </span>
                    ) : (
                      cardAssigneesList(openCard).map((slug) => {
                        const opt = rosterBySlug.get(slug.toLowerCase());
                        return (
                          <span
                            key={slug}
                            className="inline-flex items-center gap-1 rounded bg-accent px-2 py-0.5 text-accent-foreground"
                          >
                            {opt?.kind === "agent" ? (
                              <Bot size={11} aria-hidden="true" />
                            ) : null}
                            @{opt?.display_name ?? slug}
                          </span>
                        );
                      })
                    )}
                    {openCard.agent_pulse ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium ${PULSE_META[openCard.agent_pulse].badgeClass}`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${PULSE_META[openCard.agent_pulse].dotClass}`}
                          aria-hidden="true"
                        />
                        {PULSE_META[openCard.agent_pulse].label}
                      </span>
                    ) : null}
                    <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">
                      {openCard.card_type === "advanced" ? "Advanced" : "Simple"}
                    </span>
                    {openCard.card_type === "advanced" && openCard.card_date ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-foreground">
                        <Calendar size={11} aria-hidden="true" />
                        {formatStoredDate(openCard.card_date, dateStyle)}
                        {openCard.at_time ? ` · ${formatStoredTime(openCard.at_time, military)}` : ""}
                      </span>
                    ) : null}
                    {openCard.cadence ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${
                          openCard.card_date
                            ? "bg-muted text-foreground"
                            : "bg-destructive/10 text-destructive"
                        }`}
                      >
                        <Repeat size={11} aria-hidden="true" />
                        {cadenceLabel(openCard.cadence)}
                      </span>
                    ) : null}
                    {openCard.remind_minutes !== null ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-muted-foreground">
                        <Bell size={11} aria-hidden="true" />
                        {openCard.remind_minutes}m before
                      </span>
                    ) : null}
                    {(() => {
                      const entry = lookupForgejoRefStatus(openCard, forgejoStatuses);
                      return entry ? (
                        <ForgejoBadgePill
                          forgejoRef={entry.ref}
                          status={entry.status}
                          onOpenUrl={(url) => {
                            void desk.openExternalUrl(url);
                          }}
                        />
                      ) : null;
                    })()}
                    <LinkedDocChip
                      card={openCard}
                      onCardUpdated={(updated) => {
                        setCards((prev) =>
                          prev ? prev.map((c) => (c.id === updated.id ? updated : c)) : prev,
                        );
                      }}
                      onNotify={(msg, tone) => pushToast(msg, tone)}
                    />
                  </div>

                  {openCard.pulse_note ? (
                    <div className="rounded-[var(--desk-radius)] border border-border bg-background/60 px-3 py-2 text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground">Agent note: </span>
                      {openCard.pulse_note}
                      {openCard.pulse_updated_at ? (
                        <span className="ml-1.5 opacity-75">
                          ({formatRelativeAgo(openCard.pulse_updated_at)})
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Preview: Description */}
                  <section
                    aria-label="Description"
                    title="Double-click to edit"
                    onDoubleClick={(event) => {
                      if (event.target instanceof HTMLInputElement) {
                        return;
                      }
                      setInspector((current) => setInspectorModeTransition(current, "edit"));
                    }}
                    className="space-y-1.5"
                  >
                    <h4 className="font-medium text-muted-foreground">Description</h4>
                    {openCard.description && openCard.description.trim().length > 0 ? (
                      <div className="rounded-[var(--desk-radius)] border border-border/70 bg-background/60 p-3 text-xs leading-relaxed text-foreground select-text">
                        <Markdown
                          source={openCard.description}
                          onToggleCheckbox={handleToggleChecklist}
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setInspector((current) => setInspectorModeTransition(current, "edit"))
                        }
                        className="w-full rounded-[var(--desk-radius)] border border-dashed border-border bg-background/40 px-3 py-4 text-left text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                      >
                        No description yet. Click or press <kbd className="rounded border border-border px-1 py-0.5 font-mono text-[10px]">E</kbd> to add notes…
                      </button>
                    )}
                  </section>

                  {/* Preview: Hermes status/reply (ADR 0011) */}
                  {panelThinking || panelLatestDiablo ? (
                    <section className="space-y-1.5" aria-label="Hermes status">
                      <h4 className="font-medium text-muted-foreground">Hermes</h4>
                      {panelThinking ? (
                        <p className="text-[11px] text-muted-foreground">Hermes is thinking…</p>
                      ) : panelLatestDiablo ? (
                        <div className="rounded-[var(--desk-radius)] border border-border bg-background/60 p-2.5 text-[11px] leading-relaxed">
                          <span className="font-semibold text-foreground">Hermes: </span>
                          <span className="text-muted-foreground">{panelLatestDiablo.content}</span>
                        </div>
                      ) : null}
                    </section>
                  ) : null}
                </>
              ) : (
                <>
                  {/* Edit: Title & Priority */}
                  <div className="space-y-2">
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveTitle(openCard.id);
                      }}
                    >
                      <input
                        ref={titleInputRef}
                        value={editTitle}
                        onChange={(event) => {
                          const next = event.currentTarget.value;
                          setInspector((current) => ({ ...current, editTitle: next }));
                        }}
                        onBlur={() => void saveTitle(openCard.id)}
                        aria-label={`Title for ${openCard.title}`}
                        className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5 text-sm font-semibold text-foreground outline-none focus:border-primary"
                      />
                      <button
                        type="submit"
                        disabled={saving || editTitle.trim().length === 0 || editTitle.trim() === openCard.title}
                        className="rounded border border-border bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-40"
                      >
                        Save
                      </button>
                    </form>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Priority:</span>
                      <PriorityEntry
                        cardId={openCard.id}
                        priority={openCard.priority}
                        title={openCard.title}
                        face={false}
                        onChange={(id, priority) => void setPriority(id, priority)}
                      />
                    </div>
                  </div>

                  {/* Edit: Description */}
                  <div className="space-y-1">
                    <label
                      htmlFor="inspector-description"
                      className="font-medium text-muted-foreground"
                    >
                      Description
                    </label>
                    <AutoGrowTextarea
                      id="inspector-description"
                      value={noteDraft}
                      placeholder="Add notes, acceptance criteria, or links…"
                      onChange={(event) => {
                        const next = event.currentTarget.value;
                        setInspector((current) => ({ ...current, noteDraft: next }));
                      }}
                      onBlur={() => void saveDescription(openCard.id)}
                      className="p-2.5 text-xs leading-relaxed"
                    />
                  </div>

                  {/* Edit: Type & Assignee */}
                  <div className="grid grid-cols-2 gap-3 rounded border border-border bg-background/60 p-3">
                    <div className="space-y-1">
                      <span className="block font-medium text-muted-foreground">Card Type</span>
                      <div className="inline-flex rounded border border-border bg-background p-0.5">
                        <button
                          type="button"
                          className={`rounded px-2 py-0.5 ${
                            openCard.card_type !== "advanced"
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-muted-foreground"
                          }`}
                          onClick={() => void setType(openCard.id, "simple")}
                        >
                          Simple
                        </button>
                        <button
                          type="button"
                          className={`rounded px-2 py-0.5 ${
                            openCard.card_type === "advanced"
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-muted-foreground"
                          }`}
                          onClick={() => void setType(openCard.id, "advanced")}
                        >
                          Advanced
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block font-medium text-muted-foreground">Assignees</span>
                      <AssigneePicker
                        roster={roster}
                        selected={cardAssigneesList(openCard)}
                        onChange={(next) => void setCardAssignees(openCard.id, next)}
                        onCreateCustom={handleCreateCustomAssignee}
                        onDeleteCustom={handleDeleteCustomAssignee}
                      />
                    </div>
                  </div>

                  {/* Forgejo Issue/PR Link (available on both Simple and Advanced cards) */}
                  <ForgejoRefEditor
                    key={`${openCard.id}:${openCard.forgejo_ref ?? ""}`}
                    cardTitle={openCard.title}
                    initialRef={openCard.forgejo_ref ?? null}
                    onSave={(nextRef) => setForgejoRef(openCard.id, nextRef)}
                  />

                  {/* Edit: Advanced Scheduling & Diablo */}
                  {openCard.card_type === "advanced" ? (
                    <div className="space-y-3 rounded border border-border bg-background/60 p-3">
                      <div className="grid grid-cols-2 gap-2">
                        <CardDate
                          card={openCard}
                          label={
                            openCard.card_date
                              ? formatStoredDate(openCard.card_date, dateStyle)
                              : "Add date"
                          }
                          onChange={(day) => void setDate(openCard.id, day)}
                        />
                        <CardTime
                          card={openCard}
                          military={military}
                          onInvalid={setError}
                          onChange={(at) => void setTime(openCard.id, at)}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block font-medium text-muted-foreground">Repeat</span>
                          <select
                            aria-label={`Repeat for ${openCard.title}`}
                            value={openCard.cadence ?? ""}
                            onChange={(event) => {
                              const v = event.currentTarget.value;
                              void setCadence(
                                openCard.id,
                                v === "day" || v === "week" || v === "month" ? v : null,
                              );
                            }}
                            className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                          >
                            <option value="">Does not repeat</option>
                            <option value="day">Each day</option>
                            <option value="week">Each week</option>
                            <option value="month">Each month</option>
                          </select>
                        </label>
                        {openCard.card_date !== null && openCard.at_time !== null ? (
                          <label className="space-y-1">
                            <span className="block font-medium text-muted-foreground">
                              Remind (min)
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={openCard.remind_minutes ?? ""}
                              onChange={(event) =>
                                void setReminder(openCard.id, event.currentTarget.value)
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                            />
                          </label>
                        ) : null}
                      </div>
                      {openCard.cadence && !openCard.card_date ? (
                        <p className="text-[11px] text-destructive">
                          {cadenceLabel(openCard.cadence)} — add a date or completing it will just finish.
                        </p>
                      ) : null}

                      <div className="space-y-2 border-t border-border pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className={`rounded border px-2.5 py-1 font-medium ${
                              panelQueued
                                ? "border-primary bg-accent text-accent-foreground"
                                : "border-border bg-background hover:bg-accent"
                            }`}
                            onClick={() => void markForDiablo(openCard.id, !panelQueued)}
                          >
                            {panelQueued ? "Queued for Hermes" : "Queue for Hermes"}
                          </button>
                          {panelQueued && openCard.card_date && !panelDispatched ? (
                            <button
                              type="button"
                              disabled={panelThinking}
                              className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground disabled:opacity-40"
                              onClick={() => void confirmDiablo(openCard.id)}
                            >
                              <Send size={12} aria-hidden="true" />
                              {panelThinking ? "Sending…" : "Send to Hermes"}
                            </button>
                          ) : null}
                        </div>
                        {panelQueued && !openCard.card_date ? (
                          <p className="text-[11px] text-muted-foreground">
                            Add a date before sending this card to Hermes.
                          </p>
                        ) : null}
                        {panelThinking ? (
                          <p className="text-[11px] text-muted-foreground">Hermes is thinking…</p>
                        ) : panelLatestDiablo ? (
                          <div className="rounded border border-border bg-card p-2 text-[11px]">
                            <span className="font-semibold text-foreground">Hermes: </span>
                            <span className="text-muted-foreground">{panelLatestDiablo.content}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </>
              )}

              {/* Activity Feed */}
              <section className="space-y-1.5" aria-label="Activity">
                <h3 className="font-medium text-muted-foreground">Activity</h3>
                {history.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">No changes yet.</p>
                ) : (
                  <ul className="space-y-1 border-l border-border pl-2.5 text-[11px] text-muted-foreground">
                    {[...history].reverse().map((event) => (
                      <li key={event.id} className="flex items-baseline justify-between gap-2">
                        <span>{historyLine(event)}</span>
                        <time className="shrink-0 opacity-75" dateTime={event.at}>
                          {event.at.slice(0, 16).replace("T", " ")}
                        </time>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Sticky Footer Actions */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-2.5 text-xs">
              {(() => {
                const openColName =
                  columns.find((col) => col.id === openCard.column_id)?.name ?? openCard.lane;
                const assignedAgents = resolveAssignedAgents(openCard, rosterBySlug);
                if (assignedAgents.length === 1) {
                  const agent = assignedAgents[0];
                  if (!agent) return null;
                  return (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2.5 py-1.5 font-medium text-primary hover:bg-primary/15"
                      onClick={() =>
                        openAgentDrawer(
                          buildCardAgentPrompt(openCard, openCard.board_name, openColName),
                          { preferredAgentName: agent.display_name },
                        )
                      }
                    >
                      <Bot size={14} strokeWidth={1.5} aria-hidden="true" />
                      Ask {agent.display_name}
                    </button>
                  );
                }
                if (assignedAgents.length > 1) {
                  return (
                    <div className="relative">
                      <button
                        type="button"
                        aria-expanded={askAgentMenuOpen}
                        aria-haspopup="menu"
                        className="inline-flex items-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2.5 py-1.5 font-medium text-primary hover:bg-primary/15"
                        onClick={() =>
                          setInspector((current) => ({
                            ...current,
                            askAgentMenuOpen: !current.askAgentMenuOpen,
                          }))
                        }
                      >
                        <Bot size={14} strokeWidth={1.5} aria-hidden="true" />
                        Ask Agent ({assignedAgents.length})
                      </button>
                      {askAgentMenuOpen ? (
                        <div
                          role="menu"
                          className="absolute bottom-full left-0 z-40 mb-1.5 w-48 rounded-[var(--desk-radius)] border border-border bg-card p-1 shadow-lg"
                        >
                          {assignedAgents.map((agent) => (
                            <button
                              key={agent.slug}
                              type="button"
                              role="menuitem"
                              className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-foreground hover:bg-accent"
                              onClick={() => {
                                setInspector((current) => ({
                                  ...current,
                                  askAgentMenuOpen: false,
                                }));
                                openAgentDrawer(
                                  buildCardAgentPrompt(
                                    openCard,
                                    openCard.board_name,
                                    openColName,
                                  ),
                                  { preferredAgentName: agent.display_name },
                                );
                              }}
                            >
                              <Bot size={13} className="text-primary" aria-hidden="true" />
                              <span className="truncate">Ask {agent.display_name}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                }
                return (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2.5 py-1.5 font-medium hover:bg-accent"
                    onClick={() =>
                      openAgentDrawer(
                        buildCardAgentPrompt(openCard, openCard.board_name, openColName),
                      )
                    }
                  >
                    <Bot size={14} strokeWidth={1.5} aria-hidden="true" />
                    Send to Hermes
                  </button>
                );
              })()}
              <div className="flex items-center gap-2">
                {openCard.completed_at === null ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1.5 font-medium text-primary-foreground"
                    onClick={() => void setCompleted(openCard.id, true)}
                  >
                    <Check size={13} aria-hidden="true" />
                    Complete
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rounded border border-border px-2.5 py-1.5 hover:bg-accent"
                    onClick={() => void setCompleted(openCard.id, false)}
                  >
                    Reopen
                  </button>
                )}
                {panelArchived ? (
                  <button
                    type="button"
                    className="rounded border border-border px-2.5 py-1.5 hover:bg-accent"
                    onClick={() => void restore(openCard.id)}
                  >
                    Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rounded border border-border px-2.5 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => void archive(openCard.id)}
                  >
                    Archive
                  </button>
                )}
              </div>
            </footer>
          </aside>
        </>
      ) : null}

      {editColumnsOpen && activeBoard && boardId !== null ? (
        <EditColumnsModal
          boardId={boardId}
          boardName={activeBoard.name}
          columns={columns}
          openCards={cards ?? []}
          onClose={() => setEditColumnsOpen(false)}
          onApplied={async (nextCols) => {
            setColumns(nextCols);
            const [nextCards, nextArchived] = await Promise.all([
              desk.listBoardCards(boardId),
              desk.listArchivedBoardCards(boardId),
            ]);
            setCards(nextCards);
            setArchived(nextArchived);
            pushToast("Columns updated.", "success");
          }}
        />
      ) : null}

      {queuePromptCard ? (
        <ConfirmDialog
          title={`Queue “${queuePromptCard.title}” for Hermes?`}
          body="You saved a date on this Advanced card. Queue it so Hermes can pick it up when you sync?"
          confirmLabel="Queue for Hermes"
          destructive={false}
          onCancel={() => setQueuePromptCard(null)}
          onConfirm={() => {
            const id = queuePromptCard.id;
            setQueuePromptCard(null);
            void markForDiablo(id, true);
          }}
        />
      ) : null}
      {ask ? (() => {
        const copy = describeConfirmRequest(ask);
        return (
          <ConfirmDialog
            destructive={copy.destructive}
            title={copy.title}
            body={copy.body}
            confirmLabel={copy.confirmLabel}
            onCancel={() => setAsk(null)}
            onConfirm={() => {
              const next = ask;
              setAsk(null);
              if (next.kind === "complete") {
                void setCompleted(next.card.id, true);
              } else if (next.kind === "column") {
                void removeColumn(next.column.id);
              } else if (next.kind === "delete-many") {
                void removeMany(next.ids);
              } else {
                void removeCard(next.id);
              }
            }}
          />
        );
      })() : null}
      {view === "active" && boardId !== null && selectedCardIds.size > 0 ? (
        <BulkActionDock
          selectedCards={(cards ?? []).filter((c) => selectedCardIds.has(c.id))}
          columns={columns}
          roster={roster}
          busy={bulkBusy}
          onClear={clearSelection}
          onApply={(patch, label, clearAfter) => {
            void applyBulkUpdate(boardId, [...selectedCardIds], patch, label, clearAfter);
          }}
          onRequestComplete={() => {
            const ids = [...selectedCardIds];
            const selectedRows = (cards ?? []).filter((c) => selectedCardIds.has(c.id));
            const repeatingUndated = selectedRows.filter(
              (c) => c.cadence !== null && c.card_date === null,
            ).length;
            if (repeatingUndated > 0) {
              setBulkConfirm({
                kind: "complete",
                boardId,
                cardIds: ids,
                repeatingUndatedCount: repeatingUndated,
              });
              return;
            }
            void applyBulkUpdate(
              boardId,
              ids,
              { kind: "set_completed", completed: true },
              "marked complete",
              true,
            );
          }}
          onRequestArchive={() => {
            const ids = [...selectedCardIds];
            if (ids.length >= 5) {
              setBulkConfirm({
                kind: "archive",
                boardId,
                cardIds: ids,
                repeatingUndatedCount: 0,
              });
              return;
            }
            void applyBulkUpdate(boardId, ids, { kind: "archive" }, "archived", true);
          }}
        />
      ) : null}
      {bulkConfirm ? (
        <ConfirmDialog
          destructive={bulkConfirm.kind === "archive"}
          title={
            bulkConfirm.kind === "archive"
              ? `Archive ${bulkConfirm.cardIds.length} selected cards?`
              : `Complete ${bulkConfirm.cardIds.length} selected cards?`
          }
          body={
            bulkConfirm.kind === "archive"
              ? "They will move to Archive and can be restored anytime."
              : `${bulkConfirm.repeatingUndatedCount} repeating card${bulkConfirm.repeatingUndatedCount === 1 ? " has" : "s have"} no date and will simply finish without rescheduling.`
          }
          confirmLabel={bulkConfirm.kind === "archive" ? "Archive cards" : "Complete cards"}
          onCancel={() => setBulkConfirm(null)}
          onConfirm={() => {
            const snap = bulkConfirm;
            setBulkConfirm(null);
            if (snap.kind === "archive") {
              void applyBulkUpdate(snap.boardId, snap.cardIds, { kind: "archive" }, "archived", true);
            } else {
              void applyBulkUpdate(
                snap.boardId,
                snap.cardIds,
                { kind: "set_completed", completed: true },
                "marked complete",
                true,
              );
            }
          }}
        />
      ) : null}
    </main>
    </div>
  );
}
