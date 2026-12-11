import { describe, expect, test } from "bun:test";
import type { BoardCard, LibraryAdlerSnapshot, MasteryItem } from "./types";
import type { FocusSittingEntry } from "../focus/focusModel";
import { buildWeeklyDigest } from "./weeklyDigest";

function makeCard(overrides: Partial<BoardCard> = {}): BoardCard {
  return {
    id: 1,
    column_id: 10,
    title: "Ship Phase 11",
    position: 0,
    card_date: null,
    at_time: null,
    description: null,
    card_type: "simple",
    board_id: 1,
    board_name: "Desk",
    completed_at: null,
    archived_at: null,
    lane: "Done",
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

function makeMasteryItem(overrides: Partial<MasteryItem> = {}): MasteryItem {
  return {
    id: 1,
    title: "First Principles Axiom",
    prompt: "Define an irreducible constraint.",
    referenceAnswer: "",
    sourceRef: "",
    rung: 2,
    stability: 4,
    difficulty: 4.5,
    reps: 3,
    lapses: 0,
    dueAt: "2026-12-15T00:00:00Z",
    lastReviewedAt: null,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

describe("weeklyDigest", () => {
  test("aggregates 7-day completed cards, focus hours, reading sittings, and mastery reviews", () => {
    const now = new Date("2026-12-11T18:00:00.000Z");

    const cards: BoardCard[] = [
      makeCard({ id: 1, title: "Recent Done", completed_at: "2026-12-10T12:00:00.000Z" }),
      makeCard({ id: 2, title: "Old Done", completed_at: "2026-11-20T12:00:00.000Z" }),
      makeCard({
        id: 3,
        title: "Archived Done",
        completed_at: "2026-12-10T12:00:00.000Z",
        archived_at: "2026-12-10T13:00:00.000Z",
      }),
    ];

    const sittings: FocusSittingEntry[] = [
      {
        id: "s1",
        startedAt: "2026-12-10T09:00:00.000Z",
        endedAt: "2026-12-10T10:30:00.000Z",
        durationMin: 90,
        mode: "deep-work",
        label: "Deep Work",
      },
      {
        id: "s2",
        startedAt: "2026-12-10T10:30:00.000Z",
        endedAt: "2026-12-10T10:45:00.000Z",
        durationMin: 15,
        mode: "break",
        label: "Break",
      },
      {
        id: "s3",
        startedAt: "2026-11-25T09:00:00.000Z",
        endedAt: "2026-11-25T09:30:00.000Z",
        durationMin: 30,
        mode: "learning",
        label: "Old",
      },
    ];

    const librarySnapshot: LibraryAdlerSnapshot = {
      schemaVersion: 1,
      calibre: { primaryUrl: "", lanUrl: "", activeEndpoint: "primary" },
      books: {
        "1": {
          pinned: false,
          description: "",
          coverDataUrl: "",
          adlerLevel: "analytical",
          genre: "philosophy",
          pyramidTier: "inexhaustible",
          lastLocation: "",
          progressPercent: 50,
          xray: { classification: "", wholeSummary: "", skeletonOutline: "" },
          fourQuestions: {
            q1Whole: "",
            q2Detail: "",
            q3Truth: "",
            q4Significance: "",
            understoodClaimed: false,
            verdict: "",
            criteria: [],
          },
          terms: [],
          arguments: [],
          returnPins: [],
          sittings: [
            {
              id: "r1",
              date: "2026-12-09",
              minutes: 40,
              recall: "Mapped core propositions",
              adlerLevel: "analytical",
            },
            {
              id: "r2",
              date: "2026-11-01",
              minutes: 30,
              recall: "Too old",
              adlerLevel: "inspectional",
            },
          ],
          markMetas: {},
        },
      },
    };

    const masteryItems: MasteryItem[] = [
      makeMasteryItem({
        id: 1,
        title: "Reviewed Recently",
        lastReviewedAt: "2026-12-10T08:00:00.000Z",
      }),
      makeMasteryItem({
        id: 2,
        title: "Reviewed Last Month",
        lastReviewedAt: "2026-11-01T08:00:00.000Z",
      }),
    ];

    const result = buildWeeklyDigest({
      now,
      cards,
      sittings,
      librarySnapshot,
      masteryItems,
    });

    expect(result.completedCards.map((c) => c.id)).toEqual([1]);
    expect(result.focusedMinutes).toBe(90);
    expect(result.focusedHours).toBe(1.5);
    expect(result.focusSittingCount).toBe(1);
    expect(result.readingSittingsCount).toBe(1);
    expect(result.readingMinutes).toBe(40);
    expect(result.masteryReviewedCount).toBe(1);
    expect(result.markdown).toContain("# Weekly Synthesis Digest");
    expect(result.markdown).toContain("Recent Done");
    expect(result.markdown).toContain("Reviewed Recently");
    expect(result.markdown).toContain("Mapped core propositions");
    expect(result.markdown).not.toContain("Old Done");
  });
});
