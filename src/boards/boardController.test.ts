import { describe, expect, test } from "bun:test";

import type {
  AssigneeOption,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  ForgejoRefStatus,
} from "../desk/types";
import {
  ALL_SWIMLANE_ID,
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
  isInspectorDirty,
  localNow,
  lookupForgejoRefStatus,
  navigateInspectorAdjacent,
  openInspectorCard,
  parseCardDragPayload,
  parseColumnDragPayload,
  parseSortAxis,
  planCardPlacement,
  pruneArchiveSelection,
  releaseInFlightForgejoRefs,
  reloadInspectorFromCard,
  resolveAssignedAgents,
  resolveBoardKeyAction,
  resolveCardSlotDrop,
  resolveColumnDrop,
  resolveFocusedColumnId,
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
  type BoardProjectionInput,
} from "./boardController";

function makeCard(overrides: Partial<BoardCard> & { id: number; title: string }): BoardCard {
  return {
    column_id: 1,
    position: 0,
    card_date: null,
    at_time: null,
    description: null,
    card_type: "simple",
    board_id: 10,
    board_name: "Alpha",
    completed_at: null,
    archived_at: null,
    lane: "Todo",
    diablo_marked_at: null,
    remind_minutes: null,
    reminded_at: null,
    cadence: null,
    assignee: null,
    assignees: [],
    priority: null,
    external_source: null,
    external_key: null,
    agent_pulse: null,
    pulse_note: null,
    pulse_updated_at: null,
    forgejo_ref: null,
    ...overrides,
  };
}

function makeColumn(overrides: Partial<BoardColumn> & { id: number; name: string }): BoardColumn {
  return {
    board_id: 10,
    position: 0,
    ...overrides,
  };
}

function makeRosterOption(
  overrides: Partial<AssigneeOption> & { slug: string; display_name: string },
): AssigneeOption {
  return {
    kind: "person",
    agent_id: null,
    custom_id: null,
    ...overrides,
  };
}

