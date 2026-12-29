import { readCaptureDestination } from "../home/homeModel";
import type { BoardCard, CalendarEvent, DeskHost } from "./index";

export type QuickCaptureDestinationKind = "card" | "calendar" | "note" | "focus";

export type ParsedQuickCapture = {
  kind: QuickCaptureDestinationKind;
  title: string;
  date: string | null;
  time: string | null;
  priority: 1 | 2 | 3 | null;
  assignee: string | null;
};

export type QuickCaptureResult =
  | {
      kind: "card";
      card: BoardCard;
      boardId: number;
      columnId: number;
      jumpRoute: string;
    }
  | {
      kind: "calendar";
      event: CalendarEvent | null;
      date: string;
      jumpRoute: string;
    }
  | {
      kind: "note";
      draftId: number;
      title: string;
      jumpRoute: string;
    }
  | {
      kind: "focus";
      lineId: number;
      text: string;
      jumpRoute: string;
    };

const WEEKDAY_INDEX: ReadonlyMap<string, number> = new Map<string, number>([
  ["sun", 0],
  ["sunday", 0],
  ["mon", 1],
  ["monday", 1],
  ["tue", 2],
  ["tues", 2],
  ["tuesday", 2],
  ["wed", 3],
  ["wednesday", 3],
  ["thu", 4],
  ["thur", 4],
  ["thurs", 4],
  ["thursday", 4],
  ["fri", 5],
  ["friday", 5],
  ["sat", 6],
  ["saturday", 6],
]);

