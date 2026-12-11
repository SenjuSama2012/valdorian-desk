import { describe, expect, test } from "bun:test";
import type { BoardCard, CalendarEvent } from "./types";
import {
  clampScratchpadText,
  computeNextUpItem,
  computeWordGoalPercent,
  computeWritingPace,
  cycleSittingEstimate,
  deriveScratchpadPromotion,
  formatNextUpCountdown,
  HOME_SCRATCHPAD_MAX_BYTES,
  sanitizeRelativeVaultKey,
  sanitizeWordGoalKey,
  setFocusEstimateEntry,
  setLyceumWordGoalEntry,
  utf8ByteLength,
} from "./tierCHelpers";

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 1,
    day: "2026-12-11",
    kind: "note",
    text: "Standup",
    at_time: "10:30",
    created_at: "2026-12-11T08:00:00Z",
    ...overrides,
  };
}

function makeCard(overrides: Partial<BoardCard> = {}): BoardCard {
  return {
    id: 10,
    board_id: 2,
    board_name: "Ops",
    column_id: 5,
    lane: "In Progress",
    title: "Deploy sync server",
    description: "",
    card_date: "2026-12-11",
    at_time: "10:45",
    card_type: "advanced",
    completed_at: null,
    archived_at: null,
    cadence: null,
    assignee: "",
    assignees: [],
    priority: 1,
    diablo_marked_at: null,
    reminder_minutes: null,
    reminder_dismissed_at: null,
    position: 0,
    created_at: "2026-12-11T08:00:00Z",
    updated_at: "2026-12-11T08:00:00Z",
    ...overrides,
  };
}

describe("Next Up countdown calculation (#95)", () => {
  const now = new Date(2026, 11, 11, 10, 0, 0);

  test("picks the nearest upcoming timed event or advanced card within 120 minutes", () => {
    const events = [
      makeEvent({ id: 1, text: "Past meeting", at_time: "09:59" }),
      makeEvent({ id: 2, text: "Far meeting", at_time: "12:01" }),
      makeEvent({ id: 3, text: "Design sync", at_time: "10:40" }),
    ];
    const cards = [
      makeCard({ id: 11, title: "Simple card ignored", card_type: "simple", at_time: "10:10" }),
      makeCard({ id: 12, title: "Done card ignored", completed_at: "2026-12-11", at_time: "10:15" }),
      makeCard({ id: 13, title: "Proxmox check", at_time: "10:24" }),
    ];

    const next = computeNextUpItem(events, cards, now);
    expect(next).toEqual({
      kind: "card",
      id: 13,
      boardId: 2,
      title: "Proxmox check",
      minutesUntil: 24,
      startTime: "10:24",
      date: "2026-12-11",
      route: "/boards?board=2&card=13",
    });
    expect(formatNextUpCountdown(24)).toBe("in 24m");
    expect(formatNextUpCountdown(0)).toBe("now");
  });

  test("returns null when nothing is within the 120-minute window", () => {
    const events = [
      makeEvent({ id: 1, text: "Untimed", at_time: null }),
      makeEvent({ id: 2, text: "Too far", at_time: "12:05" }),
    ];
    const cards = [makeCard({ id: 10, archived_at: "2026-12-11", at_time: "10:10" })];
    expect(computeNextUpItem(events, cards, now)).toBeNull();
  });

  test("includes exact 0m and 120m boundaries", () => {
    const exactNow = computeNextUpItem([makeEvent({ id: 1, at_time: "10:00" })], [], now);
    expect(exactNow?.minutesUntil).toBe(0);

    const exactEdge = computeNextUpItem([makeEvent({ id: 2, at_time: "12:00" })], [], now);
    expect(exactEdge?.minutesUntil).toBe(120);
  });
});

