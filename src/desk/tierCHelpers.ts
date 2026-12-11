import type { BoardCard, CalendarEvent } from "./types";
import {
  isForbiddenRecordKey,
  MAX_RECORD_ENTRIES,
  safeParseRecord,
  safeParseStorageRecord,
} from "./roomUiState";
import type { DocRef } from "@/lyceum/lyceumModel";

export const HOME_SCRATCHPAD_STORAGE_KEY = "valdorian:home-scratchpad:v1";
export const HOME_SCRATCHPAD_MAX_BYTES = 16 * 1024; // 16 KiB
export const FOCUS_ESTIMATES_STORAGE_KEY = "valdorian:focus-estimates:v1";
export const LYCEUM_WORD_GOALS_STORAGE_KEY = "valdorian:lyceum-word-goals:v1";
export const NEXT_UP_WINDOW_MINUTES = 120;

export type SittingEstimate = 1 | 2 | 3 | 4;

export type NextUpItem =
  | {
      kind: "event";
      id: number;
      title: string;
      minutesUntil: number;
      startTime: string;
      date: string;
      route: string;
    }
  | {
      kind: "card";
      id: number;
      boardId: number;
      title: string;
      minutesUntil: number;
      startTime: string;
      date: string;
      route: string;
    };

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function parseLocalDateTimeMs(isoDay: string, hhmm: string): number | null {
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  const timeMatch = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!dayMatch || !timeMatch) {
    return null;
  }
  const year = Number(dayMatch[1]);
  const month = Number(dayMatch[2]);
  const day = Number(dayMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt.getTime();
}

/**
 * Computes the single nearest upcoming timed Calendar event or dated Advanced Board card
 * within `[0, windowMinutes]` from `now`. Returns `null` when nothing is imminent.
 */
export function computeNextUpItem(
  events: readonly CalendarEvent[],
  cards: readonly BoardCard[],
  now: Date = new Date(),
  windowMinutes: number = NEXT_UP_WINDOW_MINUTES,
): NextUpItem | null {
  const nowMs = now.getTime();
  const maxDiffMs = Math.max(0, windowMinutes) * 60_000;

  let best: { diffMs: number; rank: number; item: NextUpItem } | null = null;

  for (const ev of events) {
    if (!ev.at_time) {
      continue;
    }
    const startMs = parseLocalDateTimeMs(ev.day, ev.at_time);
    if (startMs === null) {
      continue;
    }
    const diffMs = startMs - nowMs;
    if (diffMs < 0 || diffMs > maxDiffMs) {
      continue;
    }
    const minutesUntil = diffMs === 0 ? 0 : Math.ceil(diffMs / 60_000);
    const candidate: NextUpItem = {
      kind: "event",
      id: ev.id,
      title: ev.text,
      minutesUntil,
      startTime: ev.at_time,
      date: ev.day,
      route: `/calendar?date=${ev.day}`,
    };
    if (
      best === null ||
      diffMs < best.diffMs ||
      (diffMs === best.diffMs && (0 < best.rank || (best.rank === 0 && ev.id < best.item.id)))
    ) {
      best = { diffMs, rank: 0, item: candidate };
    }
  }

  for (const card of cards) {
    if (
      card.card_type !== "advanced" ||
      card.completed_at !== null ||
      card.archived_at !== null ||
      !card.card_date ||
      !card.at_time
    ) {
      continue;
    }
    const startMs = parseLocalDateTimeMs(card.card_date, card.at_time);
    if (startMs === null) {
      continue;
    }
    const diffMs = startMs - nowMs;
    if (diffMs < 0 || diffMs > maxDiffMs) {
      continue;
    }
    const minutesUntil = diffMs === 0 ? 0 : Math.ceil(diffMs / 60_000);
    const candidate: NextUpItem = {
      kind: "card",
      id: card.id,
      boardId: card.board_id,
      title: card.title,
      minutesUntil,
      startTime: card.at_time,
      date: card.card_date,
      route: `/boards?board=${card.board_id}&card=${card.id}`,
    };
    if (
      best === null ||
      diffMs < best.diffMs ||
      (diffMs === best.diffMs && best.rank === 1 && card.id < best.item.id)
    ) {
      best = { diffMs, rank: 1, item: candidate };
    }
  }

  return best?.item ?? null;
}

