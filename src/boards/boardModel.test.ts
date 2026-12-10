import { describe, expect, test } from "bun:test";

import type { BoardCard } from "../desk/types";
import {
  PRIORITY_VALUES,
  adjacentColumnCardId,
  beginColumnRenameCommit,
  boardQuery,
  cadenceLabel,
  cardMatches,
  cardQuery,
  filterBoardCards,
  historyLine,
  isoDay,
  monthCells,
  pickCardAfterRemoval,
  readBoardLink,
  readPriority,
  sortBoardCards,
} from "./boardModel";

function makeCard(overrides: Partial<BoardCard> & { id: number; title: string }): BoardCard {
  return {
    column_id: 1,
    position: 0,
    card_date: null,
    at_time: null,
    description: null,
    card_type: "simple",
    board_id: 1,
    board_name: "Board",
    completed_at: null,
    archived_at: null,
    lane: "Today",
    diablo_marked_at: null,
    remind_minutes: null,
    reminded_at: null,
    cadence: null,
    assignee: null,
    priority: null,
    ...overrides,
  };
}

describe("boardModel", () => {
  test("PRIORITY_VALUES spans 1 through 99", () => {
    expect(PRIORITY_VALUES.length).toBe(99);
    expect(PRIORITY_VALUES[0]).toBe(1);
    expect(PRIORITY_VALUES[98]).toBe(99);
  });

  test("sortBoardCards handles priority, date, done, and title with null-last tie-breaking", () => {
    const cards = [
      makeCard({ id: 1, title: "Zulu", priority: null, card_date: null }),
      makeCard({ id: 2, title: "Bravo", priority: 2, card_date: "2026-12-10", completed_at: "2026-12-07T00:00:00Z" }),
      makeCard({ id: 3, title: "Alpha", priority: 2, card_date: "2026-12-10" }),
      makeCard({ id: 4, title: "Charlie", priority: 1, card_date: "2026-12-08" }),
    ];

    expect(sortBoardCards(cards, "priority", "asc").map((c) => c.title)).toEqual([
      "Charlie",
      "Alpha",
      "Bravo",
      "Zulu",
    ]);
    expect(sortBoardCards(cards, "priority", "desc").map((c) => c.title)).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
      "Zulu",
    ]);
    expect(sortBoardCards(cards, "date", "asc").map((c) => c.title)).toEqual([
      "Charlie",
      "Alpha",
      "Bravo",
      "Zulu",
    ]);
    expect(sortBoardCards(cards, "done", "asc").map((c) => c.title)).toEqual([
      "Alpha",
      "Charlie",
      "Zulu",
      "Bravo",
    ]);
    expect(sortBoardCards(cards, "title", "desc").map((c) => c.title)).toEqual([
      "Zulu",
      "Charlie",
      "Bravo",
      "Alpha",
    ]);
  });

  test("cardMatches and filterBoardCards combine title, date, and completion filters", () => {
    const openDated = makeCard({ id: 1, title: "Pay rent", card_date: "2026-12-10" });
    const doneEarly = makeCard({
      id: 2,
      title: "Pay phone",
      card_date: "2026-12-05",
      completed_at: "2026-12-05T10:00:00Z",
    });
    const undated = makeCard({ id: 3, title: "Buy milk", card_date: null });

    expect(
      cardMatches(openDated, { title: "pay", dateMode: "on", day: "2026-12-10", done: "open" }),
    ).toBe(true);
    expect(
      filterBoardCards([openDated, doneEarly, undated], {
        title: "pay",
        dateMode: "before",
        day: "2026-12-08",
        done: "complete",
      }).map((c) => c.id),
    ).toEqual([2]);
    expect(
      filterBoardCards([openDated, doneEarly, undated], {
        title: "",
        dateMode: "empty",
        day: "",
        done: "any",
      }).map((c) => c.id),
    ).toEqual([3]);
  });

  test("helpers parse priority, queries, links, dates, cadence, and history", () => {
    expect(readPriority("")).toBeNull();
    expect(readPriority("1")).toBe(1);
    expect(readPriority("99")).toBe(99);
    expect(readPriority("0")).toBeUndefined();
    expect(readPriority("100")).toBeUndefined();
    expect(readPriority("abc")).toBeUndefined();

    expect(boardQuery("?board=4")).toBe(4);
    expect(boardQuery("?board=0")).toBeNull();
    expect(cardQuery("?board=4&card=12")).toBe(12);
    expect(cardQuery("?board=4&card=0")).toBeNull();
    expect(cardQuery("?board=4")).toBeNull();
    expect(readBoardLink({ boardId: 2, cardId: 9 })).toEqual({ boardId: 2, cardId: 9 });
    expect(readBoardLink({ boardId: "2", cardId: 9 })).toBeNull();

    expect(cadenceLabel("week")).toBe("Repeats each week");
    expect(cadenceLabel(null)).toBe("");
    expect(historyLine({ field: "date", old_value: null, new_value: "2026-12-10" })).toBe(
      "Date set to 2026-12-10",
    );
    expect(historyLine({ field: "archive", old_value: "2026-12-01", new_value: null })).toBe(
      "Restored",
    );
    expect(isoDay(2026, 11, 7)).toBe("2026-12-07");
    expect(monthCells(2026, 11).filter((d) => d !== null).length).toBe(31);
  });

  test("adjacentColumnCardId and pickCardAfterRemoval handle column bounds cleanly", () => {
    const ids = [10, 20, 30];
    expect(adjacentColumnCardId(ids, 10, -1)).toBeNull();
    expect(adjacentColumnCardId(ids, 10, 1)).toBe(20);
    expect(adjacentColumnCardId(ids, 20, -1)).toBe(10);
    expect(adjacentColumnCardId(ids, 30, 1)).toBeNull();
    expect(adjacentColumnCardId(ids, 99, 1)).toBeNull();

    expect(pickCardAfterRemoval(ids, 10)).toBe(20);
    expect(pickCardAfterRemoval(ids, 20)).toBe(30);
    expect(pickCardAfterRemoval(ids, 30)).toBe(20);
    expect(pickCardAfterRemoval([10], 10)).toBeNull();
    expect(pickCardAfterRemoval(ids, 99)).toBeNull();
  });

  test("sortBoardCards breaks equal-priority ties by position before title", () => {
    const older = makeCard({ id: 1, title: "Alpha", priority: null, position: 1 });
    const newerAtTop = makeCard({ id: 2, title: "Zeta", priority: null, position: 0 });
    const sorted = sortBoardCards([older, newerAtTop], "priority", "asc");
    expect(sorted.map((c) => c.id)).toEqual([2, 1]);
  });

  test("beginColumnRenameCommit deduplicates Enter + immediate onBlur for the same column", () => {
    const first = beginColumnRenameCommit(null, 42);
    expect(first).toEqual({ allowed: true, nextInFlightId: 42 });
    const dup = beginColumnRenameCommit(first.nextInFlightId, 42);
    expect(dup).toEqual({ allowed: false, nextInFlightId: 42 });
    const other = beginColumnRenameCommit(first.nextInFlightId, 99);
    expect(other).toEqual({ allowed: true, nextInFlightId: 99 });
  });
});
