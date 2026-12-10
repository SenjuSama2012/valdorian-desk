import type { BoardCard, CardEventRecord } from "../desk/types";

export type BoardSort = "title" | "date" | "done" | "priority";
export type BoardSortDir = "asc" | "desc";
export type BoardDateFilterMode = "any" | "on" | "before" | "after" | "empty";
export type BoardDoneFilter = "any" | "open" | "complete";

export type BoardFilter = {
  title: string;
  dateMode: BoardDateFilterMode;
  day: string;
  done: BoardDoneFilter;
};

export const PRIORITY_VALUES: readonly number[] = Array.from({ length: 99 }, (_, index) => index + 1);

export function monthCells(year: number, month: number): Array<number | null> {
  const first = new Date(year, month, 1).getDay();
  const total = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [];
  for (let i = 0; i < first; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= total; day += 1) {
    cells.push(day);
  }
  return cells;
}

export function isoDay(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function historyLine(
  event: Pick<CardEventRecord, "field" | "old_value" | "new_value">,
): string {
  const next = event.new_value ?? "cleared";
  const previous = event.old_value ?? "empty";
  switch (event.field) {
    case "title":
      return `Renamed from ${previous} to ${next}`;
    case "column":
      return "Moved to another column";
    case "position":
      return "Reordered in the column";
    case "date":
      return event.new_value ? `Date set to ${next}` : "Date cleared";
    case "time":
      return event.new_value ? `Time set to ${next}` : "Time cleared";
    case "description":
      return "Description updated";
    case "type":
      return `Set to ${next}`;
    case "completion":
      return event.new_value ? "Completed" : "Reopened";
    case "archive":
      return event.new_value ? "Archived" : "Restored";
    case "reminder":
      return event.new_value ? `Reminder set to ${next} minutes` : "Reminder cleared";
    case "diablo":
      return event.new_value ? "Marked for Diablo" : "Diablo mark cleared";
    case "cadence":
      return event.new_value ? `Repeats each ${next}` : "Repeat cleared";
    case "assignee":
      return event.new_value ? `Assigned to ${next}` : "Assignee cleared";
    default:
      return `${event.field} changed`;
  }
}

export function cadenceLabel(cadence: BoardCard["cadence"]): string {
  if (cadence === "day") {
    return "Repeats each day";
  }
  if (cadence === "week") {
    return "Repeats each week";
  }
  if (cadence === "month") {
    return "Repeats each month";
  }
  return "";
}

export function boardQuery(search: string): number | null {
  const raw = new URLSearchParams(search).get("board");
  const id = raw === null ? Number.NaN : Number(raw);
  return id > 0 ? id : null;
}

export function cardQuery(search: string): number | null {
  const raw = new URLSearchParams(search).get("card");
  const id = raw === null ? Number.NaN : Number(raw);
  return id > 0 ? id : null;
}

export function readBoardLink(state: unknown): { boardId: number; cardId: number } | null {
  if (typeof state !== "object" || state === null) {
    return null;
  }
  if (!("boardId" in state) || !("cardId" in state)) {
    return null;
  }
  const boardId = state.boardId;
  const cardId = state.cardId;
  if (typeof boardId !== "number" || typeof cardId !== "number") {
    return null;
  }
  return { boardId, cardId };
}

export function readPriority(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (!/^\d{1,2}$/.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  if (value >= 1 && value <= 99) {
    return value;
  }
  return undefined;
}

export function cardMatches(card: BoardCard, filter: BoardFilter): boolean {
  const query = filter.title.trim().toLowerCase();
  if (query.length > 0 && !card.title.toLowerCase().includes(query)) {
    return false;
  }
  if (filter.done === "open" && card.completed_at !== null) {
    return false;
  }
  if (filter.done === "complete" && card.completed_at === null) {
    return false;
  }
  if (filter.dateMode === "empty") {
    return card.card_date === null;
  }
  if (filter.dateMode === "any" || filter.day.length === 0) {
    return true;
  }
  if (card.card_date === null) {
    return false;
  }
  if (filter.dateMode === "on") {
    return card.card_date === filter.day;
  }
  if (filter.dateMode === "before") {
    return card.card_date < filter.day;
  }
  return card.card_date > filter.day;
}

export function filterBoardCards(cards: readonly BoardCard[], filter: BoardFilter): BoardCard[] {
  return cards.filter((card) => cardMatches(card, filter));
}

export function sortBoardCards(
  cards: readonly BoardCard[],
  sortAxis: BoardSort,
  sortDir: BoardSortDir,
): BoardCard[] {
  const dir = sortDir === "asc" ? 1 : -1;
  return [...cards].sort((left, right) => {
    if (sortAxis === "date") {
      const leftDay = left.card_date ?? "";
      const rightDay = right.card_date ?? "";
      if (leftDay === rightDay) {
        return left.title.localeCompare(right.title);
      }
      if (leftDay.length === 0) {
        return 1;
      }
      if (rightDay.length === 0) {
        return -1;
      }
      return leftDay.localeCompare(rightDay) * dir;
    }
    if (sortAxis === "done") {
      const leftDone = left.completed_at === null ? 0 : 1;
      const rightDone = right.completed_at === null ? 0 : 1;
      if (leftDone !== rightDone) {
        return (leftDone - rightDone) * dir;
      }
    }
    if (sortAxis === "priority") {
      if (left.priority === right.priority) {
        if (left.position !== right.position) {
          return left.position - right.position;
        }
        return left.title.localeCompare(right.title);
      }
      if (left.priority === null) {
        return 1;
      }
      if (right.priority === null) {
        return -1;
      }
      return (left.priority - right.priority) * dir;
    }
    return left.title.localeCompare(right.title) * dir;
  });
}

export function parseDateFilterMode(value: string): BoardDateFilterMode {
  if (
    value === "any" ||
    value === "on" ||
    value === "before" ||
    value === "after" ||
    value === "empty"
  ) {
    return value;
  }
  return "any";
}

export function parseDoneFilter(value: string): BoardDoneFilter {
  if (value === "any" || value === "open" || value === "complete") {
    return value;
  }
  return "any";
}

export function adjacentColumnCardId(
  columnCardIds: readonly number[],
  currentId: number,
  delta: -1 | 1,
): number | null {
  const idx = columnCardIds.indexOf(currentId);
  if (idx < 0) {
    return null;
  }
  const next = columnCardIds[idx + delta];
  return next !== undefined ? next : null;
}

export function pickCardAfterRemoval(
  columnCardIds: readonly number[],
  removedId: number,
): number | null {
  const idx = columnCardIds.indexOf(removedId);
  if (idx < 0 || columnCardIds.length <= 1) {
    return null;
  }
  const next = columnCardIds[idx + 1];
  if (next !== undefined) {
    return next;
  }
  const prev = columnCardIds[idx - 1];
  return prev !== undefined ? prev : null;
}

export function beginColumnRenameCommit(
  inFlightId: number | null,
  targetId: number,
): { allowed: boolean; nextInFlightId: number } {
  if (inFlightId === targetId) {
    return { allowed: false, nextInFlightId: targetId };
  }
  return { allowed: true, nextInFlightId: targetId };
}
