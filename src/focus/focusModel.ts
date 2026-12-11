import { sortBoardCards } from "../boards/boardModel";
import type { BoardCard, FocusLineRecord } from "../desk/types";

export type FocusMode = "deep-work" | "planning" | "learning" | "break";

export type FocusModeOption = {
  readonly id: FocusMode;
  readonly label: string;
  readonly defaultMinutes: number;
  readonly dotClass: string;
};

export const FOCUS_MODES: readonly FocusModeOption[] = [
  { id: "deep-work", label: "Deep Work", defaultMinutes: 25, dotClass: "bg-primary" },
  {
    id: "planning",
    label: "Planning",
    defaultMinutes: 15,
    dotClass: "bg-[var(--desk-gold,var(--desk-warn))]",
  },
  { id: "learning", label: "Learning", defaultMinutes: 45, dotClass: "bg-accent-foreground" },
  { id: "break", label: "Break", defaultMinutes: 5, dotClass: "bg-muted-foreground" },
] as const;

export function focusModeOption(mode: FocusMode): FocusModeOption {
  return FOCUS_MODES.find((item) => item.id === mode) ?? FOCUS_MODES[0];
}

export function isFocusMode(value: unknown): value is FocusMode {
  return (
    value === "deep-work" || value === "planning" || value === "learning" || value === "break"
  );
}

export type DailyFocusLog = {
  day: string;
  completedSittings: number;
  focusedMinutes: number;
  goalMinutes: number;
};

export const FOCUS_DAILY_LOG_KEY = "desk-focus-daily-log";
export const FOCUS_TODAY_QUEUE_KEY = "desk-focus-today-queue";

const DEFAULT_GOAL_MINUTES = 120;
const MIN_GOAL_MINUTES = 15;
const MAX_GOAL_MINUTES = 720;

export function clampGoalMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) {
    return DEFAULT_GOAL_MINUTES;
  }
  return Math.max(MIN_GOAL_MINUTES, Math.min(MAX_GOAL_MINUTES, Math.round(minutes)));
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readDailyFocusLog(
  todayIso: string,
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): DailyFocusLog {
  const fallback: DailyFocusLog = {
    day: todayIso,
    completedSittings: 0,
    focusedMinutes: 0,
    goalMinutes: DEFAULT_GOAL_MINUTES,
  };
  if (!storage) {
    return fallback;
  }
  try {
    const raw = storage.getItem(FOCUS_DAILY_LOG_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return fallback;
    }
    const day = Reflect.get(parsed, "day");
    const completedSittings = Reflect.get(parsed, "completedSittings");
    const focusedMinutes = Reflect.get(parsed, "focusedMinutes");
    const goalMinutes = Reflect.get(parsed, "goalMinutes");

    const safeGoal =
      typeof goalMinutes === "number" ? clampGoalMinutes(goalMinutes) : DEFAULT_GOAL_MINUTES;

    if (day !== todayIso) {
      return {
        day: todayIso,
        completedSittings: 0,
        focusedMinutes: 0,
        goalMinutes: safeGoal,
      };
    }

    return {
      day: todayIso,
      completedSittings:
        typeof completedSittings === "number" &&
        Number.isFinite(completedSittings) &&
        completedSittings >= 0
          ? Math.floor(completedSittings)
          : 0,
      focusedMinutes:
        typeof focusedMinutes === "number" &&
        Number.isFinite(focusedMinutes) &&
        focusedMinutes >= 0
          ? Math.floor(focusedMinutes)
          : 0,
      goalMinutes: safeGoal,
    };
  } catch {
    return fallback;
  }
}

export function writeDailyFocusLog(
  log: DailyFocusLog,
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(FOCUS_DAILY_LOG_KEY, JSON.stringify(log));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

export function recordCompletedSitting(
  log: DailyFocusLog,
  todayIso: string,
  mode: FocusMode,
  minutes: number,
): DailyFocusLog {
  const base: DailyFocusLog =
    log.day === todayIso
      ? log
      : {
          day: todayIso,
          completedSittings: 0,
          focusedMinutes: 0,
          goalMinutes: clampGoalMinutes(log.goalMinutes),
        };
  if (mode === "break") {
    return base;
  }
  const safeMinutes = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 0;
  return {
    ...base,
    completedSittings: base.completedSittings + 1,
    focusedMinutes: base.focusedMinutes + safeMinutes,
  };
}

export function computeFocusProgressPct(focusedMinutes: number, goalMinutes: number): number {
  if (!Number.isFinite(focusedMinutes) || !Number.isFinite(goalMinutes) || goalMinutes <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((focusedMinutes / goalMinutes) * 100)));
}