function formatLocalIsoDate(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addLocalDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function isValidIsoDate(raw: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(year, month - 1, day);
  return (
    check.getFullYear() === year &&
    check.getMonth() === month - 1 &&
    check.getDate() === day
  );
}

function parseTimeToken(token: string): string | null {
  const ampm = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(token);
  if (ampm) {
    const rawHour = Number(ampm[1]);
    const minute = ampm[2] ? Number(ampm[2]) : 0;
    const period = (ampm[3] ?? "").toLowerCase();
    if (rawHour < 1 || rawHour > 12 || minute < 0 || minute > 59) {
      return null;
    }
    let hour24 = rawHour % 12;
    if (period === "pm") {
      hour24 += 12;
    }
    return `${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }

  const hhmm = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(token);
  if (hhmm) {
    const hour = Number(hhmm[1]);
    const minute = Number(hhmm[2]);
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }

  return null;
}

const BARE_WEEKDAY_ABBREVS: ReadonlySet<string> = new Set([
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
]);

const DATE_PREPOSITIONS: ReadonlySet<string> = new Set(["on", "next", "this"]);
const TRAILING_PREPOSITIONS: ReadonlySet<string> = new Set(["at", "on", "for"]);

type DateMatchSource = "today" | "tomorrow" | "iso" | "weekday-full" | "weekday-abbrev" | null;

type DetailedQuickCapture = {
  parsed: ParsedQuickCapture;
  hasExplicitCalPrefix: boolean;
  dateSource: DateMatchSource;
  dateHadPreposition: boolean;
};

export function parseQuickCaptureDetailed(
  rawInput: string,
  now: Date = new Date(),
): DetailedQuickCapture {
  let working = rawInput.trim();
  const hasPlusPrefix = working.startsWith("+");
  if (hasPlusPrefix) {
    working = working.slice(1).trim();
  }

  let kind: QuickCaptureDestinationKind = "card";
  let hasExplicitCalPrefix = false;
  if (/^cal:\s*/i.test(working)) {
    kind = "calendar";
    hasExplicitCalPrefix = true;
    working = working.replace(/^cal:\s*/i, "").trim();
  } else if (/^note:\s*/i.test(working)) {
    const noteTitle = working.replace(/^note:\s*/i, "").trim();
    return {
      parsed: {
        kind: "note",
        title: noteTitle,
        date: null,
        time: null,
        priority: null,
        assignee: null,
      },
      hasExplicitCalPrefix: false,
      dateSource: null,
      dateHadPreposition: false,
    };
  } else if (/^focus:\s*/i.test(working)) {
    const focusText = working.replace(/^focus:\s*/i, "").trim();
    return {
      parsed: {
        kind: "focus",
        title: focusText,
        date: null,
        time: null,
        priority: null,
        assignee: null,
      },
      hasExplicitCalPrefix: false,
      dateSource: null,
      dateHadPreposition: false,
    };
  }

  const tokens = working.length > 0 ? working.split(/\s+/) : [];
  const titleTokens: string[] = [];
  let date: string | null = null;
  let dateSource: DateMatchSource = null;
  let dateHadPreposition = false;
  let time: string | null = null;
  let priority: 1 | 2 | 3 | null = null;
  let assignee: string | null = null;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }
    const lower = token.toLowerCase();

    if (priority === null && (lower === "#p1" || lower === "#p2" || lower === "#p3")) {
      priority = lower === "#p1" ? 1 : lower === "#p2" ? 2 : 3;
      continue;
    }

    if (assignee === null && /^@[a-zA-Z0-9_-]{1,40}$/.test(token)) {
      assignee = token.slice(1).toLowerCase();
      continue;
    }

    if (date === null) {
      if (lower === "today") {
        date = formatLocalIsoDate(now);
        dateSource = "today";
        continue;
      }
      if (lower === "tomorrow") {
        date = formatLocalIsoDate(addLocalDays(now, 1));
        dateSource = "tomorrow";
        continue;
      }
      if (isValidIsoDate(token)) {
        date = token;
        dateSource = "iso";
        continue;
      }
      const weekday = WEEKDAY_INDEX.get(lower);
      if (weekday !== undefined) {
        const prevToken = i > 0 ? (tokens[i - 1] ?? "").toLowerCase() : "";
        dateHadPreposition = DATE_PREPOSITIONS.has(prevToken);
        if (
          dateHadPreposition &&
          titleTokens.length > 0 &&
          (titleTokens[titleTokens.length - 1] ?? "").toLowerCase() === prevToken
        ) {
          titleTokens.pop();
        }
        const currentDow = now.getDay();
        const delta = (weekday - currentDow + 7) % 7;
        const offset = delta === 0 ? 7 : delta;
        date = formatLocalIsoDate(addLocalDays(now, offset));
        dateSource = BARE_WEEKDAY_ABBREVS.has(lower) ? "weekday-abbrev" : "weekday-full";
        continue;
      }
    }

    if (time === null) {
      const nextToken = i + 1 < tokens.length ? (tokens[i + 1] ?? "") : "";
      if (/^(?:am|pm)$/i.test(nextToken)) {
        const twoTokenTime = parseTimeToken(`${token} ${nextToken}`);
        if (twoTokenTime !== null) {
          time = twoTokenTime;
          i += 1;
          continue;
        }
      }
      const parsedTime = parseTimeToken(token);
      if (parsedTime !== null) {
        time = parsedTime;
        continue;
      }
    }

    titleTokens.push(token);
  }

  // Strip dangling trailing prepositions ("at", "on", "for") left behind after removing date/time tokens
  if (date !== null || time !== null) {
    while (
      titleTokens.length > 0 &&
      TRAILING_PREPOSITIONS.has((titleTokens[titleTokens.length - 1] ?? "").toLowerCase())
    ) {
      titleTokens.pop();
    }
  }

  // Time-only defaults date to today
  if (time !== null && date === null) {
    date = formatLocalIsoDate(now);
  }

  return {
    parsed: {
      kind,
      title: titleTokens.join(" ").trim(),
      date,
      time,
      priority,
      assignee,
    },
    hasExplicitCalPrefix,
    dateSource,
    dateHadPreposition,
  };
}

export function parseQuickCapture(rawInput: string, now: Date = new Date()): ParsedQuickCapture {
  return parseQuickCaptureDetailed(rawInput, now).parsed;
}

export function detectNaturalCalendarIntent(
  rawInput: string,
  now: Date = new Date(),
): ParsedQuickCapture | null {
  const trimmed = rawInput.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 500 ||
    trimmed.startsWith(">") ||
    trimmed.startsWith("+")
  ) {
    return null;
  }
  const { parsed, hasExplicitCalPrefix, dateSource, dateHadPreposition } =
    parseQuickCaptureDetailed(trimmed, now);
  const hasCalendarSignal =
    parsed.date !== null || parsed.time !== null || hasExplicitCalPrefix;
  if (!hasCalendarSignal || parsed.title.length === 0) {
    return null;
  }
  // Avoid false positives like "Sun Tzu" where a bare 3-letter weekday abbreviation
  // appears without a time token, without `cal:`, and without a date preposition.
  if (
    dateSource === "weekday-abbrev" &&
    parsed.time === null &&
    !hasExplicitCalPrefix &&
    !dateHadPreposition
  ) {
    return null;
  }
  return parsed;
}

export async function executeQuickCapture(
  desk: DeskHost,
  parsed: ParsedQuickCapture,
  now: Date = new Date(),
): Promise<QuickCaptureResult> {
  const title = parsed.title.trim();
  if (title.length === 0) {
    throw new Error("Quick-capture needs a title.");
  }

  if (parsed.kind === "note") {
    const draft = await desk.saveDraft(null, title, "");
    return {
      kind: "note",
      draftId: draft.id,
      title: draft.title,
      jumpRoute: `/lyceum?draft=${draft.id}`,
    };
  }

  if (parsed.kind === "focus") {
    const line = await desk.addFocusLine(title);
    return {
      kind: "focus",
      lineId: line.id,
      text: line.text,
      jumpRoute: "/focus",
    };
  }

  if (parsed.kind === "calendar") {
    const day = parsed.date ?? formatLocalIsoDate(now);
    const events = await desk.addCalendarEvent(day, "note", title, parsed.time);
    const created =
      [...events]
        .reverse()
        .find((ev) => ev.day === day && ev.text === title && ev.at_time === parsed.time) ?? null;
    return {
      kind: "calendar",
      event: created,
      date: day,
      jumpRoute: "/calendar",
    };
  }

  const boards = await desk.listBoards();
  if (boards.length === 0) {
    throw new Error("No board available for quick-capture.");
  }

  const savedDest = readCaptureDestination();
  let boardId = savedDest?.boardId ?? boards[0]?.id ?? 0;
  let board = boards.find((b) => b.id === boardId) ?? boards[0];
  if (!board) {
    throw new Error("No board available for quick-capture.");
  }
  boardId = board.id;

  const cols = await desk.listColumns(boardId);
  if (cols.length === 0) {
    throw new Error("Target board has no columns.");
  }
  const column =
    (savedDest && savedDest.boardId === boardId
      ? cols.find((c) => c.id === savedDest.columnId)
      : undefined) ?? cols[0];
  if (!column) {
    throw new Error("Target board has no columns.");
  }

  const beforeCards = await desk.listBoardCards(boardId);
  const beforeIds = new Set(beforeCards.map((c) => c.id));

  const assignees = parsed.assignee ? [parsed.assignee] : null;
  let updatedCards = await desk.addBoardCardWithDetails(
    boardId,
    column.id,
    title,
    null,
    parsed.priority,
    assignees,
  );
  let created =
    updatedCards.find((c) => !beforeIds.has(c.id)) ??
    [...updatedCards].reverse().find((c) => c.title === title && c.column_id === column.id);

  if (!created) {
    throw new Error("Could not locate newly created card.");
  }

  if (parsed.date || parsed.time) {
    updatedCards = await desk.setBoardCardType(created.id, "advanced");
    if (parsed.date) {
      updatedCards = await desk.setBoardCardDate(created.id, parsed.date);
    }
    if (parsed.time) {
      updatedCards = await desk.setBoardCardTime(created.id, parsed.time);
    }
    const refreshed = updatedCards.find((c) => c.id === created?.id);
    if (refreshed) {
      created = refreshed;
    }
  }

  return {
    kind: "card",
    card: created,
    boardId,
    columnId: column.id,
    jumpRoute: `/boards?board=${boardId}&card=${created.id}`,
  };
}