describe("boardController: drag payloads & drop resolution", () => {
  test("encodes and parses card and column drag payloads", () => {
    expect(encodeCardDragPayload(42, "rimuru", false)).toBe("card:42:rimuru");
    expect(encodeCardDragPayload(42, "rimuru", true)).toBe("card:42:");
    expect(encodeColumnDragPayload(7)).toBe("column:7");

    expect(parseCardDragPayload("card:42:rimuru")).toEqual({ cardId: 42, sourceSwimId: "rimuru" });
    expect(parseCardDragPayload("card:42:team:ops")).toEqual({
      cardId: 42,
      sourceSwimId: "team:ops",
    });
    expect(parseCardDragPayload("card:42")).toEqual({ cardId: 42, sourceSwimId: "" });
    expect(parseCardDragPayload("42")).toEqual({ cardId: 42, sourceSwimId: "" });
    expect(parseCardDragPayload("card:0:rimuru")).toBeNull();
    expect(parseCardDragPayload("card:-5:rimuru")).toBeNull();
    expect(parseCardDragPayload("card:1.5:rimuru")).toBeNull();
    expect(parseCardDragPayload("not-a-card")).toBeNull();

    expect(parseColumnDragPayload("column:9")).toBe(9);
    expect(parseColumnDragPayload("column:0")).toBeNull();
    expect(parseColumnDragPayload("card:9:")).toBeNull();
  });

  test("resolveColumnDrop handles column reorder, self-drop ignore, and card drop", () => {
    const sheet = [
      makeColumn({ id: 1, name: "Todo", position: 0 }),
      makeColumn({ id: 2, name: "Doing", position: 1 }),
      makeColumn({ id: 3, name: "Done", position: 2 }),
    ];

    expect(resolveColumnDrop("column:1", 3, sheet, ALL_SWIMLANE_ID, true)).toEqual({
      kind: "move-column",
      movingColumnId: 1,
      targetIndex: 2,
    });
    expect(resolveColumnDrop("column:2", 2, sheet, ALL_SWIMLANE_ID, true)).toBeNull();
    expect(resolveColumnDrop("column:1", 999, sheet, ALL_SWIMLANE_ID, true)).toBeNull();

    expect(resolveColumnDrop("card:15:frey", 2, sheet, "rimuru", false)).toEqual({
      kind: "drop-card",
      cardId: 15,
      sourceSwimId: "frey",
      columnId: 2,
      dropIndex: null,
      targetSwimId: "rimuru",
      isAll: false,
    });
    expect(resolveColumnDrop("garbage", 2, sheet, ALL_SWIMLANE_ID, true)).toBeNull();
  });

  test("resolveCardSlotDrop computes target slot index and ignores column drags", () => {
    const cards = [
      makeCard({ id: 1, title: "A", column_id: 2, priority: 1 }),
      makeCard({ id: 2, title: "B", column_id: 2, priority: 2 }),
      makeCard({ id: 3, title: "C", column_id: 2, priority: 3 }),
      makeCard({ id: 4, title: "Done", column_id: 2, priority: 1, completed_at: "2026-12-01" }),
    ];

    expect(
      resolveCardSlotDrop("column:1", 2, 2, cards, "priority", "asc", ALL_SWIMLANE_ID, true),
    ).toBeNull();

    // Dragging card 1 onto card 3: remaining open cards in col 2 are [2, 3], so card 3 is at index 1.
    expect(
      resolveCardSlotDrop("card:1:", 2, 3, cards, "priority", "asc", ALL_SWIMLANE_ID, true),
    ).toEqual({
      cardId: 1,
      sourceSwimId: "",
      columnId: 2,
      dropIndex: 1,
      targetSwimId: ALL_SWIMLANE_ID,
      isAll: true,
    });

    // Dropping onto a completed card returns null (not in open slot list)
    expect(
      resolveCardSlotDrop("card:1:", 2, 4, cards, "priority", "asc", ALL_SWIMLANE_ID, true),
    ).toBeNull();
  });

  test("planCardPlacement preserves all co-assignees on flat board and swaps only source swimlane in swimlanes", () => {
    const cards = [
      makeCard({ id: 10, title: "Moving", column_id: 1, priority: 8, assignees: ["frey", "rimuru", "gabiru"] }),
      makeCard({ id: 11, title: "Top", column_id: 2, priority: 1 }),
      makeCard({ id: 12, title: "Mid", column_id: 2, priority: 2 }),
    ];

    // Flat board (isAll = true): preserves all 3 co-assignees and computes priority shift at slot 0
    const flatPlan = planCardPlacement({
      cards,
      cardId: 10,
      sourceSwimId: "",
      columnId: 2,
      dropIndex: 0,
      targetSwimId: ALL_SWIMLANE_ID,
      isAll: true,
      sortAxis: "priority",
      sortDirection: "asc",
    });
    expect(flatPlan).toEqual({
      cardId: 10,
      columnId: 2,
      dropIndex: 0,
      assignees: ["frey", "rimuru", "gabiru"],
      priorityPatch: { mode: "set", value: 1 },
      shiftedPriorities: [
        { id: 11, priority: 2 },
        { id: 12, priority: 3 },
      ],
    });

    // Swimlane move (isAll = false): swaps "frey" -> "qa" while keeping "rimuru" and "gabiru"
    const swimPlan = planCardPlacement({
      cards,
      cardId: 10,
      sourceSwimId: "frey",
      columnId: 2,
      dropIndex: null,
      targetSwimId: "qa",
      isAll: false,
      sortAxis: "title",
      sortDirection: "asc",
    });
    expect(swimPlan).toEqual({
      cardId: 10,
      columnId: 2,
      dropIndex: null,
      assignees: ["qa", "rimuru", "gabiru"],
      priorityPatch: { mode: "keep" },
      shiftedPriorities: [],
    });

    expect(
      planCardPlacement({
        cards,
        cardId: 999,
        sourceSwimId: "",
        columnId: 2,
        dropIndex: null,
        targetSwimId: ALL_SWIMLANE_ID,
        isAll: true,
        sortAxis: "priority",
        sortDirection: "asc",
      }),
    ).toBeNull();
  });
});