export function readTodayQueue(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): number[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(FOCUS_TODAY_QUEUE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const out: number[] = [];
    for (const item of parsed) {
      if (typeof item === "number" && Number.isInteger(item) && item > 0 && !out.includes(item)) {
        out.push(item);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function writeTodayQueue(
  cardIds: readonly number[],
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    const clean: number[] = [];
    for (const id of cardIds) {
      if (Number.isInteger(id) && id > 0 && !clean.includes(id)) {
        clean.push(id);
      }
    }
    storage.setItem(FOCUS_TODAY_QUEUE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage errors
  }
}

export function reconcileTodayQueue(
  queueIds: readonly number[],
  activeCards: readonly BoardCard[],
  pinnedCardId: number | null,
): BoardCard[] {
  const byId = new Map<number, BoardCard>();
  for (const card of activeCards) {
    if (card.archived_at === null) {
      byId.set(card.id, card);
    }
  }
  const result: BoardCard[] = [];
  for (const id of queueIds) {
    if (id === pinnedCardId) {
      continue;
    }
    const card = byId.get(id);
    if (card) {
      result.push(card);
    }
  }
  return result;
}

export function filterBoardPickerCards(
  cards: readonly BoardCard[],
  boardId: number | null,
  query: string,
  excludeIds: ReadonlySet<number>,
): BoardCard[] {
  const needle = query.trim().toLowerCase();
  const filtered = cards.filter((card) => {
    if (card.archived_at !== null || card.completed_at !== null) {
      return false;
    }
    if (excludeIds.has(card.id)) {
      return false;
    }
    if (boardId !== null && card.board_id !== boardId) {
      return false;
    }
    if (needle.length > 0) {
      const hay = `${card.title} ${card.board_name} ${card.lane}`.toLowerCase();
      if (!hay.includes(needle)) {
        return false;
      }
    }
    return true;
  });
  return sortBoardCards(filtered, "priority", "asc").slice(0, 30);
}

export type FocusLineFilter = "open" | "all" | "done";

export function filterFocusLines(
  lines: readonly FocusLineRecord[],
  filter: FocusLineFilter,
  celebratingIds?: ReadonlySet<number>,
): FocusLineRecord[] {
  if (filter === "all") {
    return [...lines];
  }
  if (filter === "done") {
    return lines.filter((line) => line.done);
  }
  return lines.filter((line) => !line.done || (celebratingIds?.has(line.id) ?? false));
}

// Phase 11: Bounded Focus Sitting History Ring Buffer & Best-Hour Analytics
export type FocusSittingEntry = {
  id: string;
  startedAt: string;
  endedAt: string;
  durationMin: number;
  mode: FocusMode;
  label: string;
};

export type BestFocusHour = {
  hour: number;
  totalMinutes: number;
  label: string;
};

export const FOCUS_SITTING_HISTORY_KEY = "desk-focus-sitting-history-v1";
export const FOCUS_SITTINGS_UPDATED_EVENT = "valdorian:focus-sittings-updated";
export const MAX_SITTING_HISTORY_ENTRIES = 500;
export const SITTING_HISTORY_RETENTION_DAYS = 30;
export const MAX_SITTING_LABEL_LEN = 200;

const RETENTION_MS = SITTING_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;

function safeParseJsonNoProto(raw: string): unknown {
  return JSON.parse(raw, (key, value: unknown) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return undefined;
    }
    return value;
  });
}

function sanitizeSittingLabel(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/\0/g, "").trim().slice(0, MAX_SITTING_LABEL_LEN);
}

function sanitizeSittingId(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

function parseIsoTimestampMs(value: unknown): { iso: string; ms: number } | null {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    return null;
  }
  return { iso: new Date(ms).toISOString(), ms };
}

function pruneSittingHistory(entries: readonly FocusSittingEntry[], nowMs: number): FocusSittingEntry[] {
  const cutoff = nowMs - RETENTION_MS;
  const kept = entries.filter((entry) => {
    const endedMs = Date.parse(entry.endedAt);
    return Number.isFinite(endedMs) && endedMs >= cutoff;
  });
  if (kept.length <= MAX_SITTING_HISTORY_ENTRIES) {
    return kept;
  }
  return kept.slice(kept.length - MAX_SITTING_HISTORY_ENTRIES);
}

export function readSittingHistory(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
  nowMs: number = Date.now(),
): FocusSittingEntry[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(FOCUS_SITTING_HISTORY_KEY);
    if (!raw) {
      return [];
    }
    const parsed = safeParseJsonNoProto(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    const out: FocusSittingEntry[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) {
        continue;
      }
      const id = sanitizeSittingId(Reflect.get(item, "id"));
      const started = parseIsoTimestampMs(Reflect.get(item, "startedAt"));
      const ended = parseIsoTimestampMs(Reflect.get(item, "endedAt"));
      const rawDuration = Reflect.get(item, "durationMin");
      const rawMode = Reflect.get(item, "mode");
      const label = sanitizeSittingLabel(Reflect.get(item, "label"));

      if (
        !id ||
        seen.has(id) ||
        !started ||
        !ended ||
        typeof rawDuration !== "number" ||
        !Number.isFinite(rawDuration) ||
        rawDuration <= 0 ||
        !isFocusMode(rawMode)
      ) {
        continue;
      }
      seen.add(id);
      out.push({
        id,
        startedAt: started.iso,
        endedAt: ended.iso,
        durationMin: Math.max(1, Math.min(1440, Math.round(rawDuration))),
        mode: rawMode,
        label,
      });
    }
    return pruneSittingHistory(out, nowMs);
  } catch {
    return [];
  }
}