describe("Home Scratchpad 16 KiB cap & promotion (#94)", () => {
  test("clamps ASCII text strictly to 16 KiB", () => {
    const huge = "a".repeat(HOME_SCRATCHPAD_MAX_BYTES + 500);
    const clamped = clampScratchpadText(huge);
    expect(utf8ByteLength(clamped)).toBe(HOME_SCRATCHPAD_MAX_BYTES);
    expect(clamped.length).toBe(HOME_SCRATCHPAD_MAX_BYTES);
  });

  test("clamps multi-byte emoji text cleanly without splitting surrogate pairs", () => {
    // Each rocket emoji is 4 UTF-8 bytes and 2 UTF-16 code units.
    const emojis = "🚀".repeat(5000);
    const clamped = clampScratchpadText(emojis, 100);
    expect(utf8ByteLength(clamped)).toBeLessThanOrEqual(100);
    expect(clamped).toBe("🚀".repeat(25));
    // Verify no lone high/low surrogate at the boundary.
    const lastCode = clamped.charCodeAt(clamped.length - 1);
    expect(lastCode >= 0xd800 && lastCode <= 0xdbff).toBe(false);
  });

  test("derives title and optional card description from multiline scratchpad", () => {
    const promo = deriveScratchpadPromotion("\n  Ship Phase 12  \nDetail line 1\nDetail line 2\n");
    expect(promo.title).toBe("Ship Phase 12");
    expect(promo.cardDescription).toBe("Detail line 1\nDetail line 2");
    expect(promo.body).toBe("Ship Phase 12  \nDetail line 1\nDetail line 2");
  });
});

describe("Focus sitting estimates (#120)", () => {
  test("cycles undefined -> 1 -> 2 -> 3 -> 4 -> undefined", () => {
    expect(cycleSittingEstimate(undefined)).toBe(1);
    expect(cycleSittingEstimate(1)).toBe(2);
    expect(cycleSittingEstimate(2)).toBe(3);
    expect(cycleSittingEstimate(3)).toBe(4);
    expect(cycleSittingEstimate(4)).toBeUndefined();
  });

  test("updates and deletes estimate entries cleanly", () => {
    let map = setFocusEstimateEntry({}, 42, 2);
    expect(map["42"]).toBe(2);
    map = setFocusEstimateEntry(map, 42, undefined);
    expect(map["42"]).toBeUndefined();
  });
});

describe("Lyceum writing session goals & pace meter (#140)", () => {
  test("sanitizes vault keys and never persists absolute OS paths", () => {
    expect(sanitizeWordGoalKey({ kind: "draft", draftId: 17 })).toBe("draft:17");
    expect(sanitizeRelativeVaultKey("/home/user/vault/notes/spec.md")).toBe(
      "home/user/vault/notes/spec.md",
    );
    expect(sanitizeRelativeVaultKey("C:\\Users\\senju\\notes\\daily.md")).toBe(
      "Users/senju/notes/daily.md",
    );
    expect(sanitizeRelativeVaultKey("../../etc/passwd")).toBe("etc/passwd");
    expect(
      sanitizeWordGoalKey({ kind: "vault", vaultId: "v1", relPath: "/daily/2026-12-11.md" }),
    ).toBe("vault:v1:daily/2026-12-11.md");
  });

  test("computes live wpm only once elapsed >= 30s and word delta > 0", () => {
    expect(computeWritingPace(150, 100, 29_999)).toBeNull();
    expect(computeWritingPace(100, 100, 60_000)).toBeNull();
    expect(computeWritingPace(80, 100, 60_000)).toBeNull();
    expect(computeWritingPace(130, 100, 30_000)).toBe(60);
    expect(computeWritingPace(250, 100, 180_000)).toBe(50);
  });

  test("computes bounded word-goal percentage and rejects forbidden keys", () => {
    expect(computeWordGoalPercent(420, 1500)).toBe(28);
    expect(computeWordGoalPercent(2000, 1500)).toBe(100);
    expect(computeWordGoalPercent(0, 0)).toBe(0);

    const goals = setLyceumWordGoalEntry({}, "__proto__", 1500);
    expect(Object.keys(goals)).toEqual([]);
    const valid = setLyceumWordGoalEntry({}, "draft:5", 1500);
    expect(valid["draft:5"]).toBe(1500);
  });
});