describe("boardController: column sorting, filtering & view projection", () => {
  test("sortColumnCards supports all 5 column sort modes with deterministic tie-breaking", () => {
    expect(COLUMN_SORT_OPTIONS.map((o) => o.mode)).toEqual([
      "manual",
      "priority_asc",
      "priority_desc",
      "due_asc",
      "title_asc",
    ]);

    const cards = [
      makeCard({ id: 1, title: "beta", position: 2, priority: 3, card_date: "2026-12-10", at_time: "14:00" }),
      makeCard({ id: 2, title: "Alpha", position: 0, priority: null, card_date: null }),
      makeCard({ id: 3, title: "gamma", position: 1, priority: 1, card_date: "2026-12-10", at_time: "09:00" }),
      makeCard({ id: 4, title: "delta", position: 3, priority: 1, card_date: "2026-12-09" }),
    ];

    expect(sortColumnCards(cards, "manual").map((c) => c.id)).toEqual([2, 3, 1, 4]);
    expect(sortColumnCards(cards, "priority_asc").map((c) => c.id)).toEqual([3, 4, 1, 2]);
    expect(sortColumnCards(cards, "priority_desc").map((c) => c.id)).toEqual([1, 3, 4, 2]);
    expect(sortColumnCards(cards, "due_asc").map((c) => c.id)).toEqual([4, 3, 1, 2]);
    expect(sortColumnCards(cards, "title_asc").map((c) => c.id)).toEqual([2, 1, 4, 3]);
  });

  test("computeBoardProjection enforces focused/collapsed column invariants, swimlanes, and openColumnCardIds", () => {
    const columns = [
      makeColumn({ id: 1, name: "Todo", board_id: 10, position: 0 }),
      makeColumn({ id: 2, name: "Doing", board_id: 10, position: 1 }),
      makeColumn({ id: 3, name: "OtherBoard", board_id: 20, position: 0 }),
    ];
    const roster = [
      makeRosterOption({ slug: "rimuru", display_name: "Rimuru", kind: "agent" }),
      makeRosterOption({ slug: "frey", display_name: "Frey", kind: "person" }),
    ];
    const c1 = makeCard({
      id: 101,
      title: "Unassigned task",
      column_id: 1,
      priority: 2,
      pulse_updated_at: "2026-12-10T10:00:00Z",
    });
    const c2 = makeCard({
      id: 102,
      title: "Rimuru task",
      column_id: 1,
      priority: 1,
      assignees: ["rimuru", "ad-hoc"],
      pulse_updated_at: "2026-12-10T12:00:00Z",
    });
    const c3 = makeCard({
      id: 103,
      title: "Completed task",
      column_id: 1,
      completed_at: "2026-12-10T09:00:00Z",
    });

    const baseInput: BoardProjectionInput = {
      boardId: 10,
      columns,
      cards: [c1, c2, c3],
      roster,
      view: "active",
      titleQuery: "",
      dateMode: "any",
      dateDay: "",
      assigneeFilter: "",
      sortAxis: "priority",
      sortDirection: "asc",
      columnSortById: { "1": "title_asc" },
      swimlanesOpen: false,
      draggingCardId: null,
      focusedColumnId: 3, // belongs to another board -> must clear to null
      collapsedColumns: { 2: true },
      openCard: c1,
    };

    const flat = computeBoardProjection(baseInput);
    expect(flat.sheet.map((c) => c.id)).toEqual([1, 2]);
    expect(flat.activeFocusedColumnId).toBeNull();
    expect(flat.latestPulseIso).toBe("2026-12-10T12:00:00Z");
    expect(flat.activeCards.map((c) => c.id)).toEqual([101, 102]);
    expect(flat.completedCards.map((c) => c.id)).toEqual([103]);
    expect(flat.swimlaneViews).toHaveLength(1);
    expect(flat.swimlaneViews[0]?.isAll).toBe(true);
    // Column 1 has title_asc override: "Rimuru task" before "Unassigned task"
    expect(flat.swimlaneViews[0]?.columns[0]?.cards.map((c) => c.id)).toEqual([102, 101]);
    expect(flat.swimlaneViews[0]?.columns[1]?.isCollapsed).toBe(true);
    expect(flat.swimlaneViews[0]?.columns[1]?.isDimmed).toBe(false);
    // openColumnCardIds uses board sort (priority asc): c2 (P1) then c1 (P2)
    expect(flat.openColumnCardIds).toEqual([102, 101]);
    expect(flat.openColumnIndex).toBe(1);

    // Focusing column 1 dims column 2
    const focused = computeBoardProjection({ ...baseInput, focusedColumnId: 1 });
    expect(focused.activeFocusedColumnId).toBe(1);
    expect(focused.swimlaneViews[0]?.columns[0]?.isDimmed).toBe(false);
    expect(focused.swimlaneViews[0]?.columns[1]?.isDimmed).toBe(true);

    // Swimlanes open without dragging: hides empty roster lane "frey", shows unassigned + rimuru + ad-hoc
    const swimIdle = computeBoardProjection({ ...baseInput, swimlanesOpen: true });
    expect(swimIdle.visibleSwimlanes.map((s) => s.id)).toEqual(["", "rimuru", "ad-hoc"]);
    // openColumnCardIds deduplicates c2 even though it appears in both rimuru and ad-hoc lanes
    expect(swimIdle.openColumnCardIds).toEqual([101, 102]);

    // Swimlanes open WHILE dragging: reveals empty roster lane "frey" as a drop target
    const swimDragging = computeBoardProjection({
      ...baseInput,
      swimlanesOpen: true,
      draggingCardId: 101,
    });
    expect(swimDragging.visibleSwimlanes.map((s) => s.id)).toEqual(["", "rimuru", "frey", "ad-hoc"]);
  });

  test("focus and collapse helpers toggle cleanly", () => {
    const sheet = [makeColumn({ id: 1, name: "Todo" })];
    expect(resolveFocusedColumnId(1, sheet)).toBe(1);
    expect(resolveFocusedColumnId(99, sheet)).toBeNull();
    expect(toggleFocusedColumn(null, 1)).toBe(1);
    expect(toggleFocusedColumn(1, 1)).toBeNull();
    expect(toggleFocusedColumn(1, 2)).toBe(2);

    const collapsed = setColumnCollapsed({}, 1, true);
    expect(collapsed[1]).toBe(true);
    expect(setColumnCollapsed(collapsed, 1, false)[1]).toBe(false);
  });

  test("groupBoardsForTransfer and recent card resolution work across boards", () => {
    const groups: BoardGroup[] = [
      { id: 2, name: "Work", position: 1 },
      { id: 1, name: "Personal", position: 0 },
    ];
    const boards: BoardRecord[] = [
      { id: 10, name: "Current", group_id: 1, position: 0 },
      { id: 11, name: "Errands", group_id: 1, position: 1 },
      { id: 12, name: "Roadmap", group_id: 2, position: 0 },
      { id: 13, name: "Loose", group_id: 999, position: 0 },
    ];

    const transfer = groupBoardsForTransfer(boards, groups, 10);
    expect(transfer.otherBoards.map((b) => b.id)).toEqual([11, 12, 13]);
    expect(transfer.sections.map((s) => s.label)).toEqual(["Personal", "Work", "Ungrouped"]);
    expect(transfer.firstGroupedBoardId).toBe(11);

    const recentRefs = [
      { boardId: 10, cardId: 1, touchedAt: 100 },
      { boardId: 12, cardId: 2, touchedAt: 90 },
      { boardId: 12, cardId: 3, touchedAt: 80 }, // archived
      { boardId: 999, cardId: 4, touchedAt: 70 }, // deleted board
    ];
    expect(collectCrossBoardIdsKey(recentRefs, 10, boards)).toBe("12");

    const resolved = resolveRecentCards(
      recentRefs,
      boards,
      10,
      [makeCard({ id: 1, board_id: 10, title: "Active local" })],
      {
        12: [
          makeCard({ id: 2, board_id: 12, title: "Cross board" }),
          makeCard({ id: 3, board_id: 12, title: "Archived cross", archived_at: "2026-12-01" }),
        ],
      },
    );
    expect(resolved).toEqual([
      { boardId: 10, cardId: 1, title: "Active local", boardName: "Current" },
      { boardId: 12, cardId: 2, title: "Cross board", boardName: "Roadmap" },
    ]);
  });
});