export function writeSittingHistory(
  entries: readonly FocusSittingEntry[],
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
  nowMs: number = Date.now(),
): FocusSittingEntry[] {
  const pruned = pruneSittingHistory(entries, nowMs);
  if (storage) {
    try {
      storage.setItem(FOCUS_SITTING_HISTORY_KEY, JSON.stringify(pruned));
    } catch {
      // Ignore storage errors
    }
  }
  return pruned;
}

export function appendSittingHistory(
  input: {
    id?: string;
    startedAt: string;
    endedAt: string;
    durationMin: number;
    mode: FocusMode;
    label?: string;
  },
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultStorage(),
  nowMs: number = Date.now(),
): FocusSittingEntry[] {
  const started = parseIsoTimestampMs(input.startedAt);
  const ended = parseIsoTimestampMs(input.endedAt);
  const existing = readSittingHistory(storage, nowMs);
  if (!started || !ended || !Number.isFinite(input.durationMin) || input.durationMin <= 0) {
    return existing;
  }
  const id =
    sanitizeSittingId(input.id) ||
    `sit-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const entry: FocusSittingEntry = {
    id,
    startedAt: started.iso,
    endedAt: ended.iso,
    durationMin: Math.max(1, Math.min(1440, Math.round(input.durationMin))),
    mode: input.mode,
    label: sanitizeSittingLabel(input.label ?? focusModeOption(input.mode).label),
  };
  const next = writeSittingHistory([...existing, entry], storage, nowMs);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(FOCUS_SITTINGS_UPDATED_EVENT));
  }
  return next;
}

export function localIsoDateFromTimestamp(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) {
    return null;
  }
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function filterTodaySittings(
  entries: readonly FocusSittingEntry[],
  todayIso: string,
): FocusSittingEntry[] {
  return entries.filter((entry) => {
    const localDay = localIsoDateFromTimestamp(entry.startedAt);
    return localDay === todayIso;
  });
}

export function formatHourWindow(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const next = (h + 1) % 24;
  return `${String(h).padStart(2, "0")}:00–${String(next).padStart(2, "0")}:00`;
}

export function computeBestFocusHour(
  entries: readonly FocusSittingEntry[],
): BestFocusHour | null {
  const totals = new Array<number>(24).fill(0);
  for (const entry of entries) {
    if (entry.mode === "break") {
      continue;
    }
    const ms = Date.parse(entry.startedAt);
    if (!Number.isFinite(ms)) {
      continue;
    }
    const hour = new Date(ms).getHours();
    totals[hour] = (totals[hour] ?? 0) + entry.durationMin;
  }
  let bestHour = -1;
  let bestMinutes = 0;
  for (let h = 0; h < 24; h += 1) {
    const mins = totals[h] ?? 0;
    if (mins > bestMinutes) {
      bestMinutes = mins;
      bestHour = h;
    }
  }
  if (bestHour < 0 || bestMinutes <= 0) {
    return null;
  }
  return {
    hour: bestHour,
    totalMinutes: bestMinutes,
    label: formatHourWindow(bestHour),
  };
}
