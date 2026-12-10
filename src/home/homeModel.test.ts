import { describe, expect, test } from "bun:test";
import type { BoardCard, BoardColumn, BoardRecord, CalendarEvent } from "../desk/types";
import {
  buildHomeDayMap,
  formatLocalNow,
  HOME_CAPTURE_DEST_KEY,
  isEditableKeyboardEvent,
  readCaptureDestination,
  resolveBoardId,
  resolveColumnId,
  selectPriorityCards,
  timeOfDayGreeting,
  writeCaptureDestination,
} from "./homeModel";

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

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 1,
    day: "2026-12-08",
    kind: "task",
    text: "Standup",
    at_time: "09:00",
    ...overrides,
  };
}

function makeStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("timeOfDayGreeting", () => {
  test("maps boundary hours accurately", () => {
    expect(timeOfDayGreeting(0)).toBe("Good evening");
    expect(timeOfDayGreeting(4)).toBe("Good evening");
    expect(timeOfDayGreeting(5)).toBe("Good morning");
    expect(timeOfDayGreeting(11)).toBe("Good morning");
    expect(timeOfDayGreeting(12)).toBe("Good afternoon");
    expect(timeOfDayGreeting(17)).toBe("Good afternoon");
    expect(timeOfDayGreeting(18)).toBe("Good evening");
    expect(timeOfDayGreeting(23)).toBe("Good evening");
  });

  test("normalizes negative, overflow, and non-finite hours", () => {
    expect(timeOfDayGreeting(-1)).toBe("Good evening");
    expect(timeOfDayGreeting(29)).toBe("Good morning");
    expect(timeOfDayGreeting(Number.NaN)).toBe("Good afternoon");
  });
});

describe("formatLocalNow", () => {
  test("formats local date and time as YYYY-MM-DD HH:MM", () => {
    const dt = new Date(2026, 0, 5, 8, 7, 45);
    expect(formatLocalNow(dt)).toBe("2026-01-05 08:07");
  });
});

describe("selectPriorityCards", () => {
  test("filters out archived, completed, null, and out-of-range priority cards", () => {
    const cards = [
      makeCard({ id: 1, priority: 2 }),
      makeCard({ id: 2, priority: 1, archived_at: "2026-12-08T00:00:00Z" }),
      makeCard({ id: 3, priority: 1, completed_at: "2026-12-08T00:00:00Z" }),
      makeCard({ id: 4, priority: null }),
      makeCard({ id: 5, priority: 0 }),
      makeCard({ id: 6, priority: 100 }),
    ];
    expect(selectPriorityCards(cards).map((c) => c.id)).toEqual([1]);
  });

  test("sorts deterministically by priority, dated-first, card_date, position, id and enforces limit", () => {
    const cards = [
      makeCard({ id: 10, priority: 3, card_date: "2026-12-09", position: 0 }),
      makeCard({ id: 11, priority: 1, card_date: null, position: 0 }),
      makeCard({ id: 12, priority: 1, card_date: "2026-12-10", position: 2 }),
      makeCard({ id: 13, priority: 1, card_date: "2026-12-08", position: 5 }),
      makeCard({ id: 14, priority: 2, card_date: null, position: 2 }),
      makeCard({ id: 15, priority: 2, card_date: null, position: 1 }),
      makeCard({ id: 16, priority: 2, card_date: null, position: 1 }),
    ];
    expect(selectPriorityCards(cards, 5).map((c) => c.id)).toEqual([13, 12, 11, 15, 16]);
    expect(selectPriorityCards(cards, Number.POSITIVE_INFINITY).length).toBe(7);
  });
});

