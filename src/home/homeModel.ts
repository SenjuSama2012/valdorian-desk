import { sortDayItems, type CalendarItem } from "../calendar/calendarModel";
import type { BoardCard, BoardColumn, BoardRecord, CalendarEvent } from "../desk/types";
import { isEditableTarget } from "../hooks/use-global-shortcuts";

export type TimeOfDayGreeting = "Good morning" | "Good afternoon" | "Good evening";

export type CaptureDestination = {
  boardId: number;
  columnId: number;
};

export const HOME_CAPTURE_DEST_KEY = "desk-home-capture-dest";

export function timeOfDayGreeting(hour: number): TimeOfDayGreeting {
  const safe = Number.isFinite(hour) ? hour : 12;
  const h = ((Math.floor(safe) % 24) + 24) % 24;
  if (h >= 5 && h <= 11) {
    return "Good morning";
  }
  if (h >= 12 && h <= 17) {
    return "Good afternoon";
  }
  return "Good evening";
}

export function formatLocalNow(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

export function selectPriorityCards(cards: readonly BoardCard[], limit = 5): BoardCard[] {
  if (limit <= 0) {
    return [];
  }
  const eligible = cards.filter(
    (card) =>
      card.archived_at === null &&
      card.completed_at === null &&
      card.priority !== null &&
      card.priority >= 1 &&
      card.priority <= 99,
  );
  const sorted = [...eligible].sort((a, b) => {
    const prioDiff = (a.priority ?? 100) - (b.priority ?? 100);
    if (prioDiff !== 0) {
      return prioDiff;
    }
    if (a.card_date !== null && b.card_date === null) {
      return -1;
    }
    if (a.card_date === null && b.card_date !== null) {
      return 1;
    }
    if (a.card_date !== null && b.card_date !== null && a.card_date !== b.card_date) {
      return a.card_date.localeCompare(b.card_date);
    }
    if (a.position !== b.position) {
      return a.position - b.position;
    }
    return a.id - b.id;
  });
  return Number.isFinite(limit) ? sorted.slice(0, limit) : sorted;
}

export type PrioritySwapUpdate = {
  cardId: number;
  priority: number;
};

const MIN_CARD_PRIORITY = 1;
const MAX_CARD_PRIORITY = 99;

function isValidPriority(value: number | null | undefined): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_CARD_PRIORITY &&
    value <= MAX_CARD_PRIORITY
  );
}

/**
 * Plans the minimal set of `1..=99` priority updates needed to move `cardId`
 * by `delta` (`-1` = higher priority / up, `+1` = lower priority / down)
 * inside an already-ordered priority queue, handling distinct gaps, tied
 * priorities, and `1..=99` bounds cleanly.
 */
export function planPrioritySwap(
  ordered: readonly Pick<BoardCard, "id" | "priority">[],
  cardId: number,
  delta: -1 | 1,
): PrioritySwapUpdate[] {
  const index = ordered.findIndex((card) => card.id === cardId);
  if (index < 0) {
    return [];
  }
  const neighborIndex = index + delta;
  if (neighborIndex < 0 || neighborIndex >= ordered.length) {
    return [];
  }
  const current = ordered[index];
  const neighbor = ordered[neighborIndex];
  if (!current || !neighbor) {
    return [];
  }
  if (!isValidPriority(current.priority) || !isValidPriority(neighbor.priority)) {
    return [];
  }

  // Distinct priorities (including arbitrary gaps): swap directly in 2 updates.
  if (current.priority !== neighbor.priority) {
    return [
      { cardId: current.id, priority: neighbor.priority },
      { cardId: neighbor.id, priority: current.priority },
    ];
  }

  // Tied priorities: swap positions and separate the pair within 1..=99 bounds.
  const tiedPriority = current.priority;
  const swapped = [...ordered];
  swapped[index] = neighbor;
  swapped[neighborIndex] = current;

  const basePriorities = swapped.map((card) =>
    isValidPriority(card.priority) ? card.priority : tiedPriority,
  );
  const minIdx = Math.min(index, neighborIndex);
  const maxIdx = Math.max(index, neighborIndex);

  const tryPushRight = (preserveStrictGaps: boolean): number[] | null => {
    const candidate = [...basePriorities];
    if (tiedPriority + 1 > MAX_CARD_PRIORITY) {
      return null;
    }
    candidate[maxIdx] = tiedPriority + 1;
    for (let i = maxIdx + 1; i < candidate.length; i += 1) {
      const prevOrig = basePriorities[i - 1] ?? tiedPriority;
      const curOrig = basePriorities[i] ?? tiedPriority;
      const prevCand = candidate[i - 1] ?? tiedPriority;
      const minNeeded = prevCand + (preserveStrictGaps && curOrig > prevOrig ? 1 : 0);
      const curCand = candidate[i] ?? tiedPriority;
      if (curCand < minNeeded) {
        if (minNeeded > MAX_CARD_PRIORITY) {
          return null;
        }
        candidate[i] = minNeeded;
      }
    }
    return candidate;
  };

  const tryPullLeft = (preserveStrictGaps: boolean): number[] | null => {
    const candidate = [...basePriorities];
    if (tiedPriority - 1 < MIN_CARD_PRIORITY) {
      return null;
    }
    candidate[minIdx] = tiedPriority - 1;
    for (let i = minIdx - 1; i >= 0; i -= 1) {
      const nextOrig = basePriorities[i + 1] ?? tiedPriority;
      const curOrig = basePriorities[i] ?? tiedPriority;
      const nextCand = candidate[i + 1] ?? tiedPriority;
      const maxAllowed = nextCand - (preserveStrictGaps && curOrig < nextOrig ? 1 : 0);
      const curCand = candidate[i] ?? tiedPriority;
      if (curCand > maxAllowed) {
        if (maxAllowed < MIN_CARD_PRIORITY) {
          return null;
        }
        candidate[i] = maxAllowed;
      }
    }
    return candidate;
  };

  const resolved =
    tryPushRight(true) ??
    tryPullLeft(true) ??
    tryPushRight(false) ??
    tryPullLeft(false);

  if (!resolved) {
    return [];
  }

  const updates: PrioritySwapUpdate[] = [];
  for (let i = 0; i < swapped.length; i += 1) {
    const card = swapped[i];
    const nextPriority = resolved[i];
    if (card && nextPriority !== undefined && card.priority !== nextPriority) {
      updates.push({ cardId: card.id, priority: nextPriority });
    }
  }
  return updates;
}

