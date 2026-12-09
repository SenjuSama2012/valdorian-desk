import { formatStoredDate, type DateStyle } from "../dates";
import type { BoardCard, CalendarEvent } from "../desk/types";

export type CalendarView = "month" | "week" | "day";
export type CalendarEventKind = "note" | "task";
export type CalendarLayerFilter = "all" | "note" | "task" | "card";

export type CalendarItem =
  | { kind: "event"; event: CalendarEvent }
  | { kind: "card"; card: BoardCard };

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function parseIsoDate(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

export function addDays(date: Date, count: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
  return next;
}

export function startOfWeek(date: Date): Date {
  return addDays(date, -date.getDay());
}

export function monthGridDays(cursor: Date): Date[] {
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = startOfWeek(monthStart);
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
}

export function weekGridDays(cursor: Date): Date[] {
  const start = startOfWeek(cursor);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export type CalendarMasthead = {
  primary: string;
  secondary: string;
};

export function formatCalendarMasthead(
  view: CalendarView,
  cursor: Date,
  selectedIso: string,
  weekDays: readonly Date[],
): CalendarMasthead {
  if (view === "month") {
    return {
      primary: cursor.toLocaleDateString("en-US", { month: "long" }),
      secondary: String(cursor.getFullYear()),
    };
  }
  if (view === "week") {
    const first = weekDays[0];
    const last = weekDays[weekDays.length - 1];
    if (!first || !last) {
      return { primary: "", secondary: "" };
    }
    const sameMonth =
      first.getFullYear() === last.getFullYear() && first.getMonth() === last.getMonth();
    const sameYear = first.getFullYear() === last.getFullYear();
    const startFmt = first.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    if (sameMonth) {
      return {
        primary: `${startFmt} – ${last.getDate()}`,
        secondary: String(last.getFullYear()),
      };
    }
    const endFmt = last.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return {
      primary: `${startFmt} – ${endFmt}`,
      secondary: sameYear
        ? String(last.getFullYear())
        : `${first.getFullYear()} / ${last.getFullYear()}`,
    };
  }
  const dayDate = parseIsoDate(selectedIso) ?? cursor;
  return {
    primary: dayDate.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    }),
    secondary: String(dayDate.getFullYear()),
  };
}

export function formatDayInspectorHeading(selectedIso: string): string {
  const dayDate = parseIsoDate(selectedIso);
  if (!dayDate) {
    return selectedIso;
  }
  return dayDate.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

export function formatWeekRange(days: readonly Date[], style: DateStyle): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) {
    return "";
  }
  if (style === "relative") {
    const sameMonth =
      first.getFullYear() === last.getFullYear() && first.getMonth() === last.getMonth();
    const sameYear = first.getFullYear() === last.getFullYear();
    const startFmt = first.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
    });
    if (sameMonth) {
      return `${startFmt} – ${last.getDate()}, ${last.getFullYear()}`;
    }
    const endFmt = last.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return `${startFmt} – ${endFmt}`;
  }
  return `${formatStoredDate(isoDate(first), style)} – ${formatStoredDate(isoDate(last), style)}`;
}

export function hourOf(at: string | null): number | null {
  if (!at || at.length < 2) {
    return null;
  }
  const match = /^(\d{2}):(\d{2})$/.exec(at.trim());
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }
  return hour;
}

export function minuteOf(at: string | null): number {
  if (!at) {
    return 0;
  }
  const match = /^(\d{2}):(\d{2})$/.exec(at.trim());
  if (!match) {
    return 0;
  }
  const minute = Number(match[2]);
  return Number.isInteger(minute) && minute >= 0 && minute < 60 ? minute : 0;
}

export function formatHourLabel(hour: number, military: boolean): string {
  if (military) {
    return `${String(hour).padStart(2, "0")}:00`;
  }
  if (hour === 0) {
    return "12 AM";
  }
  if (hour < 12) {
    return `${hour} AM`;
  }
  if (hour === 12) {
    return "12 PM";
  }
  return `${hour - 12} PM`;
}

export function parseCardDragId(raw: string): number | null {
  if (!raw.startsWith("card:")) {
    return null;
  }
  const id = Number(raw.slice(5));
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function itemTime(item: CalendarItem): string | null {
  return item.kind === "event" ? item.event.at_time : item.card.at_time;
}

export function itemTitle(item: CalendarItem): string {
  return item.kind === "event" ? item.event.text : item.card.title;
}

export function itemKey(item: CalendarItem): string {
  return item.kind === "event" ? `event-${item.event.id}` : `card-${item.card.id}`;
}

export function filterCalendarItems(
  events: readonly CalendarEvent[],
  cards: readonly BoardCard[],
  day: string,
  layer: CalendarLayerFilter,
): CalendarItem[] {
  const out: CalendarItem[] = [];
  if (layer === "all" || layer === "note" || layer === "task") {
    for (const event of events) {
      if (event.day !== day) {
        continue;
      }
      if (layer === "note" && event.kind !== "note") {
        continue;
      }
      if (layer === "task" && event.kind !== "task") {
        continue;
      }
      out.push({ kind: "event", event });
    }
  }
  if (layer === "all" || layer === "card") {
    for (const card of cards) {
      if (card.card_type !== "advanced" || card.card_date !== day) {
        continue;
      }
      out.push({ kind: "card", card });
    }
  }
  return out;
}

export function sortDayItems(items: readonly CalendarItem[]): CalendarItem[] {
  return [...items].sort((a, b) => {
    const timeA = itemTime(a);
    const timeB = itemTime(b);
    const hasA = hourOf(timeA) !== null;
    const hasB = hourOf(timeB) !== null;
    if (hasA && !hasB) {
      return -1;
    }
    if (!hasA && hasB) {
      return 1;
    }
    if (hasA && hasB && timeA !== timeB) {
      return (timeA ?? "").localeCompare(timeB ?? "");
    }
    if (a.kind !== b.kind) {
      return a.kind === "event" ? -1 : 1;
    }
    if (a.kind === "card" && b.kind === "card") {
      const pA = a.card.priority ?? Number.POSITIVE_INFINITY;
      const pB = b.card.priority ?? Number.POSITIVE_INFINITY;
      if (pA !== pB) {
        return pA - pB;
      }
    }
    const titleCmp = itemTitle(a).localeCompare(itemTitle(b));
    if (titleCmp !== 0) {
      return titleCmp;
    }
    const idA = a.kind === "event" ? a.event.id : a.card.id;
    const idB = b.kind === "event" ? b.event.id : b.card.id;
    return idA - idB;
  });
}
