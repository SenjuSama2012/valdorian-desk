import { describe, expect, test } from "bun:test";
import type { BoardCard, CalendarEvent } from "../desk/types";
import {
  addDays,
  filterCalendarItems,
  formatCalendarMasthead,
  formatDayInspectorHeading,
  formatHourLabel,
  formatWeekRange,
  hourOf,
  isoDate,
  minuteOf,
  monthGridDays,
  parseCardDragId,
  parseIsoDate,
  sortDayItems,
  weekGridDays,
} from "./calendarModel";

function makeCard(overrides: Partial<BoardCard> & { id: number; title: string }): BoardCard {
  return {
    column_id: 1,
    position: 0,
    card_date: "2026-12-08",
    at_time: null,
    description: null,
    card_type: "advanced",
    board_id: 1,
    board_name: "Boards Room",
    completed_at: null,
    archived_at: null,
    lane: "Promising",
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

describe("calendarModel", () => {
  test("parseIsoDate validates real calendar dates and rejects invalid rollovers", () => {
    const valid = parseIsoDate("2026-12-08");
    expect(valid).not.toBeNull();
    expect(valid ? isoDate(valid) : "").toBe("2026-12-08");
    expect(parseIsoDate("2026-02-31")).toBeNull();
    expect(parseIsoDate("not-a-date")).toBeNull();
  });

  test("monthGridDays returns 42 days starting on Sunday and weekGridDays returns 7 days", () => {
    const cursor = new Date(2026, 11, 8); // Tue Dec 8, 2026
    const month = monthGridDays(cursor);
    expect(month).toHaveLength(42);
    expect(month[0]?.getDay()).toBe(0);

    const week = weekGridDays(cursor);
    expect(week).toHaveLength(7);
    expect(week[0] ? isoDate(week[0]) : "").toBe("2026-12-06");
    expect(week[6] ? isoDate(week[6]) : "").toBe("2026-12-12");
    expect(formatWeekRange(week, "relative")).toBe("Dec 6 – 12, 2026");

    const crossYear = weekGridDays(addDays(new Date(2026, 11, 31), 0));
    expect(formatWeekRange(crossYear, "relative")).toContain("2026");
    expect(formatWeekRange(crossYear, "relative")).toContain("2027");

    expect(formatCalendarMasthead("month", cursor, "2026-12-08", week)).toEqual({
      primary: "December",
      secondary: "2026",
    });
    expect(formatCalendarMasthead("week", cursor, "2026-12-08", week)).toEqual({
      primary: "Dec 6 – 12",
      secondary: "2026",
    });
    expect(formatCalendarMasthead("day", cursor, "2026-12-08", week)).toEqual({
      primary: "Tuesday, December 8",
      secondary: "2026",
    });
    expect(formatDayInspectorHeading("2026-12-08")).toBe("Tuesday, Dec 8");
  });

  test("hourOf, minuteOf, formatHourLabel, and parseCardDragId handle valid and invalid inputs", () => {
    expect(hourOf("09:30")).toBe(9);
    expect(minuteOf("09:30")).toBe(30);
    expect(hourOf("25:00")).toBeNull();
    expect(hourOf(null)).toBeNull();
    expect(formatHourLabel(0, false)).toBe("12 AM");
    expect(formatHourLabel(13, false)).toBe("1 PM");
    expect(formatHourLabel(13, true)).toBe("13:00");
    expect(parseCardDragId("card:42")).toBe(42);
    expect(parseCardDragId("card:0")).toBeNull();
    expect(parseCardDragId("column:3")).toBeNull();
  });

  test("filterCalendarItems respects layer filter and ADR 0010 advanced-card guard", () => {
    const events: CalendarEvent[] = [
      { id: 1, day: "2026-12-08", kind: "note", text: "Standup notes", at_time: "09:00" },
      { id: 2, day: "2026-12-08", kind: "task", text: "Pay server bill", at_time: null },
      { id: 3, day: "2026-12-09", kind: "note", text: "Tomorrow note", at_time: "10:00" },
    ];
    const cards: BoardCard[] = [
      makeCard({ id: 10, title: "Deploy CalDAV", at_time: "14:00", priority: 2 }),
      makeCard({ id: 11, title: "Hidden Simple Card", card_type: "simple", card_date: "2026-12-08" }),
    ];

    expect(filterCalendarItems(events, cards, "2026-12-08", "all")).toHaveLength(3);
    expect(filterCalendarItems(events, cards, "2026-12-08", "note")).toHaveLength(1);
    expect(filterCalendarItems(events, cards, "2026-12-08", "task")).toHaveLength(1);
    expect(filterCalendarItems(events, cards, "2026-12-08", "card")).toHaveLength(1);
  });

  test("sortDayItems orders timed items chronologically before untimed, then priority/title", () => {
    const events: CalendarEvent[] = [
      { id: 1, day: "2026-12-08", kind: "note", text: "Afternoon sync", at_time: "15:00" },
      { id: 2, day: "2026-12-08", kind: "task", text: "Untimed task", at_time: null },
    ];
    const cards: BoardCard[] = [
      makeCard({ id: 10, title: "Morning card", at_time: "08:30", priority: 1 }),
      makeCard({ id: 11, title: "Priority 2 card", at_time: null, priority: 2 }),
      makeCard({ id: 12, title: "Priority 1 card", at_time: null, priority: 1 }),
    ];
    const sorted = sortDayItems(filterCalendarItems(events, cards, "2026-12-08", "all"));
    expect(sorted.map((item) => (item.kind === "event" ? item.event.text : item.card.title))).toEqual([
      "Morning card",
      "Afternoon sync",
      "Untimed task",
      "Priority 1 card",
      "Priority 2 card",
    ]);
  });
});
