import { describe, expect, it } from "bun:test";
import type { BoardCard, BoardColumn } from "../desk";
import type { ColumnAccentId } from "../desk/types";
import {
  countCardsByColumnId,
  createInitialDraftColumns,
  executeEditColumnsCommit,
  mergeTemplateColumns,
  moveSurvivingColumnByDelta,
  reorderSurvivingColumnByKey,
  validateEditColumnsDraft,
  type EditColumnsDeskSlice,
} from "./EditColumnsModal";

function makeCard(id: number, columnId: number, archivedAt: string | null = null): BoardCard {
  return {
    id,
    column_id: columnId,
    title: `Card ${id}`,
    position: 0,
    card_date: null,
    at_time: null,
    description: null,
    card_type: "simple",
    board_id: 1,
    board_name: "Ops",
    completed_at: null,
    archived_at: archivedAt,
    lane: "Lane",
    diablo_marked_at: null,
    remind_minutes: null,
    reminded_at: null,
    cadence: null,
    assignee: "frey",
    assignees: ["frey", "gabiru"],
    priority: 1,
    external_source: null,
    external_key: null,
    agent_pulse: null,
    pulse_note: null,
    pulse_updated_at: null,
  };
}

describe("EditColumnsModal helpers", () => {
  const existingCols: BoardColumn[] = [
    { id: 10, board_id: 1, name: "Backlog", position: 0, accent: null },
    { id: 20, board_id: 1, name: "Doing", position: 1, accent: null },
    { id: 30, board_id: 1, name: "Done", position: 2, accent: null },
  ];

  it("merges template columns non-destructively (case-insensitive)", () => {
    const initial = createInitialDraftColumns(existingCols);
    const merged = mergeTemplateColumns(
      initial,
      ["backlog", "Review", "DONE", "Blocked"],
      1,
    );
    expect(merged.addedCount).toBe(2);
    expect(merged.nextDraft.map((c) => c.name)).toEqual([
      "Backlog",
      "Doing",
      "Done",
      "Review",
      "Blocked",
    ]);
    expect(merged.nextDraft.filter((c) => c.isNew).map((c) => c.name)).toEqual([
      "Review",
      "Blocked",
    ]);
  });

  it("reorders surviving columns via arrows and drag-to-reorder", () => {
    const initial = createInitialDraftColumns(existingCols);
    const shifted = moveSurvivingColumnByDelta(initial, "existing:30", -1);
    expect(shifted.map((c) => c.name)).toEqual(["Backlog", "Done", "Doing"]);

    const dragged = reorderSurvivingColumnByKey(shifted, "existing:10", "existing:20");
    expect(dragged.map((c) => c.name)).toEqual(["Done", "Doing", "Backlog"]);
  });

  it("blocks deleting the last column and requires destination when open or archived cards exist", () => {
    const single = createInitialDraftColumns(existingCols.slice(0, 1));
    const deletedAll = single.map((c) => ({ ...c, markedForDelete: true }));
    expect(validateEditColumnsDraft(deletedAll, new Map())).toContain("at least one column");

    const draft = createInitialDraftColumns(existingCols).map((c) =>
      c.existingId === 20 ? { ...c, markedForDelete: true } : c,
    );
    // Column 20 has 1 archived card -> requires destination
    const counts = countCardsByColumnId([makeCard(101, 20, "2026-12-01T00:00:00Z")]);
    expect(validateEditColumnsDraft(draft, counts)).toContain("Choose a surviving destination");

    const withDest = draft.map((c) =>
      c.existingId === 20 ? { ...c, moveDestinationKey: "existing:30" } : c,
    );
    expect(validateEditColumnsDraft(withDest, counts)).toBeNull();
  });

  it("executes commit in strict create -> move (open + archived) -> delete -> rename/reorder order", async () => {
    const log: string[] = [];
    let currentCols: BoardColumn[] = [...existingCols];
    let nextId = 40;

    const mockDesk: EditColumnsDeskSlice = {
      async createColumn(boardId, name) {
        log.push(`create:${boardId}:${name}`);
        currentCols = [
          ...currentCols,
          { id: nextId, board_id: boardId, name, position: currentCols.length, accent: null },
        ];
        nextId += 10;
        return currentCols;
      },
      async moveBoardCard(cardId, columnId, position) {
        log.push(`moveCard:${cardId}->${columnId}@${position}`);
        return [];
      },
      async deleteColumn(id) {
        log.push(`delete:${id}`);
        currentCols = currentCols.filter((c) => c.id !== id);
        return currentCols;
      },
      async renameColumn(id, name) {
        log.push(`rename:${id}:${name}`);
        currentCols = currentCols.map((c) => (c.id === id ? { ...c, name } : c));
        return currentCols;
      },
      async moveColumn(id, index) {
        log.push(`reorder:${id}->${index}`);
        return currentCols;
      },
      async setColumnAccent(id, accent) {
        log.push(`accent:${id}:${accent ?? "null"}`);
        currentCols = currentCols.map((c) => (c.id === id ? { ...c, accent } : c));
        return currentCols;
      },
      async listColumns() {
        return currentCols;
      },
    };

    // Draft: add "Review" (new:1), delete "Doing" (existing:20) moving its open + archived cards into "Review" (new:1),
    // rename "Backlog" -> "Inbox", and reorder to [Review, Inbox, Done].
    const base = createInitialDraftColumns(existingCols);
    const merged = mergeTemplateColumns(base, ["Review"], 1).nextDraft;
    const edited = reorderSurvivingColumnByKey(
      merged.map((c) => {
        if (c.existingId === 10) {
          return { ...c, name: "Inbox" };
        }
        if (c.existingId === 20) {
          return { ...c, markedForDelete: true, moveDestinationKey: "new:1" };
        }
        return c;
      }),
      "new:1",
      "existing:10",
    );

    const allCards = [
      makeCard(101, 20, null), // open card in deleted col
      makeCard(102, 20, "2026-12-01T12:00:00Z"), // archived card in deleted col
      makeCard(103, 10, null), // untouched card in surviving col
    ];

    await executeEditColumnsCommit(mockDesk, 1, edited, existingCols, allCards);

    expect(log).toEqual([
      // 1. Create newly added columns first
      "create:1:Review",
      // 2. Move BOTH open and archived cards out of deleted column into newly created column 40
      "moveCard:101->40@0",
      "moveCard:102->40@0",
      // 3. Delete marked column
      "delete:20",
      // 4. Rename & reorder surviving columns
      "rename:10:Inbox",
      "reorder:40->0",
      "reorder:10->1",
      "reorder:30->2",
    ]);
  });

  it("flushes staged column accents and collects partial accent failures as warnings", async () => {
    const log: string[] = [];
    const warnings: string[] = [];
    let currentCols: BoardColumn[] = [
      { id: 10, board_id: 1, name: "Backlog", position: 0, accent: "slate" },
      { id: 20, board_id: 1, name: "Doing", position: 1, accent: null },
    ];
    let nextId = 30;

    const mockDesk: EditColumnsDeskSlice = {
      async createColumn(boardId, name) {
        currentCols = [
          ...currentCols,
          { id: nextId, board_id: boardId, name, position: currentCols.length, accent: null },
        ];
        nextId += 10;
        return currentCols;
      },
      async moveBoardCard() {
        return [];
      },
      async deleteColumn(id) {
        currentCols = currentCols.filter((c) => c.id !== id);
        return currentCols;
      },
      async renameColumn(id, name) {
        currentCols = currentCols.map((c) => (c.id === id ? { ...c, name } : c));
        return currentCols;
      },
      async moveColumn() {
        return currentCols;
      },
      async setColumnAccent(id, accent) {
        log.push(`accent:${id}:${accent ?? "null"}`);
        if (id === 20) {
          throw new Error("simulated accent write failure");
        }
        currentCols = currentCols.map((c) => (c.id === id ? { ...c, accent } : c));
        return currentCols;
      },
      async listColumns() {
        return currentCols;
      },
    };

    const base = createInitialDraftColumns(currentCols);
    const merged = mergeTemplateColumns(base, ["QA"], 1).nextDraft;
    const neutral: ColumnAccentId = "neutral";
    const amber: ColumnAccentId = "amber";
    const emerald: ColumnAccentId = "emerald";
    const edited = merged.map((c) => {
      if (c.existingId === 10) {
        return { ...c, accent: neutral };
      }
      if (c.existingId === 20) {
        return { ...c, accent: amber };
      }
      if (c.isNew) {
        return { ...c, accent: emerald };
      }
      return c;
    });

    const result = await executeEditColumnsCommit(
      mockDesk,
      1,
      edited,
      currentCols,
      [],
      (w) => warnings.push(w),
    );

    expect(log).toEqual(["accent:10:null", "accent:20:amber", "accent:30:emerald"]);
    expect(result.find((c) => c.id === 10)?.accent).toBeNull();
    expect(result.find((c) => c.id === 30)?.accent).toBe("emerald");
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain("Doing");
  });
});