export function formatNextUpCountdown(minutesUntil: number): string {
  if (minutesUntil <= 0) {
    return "now";
  }
  return `in ${minutesUntil}m`;
}

const utf8Encoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).length;
}

/**
 * Clamps text to at most `maxBytes` UTF-8 bytes without splitting surrogate pairs.
 */
export function clampScratchpadText(
  text: string,
  maxBytes: number = HOME_SCRATCHPAD_MAX_BYTES,
): string {
  const limit = Math.max(0, Math.floor(maxBytes));
  if (limit === 0 || text.length === 0) {
    return "";
  }
  if (utf8ByteLength(text) <= limit) {
    return text;
  }
  // Binary search over code unit index, then step back if landing on a low surrogate.
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (utf8ByteLength(text.slice(0, mid)) <= limit) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  let cut = lo;
  if (cut > 0 && cut < text.length) {
    const prevCode = text.charCodeAt(cut - 1);
    if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
      cut -= 1;
    }
  }
  return text.slice(0, cut);
}

export function readHomeScratchpad(): string {
  if (typeof globalThis.localStorage === "undefined") {
    return "";
  }
  try {
    const raw = globalThis.localStorage.getItem(HOME_SCRATCHPAD_STORAGE_KEY);
    return raw ? clampScratchpadText(raw) : "";
  } catch {
    return "";
  }
}

export function writeHomeScratchpad(text: string): string {
  const clamped = clampScratchpadText(text);
  if (typeof globalThis.localStorage === "undefined") {
    return clamped;
  }
  try {
    if (clamped.length === 0) {
      globalThis.localStorage.removeItem(HOME_SCRATCHPAD_STORAGE_KEY);
    } else {
      globalThis.localStorage.setItem(HOME_SCRATCHPAD_STORAGE_KEY, clamped);
    }
  } catch {
    // Ignore quota or storage errors.
  }
  return clamped;
}

export function deriveScratchpadPromotion(rawText: string): {
  title: string;
  body: string;
  cardDescription: string | null;
} {
  const trimmed = rawText.trim();
  const lines = trimmed.split(/\r?\n/);
  const firstNonEmptyIndex = lines.findIndex((line) => line.trim().length > 0);
  const firstLine = (firstNonEmptyIndex >= 0 ? lines[firstNonEmptyIndex] : trimmed) ?? "";
  const title = firstLine.trim().slice(0, 120) || "Scratchpad Note";
  const remainingLines =
    firstNonEmptyIndex >= 0 ? lines.slice(firstNonEmptyIndex + 1).join("\n").trim() : "";
  const cardDescription =
    remainingLines.length > 0
      ? remainingLines
      : firstLine.trim().length > 120
        ? trimmed
        : null;
  return {
    title,
    body: trimmed,
    cardDescription,
  };
}

