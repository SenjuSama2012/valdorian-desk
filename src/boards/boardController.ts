import type {
  AssigneeOption,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  ForgejoRefStatus,
  PriorityPatch,
  PriorityShift,
} from "../desk/types";
import type { ColumnSortMode, RecentCardRef } from "../desk/roomUiState";
import {
  adjacentColumnCardId,
  cardMatches,
  computeDroppedPriority,
  computeSwimlaneSwap,
  readPriority,
  sortBoardCards,
  type BoardDateFilterMode,
  type BoardFilter,
  type BoardSort,
  type BoardSortDir,
} from "./boardModel";

export type BoardView = "active" | "completed" | "archive";
export type InspectorMode = "preview" | "edit";

export const ALL_SWIMLANE_ID = "__all__";

export const COLUMN_SORT_OPTIONS: readonly {
  mode: ColumnSortMode;
  label: string;
  badge: string;
}[] = [
  { mode: "manual", label: "Manual", badge: "" },
  { mode: "priority_asc", label: "Priority ↑", badge: "P↑" },
  { mode: "priority_desc", label: "Priority ↓", badge: "P↓" },
  { mode: "due_asc", label: "Due Date", badge: "Due" },
  { mode: "title_asc", label: "Title A–Z", badge: "A–Z" },
];

export interface CardDragPayload {
  cardId: number;
  sourceSwimId: string;
}

export type ColumnDropResolution =
  | { kind: "move-column"; movingColumnId: number; targetIndex: number }
  | {
      kind: "drop-card";
      cardId: number;
      sourceSwimId: string;
      columnId: number;
      dropIndex: null;
      targetSwimId: string;
      isAll: boolean;
    };

export interface CardSlotDropResolution {
  cardId: number;
  sourceSwimId: string;
  columnId: number;
  dropIndex: number;
  targetSwimId: string;
  isAll: boolean;
}

export interface PlannedCardPlacement {
  cardId: number;
  columnId: number;
  dropIndex: number | null;
  assignees: string[];
  priorityPatch: PriorityPatch;
  shiftedPriorities: PriorityShift[];
}

export interface SwimlaneDescriptor {
  id: string;
  label: string;
}

export interface ProjectedColumnView {
  column: BoardColumn;
  sortMode: ColumnSortMode;
  cards: BoardCard[];
  isCollapsed: boolean;
  isDimmed: boolean;
  showAdd: boolean;
  composerKey: string;
}

export interface ProjectedSwimlaneView {
  swim: SwimlaneDescriptor;
  isAll: boolean;
  totalCount: number;
  columns: ProjectedColumnView[];
}

export interface BoardProjectionInput {
  boardId: number | null;
  columns: readonly BoardColumn[];
  cards: readonly BoardCard[] | null;
  roster: readonly AssigneeOption[];
  view: BoardView;
  titleQuery: string;
  dateMode: BoardDateFilterMode;
  dateDay: string;
  assigneeFilter: string;
  sortAxis: BoardSort;
  sortDirection: BoardSortDir;
  columnSortById: Readonly<Record<string, ColumnSortMode>>;
  swimlanesOpen: boolean;
  draggingCardId: number | null;
  focusedColumnId: number | null;
  collapsedColumns: Readonly<Record<number, boolean>>;
  openCard: BoardCard | null;
}

export interface BoardProjection {
  sheet: BoardColumn[];
  activeCards: BoardCard[];
  completedCards: BoardCard[];
  filteredCompletedCards: BoardCard[];
  rosterBySlug: Map<string, AssigneeOption>;
  latestPulseIso: string | null;
  activeFocusedColumnId: number | null;
  dynamicSwimlanes: SwimlaneDescriptor[];
  visibleSwimlanes: SwimlaneDescriptor[];
  swimlaneViews: ProjectedSwimlaneView[];
  openColumnCardIds: number[];
  openColumnIndex: number;
  filter: BoardFilter;
}

export interface TransferBoardSection {
  key: string;
  label: string;
  boards: BoardRecord[];
}

export interface ResolvedRecentCard {
  boardId: number;
  cardId: number;
  title: string;
  boardName: string;
}

export interface InspectorState {
  panelId: number | null;
  mode: InspectorMode;
  editTitle: string;
  noteDraft: string;
  externalUpdatePending: boolean;
  askAgentMenuOpen: boolean;
  lastSyncedCardId: number | null;
}