describe("boardController: inspector state machine & confirmation transitions", () => {
  test("tracks dirty drafts, preserves edits on external update, and supports reload & external removal", () => {
    const cardV1 = makeCard({ id: 5, title: "Original", description: "Body v1" });
    let state = openInspectorCard(INITIAL_INSPECTOR_STATE, cardV1);
    expect(state.panelId).toBe(5);
    expect(state.mode).toBe("preview");
    expect(isInspectorDirty(state, cardV1)).toBe(false);

    // Enter edit mode and modify title
    state = setInspectorModeTransition(state, "edit");
    state = { ...state, editTitle: "Local unsaved edit" };
    expect(isInspectorDirty(state, cardV1)).toBe(true);
    expect(canNavigateInspectorCard(state, cardV1)).toBe(false);
    expect(navigateInspectorAdjacent(state, [4, 5, 6], cardV1, 1)).toBeNull();

    // Background update arrives while dirty in edit mode -> must NOT clobber draft
    const cardV2 = makeCard({ id: 5, title: "Remote update", description: "Body v2" });
    const syncedDirty = syncInspectorWithCard(state, cardV2, true);
    expect(syncedDirty.removedExternally).toBe(false);
    expect(syncedDirty.state.externalUpdatePending).toBe(true);
    expect(syncedDirty.state.editTitle).toBe("Local unsaved edit");

    // Reloading accepts remote values and clears pending banner
    state = reloadInspectorFromCard(syncedDirty.state, cardV2);
    expect(state.editTitle).toBe("Remote update");
    expect(state.noteDraft).toBe("Body v2");
    expect(state.externalUpdatePending).toBe(false);
    expect(canNavigateInspectorCard(state, cardV2)).toBe(true);
    expect(navigateInspectorAdjacent(state, [4, 5, 6], cardV2, 1)).toBe(6);

    // External card deletion while open closes inspector and flags removedExternally
    const removed = syncInspectorWithCard(state, null, true);
    expect(removed.removedExternally).toBe(true);
    expect(removed.state.panelId).toBeNull();
    expect(removed.state.mode).toBe("preview");
  });

  test("switching cards syncs drafts and resets menu/pending flags", () => {
    const cardA = makeCard({ id: 1, title: "A", description: "Desc A" });
    const cardB = makeCard({ id: 2, title: "B", description: "Desc B" });

    let state = openInspectorCard(INITIAL_INSPECTOR_STATE, cardA);
    state = { ...state, askAgentMenuOpen: true, externalUpdatePending: true };
    state = selectInspectorCardId(state, cardB.id);
    const synced = syncInspectorWithCard(state, cardB, true);
    expect(synced.state.editTitle).toBe("B");
    expect(synced.state.noteDraft).toBe("Desc B");
    expect(synced.state.askAgentMenuOpen).toBe(false);
    expect(synced.state.externalUpdatePending).toBe(false);
    expect(closeInspector(synced.state).panelId).toBeNull();
  });

  test("resolvePostCompletionPanelAction handles keep, select next, close, and recurring card", () => {
    const baseFilter = { title: "", dateMode: "any" as const, day: "", done: "any" as const };
    const card1Done = makeCard({ id: 1, title: "One", completed_at: "2026-12-10" });
    const card1Recurring = makeCard({ id: 1, title: "One", completed_at: null });
    const card2Open = makeCard({ id: 2, title: "Two", completed_at: null });

    // Recurring card still open and matching -> keep open
    expect(
      resolvePostCompletionPanelAction({
        completedCardId: 1,
        currentPanelId: 1,
        startBoardId: 10,
        currentBoardId: 10,
        nextAfterComplete: 2,
        nextCards: [card1Recurring, card2Open],
        filter: baseFilter,
      }),
    ).toEqual({ kind: "keep" });

    // Completed card disappears -> advance to nextAfterComplete
    expect(
      resolvePostCompletionPanelAction({
        completedCardId: 1,
        currentPanelId: 1,
        startBoardId: 10,
        currentBoardId: 10,
        nextAfterComplete: 2,
        nextCards: [card1Done, card2Open],
        filter: baseFilter,
      }),
    ).toEqual({ kind: "select", cardId: 2 });

    // Last card in column -> close panel
    expect(
      resolvePostCompletionPanelAction({
        completedCardId: 1,
        currentPanelId: 1,
        startBoardId: 10,
        currentBoardId: 10,
        nextAfterComplete: null,
        nextCards: [card1Done],
        filter: baseFilter,
      }),
    ).toEqual({ kind: "close" });

    // Board changed mid-flight -> keep
    expect(
      resolvePostCompletionPanelAction({
        completedCardId: 1,
        currentPanelId: 1,
        startBoardId: 10,
        currentBoardId: 20,
        nextAfterComplete: 2,
        nextCards: [card1Done, card2Open],
        filter: baseFilter,
      }),
    ).toEqual({ kind: "keep" });
  });

  test("validates new card drafts, reminder leads, Diablo queue prompt, archive selection, and confirm copy", () => {
    expect(
      validateNewCardDraft({ title: "   ", description: "", priorityRaw: "", assignees: [] }),
    ).toEqual({ ok: false, error: null });
    expect(
      validateNewCardDraft({ title: "Fix bug", description: "", priorityRaw: "120", assignees: [] }),
    ).toEqual({ ok: false, error: "Priority must be a whole number from 1 to 99." });
    expect(
      validateNewCardDraft({
        title: " Fix bug ",
        description: " Details ",
        priorityRaw: "5",
        assignees: ["rimuru"],
      }),
    ).toEqual({
      ok: true,
      title: "Fix bug",
      description: "Details",
      priority: 5,
      assignees: ["rimuru"],
    });

    expect(validateReminderLead("")).toEqual({ ok: true, leadMinutes: null });
    expect(validateReminderLead("15")).toEqual({ ok: true, leadMinutes: 15 });
    expect(validateReminderLead("-1").ok).toBe(false);
    expect(validateReminderLead("2.5").ok).toBe(false);

    const advCard = makeCard({ id: 1, title: "Meet", card_type: "advanced", diablo_marked_at: null });
    expect(shouldPromptQueueForDiablo(advCard, "2026-12-15", true)).toBe(true);
    expect(shouldPromptQueueForDiablo(advCard, null, true)).toBe(false);
    expect(shouldPromptQueueForDiablo(advCard, "2026-12-15", false)).toBe(false);

    expect(describeConfirmRequest({ kind: "complete", card: advCard }).destructive).toBe(false);
    expect(
      describeConfirmRequest({ kind: "column", column: makeColumn({ id: 1, name: "Todo" }) }).title,
    ).toContain("Todo");
    expect(describeConfirmRequest({ kind: "delete-many", ids: [1] }).title).toBe(
      "Delete 1 archived card?",
    );
    expect(describeConfirmRequest({ kind: "delete-many", ids: [1, 2] }).title).toBe(
      "Delete 2 archived cards?",
    );
    expect(describeConfirmRequest({ kind: "delete-card", id: 1, title: "Old" }).destructive).toBe(
      true,
    );

    expect(toggleArchiveSelection([1], 2, true)).toEqual([1, 2]);
    expect(toggleArchiveSelection([1, 2], 2, true)).toEqual([1, 2]);
    expect(toggleArchiveSelection([1, 2], 1, false)).toEqual([2]);
    expect(toggleAllArchiveSelection([], [{ id: 1 }, { id: 2 }])).toEqual([1, 2]);
    expect(toggleAllArchiveSelection([1, 2], [{ id: 1 }, { id: 2 }])).toEqual([]);
    expect(pruneArchiveSelection([1, 2, 3], 2)).toEqual([1, 3]);
  });

  test("resolveAssignedAgents returns only agent roster members assigned to card", () => {
    const rosterBySlug = new Map<string, AssigneeOption>([
      ["rimuru", makeRosterOption({ slug: "rimuru", display_name: "Rimuru", kind: "agent" })],
      ["frey", makeRosterOption({ slug: "frey", display_name: "Frey", kind: "person" })],
    ]);
    const card = makeCard({ id: 1, title: "A", assignees: ["frey", "Rimuru", "unknown"] });
    expect(resolveAssignedAgents(card, rosterBySlug).map((a) => a.slug)).toEqual(["rimuru"]);
    expect(cardAssigneesList(makeCard({ id: 2, title: "Legacy", assignee: "frey" }))).toEqual([
      "frey",
    ]);
  });
});

