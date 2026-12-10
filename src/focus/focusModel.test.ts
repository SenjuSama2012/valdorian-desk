import { describe, expect, test } from "bun:test";
import type { BoardCard, FocusLineRecord } from "../desk/types";
import {
  computeFocusProgressPct,
  filterBoardPickerCards,
  filterFocusLines,
  FOCUS_DAILY_LOG_KEY,
  FOCUS_MODES,
  FOCUS_TODAY_QUEUE_KEY,
  readDailyFocusLog,
  readTodayQueue,
  reconcileTodayQueue,
  recordCompletedSitting,
  writeDailyFocusLog,
  writeTodayQueue,
} from "./focusModel";

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeCard(overrides: Partial<BoardCard> = {}): BoardCard {
  return {
    id: 1,
    column_id: 10,
    title: "Card",
    position: 0,
    card_date: null,
    at_time: null,
    description: null,
    card_type: "simple",
    board_id: 1,
    board_name: "Focus Build",
    completed_at: null,
    archived_at: null,
    lane: "Backlog",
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
    ...overrides,
  };
}

function makeLine(overrides: Partial<FocusLineRecord> = {}): FocusLineRecord {
  return {
    id: 1,
    text: "Ship Vigil",
    done: false,
    position: 0,
    created_at: "2026-12-08T00:00:00Z",
    updated_at: "2026-12-08T00:00:00Z",
    ...overrides,
  };
}

describe("DailyFocusLog & progress", () => {
  test("recovers from corrupt JSON and rolls over day while preserving goalMinutes", () => {
    const storage = makeStorage();
    storage.setItem(FOCUS_DAILY_LOG_KEY, "{broken");
    expect(readDailyFocusLog("2026-12-08", storage)).toEqual({
      day: "2026-12-08",
      completedSittings: 0,
      focusedMinutes: 0,
      goalMinutes: 120,
    });

    writeDailyFocusLog(
      { day: "2026-12-07", completedSittings: 4, focusedMinutes: 100, goalMinutes: 180 },
      storage,
    );
    expect(readDailyFocusLog("2026-12-08", storage)).toEqual({
      day: "2026-12-08",
      completedSittings: 0,
      focusedMinutes: 0,
      goalMinutes: 180,
    });
  });

  test("records non-break sittings, ignores break minutes/count, and rolls over across midnight", () => {
    const start = { day: "2026-12-08", completedSittings: 1, focusedMinutes: 25, goalMinutes: 120 };
    const afterBreak = recordCompletedSitting(start, "2026-12-08", "break", 5);
    expect(afterBreak).toEqual(start);

    const afterWork = recordCompletedSitting(start, "2026-12-08", "deep-work", 50);
    expect(afterWork).toEqual({
      day: "2026-12-08",
      completedSittings: 2,
      focusedMinutes: 75,
      goalMinutes: 120,
    });

    const nextDay = recordCompletedSitting(afterWork, "2026-12-09", "planning", 15);
    expect(nextDay).toEqual({
      day: "2026-12-09",
      completedSittings: 1,
      focusedMinutes: 15,
      goalMinutes: 120,
    });
  });

  test("computes clamped progress percentage safely", () => {
    expect(computeFocusProgressPct(60, 120)).toBe(50);
    expect(computeFocusProgressPct(200, 120)).toBe(100);
    expect(computeFocusProgressPct(30, 0)).toBe(0);
    expect(FOCUS_MODES.length).toBe(4);
  });
});

describe("Today Queue & Board Picker", () => {
  test("round-trips deduplicated queue IDs and recovers from corrupt storage", () => {
    const storage = makeStorage();
    storage.setItem(FOCUS_TODAY_QUEUE_KEY, "not-json");
    expect(readTodayQueue(storage)).toEqual([]);

    writeTodayQueue([3, 1, 3, -5, 2], storage);
    expect(readTodayQueue(storage)).toEqual([3, 1, 2]);
  });

  test("reconciles live non-archived cards and omits pinnedCardId", () => {
    const cards = [
      makeCard({ id: 1, title: "Pinned" }),
      makeCard({ id: 2, title: "Queued A" }),
      makeCard({ id: 3, title: "Archived", archived_at: "2026-12-08" }),
      makeCard({ id: 4, title: "Queued B" }),
    ];
    expect(reconcileTodayQueue([4, 1, 3, 2, 99], cards, 1).map((c) => c.id)).toEqual([4, 2]);
  });

  test("filters and sorts picker cards with priority 1..99 first then title ASC", () => {
    const cards = [
      makeCard({ id: 1, board_id: 1, title: "Zeta", priority: null }),
      makeCard({ id: 2, board_id: 1, title: "Beta", priority: 2 }),
      makeCard({ id: 3, board_id: 1, title: "Alpha", priority: 1 }),
      makeCard({ id: 4, board_id: 2, title: "Other Board", priority: 1 }),
      makeCard({ id: 5, board_id: 1, title: "Completed", priority: 1, completed_at: "2026-12-08" }),
      makeCard({ id: 6, board_id: 1, title: "Excluded", priority: 1 }),
    ];
    const picked = filterBoardPickerCards(cards, 1, "", new Set([6]));
    expect(picked.map((c) => c.id)).toEqual([3, 2, 1]);

    const searched = filterBoardPickerCards(cards, null, "other", new Set());
    expect(searched.map((c) => c.id)).toEqual([4]);
  });
});

describe("filterFocusLines", () => {
  test("preserves celebrating lines under open filter", () => {
    const lines = [
      makeLine({ id: 1, done: false }),
      makeLine({ id: 2, done: true }),
      makeLine({ id: 3, done: true }),
    ];
    expect(filterFocusLines(lines, "open", new Set([2])).map((l) => l.id)).toEqual([1, 2]);
    expect(filterFocusLines(lines, "done").map((l) => l.id)).toEqual([2, 3]);
    expect(filterFocusLines(lines, "all").map((l) => l.id)).toEqual([1, 2, 3]);
  });
});
