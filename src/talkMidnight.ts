export const TALK_MIDNIGHT_KEY = "desk-talk-midnight";

export type TalkMidnightStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type TalkDividerLine = {
  role: string;
  content: string;
  createdAt: string;
};

const DAY_SECONDS = 86_400;

export function readTalkMidnight(storage: TalkMidnightStore): boolean {
  return storage.getItem(TALK_MIDNIGHT_KEY) === "on";
}

export function writeTalkMidnight(storage: TalkMidnightStore, optIn: boolean): void {
  storage.setItem(TALK_MIDNIGHT_KEY, optIn ? "on" : "off");
}

/** `timezoneOffsetMinutes` is `Date.getTimezoneOffset`: minutes to add to local time to reach UTC. */
export function offsetEastSeconds(timezoneOffsetMinutes: number): number {
  if (!Number.isFinite(timezoneOffsetMinutes)) {
    return 0;
  }
  const east = Math.trunc(-timezoneOffsetMinutes * 60);
  return east === 0 ? 0 : east;
}

export function talkMidnightChoice(
  storage: TalkMidnightStore,
  timezoneOffsetMinutes: number,
): { optIn: boolean; offsetEastSeconds: number } {
  return {
    optIn: readTalkMidnight(storage),
    offsetEastSeconds: offsetEastSeconds(timezoneOffsetMinutes),
  };
}

export function localMidnightPassed(
  anchorUnixSeconds: number,
  nowUnixSeconds: number,
  offsetEastSecondsValue: number,
): boolean {
  if (
    !Number.isSafeInteger(anchorUnixSeconds) ||
    !Number.isSafeInteger(nowUnixSeconds) ||
    !Number.isSafeInteger(offsetEastSecondsValue)
  ) {
    return false;
  }
  if (nowUnixSeconds <= anchorUnixSeconds) {
    return false;
  }
  const anchorDays = Math.floor((anchorUnixSeconds + offsetEastSecondsValue) / DAY_SECONDS);
  const nowDays = Math.floor((nowUnixSeconds + offsetEastSecondsValue) / DAY_SECONDS);
  return nowDays > anchorDays;
}

export function localDateLabel(unixSeconds: number, offsetEastSecondsValue: number): string | null {
  if (!Number.isSafeInteger(unixSeconds) || !Number.isSafeInteger(offsetEastSecondsValue)) {
    return null;
  }
  const shifted = unixSeconds + offsetEastSecondsValue;
  const millis = shifted * 1000;
  if (!Number.isSafeInteger(millis)) {
    return null;
  }
  const instant = new Date(millis);
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  const year = instant.getUTCFullYear();
  const month = String(instant.getUTCMonth() + 1).padStart(2, "0");
  const day = String(instant.getUTCDate()).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${month}-${day}`;
}

export function unixSecondsFromStamp(stamp: string): number | null {
  const parsed = Date.parse(stamp);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return Math.floor(parsed / 1000);
}

/** The local date to write, or null when the calendar thread should stay unchanged. */
export function talkDividerContent(
  lines: readonly TalkDividerLine[],
  scopeType: string,
  optIn: boolean,
  nowUnixSeconds: number,
  offsetEastSecondsValue: number,
): string | null {
  if (!optIn || scopeType !== "calendar") {
    return null;
  }
  const today = localDateLabel(nowUnixSeconds, offsetEastSecondsValue);
  if (today === null) {
    return null;
  }
  if (lines.some((line) => line.role === "system" && line.content === today)) {
    return null;
  }
  const last = lines[lines.length - 1];
  if (!last) {
    return null;
  }
  const anchor = unixSecondsFromStamp(last.createdAt);
  if (anchor === null || !localMidnightPassed(anchor, nowUnixSeconds, offsetEastSecondsValue)) {
    return null;
  }
  return today;
}