describe("boardController: Forgejo ref cache policy & status lookup", () => {
  test("extracts unique refs, deduplicates requests, invalidates, and releases in-flight on cleanup", () => {
    const cards = [
      makeCard({ id: 1, title: "A", forgejo_ref: " owner/repo#1 " }),
      makeCard({ id: 2, title: "B", forgejo_ref: "owner/repo#1" }),
      makeCard({ id: 3, title: "C", forgejo_ref: "owner/repo#2" }),
      makeCard({ id: 4, title: "D", forgejo_ref: "   " }),
    ];
    const unique = extractUniqueForgejoRefs(cards);
    expect(unique).toEqual(["owner/repo#1", "owner/repo#2"]);
    expect(extractUniqueForgejoRefs(null)).toEqual([]);

    const requested = new Set<string>();
    expect(selectPendingForgejoRefs(unique, requested)).toEqual(["owner/repo#1", "owner/repo#2"]);
    expect(selectPendingForgejoRefs(unique, requested)).toEqual([]);

    invalidateForgejoRef(requested, " owner/repo#1 ");
    expect(selectPendingForgejoRefs(unique, requested)).toEqual(["owner/repo#1"]);

    releaseInFlightForgejoRefs(requested, ["owner/repo#2"]);
    expect(requested.has("owner/repo#2")).toBe(false);
  });

  test("formats Forgejo status labels, classes, and card lookups", () => {
    const merged: ForgejoRefStatus = {
      ref_str: "o/r#10",
      owner: "o",
      repo: "r",
      number: 10,
      title: "Merge feature",
      state: "closed",
      is_pr: true,
      merged: true,
      url: "https://git.example/o/r/pulls/10",
    };
    const closed: ForgejoRefStatus = { ...merged, number: 11, is_pr: false, merged: false };
    const open: ForgejoRefStatus = { ...merged, number: 12, state: "open", merged: false };

    expect(formatForgejoStatusLabel(merged)).toBe("#10 · Merged");
    expect(formatForgejoStatusLabel(closed)).toBe("#11 · Closed");
    expect(formatForgejoStatusLabel(open)).toBe("#12 · Open");
    expect(forgejoStatusClasses(merged)).toContain("text-primary");
    expect(forgejoStatusClasses(closed)).toContain("text-muted-foreground");
    expect(forgejoStatusClasses(open)).toContain("text-accent-foreground");

    const card = makeCard({ id: 1, title: "A", forgejo_ref: " o/r#10 " });
    expect(lookupForgejoRefStatus(card, { "o/r#10": merged })).toEqual({
      ref: "o/r#10",
      status: merged,
    });
    expect(lookupForgejoRefStatus(makeCard({ id: 2, title: "B" }), {})).toBeNull();
  });
});