export function isSittingEstimate(value: unknown): value is SittingEstimate {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

export function cycleSittingEstimate(
  current: SittingEstimate | undefined,
): SittingEstimate | undefined {
  if (current === undefined) {
    return 1;
  }
  if (current === 1) {
    return 2;
  }
  if (current === 2) {
    return 3;
  }
  if (current === 3) {
    return 4;
  }
  return undefined;
}

export function readFocusEstimates(): Record<string, SittingEstimate> {
  if (typeof globalThis.localStorage === "undefined") {
    return {};
  }
  try {
    return safeParseStorageRecord(
      globalThis.localStorage.getItem(FOCUS_ESTIMATES_STORAGE_KEY),
      isSittingEstimate,
    );
  } catch {
    return {};
  }
}

export function setFocusEstimateEntry(
  current: Readonly<Record<string, SittingEstimate>>,
  lineId: number,
  next: SittingEstimate | undefined,
): Record<string, SittingEstimate> {
  const sanitized = safeParseRecord(current, isSittingEstimate);
  const key = String(lineId);
  if (isForbiddenRecordKey(key)) {
    return sanitized;
  }
  if (next === undefined) {
    delete sanitized[key];
  } else {
    const keys = Object.keys(sanitized);
    if (!hasOwn(sanitized, key) && keys.length >= MAX_RECORD_ENTRIES) {
      const oldest = keys[0];
      if (oldest !== undefined) {
        delete sanitized[oldest];
      }
    }
    Object.defineProperty(sanitized, key, {
      value: next,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return sanitized;
}

export function writeFocusEstimates(
  estimates: Readonly<Record<string, SittingEstimate>>,
): Record<string, SittingEstimate> {
  const sanitized = safeParseRecord(estimates, isSittingEstimate);
  if (typeof globalThis.localStorage !== "undefined") {
    try {
      globalThis.localStorage.setItem(FOCUS_ESTIMATES_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage errors.
    }
  }
  return sanitized;
}

export function isValidWordGoal(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 1_000_000
  );
}

/**
 * Strips Windows drive letters, leading slashes, and traversal segments so
 * `localStorage` never persists absolute OS paths.
 */
export function sanitizeRelativeVaultKey(relPath: string): string | null {
  const stripped = relPath
    .trim()
    .replace(/^[a-zA-Z]:[\\/]+/, "")
    .replace(/^[/\\]+/, "")
    .replace(/\\/g, "/");
  if (stripped.length === 0) {
    return null;
  }
  const safeSegments = stripped
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..");
  if (safeSegments.length === 0) {
    return null;
  }
  const joined = safeSegments.join("/");
  return isForbiddenRecordKey(joined) ? null : joined;
}

export function sanitizeWordGoalKey(ref: DocRef): string | null {
  if (ref.kind === "draft") {
    if (!Number.isSafeInteger(ref.draftId) || ref.draftId <= 0) {
      return null;
    }
    return `draft:${ref.draftId}`;
  }
  const safeVaultId = ref.vaultId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  const safeRel = sanitizeRelativeVaultKey(ref.relPath);
  if (!safeVaultId || !safeRel) {
    return null;
  }
  const key = `vault:${safeVaultId}:${safeRel}`;
  return isForbiddenRecordKey(key) ? null : key;
}

export function readLyceumWordGoals(): Record<string, number> {
  if (typeof globalThis.localStorage === "undefined") {
    return {};
  }
  try {
    return safeParseStorageRecord(
      globalThis.localStorage.getItem(LYCEUM_WORD_GOALS_STORAGE_KEY),
      isValidWordGoal,
    );
  } catch {
    return {};
  }
}

export function setLyceumWordGoalEntry(
  current: Readonly<Record<string, number>>,
  goalKey: string,
  targetWords: number | null,
): Record<string, number> {
  const sanitized = safeParseRecord(current, isValidWordGoal);
  if (isForbiddenRecordKey(goalKey)) {
    return sanitized;
  }
  if (targetWords === null || !isValidWordGoal(targetWords)) {
    delete sanitized[goalKey];
  } else {
    const keys = Object.keys(sanitized);
    if (!hasOwn(sanitized, goalKey) && keys.length >= MAX_RECORD_ENTRIES) {
      const oldest = keys[0];
      if (oldest !== undefined) {
        delete sanitized[oldest];
      }
    }
    Object.defineProperty(sanitized, goalKey, {
      value: targetWords,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return sanitized;
}

export function writeLyceumWordGoals(
  goals: Readonly<Record<string, number>>,
): Record<string, number> {
  const sanitized = safeParseRecord(goals, isValidWordGoal);
  if (typeof globalThis.localStorage !== "undefined") {
    try {
      globalThis.localStorage.setItem(LYCEUM_WORD_GOALS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage errors.
    }
  }
  return sanitized;
}

export function computeWritingPace(
  currentWords: number,
  sessionStartWords: number,
  elapsedMs: number,
): number | null {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 30_000) {
    return null;
  }
  const delta = currentWords - sessionStartWords;
  if (!Number.isFinite(delta) || delta <= 0) {
    return null;
  }
  const elapsedMinutes = elapsedMs / 60_000;
  return Math.max(1, Math.round(delta / elapsedMinutes));
}

export function computeWordGoalPercent(currentWords: number, targetWords: number): number {
  if (!Number.isFinite(targetWords) || targetWords <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((Math.max(0, currentWords) / targetWords) * 100));
}