describe("buildHomeDayMap", () => {
  test("groups events and advanced dated cards only, excludes simple/archived, preserves completed, and sorts", () => {
    const events = [
      makeEvent({ id: 1, day: "2026-12-08", at_time: "14:00", text: "Later event" }),
      makeEvent({ id: 2, day: "2026-12-08", at_time: "09:00", text: "Morning event" }),
    ];
    const cards = [
      makeCard({ id: 1, card_type: "simple", card_date: "2026-12-08", title: "Simple ignored" }),
      makeCard({
        id: 2,
        card_type: "advanced",
        card_date: "2026-12-08",
        archived_at: "2026-12-08",
        title: "Archived ignored",
      }),
      makeCard({
        id: 3,
        card_type: "advanced",
        card_date: "2026-12-08",
        at_time: "11:00",
        completed_at: "2026-12-08",
        title: "Completed advanced",
      }),
      makeCard({
        id: 4,
        card_type: "advanced",
        card_date: "2026-12-09",
        at_time: null,
        title: "Next day card",
      }),
    ];

    const map = buildHomeDayMap(events, cards);
    const dec8 = map.get("2026-12-08") ?? [];
    expect(dec8.length).toBe(3);
    expect(dec8.map((item) => (item.kind === "event" ? item.event.text : item.card.title))).toEqual(
      ["Morning event", "Completed advanced", "Later event"],
    );
    expect(map.get("2026-12-09")?.length).toBe(1);
  });
});

describe("capture destination persistence and resolution", () => {
  test("round-trips valid destination and recovers from corrupt JSON", () => {
    const storage = makeStorage();
    expect(readCaptureDestination(storage)).toBeNull();

    writeCaptureDestination(4, 22, storage);
    expect(readCaptureDestination(storage)).toEqual({ boardId: 4, columnId: 22 });

    storage.setItem(HOME_CAPTURE_DEST_KEY, "{not-json");
    expect(readCaptureDestination(storage)).toBeNull();

    storage.setItem(HOME_CAPTURE_DEST_KEY, JSON.stringify({ boardId: "bad", columnId: 1 }));
    expect(readCaptureDestination(storage)).toBeNull();
  });

  test("resolves board and column IDs with deleted-item fallbacks", () => {
    const boards: BoardRecord[] = [
      { id: 1, name: "Focus Build", position: 0, group_id: 1, group_name: "General" },
      { id: 2, name: "Themes", position: 1, group_id: 1, group_name: "General" },
    ];
    const columns: BoardColumn[] = [
      { id: 10, board_id: 2, name: "Raw Ideas", position: 0 },
      { id: 11, board_id: 2, name: "Promising", position: 1 },
    ];

    expect(resolveBoardId(2, null, boards)).toBe(2);
    expect(resolveBoardId(999, null, boards)).toBe(1);
    expect(resolveBoardId(2, 999, boards)).toBe(2);
    expect(resolveBoardId(2, null, [])).toBeNull();

    expect(resolveColumnId(11, columns)).toBe(11);
    expect(resolveColumnId(999, columns)).toBe(10);
    expect(resolveColumnId(11, [])).toBeNull();
  });
});

describe("isEditableKeyboardEvent", () => {
  function fakeNode(tagName: string, isContentEditable: boolean): EventTarget {
    return Object.assign(new EventTarget(), { tagName, isContentEditable });
  }

  test("returns true for editable targets and composedPath entries, false for non-editable", () => {
    const input = fakeNode("INPUT", false);
    const textarea = fakeNode("TEXTAREA", false);
    const select = fakeNode("SELECT", false);
    const editableDiv = fakeNode("DIV", true);
    const plainDiv = fakeNode("DIV", false);
    const button = fakeNode("BUTTON", false);

    expect(isEditableKeyboardEvent({ target: input })).toBe(true);
    expect(isEditableKeyboardEvent({ target: textarea })).toBe(true);
    expect(isEditableKeyboardEvent({ target: select })).toBe(true);
    expect(isEditableKeyboardEvent({ target: editableDiv })).toBe(true);
    expect(isEditableKeyboardEvent({ target: plainDiv })).toBe(false);
    expect(isEditableKeyboardEvent({ target: button })).toBe(false);
    expect(
      isEditableKeyboardEvent({
        target: plainDiv,
        composedPath: () => [input, plainDiv],
      }),
    ).toBe(true);
  });
});
