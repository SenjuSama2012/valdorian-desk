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
export const FOCUS_CHANGED_EVENT = "desk:focus-changed";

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

export function emitFocusChanged(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new CustomEvent(FOCUS_CHANGED_EVENT));
}