export function buildHomeDayMap(
  events: readonly CalendarEvent[],
  cards: readonly BoardCard[],
): Map<string, CalendarItem[]> {
  const map = new Map<string, CalendarItem[]>();

  const push = (day: string, item: CalendarItem) => {
    const existing = map.get(day);
    if (existing) {
      existing.push(item);
    } else {
      map.set(day, [item]);
    }
  };

  for (const event of events) {
    push(event.day, { kind: "event", event });
  }

  for (const card of cards) {
    if (card.archived_at !== null || card.card_type !== "advanced" || card.card_date === null) {
      continue;
    }
    push(card.card_date, { kind: "card", card });
  }

  const sorted = new Map<string, CalendarItem[]>();
  for (const [day, items] of map.entries()) {
    sorted.set(day, sortDayItems(items));
  }
  return sorted;
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readCaptureDestination(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): CaptureDestination | null {
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(HOME_CAPTURE_DEST_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const boardId = Reflect.get(parsed, "boardId");
    const columnId = Reflect.get(parsed, "columnId");
    if (
      typeof boardId !== "number" ||
      !Number.isFinite(boardId) ||
      typeof columnId !== "number" ||
      !Number.isFinite(columnId)
    ) {
      return null;
    }
    return { boardId, columnId };
  } catch {
    return null;
  }
}

export function writeCaptureDestination(
  boardId: number,
  columnId: number,
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): void {
  if (!storage || !Number.isFinite(boardId) || !Number.isFinite(columnId)) {
    return;
  }
  try {
    storage.setItem(HOME_CAPTURE_DEST_KEY, JSON.stringify({ boardId, columnId }));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

export function resolveBoardId(
  savedBoardId: number | null,
  currentBoardId: number | null,
  boards: readonly BoardRecord[],
): number | null {
  if (currentBoardId !== null && boards.some((b) => b.id === currentBoardId)) {
    return currentBoardId;
  }
  if (savedBoardId !== null && boards.some((b) => b.id === savedBoardId)) {
    return savedBoardId;
  }
  return boards[0]?.id ?? null;
}

export function resolveColumnId(
  savedColumnId: number | null,
  columns: readonly BoardColumn[],
): number | null {
  if (savedColumnId !== null && columns.some((c) => c.id === savedColumnId)) {
    return savedColumnId;
  }
  return columns[0]?.id ?? null;
}

export function isEditableKeyboardEvent(event: {
  target: EventTarget | null;
  composedPath?: () => EventTarget[];
}): boolean {
  if (isEditableTarget(event.target)) {
    return true;
  }
  if (typeof event.composedPath === "function") {
    for (const node of event.composedPath()) {
      if (isEditableTarget(node)) {
        return true;
      }
    }
  }
  return false;
}
