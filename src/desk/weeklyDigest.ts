import { readSittingHistory, type FocusSittingEntry } from "../focus/focusModel";
import type { DeskHost } from "./client";
import type { BoardCard, LibraryAdlerSnapshot, MasteryItem, ReadingSitting } from "./types";

export type WeeklyDigestInput = {
  now: Date;
  cards: readonly BoardCard[];
  sittings: readonly FocusSittingEntry[];
  librarySnapshot: LibraryAdlerSnapshot | null;
  masteryItems: readonly MasteryItem[];
};

export type WeeklyDigestSummary = {
  windowStartIso: string;
  windowEndIso: string;
  completedCards: BoardCard[];
  focusedMinutes: number;
  focusedHours: number;
  focusSittingCount: number;
  readingSittingsCount: number;
  readingMinutes: number;
  masteryReviewedCount: number;
  markdown: string;
};

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function formatIsoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseTimestampMs(raw: string | null | undefined): number | null {
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

export function buildWeeklyDigest(input: WeeklyDigestInput): WeeklyDigestSummary {
  const endMs = input.now.getTime();
  const startMs = endMs - SEVEN_DAYS_MS;
  const windowStartIso = formatIsoDay(new Date(startMs));
  const windowEndIso = formatIsoDay(input.now);

  const completedCards = input.cards.filter((card) => {
    if (card.archived_at !== null || !card.completed_at) {
      return false;
    }
    const ms = parseTimestampMs(card.completed_at);
    return ms !== null && ms >= startMs && ms <= endMs;
  });

  const recentFocusSittings = input.sittings.filter((entry) => {
    if (entry.mode === "break") {
      return false;
    }
    const ms = parseTimestampMs(entry.endedAt);
    return ms !== null && ms >= startMs && ms <= endMs;
  });
  const focusedMinutes = recentFocusSittings.reduce((sum, s) => sum + s.durationMin, 0);
  const focusedHours = Math.round((focusedMinutes / 60) * 10) / 10;

  const recentReadingSittings: ReadingSitting[] = [];
  if (input.librarySnapshot) {
    for (const bookState of Object.values(input.librarySnapshot.books)) {
      for (const sitting of bookState.sittings) {
        const ms = parseTimestampMs(sitting.date);
        if (ms !== null && ms >= startMs && ms <= endMs) {
          recentReadingSittings.push(sitting);
        }
      }
    }
  }
  const readingMinutes = recentReadingSittings.reduce((sum, s) => sum + (s.minutes || 0), 0);

  const masteryReviewed = input.masteryItems.filter((item) => {
    const ms = parseTimestampMs(item.lastReviewedAt);
    return ms !== null && ms >= startMs && ms <= endMs;
  });

  const lines: string[] = [
    `# Weekly Synthesis Digest (${windowStartIso} → ${windowEndIso})`,
    "",
    "## Highlights",
    `- **Hours Focused:** ${focusedHours}h (${focusedMinutes}m across ${recentFocusSittings.length} sitting${recentFocusSittings.length === 1 ? "" : "s"})`,
    `- **Board Cards Completed:** ${completedCards.length}`,
    `- **Reading Sittings:** ${recentReadingSittings.length} (${readingMinutes}m)`,
    `- **Mastery Ladder Items Reviewed:** ${masteryReviewed.length}`,
  ];

  if (completedCards.length > 0) {
    lines.push("", "## Completed Board Cards");
    for (const card of completedCards.slice(0, 40)) {
      lines.push(`- [x] ${card.title} _(${card.board_name})_`);
    }
  }

  if (masteryReviewed.length > 0) {
    lines.push("", "## Mastery Items Reviewed");
    for (const item of masteryReviewed.slice(0, 30)) {
      lines.push(`- **${item.title}** — Rung ${item.rung} (reps: ${item.reps})`);
    }
  }

  if (recentReadingSittings.length > 0) {
    lines.push("", "## Reading Sittings");
    for (const rs of recentReadingSittings.slice(0, 20)) {
      const recallSnippet = rs.recall.trim() ? `: ${rs.recall.trim().slice(0, 120)}` : "";
      lines.push(`- ${rs.date} · ${rs.minutes}m (${rs.adlerLevel})${recallSnippet}`);
    }
  }

  return {
    windowStartIso,
    windowEndIso,
    completedCards,
    focusedMinutes,
    focusedHours,
    focusSittingCount: recentFocusSittings.length,
    readingSittingsCount: recentReadingSittings.length,
    readingMinutes,
    masteryReviewedCount: masteryReviewed.length,
    markdown: lines.join("\n"),
  };
}

export async function collectWeeklyDigest(
  desk: DeskHost,
  now: Date = new Date(),
  storage?: Pick<Storage, "getItem"> | null,
): Promise<WeeklyDigestSummary> {
  const [boards, librarySnapshot, masteryItems] = await Promise.all([
    desk.listBoards().catch(() => []),
    desk.libraryAdlerLoad().catch(() => null),
    desk.listMasteryItems(500).catch(() => []),
  ]);
  const cardBatches = await Promise.all(
    boards.map((board) => desk.listBoardCards(board.id).catch(() => [])),
  );
  const cards = cardBatches.flat();
  const sittings = readSittingHistory(storage, now.getTime());

  return buildWeeklyDigest({
    now,
    cards,
    sittings,
    librarySnapshot,
    masteryItems,
  });
}
