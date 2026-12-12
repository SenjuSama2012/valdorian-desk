import { useEffect, useMemo, useState } from "react";
import { Clock, Flame } from "lucide-react";
import { isoDate } from "@/calendar/calendarModel";
import {
  computeBestFocusHour,
  filterTodaySittings,
  FOCUS_SITTING_HISTORY_KEY,
  FOCUS_SITTINGS_UPDATED_EVENT,
  focusModeOption,
  formatHourWindow,
  readSittingHistory,
  type FocusSittingEntry,
} from "./focusModel";

function formatShortTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function FocusTimeline({
  faction = false,
  custodes = false,
}: {
  faction?: boolean;
  custodes?: boolean;
}) {
  const hasSkin = faction || custodes;
  const [entries, setEntries] = useState<FocusSittingEntry[]>(() => readSittingHistory());

  useEffect(() => {
    function refresh() {
      setEntries(readSittingHistory());
    }
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key === FOCUS_SITTING_HISTORY_KEY) {
        refresh();
      }
    }
    window.addEventListener(FOCUS_SITTINGS_UPDATED_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(FOCUS_SITTINGS_UPDATED_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const todayIso = isoDate(new Date());
  const todaySittings = useMemo(
    () => filterTodaySittings(entries, todayIso).filter((e) => e.mode !== "break"),
    [entries, todayIso],
  );
  const bestHour = useMemo(() => computeBestFocusHour(entries), [entries]);

  const hourlyMinutes = useMemo(() => {
    const buckets = new Array<number>(24).fill(0);
    for (const s of todaySittings) {
      const ms = Date.parse(s.startedAt);
      if (!Number.isFinite(ms)) continue;
      const h = new Date(ms).getHours();
      buckets[h] = (buckets[h] ?? 0) + s.durationMin;
    }
    return buckets;
  }, [todaySittings]);

  const todayTotalMinutes = useMemo(
    () => todaySittings.reduce((sum, item) => sum + item.durationMin, 0),
    [todaySittings],
  );

  return (
    <section
      aria-label="Daily Focus Timeline"
      className={`rounded-[var(--desk-radius)] border border-border bg-card p-4 space-y-3 ${
        hasSkin ? "faction-framed" : "shadow-xs"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock size={14} className={hasSkin ? "text-[var(--desk-ornament)]" : "text-primary"} aria-hidden="true" />
          <h2 className={`text-sm font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
            Daily Focus Timeline
          </h2>
          <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            {todaySittings.length} sitting{todaySittings.length === 1 ? "" : "s"} ·{" "}
            {todayTotalMinutes}m today
          </span>
        </div>

        {bestHour ? (
          <span
            title={`30-day peak focus window (${bestHour.totalMinutes}m logged)`}
            className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[10px] font-medium text-foreground"
          >
            <Flame size={11} className="text-primary" aria-hidden="true" />
            Best hour: {bestHour.label}
          </span>
        ) : (
          <span className="text-[11px] text-muted-foreground">
            Complete a sitting to compute your best focus hour
          </span>
        )}
      </div>

      {/* 24-Hour Strip */}
      <div className="space-y-1">
        <div
          className="grid grid-cols-24 gap-1"
          role="img"
          aria-label={`24-hour focus strip showing ${todayTotalMinutes} minutes focused today`}
        >
          {hourlyMinutes.map((mins, hour) => {
            const intensity =
              mins === 0
                ? "bg-muted/50 border-border/50"
                : mins < 20
                  ? "bg-primary/30 border-primary/40"
                  : mins < 45
                    ? "bg-primary/60 border-primary/60"
                    : "bg-primary border-primary";
            const isPeak = bestHour?.hour === hour;
            return (
              <div
                key={hour}
                title={`${formatHourWindow(hour)}: ${mins}m`}
                className={`h-6 rounded-[3px] border transition-colors ${intensity} ${
                  isPeak ? "ring-1 ring-primary ring-offset-1 ring-offset-card" : ""
                }`}
              />
            );
          })}
        </div>
        <div className="flex justify-between font-mono text-[9px] text-muted-foreground">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>23:00</span>
        </div>
      </div>

      {/* Recent Today Sittings */}
      {todaySittings.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5 pt-1">
          {todaySittings.slice(-6).map((item) => (
            <li
              key={item.id}
              className="inline-flex items-center gap-1.5 rounded border border-border/80 bg-background/70 px-2 py-0.5 text-[10px]"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${focusModeOption(item.mode).dotClass}`} />
              <span className="font-mono text-muted-foreground">
                {formatShortTime(item.startedAt)}
              </span>
              <span className="max-w-[140px] truncate text-foreground">
                {item.label || focusModeOption(item.mode).label}
              </span>
              <span className="font-mono text-muted-foreground">{item.durationMin}m</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
