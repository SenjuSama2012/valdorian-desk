import { useEffect, useRef, useState } from "react";
import { Calendar as CalendarIcon, Check, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { formatStoredTime, parseTypedTime } from "../dates";
import { type BoardCard } from "../desk";
import { factionSealClassName } from "../faction/FactionSeam";
import { useLook } from "../look";
import { PRIORITY_VALUES, isoDay, monthCells, readPriority } from "./boardModel";

export function CardDate({
  card,
  label,
  onChange,
}: {
  card: BoardCard;
  label: string;
  onChange: (day: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const parsed = card.card_date?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const today = new Date();
  const [year, setYear] = useState(parsed ? Number(parsed[1]) : today.getFullYear());
  const [month, setMonth] = useState(parsed ? Number(parsed[2]) - 1 : today.getMonth());

  useEffect(() => {
    if (!parsed) {
      return;
    }
    setYear(Number(parsed[1]));
    setMonth(Number(parsed[2]) - 1);
  }, [card.card_date]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function close(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  function shiftMonth(step: number) {
    const next = new Date(year, month + step, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  }

  function choose(day: number) {
    onChange(isoDay(year, month, day));
    setOpen(false);
  }

  const monthName = new Date(year, month, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="relative" ref={rootRef}>
      <div className="flex items-center rounded border border-border bg-background focus-within:border-primary">
        <input
          readOnly
          className="min-w-0 flex-1 cursor-pointer bg-transparent px-2 py-1 text-xs text-foreground outline-none placeholder:text-muted-foreground"
          value={label}
          aria-label={`Date for ${card.title}`}
          onClick={() => setOpen(true)}
        />
        <button
          type="button"
          className="flex h-7 w-7 shrink-0 items-center justify-center border-l border-border text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={`Choose a date for ${card.title}`}
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <CalendarIcon size={13} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <div
          className="absolute left-0 top-full z-40 mt-1 w-56 rounded-[var(--desk-radius)] border border-border bg-card p-2.5 shadow-lg"
          role="dialog"
          aria-label={`Choose a date for ${card.title}`}
        >
          <div className="mb-2 flex items-center justify-between gap-1 text-xs font-medium text-foreground">
            <button
              type="button"
              aria-label="Previous month"
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <span>{monthName}</span>
            <button
              type="button"
              aria-label="Next month"
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
            {monthCells(year, month).map((day, index) =>
              day === null ? (
                <span key={`empty-${index}`} className="h-6" />
              ) : (
                <button
                  key={day}
                  type="button"
                  className={`flex h-6 items-center justify-center rounded transition-colors ${
                    card.card_date === isoDay(year, month, day)
                      ? "bg-primary font-semibold text-primary-foreground"
                      : "text-foreground hover:bg-accent"
                  }`}
                  onClick={() => choose(day)}
                >
                  {day}
                </button>
              ),
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CardTime({
  card,
  military,
  onChange,
  onInvalid,
}: {
  card: BoardCard;
  military: boolean;
  onChange: (at: string) => void;
  onInvalid: (message: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(card.at_time ? formatStoredTime(card.at_time, military) : "");
  const [focused, setFocused] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const stored = card.at_time?.match(/^(\d{2}):(\d{2})$/);
  const storedHour = stored ? Number(stored[1]) : 9;
  const storedMinute = stored ? Number(stored[2]) : 0;
  const [hour, setHour] = useState(storedHour % 12 === 0 ? 12 : storedHour % 12);
  const [minute, setMinute] = useState(storedMinute);
  const [suffix, setSuffix] = useState<"AM" | "PM">(storedHour >= 12 ? "PM" : "AM");

  useEffect(() => {
    if (!focused) {
      setText(card.at_time ? formatStoredTime(card.at_time, military) : "");
    }
  }, [card.at_time, military, focused]);

  useEffect(() => {
    if (!pickerOpen) {
      return;
    }
    function close(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setPickerOpen(false);
      }
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [pickerOpen]);

  function storedFrom(nextHour: number, nextMinute: number, nextSuffix: "AM" | "PM"): string {
    const hour24 =
      nextSuffix === "AM" ? (nextHour === 12 ? 0 : nextHour) : nextHour === 12 ? 12 : nextHour + 12;
    return `${String(hour24).padStart(2, "0")}:${String(nextMinute).padStart(2, "0")}`;
  }

  function openPicker() {
    const current = card.at_time?.match(/^(\d{2}):(\d{2})$/);
    const currentHour = current ? Number(current[1]) : 9;
    const currentMinute = current ? Number(current[2]) : 0;
    setHour(currentHour % 12 === 0 ? 12 : currentHour % 12);
    setMinute(currentMinute);
    setSuffix(currentHour >= 12 ? "PM" : "AM");
    setPickerOpen((open) => !open);
  }

  function commit() {
    setFocused(false);
    const parsed = parseTypedTime(text);
    if (parsed === false) {
      onInvalid("A time looks like 9:30 AM or 14:30.");
      setText(card.at_time ? formatStoredTime(card.at_time, military) : "");
      return;
    }
    onChange(parsed ?? "");
  }

  return (
    <div className="relative" ref={rootRef}>
      <div className="flex items-center rounded border border-border bg-background focus-within:border-primary">
        <input
          className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs text-foreground outline-none placeholder:text-muted-foreground"
          value={text}
          placeholder="Add time"
          aria-label={`Time for ${card.title}`}
          onFocus={() => setFocused(true)}
          onChange={(event) => setText(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className="flex h-7 w-7 shrink-0 items-center justify-center border-l border-border text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={`Open the time picker for ${card.title}`}
          aria-expanded={pickerOpen}
          onClick={openPicker}
        >
          <Clock size={13} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      {pickerOpen ? (
        <div
          className="absolute right-0 top-full z-40 mt-1 w-56 space-y-2 rounded-[var(--desk-radius)] border border-border bg-card p-2.5 text-xs shadow-lg"
          role="group"
          aria-label={`Choose a time for ${card.title}`}
        >
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Hour"
              value={hour}
              onChange={(event) => setHour(Number(event.currentTarget.value))}
              className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs"
            >
              {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <select
              aria-label="AM or PM"
              value={suffix}
              onChange={(event) => setSuffix(event.currentTarget.value === "PM" ? "PM" : "AM")}
              className="rounded border border-border bg-background px-2 py-1 text-xs"
            >
              <option value="AM">AM</option>
              <option value="PM">PM</option>
            </select>
          </div>
          <div
            className="grid max-h-32 grid-cols-6 gap-0.5 overflow-y-auto rounded border border-border bg-background p-1 text-[11px]"
            role="listbox"
            aria-label="Minute"
          >
            {Array.from({ length: 60 }, (_, value) => (
              <button
                key={value}
                type="button"
                role="option"
                aria-selected={minute === value}
                className={`rounded py-0.5 text-center ${
                  minute === value
                    ? "bg-primary font-semibold text-primary-foreground"
                    : "text-foreground hover:bg-accent"
                }`}
                onClick={() => setMinute(value)}
              >
                {String(value).padStart(2, "0")}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              aria-label="Cancel the time"
              className="rounded border border-border px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => setPickerOpen(false)}
            >
              <X size={13} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Use this time"
              className="rounded bg-primary px-2 py-1 text-primary-foreground"
              onClick={() => {
                const next = storedFrom(hour, minute, suffix);
                setFocused(false);
                setText(formatStoredTime(next, military));
                onChange(next);
                setPickerOpen(false);
              }}
            >
              <Check size={13} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PriorityChoices() {
  return (
    <>
      <option value="">None</option>
      {PRIORITY_VALUES.map((value) => (
        <option key={value} value={String(value)}>
          #{value}
        </option>
      ))}
    </>
  );
}

export const QUICK_PRIORITIES = [1, 2, 3] as const;

export function PriorityEntry({
  cardId,
  priority,
  title,
  onChange,
  face,
  align,
}: {
  cardId: number;
  priority: number | null;
  title: string;
  onChange: (id: number, priority: number | null) => void;
  face: boolean;
  align?: "left" | "right";
}) {
  const { paint } = useLook();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(priority === null ? "" : String(priority));

  useEffect(() => {
    setDraft(priority === null ? "" : String(priority));
  }, [priority]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function close(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  function commit(raw: string) {
    const next = readPriority(raw);
    if (next === undefined) {
      setDraft(priority === null ? "" : String(priority));
      return;
    }
    onChange(cardId, next);
    setOpen(false);
  }

  function pick(value: number | null) {
    onChange(cardId, value);
    setOpen(false);
  }

  const factionSeal = factionSealClassName(paint);
  const pillClasses =
    priority !== null && factionSeal.length > 0
      ? `${factionSeal} rounded-full font-semibold`
      : priority !== null && priority <= 9
        ? "border-[var(--desk-warn)]/45 bg-[var(--desk-warn)]/12 text-[var(--desk-warn)] font-semibold"
        : priority !== null
          ? "border-primary/35 bg-primary/10 text-primary font-semibold"
          : face
            ? "border-border/80 bg-background/80 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-primary/50 hover:text-foreground"
            : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground";

  return (
    <div
      ref={rootRef}
      className="relative inline-flex shrink-0"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        aria-label={
          priority !== null
            ? `Priority #${priority} for ${title}. Click to change`
            : `Set priority for ${title}`
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex h-5 items-center rounded border px-1.5 font-mono text-[11px] leading-none transition-colors ${pillClasses}`}
        onClick={() => {
          setDraft(priority === null ? "" : String(priority));
          setOpen((current) => !current);
        }}
      >
        {priority !== null ? `#${priority}` : face ? "+#" : "Set #"}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label={`Set priority for ${title}`}
          className={`absolute top-full z-40 mt-1 w-44 space-y-2 rounded-[var(--desk-radius)] border border-border bg-card p-2 text-xs shadow-lg ${
            (align ?? (face ? "right" : "left")) === "right" ? "right-0" : "left-0"
          }`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <div className="flex items-center gap-1">
            {QUICK_PRIORITIES.map((value) => (
              <button
                key={value}
                type="button"
                className={`flex-1 rounded border px-1.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  priority === value
                    ? "border-[var(--desk-warn)] bg-[var(--desk-warn)]/15 text-[var(--desk-warn)]"
                    : "border-border bg-background text-foreground hover:bg-accent"
                }`}
                onClick={() => pick(value)}
              >
                #{value}
              </button>
            ))}
            {priority !== null ? (
              <button
                type="button"
                aria-label="Clear priority"
                className="rounded border border-border bg-background px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => pick(null)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <form
            className="flex items-center gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              commit(draft);
            }}
          >
            <span className="font-mono text-xs text-muted-foreground">#</span>
            <input
              autoFocus
              inputMode="numeric"
              placeholder="1–99"
              aria-label={`Type priority for ${title}`}
              value={draft}
              onChange={(event) => setDraft(event.currentTarget.value)}
              className="min-w-0 flex-1 rounded border border-border bg-background px-1.5 py-1 font-mono text-xs text-foreground outline-none focus:border-primary"
            />
            <button
              type="submit"
              aria-label="Save priority"
              className="rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground"
            >
              Set
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
