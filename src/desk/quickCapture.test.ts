import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "./previewAdapter";
import {
  detectNaturalCalendarIntent,
  executeQuickCapture,
  parseQuickCapture,
} from "./quickCapture";

describe("quickCapture parser & executor", () => {
  // 2026-12-11 is a Friday (getDay() === 5)
  const friday = new Date(2026, 11, 11, 10, 0, 0);

  test("extracts title, relative dates, time, priority, and assignee", () => {
    const parsed = parseQuickCapture("+ Ship Phase 11 tomorrow 2:30pm #p1 @frey", friday);
    expect(parsed).toEqual({
      kind: "card",
      title: "Ship Phase 11",
      date: "2026-12-12",
      time: "14:30",
      priority: 1,
      assignee: "frey",
    });
  });

  test("weekday resolves to next occurrence (+7d if matching today)", () => {
    expect(parseQuickCapture("Review notes fri", friday).date).toBe("2026-12-18");
    expect(parseQuickCapture("Review notes mon", friday).date).toBe("2026-12-14");
    expect(parseQuickCapture("Review notes today", friday).date).toBe("2026-12-11");
  });

  test("time-only defaults date to today and supports 24h", () => {
    const parsed = parseQuickCapture("Standup 09:15 #p2", friday);
    expect(parsed.date).toBe("2026-12-11");
    expect(parsed.time).toBe("09:15");
    expect(parsed.priority).toBe(2);
    expect(parsed.title).toBe("Standup");
  });

  test("explicit ISO date and cal: prefix route to calendar", () => {
    const parsed = parseQuickCapture("+ cal: Dentist 2026-12-20 2pm #p3", friday);
    expect(parsed).toEqual({
      kind: "calendar",
      title: "Dentist",
      date: "2026-12-20",
      time: "14:00",
      priority: 3,
      assignee: null,
    });
  });

  test("WEEKDAY_INDEX ignores Object.prototype keys like constructor, toString, valueOf", () => {
    for (const word of ["constructor", "toString", "valueOf", "__proto__", "hasOwnProperty"]) {
      const parsed = parseQuickCapture(`Fix ${word} bug`, friday);
      expect(parsed.date).toBeNull();
      expect(parsed.time).toBeNull();
      expect(parsed.title).toBe(`Fix ${word} bug`);
    }
    const withTime = parseQuickCapture("Proxmox backup Fri 14:00", friday);
    expect(withTime.title).toBe("Proxmox backup");
    expect(withTime.date).toBe("2026-12-18");
    expect(withTime.time).toBe("14:00");
  });

  test("executeQuickCapture creates board card or calendar event", async () => {
    const desk = createPreviewDeskClient();
    const cardRes = await executeQuickCapture(
      desk,
      parseQuickCapture("+ Audit MCP trust tomorrow 3pm #p1 @diablo", friday),
      friday,
    );
    expect(cardRes.kind).toBe("card");
    if (cardRes.kind === "card") {
      expect(cardRes.card.title).toBe("Audit MCP trust");
      expect(cardRes.card.priority).toBe(1);
      expect(cardRes.card.card_date).toBe("2026-12-12");
      expect(cardRes.card.at_time).toBe("15:00");
      expect(cardRes.jumpRoute).toContain(`/boards?board=${cardRes.boardId}&card=${cardRes.card.id}`);
    }

    const calRes = await executeQuickCapture(
      desk,
      parseQuickCapture("cal: Sync call today 14:00", friday),
      friday,
    );
    expect(calRes.kind).toBe("calendar");
    if (calRes.kind === "calendar") {
      expect(calRes.date).toBe("2026-12-11");
      expect(calRes.event?.text).toBe("Sync call");
      expect(calRes.event?.at_time).toBe("14:00");
    }
  });

  test("detectNaturalCalendarIntent detects natural dates/times and excludes +, >, empty, and >500 chars", () => {
    expect(detectNaturalCalendarIntent("", friday)).toBeNull();
    expect(detectNaturalCalendarIntent("   ", friday)).toBeNull();
    expect(detectNaturalCalendarIntent("+ Dentist tomorrow 2pm", friday)).toBeNull();
    expect(detectNaturalCalendarIntent("> start 25m focus", friday)).toBeNull();
    expect(detectNaturalCalendarIntent(`Dentist tomorrow ${"a".repeat(500)}`, friday)).toBeNull();
    expect(detectNaturalCalendarIntent("tomorrow", friday)).toBeNull();
    expect(detectNaturalCalendarIntent("just a plain search query", friday)).toBeNull();

    const natural = detectNaturalCalendarIntent("Dentist tomorrow 2pm", friday);
    expect(natural).not.toBeNull();
    expect(natural?.title).toBe("Dentist");
    expect(natural?.date).toBe("2026-12-12");
    expect(natural?.time).toBe("14:00");

    const calPrefix = detectNaturalCalendarIntent("cal: Quarterly review", friday);
    expect(calPrefix).not.toBeNull();
    expect(calPrefix?.kind).toBe("calendar");
    expect(calPrefix?.title).toBe("Quarterly review");

    // Strips dangling trailing preposition ("at") after removing date/time tokens
    const withPreposition = detectNaturalCalendarIntent("Dentist tomorrow at 2PM", friday);
    expect(withPreposition).not.toBeNull();
    expect(withPreposition?.title).toBe("Dentist");
    expect(withPreposition?.date).toBe("2026-12-12");
    expect(withPreposition?.time).toBe("14:00");

    // Bare 3-letter weekday abbreviation without time, cal:, or preposition must not false-positive
    expect(detectNaturalCalendarIntent("Sun Tzu", friday)).toBeNull();

    // Bare 3-letter weekday WITH explicit time, full weekday name, or date preposition still triggers
    const abbrevWithTime = detectNaturalCalendarIntent("Dentist sun 2pm", friday);
    expect(abbrevWithTime).not.toBeNull();
    expect(abbrevWithTime?.title).toBe("Dentist");
    expect(abbrevWithTime?.date).toBe("2026-12-13");
    expect(abbrevWithTime?.time).toBe("14:00");

    const fullWeekday = detectNaturalCalendarIntent("Meeting Sunday", friday);
    expect(fullWeekday).not.toBeNull();
    expect(fullWeekday?.title).toBe("Meeting");
    expect(fullWeekday?.date).toBe("2026-12-13");
    expect(fullWeekday?.time).toBeNull();

    const withOnPreposition = detectNaturalCalendarIntent("Standup on fri", friday);
    expect(withOnPreposition).not.toBeNull();
    expect(withOnPreposition?.title).toBe("Standup");
    expect(withOnPreposition?.date).toBe("2026-12-18");
    expect(withOnPreposition?.time).toBeNull();
  });

  test("previewAdapter updateCalendarEvent clears duration_minutes when durationMinutes is undefined", async () => {
    const desk = createPreviewDeskClient();
    const added = await desk.addCalendarEvent("2026-12-12", "note", "Deep Work", "10:00", 60);
    const created = added.find((ev) => ev.text === "Deep Work");
    expect(created?.duration_minutes).toBe(60);
    if (!created) return;

    const updated = await desk.updateCalendarEvent(created.id, "Deep Work", "10:00", undefined);
    const after = updated.find((ev) => ev.id === created.id);
    expect(after?.duration_minutes).toBeNull();
  });

  test("parses two-token AM/PM times like '6 PM', '6:30 pm', and '12 am' without false-matching '6 items'", () => {
    const tomorrowSixPm = parseQuickCapture("Dentist tomorrow 6 PM", friday);
    expect(tomorrowSixPm.title).toBe("Dentist");
    expect(tomorrowSixPm.date).toBe("2026-12-12");
    expect(tomorrowSixPm.time).toBe("18:00");

    const nextWedSixThirtyPm = parseQuickCapture("Dentist next wednesday at 6:30 pm", friday);
    expect(nextWedSixThirtyPm.title).toBe("Dentist");
    expect(nextWedSixThirtyPm.date).toBe("2026-12-16");
    expect(nextWedSixThirtyPm.time).toBe("18:30");

    const midnight = parseQuickCapture("Standup 12 am", friday);
    expect(midnight.title).toBe("Standup");
    expect(midnight.date).toBe("2026-12-11");
    expect(midnight.time).toBe("00:00");

    const sixItems = parseQuickCapture("Buy 6 items", friday);
    expect(sixItems.title).toBe("Buy 6 items");
    expect(sixItems.date).toBeNull();
    expect(sixItems.time).toBeNull();
  });

  test("parses +note: and +focus: quick captures ignoring board-only tags/dates", () => {
    const note = parseQuickCapture("+note: Essay on falsifiability #p1 tomorrow", friday);
    expect(note.kind).toBe("note");
    expect(note.title).toBe("Essay on falsifiability #p1 tomorrow");
    expect(note.date).toBeNull();
    expect(note.priority).toBeNull();

    const focus = parseQuickCapture("+focus: Review [[draft:4]] @frey", friday);
    expect(focus.kind).toBe("focus");
    expect(focus.title).toBe("Review [[draft:4]] @frey");
    expect(focus.assignee).toBeNull();
  });
});