export const INITIAL_INSPECTOR_STATE: InspectorState = {
  panelId: null,
  mode: "preview",
  editTitle: "",
  noteDraft: "",
  externalUpdatePending: false,
  askAgentMenuOpen: false,
  lastSyncedCardId: null,
};

export type BoardConfirmRequest =
  | { kind: "complete"; card: BoardCard }
  | { kind: "column"; column: BoardColumn }
  | { kind: "delete-card"; id: number; title: string }
  | { kind: "delete-many"; ids: number[] };

export interface ConfirmDialogCopy {
  title: string;
  body: string;
  confirmLabel: string;
  destructive: boolean;
}

export type BoardKeyAction =
  | "focus-filter"
  | "enter-edit"
  | "prev-card"
  | "next-card"
  | "select-all"
  | null;

// ---------------------------------------------------------------------------
// General card & URL helpers
// ---------------------------------------------------------------------------

export function cardAssigneesList(card: BoardCard): string[] {
  if (card.assignees.length > 0) {
    return card.assignees;
  }
  return card.assignee ? [card.assignee] : [];
}

export function parseSortAxis(value: string): BoardSort {
  if (value === "priority" || value === "date" || value === "title") {
    return value;
  }
  return "priority";
}

export function localNow(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day} ${hour}:${minute}`;
}

export function resolveViewFromSearch(search: string): BoardView {
  return new URLSearchParams(search).get("archive") === "1" ? "archive" : "active";
}

export function buildViewSearch(currentSearch: string, nextView: BoardView): string {
  const params = new URLSearchParams(currentSearch);
  if (nextView === "archive") {
    params.set("archive", "1");
  } else {
    params.delete("archive");
  }
  return `?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// 1. Pure drag-payload parsing & drop-target resolution
// ---------------------------------------------------------------------------

export function encodeCardDragPayload(
  cardId: number,
  sourceSwimId: string,
  isAll: boolean,
): string {
  return `card:${cardId}:${isAll ? "" : sourceSwimId}`;
}

export function encodeColumnDragPayload(columnId: number): string {
  return `column:${columnId}`;
}

