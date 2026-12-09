const DATE_STYLES = [
  "mdy",
  "dmy",
  "iso",
  "relative",
  "long",
  "dayMonth",
  "mdyDash",
  "dmyDot",
  "dmyDash",
  "short",
  "shortDay",
  "ymdSlash",
] as const;

export type DateStyle = (typeof DATE_STYLES)[number];

export const dateStyleOptions: { id: DateStyle; label: string }[] = [
  { id: "mdy", label: "MM/DD/YYYY" },
  { id: "dmy", label: "DD/MM/YYYY" },
  { id: "iso", label: "YYYY-MM-DD" },
  { id: "relative", label: "Today, Tomorrow" },
  { id: "long", label: "Month DD, YYYY" },
  { id: "dayMonth", label: "DD Month YYYY" },
  { id: "mdyDash", label: "MM-DD-YYYY" },
  { id: "dmyDot", label: "DD.MM.YYYY" },
  { id: "dmyDash", label: "DD-MM-YYYY" },
  { id: "short", label: "Mon DD, YYYY" },
  { id: "shortDay", label: "DD Mon YYYY" },
  { id: "ymdSlash", label: "YYYY/MM/DD" },
];

function isDateStyle(value: string): value is DateStyle {
  return (DATE_STYLES as readonly string[]).includes(value);
}

const KEY = "focus.dateStyle";
const MILITARY_KEY = "desk-military-time";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function readDateStyle(): DateStyle {
  const stored = localStorage.getItem(KEY);
  if (stored && isDateStyle(stored)) {
    return stored;
  }
  return "mdy";
}

export function writeDateStyle(style: DateStyle) {
  localStorage.setItem(KEY, style);
}

export function readMilitaryTime(): boolean {
  return localStorage.getItem(MILITARY_KEY) === "on";
}

export function writeMilitaryTime(on: boolean) {
  localStorage.setItem(MILITARY_KEY, on ? "on" : "off");
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function monthName(month: number, long: boolean): string {
  const names = long ? MONTHS_LONG : MONTHS;
  return names[month - 1] ?? String(month);
}

function parts(iso: string): { year: number; month: number; day: number } | null {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) {
    return null;
  }
  return { year, month, day };
}

export function formatStoredDate(iso: string, style: DateStyle, now = new Date()): string {
  const parsed = parts(iso);
  if (!parsed) {
    return iso;
  }
  const { year, month, day } = parsed;
  if (style === "iso") {
    return `${year}-${pad(month)}-${pad(day)}`;
  }
  if (style === "ymdSlash") {
    return `${year}/${pad(month)}/${pad(day)}`;
  }
  if (style === "mdy") {
    return `${pad(month)}/${pad(day)}/${year}`;
  }
  if (style === "mdyDash") {
    return `${pad(month)}-${pad(day)}-${year}`;
  }
  if (style === "dmy") {
    return `${pad(day)}/${pad(month)}/${year}`;
  }
  if (style === "dmyDash") {
    return `${pad(day)}-${pad(month)}-${year}`;
  }
  if (style === "dmyDot") {
    return `${pad(day)}.${pad(month)}.${year}`;
  }
  if (style === "long") {
    return `${monthName(month, true)} ${day}, ${year}`;
  }
  if (style === "dayMonth") {
    return `${day} ${monthName(month, true)} ${year}`;
  }
  if (style === "short") {
    return `${monthName(month, false)} ${day}, ${year}`;
  }
  if (style === "shortDay") {
    return `${day} ${monthName(month, false)} ${year}`;
  }
  const date = new Date(year, month - 1, day);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((date.getTime() - today.getTime()) / 86400000);
  if (diff === 0) {
    return "Today";
  }
  if (diff === 1) {
    return "Tomorrow";
  }
  if (diff === -1) {
    return "Yesterday";
  }
  const short = `${MONTHS[month - 1]} ${day}`;
  return year === today.getFullYear() ? short : `${short}, ${year}`;
}

/** Turn 9:30 AM or 14:30 into HH:MM. Empty clears the time. Invalid text returns false. */
export function parseTypedTime(text: string): string | null | false {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const match = trimmed.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!match) {
    return false;
  }
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const suffix = match[3]?.toLowerCase();
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute > 59) {
    return false;
  }
  if (suffix) {
    if (hour < 1 || hour > 12) {
      return false;
    }
    if (suffix === "pm" && hour < 12) {
      hour += 12;
    }
    if (suffix === "am" && hour === 12) {
      hour = 0;
    }
  } else if (hour > 23) {
    return false;
  }
  return `${pad(hour)}:${pad(minute)}`;
}

/** Clock text. Military off is 3:30 PM. Military on is 15:30. */
export function formatStoredTime(hhmm: string, military: boolean): string {
  const match = hhmm.match(/^(\d{2}):(\d{2})$/);
  if (!match) {
    return hhmm;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return hhmm;
  }
  if (military) {
    return `${pad(hour)}:${pad(minute)}`;
  }
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${pad(minute)} ${suffix}`;
}

export function formatPreviewTime(hhmm: string, military: boolean): string {
  return formatStoredTime(hhmm, military);
}

export function formatMonth(date: Date, style: DateStyle): string {
  if (style === "iso" || style === "ymdSlash") {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  }
  if (style === "relative" || style === "short" || style === "shortDay") {
    return date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
  }
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}