describe("boardController: keyboard shortcuts & URL helpers", () => {
  test("resolveBoardKeyAction routes /, E, and arrow keys while respecting guards", () => {
    const base = {
      key: "/",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isEditable: false,
      panelId: 2,
      inspectorMode: "preview" as const,
      openColumnCardIds: [1, 2, 3],
      hasConfirmDialog: false,
      hasQueuePrompt: false,
      hasBlockingModal: false,
    };

    expect(resolveBoardKeyAction(base)).toBe("focus-filter");
    expect(resolveBoardKeyAction({ ...base, isEditable: true })).toBeNull();
    expect(resolveBoardKeyAction({ ...base, key: "e" })).toBe("enter-edit");
    expect(resolveBoardKeyAction({ ...base, key: "E", ctrlKey: true })).toBeNull();
    expect(resolveBoardKeyAction({ ...base, key: "e", inspectorMode: "edit" })).toBeNull();
    expect(resolveBoardKeyAction({ ...base, key: "ArrowLeft" })).toBe("prev-card");
    expect(resolveBoardKeyAction({ ...base, key: "ArrowDown" })).toBe("next-card");
    expect(resolveBoardKeyAction({ ...base, key: "ArrowRight", hasBlockingModal: true })).toBeNull();
    expect(resolveBoardKeyAction({ ...base, key: "ArrowRight", hasConfirmDialog: true })).toBeNull();
  });

  test("URL view helpers, parseSortAxis, and localNow format predictably", () => {
    expect(resolveViewFromSearch("?board=3&archive=1")).toBe("archive");
    expect(resolveViewFromSearch("?board=3")).toBe("active");
    expect(buildViewSearch("?board=3", "archive")).toBe("?board=3&archive=1");
    expect(buildViewSearch("?board=3&archive=1", "active")).toBe("?board=3");

    expect(parseSortAxis("date")).toBe("date");
    expect(parseSortAxis("title")).toBe("title");
    expect(parseSortAxis("unknown")).toBe("priority");

    expect(localNow(new Date(2026, 11, 5, 9, 4))).toBe("2026-12-05 09:04");
  });
});