export function parseColumnDragPayload(raw: string): number | null {
  if (!raw.startsWith("column:")) {
    return null;
  }
  const id = Number(raw.slice(7));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function parseCardDragPayload(raw: string): CardDragPayload | null {
  if (raw.startsWith("card:")) {
    const rest = raw.slice(5);
    const sep = rest.indexOf(":");
    if (sep < 0) {
      const cardId = Number(rest);
      return Number.isSafeInteger(cardId) && cardId > 0
        ? { cardId, sourceSwimId: "" }
        : null;
    }
    const cardId = Number(rest.slice(0, sep));
    const sourceSwimId = rest.slice(sep + 1);
    return Number.isSafeInteger(cardId) && cardId > 0
      ? { cardId, sourceSwimId }
      : null;
  }
  const cardId = Number(raw);
  return Number.isSafeInteger(cardId) && cardId > 0
    ? { cardId, sourceSwimId: "" }
    : null;
}

export function resolveColumnDrop(
  raw: string,
  targetColumnId: number,
  sheet: readonly BoardColumn[],
  targetSwimId: string,
  isAll: boolean,
): ColumnDropResolution | null {
  const movingColumnId = parseColumnDragPayload(raw);
  if (movingColumnId !== null) {
    const targetIndex = sheet.findIndex((item) => item.id === targetColumnId);
    if (movingColumnId !== targetColumnId && targetIndex >= 0) {
      return { kind: "move-column", movingColumnId, targetIndex };
    }
    return null;
  }
  const parsed = parseCardDragPayload(raw);
  if (!parsed) {
    return null;
  }
  return {
    kind: "drop-card",
    cardId: parsed.cardId,
    sourceSwimId: parsed.sourceSwimId,
    columnId: targetColumnId,
    dropIndex: null,
    targetSwimId,
    isAll,
  };
}

export function resolveOpenSlotIndex(
  cards: readonly BoardCard[],
  columnId: number,
  targetCardId: number,
  movingCardId: number,
  sortAxis: BoardSort,
  sortDirection: BoardSortDir,
): number {
  const colCards = sortBoardCards(
    cards.filter(
      (c) => c.column_id === columnId && c.completed_at === null && c.id !== movingCardId,
    ),
    sortAxis,
    sortDirection,
  );
  return colCards.findIndex((c) => c.id === targetCardId);
}

export function resolveCardSlotDrop(
  raw: string,
  columnId: number,
  targetCardId: number,
  cards: readonly BoardCard[],
  sortAxis: BoardSort,
  sortDirection: BoardSortDir,
  targetSwimId: string,
  isAll: boolean,
): CardSlotDropResolution | null {
  if (raw.startsWith("column:")) {
    return null;
  }
  const parsed = parseCardDragPayload(raw);
  if (!parsed) {
    return null;
  }
  const slot = resolveOpenSlotIndex(
    cards,
    columnId,
    targetCardId,
    parsed.cardId,
    sortAxis,
    sortDirection,
  );
  if (slot < 0) {
    return null;
  }
  return {
    cardId: parsed.cardId,
    sourceSwimId: parsed.sourceSwimId,
    columnId,
    dropIndex: slot,
    targetSwimId,
    isAll,
  };
}

export function planCardPlacement(params: {
  cards: readonly BoardCard[];
  cardId: number;
  sourceSwimId: string;
  columnId: number;
  dropIndex: number | null;
  targetSwimId: string;
  isAll: boolean;
  sortAxis: BoardSort;
  sortDirection: BoardSortDir;
}): PlannedCardPlacement | null {
  const {
    cards,
    cardId,
    sourceSwimId,
    columnId,
    dropIndex,
    targetSwimId,
    isAll,
    sortAxis,
    sortDirection,
  } = params;
  const movingCard = cards.find((item) => item.id === cardId);
  if (!movingCard) {
    return null;
  }
  const currentAssignees = cardAssigneesList(movingCard);
  const assignees = isAll
    ? [...currentAssignees]
    : computeSwimlaneSwap(currentAssignees, sourceSwimId, targetSwimId);

  const colWithoutDragged = sortBoardCards(
    cards.filter(
      (item) =>
        item.column_id === columnId &&
        item.completed_at === null &&
        item.id !== cardId,
    ),
    sortAxis,
    sortDirection,
  );
  const prioResult = computeDroppedPriority(
    colWithoutDragged,
    dropIndex,
    sortAxis,
    sortDirection,
    movingCard.priority,
  );
  const priorityPatch: PriorityPatch = prioResult ? prioResult.priority : { mode: "keep" };
  const shiftedPriorities: PriorityShift[] = prioResult ? prioResult.shifted : [];

  return {
    cardId,
    columnId,
    dropIndex,
    assignees,
    priorityPatch,
    shiftedPriorities,
  };
}

// ---------------------------------------------------------------------------
// 2. Card filtering, column sorting, and derived view projection
// ---------------------------------------------------------------------------

export function sortColumnCards(
  cards: readonly BoardCard[],
  mode: ColumnSortMode,
): BoardCard[] {
  const copy = [...cards];
  if (mode === "manual") {
    return copy.sort((a, b) => a.position - b.position || a.id - b.id);
  }
  if (mode === "priority_asc") {
    return copy.sort((a, b) => {
      const pa = a.priority ?? Number.POSITIVE_INFINITY;
      const pb = b.priority ?? Number.POSITIVE_INFINITY;
      return pa - pb || a.position - b.position || a.id - b.id;
    });
  }
  if (mode === "priority_desc") {
    return copy.sort((a, b) => {
      const pa = a.priority ?? Number.NEGATIVE_INFINITY;
      const pb = b.priority ?? Number.NEGATIVE_INFINITY;
      return pb - pa || a.position - b.position || a.id - b.id;
    });
  }
  if (mode === "due_asc") {
    return copy.sort((a, b) => {
      const da = a.card_date ? `${a.card_date} ${a.at_time ?? "99:99"}` : "\uffff";
      const db = b.card_date ? `${b.card_date} ${b.at_time ?? "99:99"}` : "\uffff";
      return da.localeCompare(db) || a.position - b.position || a.id - b.id;
    });
  }
  return copy.sort(
    (a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) ||
      a.position - b.position ||
      a.id - b.id,
  );
}

export function cardBelongsToSwimlane(
  card: BoardCard,
  swimId: string,
  isAll: boolean,
): boolean {
  if (isAll) {
    return true;
  }
  const list = cardAssigneesList(card);
  return swimId === "" ? list.length === 0 : list.includes(swimId);
}

export function resolveFocusedColumnId(
  focusedColumnId: number | null,
  sheet: readonly BoardColumn[],
): number | null {
  return focusedColumnId !== null && sheet.some((col) => col.id === focusedColumnId)
    ? focusedColumnId
    : null;
}

export function toggleFocusedColumn(
  currentFocusedId: number | null,
  columnId: number,
): number | null {
  return currentFocusedId === columnId ? null : columnId;
}

export function setColumnCollapsed(
  collapsed: Readonly<Record<number, boolean>>,
  columnId: number,
  isCollapsed: boolean,
): Record<number, boolean> {
  return { ...collapsed, [columnId]: isCollapsed };
}

export function computeBoardProjection(input: BoardProjectionInput): BoardProjection {
  const filter: BoardFilter = {
    title: input.titleQuery,
    dateMode: input.dateMode,
    day: input.dateDay,
    done: "any",
    assignee: input.assigneeFilter || undefined,
  };
  const matches = (card: BoardCard): boolean => cardMatches(card, filter);
  const ordered = (list: readonly BoardCard[]): BoardCard[] =>
    sortBoardCards(list, input.sortAxis, input.sortDirection);

  const sheet = input.columns.filter((column) => column.board_id === input.boardId);
  const allCards = input.cards ?? [];
  const activeCards = allCards.filter((c) => c.completed_at === null);
  const completedCards = allCards.filter((c) => c.completed_at !== null);
  const filteredCompletedCards = ordered(completedCards.filter(matches));

  const rosterBySlug = new Map<string, AssigneeOption>(
    input.roster.map((opt) => [opt.slug.toLowerCase(), opt]),
  );

  const latestPulseIso = activeCards.reduce<string | null>((latest, card) => {
    if (!card.pulse_updated_at) {
      return latest;
    }
    if (!latest || card.pulse_updated_at > latest) {
      return card.pulse_updated_at;
    }
    return latest;
  }, null);

  const activeFocusedColumnId = resolveFocusedColumnId(input.focusedColumnId, sheet);

  const dynamicSwimlanes: SwimlaneDescriptor[] = [{ id: "", label: "Unassigned" }];
  const seenSlugs = new Set<string>([""]);
  for (const opt of input.roster) {
    const slug = opt.slug.toLowerCase();
    if (!seenSlugs.has(slug)) {
      seenSlugs.add(slug);
      dynamicSwimlanes.push({ id: slug, label: opt.display_name });
    }
  }
  for (const card of activeCards) {
    for (const rawSlug of cardAssigneesList(card)) {
      const slug = rawSlug.toLowerCase();
      if (!seenSlugs.has(slug)) {
        seenSlugs.add(slug);
        dynamicSwimlanes.push({ id: slug, label: rawSlug });
      }
    }
  }

  const visibleSwimlanes: SwimlaneDescriptor[] = input.swimlanesOpen
    ? dynamicSwimlanes.filter((swim) => {
        if (swim.id === "") {
          return true;
        }
        const hasCards = activeCards.some(
          (card) => matches(card) && cardAssigneesList(card).includes(swim.id),
        );
        if (hasCards) {
          return true;
        }
        // Reveal empty roster swimlanes as drop targets only while dragging a card
        return input.draggingCardId !== null && rosterBySlug.has(swim.id);
      })
    : [{ id: ALL_SWIMLANE_ID, label: "" }];

  const swimlaneViews: ProjectedSwimlaneView[] = visibleSwimlanes.map((swim) => {
    const isAll = swim.id === ALL_SWIMLANE_ID;
    const matchingInSwim = activeCards.filter(
      (card) => matches(card) && cardBelongsToSwimlane(card, swim.id, isAll),
    );
    const columns: ProjectedColumnView[] = sheet.map((column) => {
      const sortMode: ColumnSortMode = input.columnSortById[String(column.id)] ?? "manual";
      const filteredColumnCards = matchingInSwim.filter(
        (card) => card.column_id === column.id,
      );
      const cards =
        sortMode === "manual"
          ? ordered(filteredColumnCards)
          : sortColumnCards(filteredColumnCards, sortMode);
      return {
        column,
        sortMode,
        cards,
        isCollapsed: input.collapsedColumns[column.id] === true,
        isDimmed: activeFocusedColumnId !== null && activeFocusedColumnId !== column.id,
        showAdd: isAll || swim.id === "",
        composerKey: `${swim.id}:${column.id}`,
      };
    });
    return {
      swim,
      isAll,
      totalCount: matchingInSwim.length,
      columns,
    };
  });

  let openColumnCardIds: number[] = [];
  if (
    input.view === "active" &&
    input.openCard !== null &&
    input.openCard.archived_at === null
  ) {
    const targetColumnId = input.openCard.column_id;
    const colCards = activeCards.filter(
      (card) => card.column_id === targetColumnId && matches(card),
    );
    if (input.swimlanesOpen) {
      const ids: number[] = [];
      const seenIds = new Set<number>();
      for (const swim of visibleSwimlanes) {
        const laneCards = ordered(
          colCards.filter((card) => cardBelongsToSwimlane(card, swim.id, false)),
        );
        for (const card of laneCards) {
          if (!seenIds.has(card.id)) {
            seenIds.add(card.id);
            ids.push(card.id);
          }
        }
      }
      openColumnCardIds = ids;
    } else {
      openColumnCardIds = ordered(colCards).map((card) => card.id);
    }
  }
  const openColumnIndex =
    input.openCard !== null ? openColumnCardIds.indexOf(input.openCard.id) : -1;

  return {
    sheet,
    activeCards,
    completedCards,
    filteredCompletedCards,
    rosterBySlug,
    latestPulseIso,
    activeFocusedColumnId,
    dynamicSwimlanes,
    visibleSwimlanes,
    swimlaneViews,
    openColumnCardIds,
    openColumnIndex,
    filter,
  };
}

export function groupBoardsForTransfer(
  boards: readonly BoardRecord[],
  groups: readonly BoardGroup[],
  currentBoardId: number | null,
): {
  otherBoards: BoardRecord[];
  sections: TransferBoardSection[];
  firstGroupedBoardId: number | null;
} {
  const otherBoards = boards.filter((b) => b.id !== currentBoardId);
  const sortedGroups = [...groups].sort((a, b) => a.position - b.position || a.id - b.id);
  const knownGroupIds = new Set(sortedGroups.map((g) => g.id));
  const sections: TransferBoardSection[] = [];
  for (const group of sortedGroups) {
    const members = otherBoards
      .filter((b) => b.group_id === group.id)
      .sort((a, b) => a.position - b.position || a.id - b.id);
    if (members.length > 0) {
      sections.push({ key: `group:${group.id}`, label: group.name, boards: members });
    }
  }
  const ungrouped = otherBoards
    .filter((b) => !knownGroupIds.has(b.group_id))
    .sort((a, b) => a.position - b.position || a.id - b.id);
  if (ungrouped.length > 0) {
    sections.push({ key: "ungrouped", label: "Ungrouped", boards: ungrouped });
  }
  const firstGroupedBoardId = sections[0]?.boards[0]?.id ?? otherBoards[0]?.id ?? null;
  return { otherBoards, sections, firstGroupedBoardId };
}

export function collectCrossBoardIdsKey(
  recentlyTouchedCards: readonly RecentCardRef[],
  activeBoardId: number | null,
  boards: readonly BoardRecord[],
): string {
  const ids = new Set<number>();
  for (const ref of recentlyTouchedCards) {
    if (ref.boardId !== activeBoardId && boards.some((b) => b.id === ref.boardId)) {
      ids.add(ref.boardId);
    }
  }
  return [...ids].sort((a, b) => a - b).join(",");
}

export function resolveRecentCards(
  recentlyTouchedCards: readonly RecentCardRef[],
  boards: readonly BoardRecord[],
  activeBoardId: number | null,
  activeCards: readonly BoardCard[] | null,
  crossBoardCards: Readonly<Record<number, readonly BoardCard[]>>,
): ResolvedRecentCard[] {
  const boardNameById = new Map(boards.map((b) => [b.id, b.name]));
  const activeCardsById = new Map((activeCards ?? []).map((c) => [c.id, c]));
  const out: ResolvedRecentCard[] = [];
  for (const ref of recentlyTouchedCards) {
    const boardName = boardNameById.get(ref.boardId);
    if (!boardName) {
      continue;
    }
    const card =
      ref.boardId === activeBoardId
        ? activeCardsById.get(ref.cardId)
        : crossBoardCards[ref.boardId]?.find((c) => c.id === ref.cardId);
    if (!card || card.archived_at !== null) {
      continue;
    }
    out.push({
      boardId: ref.boardId,
      cardId: ref.cardId,
      title: card.title,
      boardName,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Inspector state machine & draft/confirmation transitions
// ---------------------------------------------------------------------------

export function isInspectorDirty(
  state: Pick<InspectorState, "editTitle" | "noteDraft">,
  openCard: BoardCard | null,
): boolean {
  return (
    openCard !== null &&
    (state.editTitle.trim() !== openCard.title ||
      state.noteDraft !== (openCard.description ?? ""))
  );
}

export function openInspectorCard(
  state: InspectorState,
  card: BoardCard,
): InspectorState {
  return {
    ...state,
    panelId: card.id,
    mode: "preview",
    editTitle: card.title,
    noteDraft: card.description ?? "",
    externalUpdatePending: false,
    askAgentMenuOpen: false,
    lastSyncedCardId: card.id,
  };
}

export function selectInspectorCardId(
  state: InspectorState,
  cardId: number | null,
): InspectorState {
  if (cardId === null) {
    return closeInspector(state);
  }
  return {
    ...state,
    panelId: cardId,
    mode: "preview",
    askAgentMenuOpen: false,
  };
}

export function closeInspector(state: InspectorState): InspectorState {
  return {
    ...state,
    panelId: null,
    mode: "preview",
    externalUpdatePending: false,
    askAgentMenuOpen: false,
    lastSyncedCardId: null,
  };
}

export function setInspectorModeTransition(
  state: InspectorState,
  mode: InspectorMode,
): InspectorState {
  if (state.mode === mode) {
    return state;
  }
  return { ...state, mode };
}

export function syncInspectorWithCard(
  state: InspectorState,
  openCard: BoardCard | null,
  cardsLoaded: boolean,
): { state: InspectorState; removedExternally: boolean } {
  if (!openCard) {
    if (state.panelId !== null && cardsLoaded) {
      return {
        state: closeInspector(state),
        removedExternally: true,
      };
    }
    if (state.lastSyncedCardId === null) {
      return { state, removedExternally: false };
    }
    return {
      state: { ...state, lastSyncedCardId: null },
      removedExternally: false,
    };
  }

  const switchedCard = state.lastSyncedCardId !== openCard.id;
  if (switchedCard) {
    return {
      state: {
        ...state,
        lastSyncedCardId: openCard.id,
        editTitle: openCard.title,
        noteDraft: openCard.description ?? "",
        externalUpdatePending: false,
        askAgentMenuOpen: false,
      },
      removedExternally: false,
    };
  }

  if (state.mode === "edit" && isInspectorDirty(state, openCard)) {
    if (state.externalUpdatePending) {
      return { state, removedExternally: false };
    }
    return {
      state: { ...state, externalUpdatePending: true },
      removedExternally: false,
    };
  }

  const nextDesc = openCard.description ?? "";
  if (
    state.editTitle === openCard.title &&
    state.noteDraft === nextDesc &&
    !state.externalUpdatePending
  ) {
    return { state, removedExternally: false };
  }

  return {
    state: {
      ...state,
      editTitle: openCard.title,
      noteDraft: nextDesc,
      externalUpdatePending: false,
    },
    removedExternally: false,
  };
}

export function reloadInspectorFromCard(
  state: InspectorState,
  openCard: BoardCard,
): InspectorState {
  return {
    ...state,
    editTitle: openCard.title,
    noteDraft: openCard.description ?? "",
    externalUpdatePending: false,
  };
}

export function canNavigateInspectorCard(
  state: Pick<InspectorState, "mode" | "editTitle" | "noteDraft">,
  openCard: BoardCard | null,
): boolean {
  return !(state.mode === "edit" && isInspectorDirty(state, openCard));
}

export function navigateInspectorAdjacent(
  state: Pick<InspectorState, "mode" | "editTitle" | "noteDraft">,
  openColumnCardIds: readonly number[],
  openCard: BoardCard | null,
  delta: -1 | 1,
): number | null {
  if (!openCard || !canNavigateInspectorCard(state, openCard)) {
    return null;
  }
  return adjacentColumnCardId(openColumnCardIds, openCard.id, delta);
}

export function resolvePostCompletionPanelAction(params: {
  completedCardId: number;
  currentPanelId: number | null;
  startBoardId: number | null;
  currentBoardId: number | null;
  nextAfterComplete: number | null | undefined;
  nextCards: readonly BoardCard[];
  filter: BoardFilter;
}): { kind: "keep" } | { kind: "select"; cardId: number } | { kind: "close" } {
  const {
    completedCardId,
    currentPanelId,
    startBoardId,
    currentBoardId,
    nextAfterComplete,
    nextCards,
    filter,
  } = params;
  if (
    nextAfterComplete === undefined ||
    currentPanelId !== completedCardId ||
    currentBoardId !== startBoardId
  ) {
    return { kind: "keep" };
  }
  const stillVisible = nextCards.some(
    (item) =>
      item.id === completedCardId &&
      item.completed_at === null &&
      cardMatches(item, filter),
  );
  if (stillVisible) {
    return { kind: "keep" };
  }
  if (
    nextAfterComplete !== null &&
    nextCards.some((item) => item.id === nextAfterComplete && item.completed_at === null)
  ) {
    return { kind: "select", cardId: nextAfterComplete };
  }
  return { kind: "close" };
}

export function resolveAssignedAgents(
  card: BoardCard,
  rosterBySlug: ReadonlyMap<string, AssigneeOption>,
): AssigneeOption[] {
  const agents: AssigneeOption[] = [];
  for (const slug of cardAssigneesList(card)) {
    const opt = rosterBySlug.get(slug.toLowerCase());
    if (opt !== undefined && opt.kind === "agent") {
      agents.push(opt);
    }
  }
  return agents;
}

export function validateNewCardDraft(params: {
  title: string;
  description: string;
  priorityRaw: string;
  assignees: readonly string[];
}):
  | {
      ok: true;
      title: string;
      description: string | null;
      priority: number | null;
      assignees: string[] | null;
    }
  | { ok: false; error: string | null } {
  const title = params.title.trim();
  if (title.length === 0) {
    return { ok: false, error: null };
  }
  const parsedPriority = readPriority(params.priorityRaw);
  if (parsedPriority === undefined) {
    return { ok: false, error: "Priority must be a whole number from 1 to 99." };
  }
  const trimmedDesc = params.description.trim();
  return {
    ok: true,
    title,
    description: trimmedDesc.length > 0 ? trimmedDesc : null,
    priority: parsedPriority,
    assignees: params.assignees.length > 0 ? [...params.assignees] : null,
  };
}

export function validateReminderLead(
  rawMinutes: string,
): { ok: true; leadMinutes: number | null } | { ok: false; error: string } {
  const trimmed = rawMinutes.trim();
  if (trimmed.length === 0) {
    return { ok: true, leadMinutes: null };
  }
  const lead = Number(trimmed);
  if (!Number.isInteger(lead) || lead < 0) {
    return { ok: false, error: "A reminder lead is zero or more minutes." };
  }
  return { ok: true, leadMinutes: lead };
}

export function shouldPromptQueueForDiablo(
  updatedCard: BoardCard | undefined,
  cardDate: string | null,
  promptEnabled: boolean,
): boolean {
  return (
    cardDate !== null &&
    promptEnabled &&
    updatedCard !== undefined &&
    updatedCard.card_type === "advanced" &&
    updatedCard.diablo_marked_at === null
  );
}

export function describeConfirmRequest(ask: BoardConfirmRequest): ConfirmDialogCopy {
  if (ask.kind === "complete") {
    return {
      title: `Send “${ask.card.title}” to Completed?`,
      body: "The card moves to Completed until you reopen or archive it.",
      confirmLabel: "Send",
      destructive: false,
    };
  }
  if (ask.kind === "column") {
    return {
      title: `Delete column ${ask.column.name}?`,
      body: "Move any cards off this column first.",
      confirmLabel: "Delete",
      destructive: true,
    };
  }
  if (ask.kind === "delete-many") {
    return {
      title: `Delete ${ask.ids.length} archived card${ask.ids.length === 1 ? "" : "s"}?`,
      body: "This permanently deletes the archived card(s).",
      confirmLabel: "Delete",
      destructive: true,
    };
  }
  return {
    title: `Delete “${ask.title}”?`,
    body: "This permanently deletes the archived card(s).",
    confirmLabel: "Delete",
    destructive: true,
  };
}

export function toggleArchiveSelection(
  current: readonly number[],
  cardId: number,
  checked: boolean,
): number[] {
  if (checked) {
    return current.includes(cardId) ? [...current] : [...current, cardId];
  }
  return current.filter((id) => id !== cardId);
}

export function toggleAllArchiveSelection(
  current: readonly number[],
  archived: readonly Pick<BoardCard, "id">[],
): number[] {
  return current.length === archived.length ? [] : archived.map((c) => c.id);
}

export function pruneArchiveSelection(
  current: readonly number[],
  removedId: number,
): number[] {
  return current.filter((id) => id !== removedId);
}

// ---------------------------------------------------------------------------
// 4. Forgejo ref cache policy & status lookup
// ---------------------------------------------------------------------------

export function extractUniqueForgejoRefs(cards: readonly BoardCard[] | null): string[] {
  if (!cards) {
    return [];
  }
  const refs = new Set<string>();
  for (const card of cards) {
    const ref = card.forgejo_ref?.trim();
    if (ref) {
      refs.add(ref);
    }
  }
  return Array.from(refs);
}

export function selectPendingForgejoRefs(
  uniqueRefs: readonly string[],
  requested: Set<string>,
): string[] {
  const pending: string[] = [];
  for (const ref of uniqueRefs) {
    if (!requested.has(ref)) {
      requested.add(ref);
      pending.push(ref);
    }
  }
  return pending;
}

export function invalidateForgejoRef(
  requested: Set<string>,
  savedRef: string | null | undefined,
): void {
  const trimmed = savedRef?.trim();
  if (trimmed) {
    requested.delete(trimmed);
  }
}

export function releaseInFlightForgejoRefs(
  requested: Set<string>,
  inFlight: Iterable<string>,
): void {
  for (const ref of inFlight) {
    requested.delete(ref);
  }
}

export function formatForgejoStatusLabel(status: ForgejoRefStatus): string {
  if (status.is_pr && status.merged) {
    return `#${status.number} · Merged`;
  }
  if (status.state.toLowerCase() === "closed") {
    return `#${status.number} · Closed`;
  }
  return `#${status.number} · Open`;
}

export function forgejoStatusClasses(status: ForgejoRefStatus): string {
  if (status.is_pr && status.merged) {
    return "border-primary/30 bg-primary/15 text-primary hover:bg-primary/25";
  }
  if (status.state.toLowerCase() === "closed") {
    return "border-border bg-muted text-muted-foreground hover:bg-muted/80";
  }
  return "border-border bg-accent/70 text-accent-foreground hover:bg-accent";
}

export function lookupForgejoRefStatus(
  card: Pick<BoardCard, "forgejo_ref">,
  statuses: Readonly<Record<string, ForgejoRefStatus>>,
): { ref: string; status: ForgejoRefStatus | undefined } | null {
  const ref = card.forgejo_ref?.trim();
  if (!ref) {
    return null;
  }
  return { ref, status: statuses[ref] };
}

// ---------------------------------------------------------------------------
// 5. Board-local keyboard shortcut resolution
// ---------------------------------------------------------------------------

export function resolveBoardKeyAction(params: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isEditable: boolean;
  panelId: number | null;
  inspectorMode: InspectorMode;
  openColumnCardIds: readonly number[];
  hasConfirmDialog: boolean;
  hasQueuePrompt: boolean;
  hasBlockingModal: boolean;
  view?: BoardView;
  hasOpenOverlay?: boolean;
  focusInDrawerOrInspector?: boolean;
}): BoardKeyAction {
  if (params.isEditable) {
    return null;
  }
  if (
    (params.key === "a" || params.key === "A") &&
    (params.ctrlKey || params.metaKey) &&
    !params.altKey &&
    !params.shiftKey &&
    (params.view ?? "active") === "active" &&
    !params.hasBlockingModal &&
    !params.hasOpenOverlay &&
    !params.hasConfirmDialog &&
    !params.hasQueuePrompt &&
    !params.focusInDrawerOrInspector
  ) {
    return "select-all";
  }
  if (params.key === "/") {
    return "focus-filter";
  }
  if (
    (params.key === "e" || params.key === "E") &&
    !params.ctrlKey &&
    !params.metaKey &&
    !params.altKey &&
    params.panelId !== null &&
    params.inspectorMode === "preview"
  ) {
    return "enter-edit";
  }
  if (
    params.panelId !== null &&
    params.inspectorMode === "preview" &&
    params.openColumnCardIds.includes(params.panelId) &&
    !params.hasConfirmDialog &&
    !params.hasQueuePrompt &&
    !params.hasBlockingModal &&
    !params.ctrlKey &&
    !params.metaKey &&
    !params.altKey &&
    !params.shiftKey
  ) {
    if (params.key === "ArrowLeft" || params.key === "ArrowUp") {
      return "prev-card";
    }
    if (params.key === "ArrowRight" || params.key === "ArrowDown") {
      return "next-card";
    }
  }
  return null;
}
