import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "./previewAdapter";
import { executeQuickCapture, parseQuickCapture } from "./quickCapture";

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
});
