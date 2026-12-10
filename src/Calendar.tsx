import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  Calendar1,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { useDeskToast } from "@/components/ui/toast";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { ConfirmDialog } from "./ConfirmDialog";
import { FactionCorners, FactionSeal, isCustodesSkin } from "./faction/FactionSeam";
import { useLook } from "./look";
import { useOpenAgentDrawer, usePublishScope, useStoreRefresh } from "./conclave/deskScope";
import {
  readDiabloDatePrompt,
  syncQueuedDiabloCards,
  writeDiabloDatePrompt,
} from "./diabloSync";
import {
  useDesk,
  errorMessage,
  type BoardCard,
  type CalendarEvent,
} from "./desk";
import {
  formatStoredDate,
  formatStoredTime,
  readDateStyle,
  readMilitaryTime,
  type DateStyle,
} from "./dates";
import {
  WEEKDAYS,
  addDays,
  filterCalendarItems,
  formatCalendarMasthead,
  formatDayInspectorHeading,
  formatHourLabel,
  hourOf,
  isoDate,
  itemKey,
  monthGridDays,
  parseCardDragId,
  parseIsoDate,
  sortDayItems,
  weekGridDays,
  type CalendarEventKind,
  type CalendarItem,
  type CalendarLayerFilter,
  type CalendarView,
} from "./calendar/calendarModel";

const HOUR_ROW_PX = 56;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

const LAYER_OPTIONS: ReadonlyArray<{ id: CalendarLayerFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "note", label: "Notes" },
  { id: "task", label: "Tasks" },
  { id: "card", label: "Board Cards" },
];

type CalendarConfirm =
  | { kind: "delete-event"; id: number; text: string }
  | { kind: "sync-diablo"; cards: BoardCard[] };

function cardPillClasses(card: BoardCard): string {
  const base =
    "group flex w-full min-w-0 items-center gap-1 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-left text-[11px] text-foreground transition-colors hover:border-primary/60 hover:bg-primary/15";
  return card.completed_at ? `${base} opacity-55 line-through` : base;
}

function eventPillClasses(event: CalendarEvent): string {
  if (event.kind === "task") {
    return "flex w-full min-w-0 items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-left text-[11px] text-accent-foreground hover:bg-accent/80";
  }
  return "flex w-full min-w-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-left text-[11px] text-foreground hover:bg-muted/80";
}

export function Calendar() {
  const desk = useDesk();
  const { paint } = useLook();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();

  const [now, setNow] = useState(() => new Date());
  const today = isoDate(now);
  const currentMinuteOfDay = now.getHours() * 60 + now.getMinutes();

  const [cursor, setCursor] = useState(() => new Date());
  const [selected, setSelected] = useState(() => isoDate(new Date()));
  const [view, setView] = useState<CalendarView>("month");
  const [layer, setLayer] = useState<CalendarLayerFilter>("all");
  const [inspectorOpen, setInspectorOpen] = useState(true);

  const [dateStyle] = useState<DateStyle>(() => readDateStyle());
  const [military] = useState(() => readMilitaryTime());

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [cards, setCards] = useState<BoardCard[]>([]);
  const [queuedCards, setQueuedCards] = useState<BoardCard[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Quick-Add composer state
  const [kind, setKind] = useState<CalendarEventKind>("note");
  const [text, setText] = useState("");
  const [at, setAt] = useState("");
  const [focusQuickAddTick, setFocusQuickAddTick] = useState(0);
  const quickAddInputRef = useRef<HTMLInputElement>(null);

  // Inline edit state for Notes/Tasks
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [editAt, setEditAt] = useState("");

  // Diablo sync & unified confirm dialog
  const [datePrompt, setDatePrompt] = useState(() => readDiabloDatePrompt(localStorage));
  const [syncingQueued, setSyncingQueued] = useState(false);
  const [confirm, setConfirm] = useState<CalendarConfirm | null>(null);

  // Timeline scroll container ref (auto-scroll to 07:00 on entering Week or Day)
  const timelineScrollRef = useRef<HTMLDivElement>(null);

  // 60-second clock tick so `today` and the current-time hairline never go stale
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const loadAll = useCallback(async () => {
    const [nextEvents, nextCards, nextQueued] = await Promise.all([
      desk.listCalendarEvents(),
      desk.listDatedBoardCards(),
      desk.listQueuedDiabloCards(),
    ]);
    setEvents(nextEvents);
    setCards(nextCards);
    setQueuedCards(nextQueued);
  }, []);

  useEffect(() => {
    void loadAll().catch((err: unknown) => setError(errorMessage(err)));
  }, [loadAll]);

  useStoreRefresh(() => {
    void loadAll().catch((err: unknown) => setError(errorMessage(err)));
  });

  // Publish global calendar scope so storeChanged.ts live-refresh and AgentDrawer thread continuity hold
  usePublishScope({
    scopeType: "calendar",
    scopeId: "global",
    label: `Calendar · ${formatStoredDate(selected, dateStyle)}`,
    dirty: editingEventId !== null,
  });

  // Auto-scroll Week/Day hourly timeline to 07:00 only when entering Week or Day view
  useEffect(() => {
    if (view !== "week" && view !== "day") {
      return;
    }
    const container = timelineScrollRef.current;
    if (container) {
      container.scrollTop = 7 * HOUR_ROW_PX;
    }
  }, [view]);

  // Focus Quick-Add title input when an hour slot was clicked (even if inspector just expanded)
  useEffect(() => {
    if (focusQuickAddTick === 0 || !inspectorOpen) {
      return;
    }
    window.setTimeout(() => {
      quickAddInputRef.current?.focus();
    }, 0);
  }, [focusQuickAddTick, inspectorOpen]);

  const cancelEdit = useCallback(() => {
    setEditingEventId(null);
    setEditText("");
    setEditAt("");
  }, []);

  useDismissLayer(
    "calendar-inline-edit",
    DISMISS_PRIORITY.cardDetailPane,
    editingEventId !== null,
    cancelEdit,
  );

  const selectDay = useCallback(
    (day: string, options?: { openInspector?: boolean; keepTime?: boolean }) => {
      const parsed = parseIsoDate(day);
      setSelected(day);
      if (parsed) {
        setCursor(parsed);
      }
      setError(null);
      cancelEdit();
      if (!options?.keepTime) {
        setAt("");
      }
      if (options?.openInspector) {
        setInspectorOpen(true);
      }
    },
    [cancelEdit],
  );

  // Honor ?date=YYYY-MM-DD deep-links (e.g. from Home mini-calendar) and clear once consumed
  const dateParam = searchParams.get("date");
  useEffect(() => {
    if (dateParam === null) {
      return;
    }
    const parsed = parseIsoDate(dateParam);
    if (parsed !== null) {
      selectDay(isoDate(parsed), { openInspector: true });
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("date");
        return next;
      },
      { replace: true },
    );
  }, [dateParam, selectDay, setSearchParams]);

  function switchView(nextView: CalendarView) {
    setView(nextView);
    const parsed = parseIsoDate(selected);
    if (parsed) {
      setCursor(parsed);
    }
  }

  function jumpToday() {
    const current = new Date();
    setNow(current);
    const day = isoDate(current);
    setSelected(day);
    setCursor(current);
    cancelEdit();
    setError(null);
  }

  function shift(direction: -1 | 1) {
    if (view === "month") {
      setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + direction, 1));
      return;
    }
    if (view === "week") {
      setCursor(addDays(cursor, direction * 7));
      return;
    }
    const base = parseIsoDate(selected) ?? cursor;
    const next = addDays(base, direction);
    setCursor(next);
    setSelected(isoDate(next));
    cancelEdit();
  }

  function handleHourSlotClick(day: string, hour: number) {
    const hh = `${String(hour).padStart(2, "0")}:00`;
    selectDay(day, { openInspector: true, keepTime: true });
    setAt(hh);
    setFocusQuickAddTick((tick) => tick + 1);
  }

  async function addEntry() {
    const body = text.trim();
    if (body.length === 0) {
      return;
    }
    setError(null);
    try {
      const when = at.trim().length > 0 ? at.trim() : null;
      const updated = await desk.addCalendarEvent(selected, kind, body, when);
      setEvents(updated);
      setText("");
      setAt("");
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function startEdit(event: CalendarEvent) {
    setEditingEventId(event.id);
    setEditText(event.text);
    setEditAt(event.at_time ?? "");
    setError(null);
  }

  async function saveEdit(id: number) {
    const trimmed = editText.trim();
    if (trimmed.length === 0) {
      return;
    }
    setError(null);
    try {
      const nextAt = editAt.trim().length > 0 ? editAt.trim() : null;
      const updated = await desk.updateCalendarEvent(id, trimmed, nextAt);
      setEvents(updated);
      cancelEdit();
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function removeEvent(id: number) {
    setError(null);
    try {
      const updated = await desk.deleteCalendarEvent(id);
      setEvents(updated);
      if (editingEventId === id) {
        cancelEdit();
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function placeCard(id: number, day: string, hour: number | null | undefined) {
    const card = cards.find((item) => item.id === id);
    if (!card) {
      return;
    }
    const nextAt =
      hour === undefined
        ? card.at_time
        : hour === null
          ? null
          : `${String(hour).padStart(2, "0")}:00`;
    const dateChanged = card.card_date !== day;
    const timeChanged = hour !== undefined && card.at_time !== nextAt;
    if (!dateChanged && !timeChanged) {
      return;
    }
    setError(null);
    try {
      if (dateChanged) {
        await desk.setBoardCardDate(id, day);
      }
      if (timeChanged) {
        await desk.setBoardCardTime(id, nextAt);
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      try {
        const [nextCards, nextQueued] = await Promise.all([
          desk.listDatedBoardCards(),
          desk.listQueuedDiabloCards(),
        ]);
        setCards(nextCards);
        setQueuedCards(nextQueued);
      } catch {
        // Keep existing error banner if reload also fails.
      }
    }
  }

  function handleCardDrop(event: React.DragEvent, day: string, hour: number | null | undefined) {
    event.preventDefault();
    event.stopPropagation();
    const id = parseCardDragId(event.dataTransfer.getData("text/plain"));
    if (id !== null) {
      void placeCard(id, day, hour);
    }
  }

  function handleSyncClick() {
    setError(null);
    void desk
      .listQueuedDiabloCards()
      .then((queued) => {
        setQueuedCards(queued);
        if (queued.length === 0) {
          pushToast("No board cards are currently queued for Diablo.", "info");
          return;
        }
        setConfirm({ kind: "sync-diablo", cards: queued });
      })
      .catch((err: unknown) => setError(errorMessage(err)));
  }

  function runDiabloSync(batch: BoardCard[]) {
    setSyncingQueued(true);
    setError(null);
    void syncQueuedDiabloCards(desk, batch)
      .then((result) => {
        if (result.failures.length === 0) {
          pushToast(
            `Synced ${result.synced} card${result.synced === 1 ? "" : "s"} with Diablo.`,
            "success",
          );
        } else {
          const failedNames = result.failures
            .map((item) => `${item.title}: ${item.error}`)
            .join("; ");
          const msg = `Synced ${result.synced}, failed ${result.failures.length}: ${failedNames}`;
          setError(msg);
          pushToast(msg, "error");
        }
      })
      .catch((err: unknown) => setError(errorMessage(err)))
      .finally(() => {
        setSyncingQueued(false);
        void Promise.all([desk.listDatedBoardCards(), desk.listQueuedDiabloCards()])
          .then(([nextCards, nextQueued]) => {
            setCards(nextCards);
            setQueuedCards(nextQueued);
          })
          .catch(() => undefined);
      });
  }

  // Calendar keyboard shortcuts (T = Today, M/W/D = view, ArrowLeft/ArrowRight = step period)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || confirm !== null) {
        return;
      }
      const target = event.target;
      const inEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);
      if (inEditable) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "t") {
        event.preventDefault();
        jumpToday();
      } else if (key === "m") {
        event.preventDefault();
        switchView("month");
      } else if (key === "w") {
        event.preventDefault();
        switchView("week");
      } else if (key === "d") {
        event.preventDefault();
        switchView("day");
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        shift(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        shift(1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const monthDays = monthGridDays(cursor);
  const weekDays = weekGridDays(cursor);
  const masthead = formatCalendarMasthead(view, cursor, selected, weekDays);
  const periodLabel = `${masthead.primary} ${masthead.secondary}`.trim();
  const inspectorHeading = formatDayInspectorHeading(selected);

  const selectedDayItems = sortDayItems(filterCalendarItems(events, cards, selected, layer));
  const timelineDays = view === "week" ? weekDays : [parseIsoDate(selected) ?? cursor];

  function renderPill(item: CalendarItem) {
    if (item.kind === "card") {
      const { card } = item;
      return (
        <button
          key={itemKey(item)}
          type="button"
          draggable
          className={cardPillClasses(card)}
          onClick={(event) => {
            event.stopPropagation();
            void navigate(`/boards?board=${card.board_id}&card=${card.id}`);
          }}
          onDragStart={(event) => {
            event.stopPropagation();
            event.dataTransfer.setData("text/plain", `card:${card.id}`);
            event.dataTransfer.effectAllowed = "move";
          }}
        >
          {card.priority !== null ? (
            <span
              className={`shrink-0 font-mono text-[10px] font-semibold ${
                card.priority <= 9 ? "text-[var(--desk-warn)]" : "text-primary"
              }`}
            >
              #{card.priority}
            </span>
          ) : null}
          {card.diablo_marked_at !== null ? (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
              title="Queued for Diablo"
              aria-hidden="true"
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{card.title}</span>
          {card.at_time ? (
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {formatStoredTime(card.at_time, military)}
            </span>
          ) : null}
        </button>
      );
    }

    const { event: entry } = item;
    return (
      <button
        key={itemKey(item)}
        type="button"
        className={eventPillClasses(entry)}
        onClick={(e) => {
          e.stopPropagation();
          selectDay(entry.day, { openInspector: true });
        }}
      >
        {entry.at_time ? (
          <span className="shrink-0 font-mono text-[10px] opacity-75">
            {formatStoredTime(entry.at_time, military)}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate">{entry.text}</span>
      </button>
    );
  }

  return (
    <section
      aria-label="Calendar"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background text-xs text-foreground"
    >
      {/* Top Workspace Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/70 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          {/* Prominent Decoupled Masthead */}
          <h1 className="flex items-baseline gap-1.5 text-lg font-semibold tracking-tight text-foreground">
            <span>{masthead.primary}</span>
            <span className="font-normal text-muted-foreground">{masthead.secondary}</span>
          </h1>

          {/* Period Navigation */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous"
              title="Previous (←)"
              className="rounded border border-border bg-background p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => shift(-1)}
            >
              <ChevronLeft size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              title="Jump to Today (T)"
              className="rounded border border-border bg-background px-2.5 py-1 font-medium text-foreground hover:bg-accent"
              onClick={jumpToday}
            >
              Today
            </button>
            <button
              type="button"
              aria-label="Next"
              title="Next (→)"
              className="rounded border border-border bg-background p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => shift(1)}
            >
              <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* View Switcher + Layer Filters + Day Inspector Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-[var(--desk-radius)] border border-border bg-background p-0.5"
            role="tablist"
            aria-label="Calendar view"
          >
            {(
              [
                { id: "month", label: "Month", hint: "M", Icon: CalendarDays },
                { id: "week", label: "Week", hint: "W", Icon: CalendarRange },
                { id: "day", label: "Day", hint: "D", Icon: Calendar1 },
              ] as const
            ).map(({ id, label, hint, Icon }) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  title={`${label} view (${hint})`}
                  aria-selected={active}
                  className={`inline-flex items-center gap-1.5 rounded-[calc(var(--desk-radius)*0.75)] px-2.5 py-1 font-medium transition-colors ${
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => switchView(id)}
                >
                  <Icon size={13} strokeWidth={1.5} aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex rounded-[var(--desk-radius)] border border-border bg-background p-0.5"
            role="group"
            aria-label="Filter calendar layers"
          >
            {LAYER_OPTIONS.map((option) => {
              const active = layer === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  className={`rounded-[calc(var(--desk-radius)*0.75)] px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => setLayer(option.id)}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-expanded={inspectorOpen}
            aria-label={inspectorOpen ? "Collapse day inspector" : "Expand day inspector"}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => setInspectorOpen((open) => !open)}
          >
            {inspectorOpen ? (
              <PanelRightClose size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <PanelRightOpen size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Day</span>
          </button>
        </div>
      </header>

      {/* Compact Diablo Sync Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/40 px-4 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={syncingQueued}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2.5 py-1 font-medium text-foreground hover:bg-accent disabled:opacity-50"
            onClick={handleSyncClick}
          >
            <RefreshCw
              size={12}
              strokeWidth={1.5}
              className={syncingQueued ? "animate-spin" : undefined}
              aria-hidden="true"
            />
            {syncingQueued
              ? "Syncing with Diablo…"
              : `Sync queued cards (${queuedCards.length})`}
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground">
            <input
              type="checkbox"
              checked={datePrompt}
              onChange={(event) => {
                const next = event.currentTarget.checked;
                writeDiabloDatePrompt(localStorage, next);
                setDatePrompt(next);
              }}
              className="rounded border-border"
            />
            <span>Prompt to queue on date change</span>
          </label>
        </div>

        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2.5 py-1 font-medium text-primary hover:bg-primary/15"
          onClick={() =>
            openAgentDrawer(`Calendar (${formatStoredDate(selected, dateStyle)}): `)
          }
        >
          <Bot size={13} strokeWidth={1.5} aria-hidden="true" />
          Ask Diablo
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 text-xs text-destructive"
        >
          <span>{error}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            className="rounded p-0.5 hover:bg-destructive/15"
            onClick={() => setError(null)}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Main Split Stage: Calendar Grid + Collapsible Day Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left: Active Calendar View */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {view === "month" ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div
                className="grid grid-cols-7 border-b border-border bg-card/50 text-center text-[11px] font-medium text-muted-foreground"
                aria-hidden="true"
              >
                {WEEKDAYS.map((name) => (
                  <div key={name} className="py-1.5">
                    {name}
                  </div>
                ))}
              </div>
              <div
                role="grid"
                aria-label={periodLabel}
                className="grid min-h-0 flex-1 grid-cols-7 auto-rows-[minmax(112px,1fr)] overflow-y-auto"
              >
                {monthDays.map((date) => {
                  const day = isoDate(date);
                  const inMonth = date.getMonth() === cursor.getMonth();
                  const isToday = day === today;
                  const isSelected = day === selected;
                  const dayItems = sortDayItems(filterCalendarItems(events, cards, day, layer));
                  const visible = dayItems.slice(0, 3);
                  const overflowCount = dayItems.length - visible.length;

                  return (
                    <div
                      key={day}
                      role="gridcell"
                      aria-selected={isSelected}
                      onClick={() => selectDay(day, { openInspector: true })}
                      onDragOver={(event) => {
                        if (event.dataTransfer.types.includes("text/plain")) {
                          event.preventDefault();
                        }
                      }}
                      onDrop={(event) => handleCardDrop(event, day, undefined)}
                      className={`flex min-w-0 flex-col gap-1 border-b border-r border-border p-1.5 transition-colors ${
                        isSelected
                          ? "bg-accent/35 ring-1 ring-inset ring-primary/50"
                          : "bg-background hover:bg-card/60"
                      } ${!inMonth ? "opacity-50" : ""}`}
                    >
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          aria-label={formatStoredDate(day, dateStyle)}
                          aria-current={isSelected ? "date" : undefined}
                          onClick={(event) => {
                            event.stopPropagation();
                            selectDay(day, { openInspector: true });
                          }}
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-medium ${
                            isToday
                              ? "bg-primary font-semibold text-primary-foreground"
                              : "text-foreground hover:bg-accent"
                          }`}
                        >
                          {date.getDate()}
                        </button>
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
                        {visible.map((item) => renderPill(item))}
                        {overflowCount > 0 ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              selectDay(day, { openInspector: true });
                            }}
                            className="mt-auto px-1 text-left text-[10px] font-medium text-muted-foreground hover:text-foreground"
                          >
                            +{overflowCount} more
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Week & Day Hourly Timeline View */
            <div className="flex min-h-0 flex-1 flex-col overflow-x-auto overflow-y-hidden">
              <div
                className={`flex min-h-0 flex-1 flex-col ${
                  view === "week" ? "min-w-[680px]" : "min-w-0"
                }`}
              >
                {/* Sticky Day Header Row */}
                <div
                  className="grid border-b border-border bg-card/60"
                  style={{
                    gridTemplateColumns: `56px repeat(${timelineDays.length}, minmax(0, 1fr))`,
                    scrollbarGutter: "stable",
                  }}
                >
                  <div className="border-r border-border px-2 py-2 text-[10px] font-medium text-muted-foreground">
                    All day
                  </div>
                  {timelineDays.map((date) => {
                    const day = isoDate(date);
                    const isToday = day === today;
                    const isSelected = day === selected;
                    return (
                      <button
                        key={day}
                        type="button"
                        aria-current={isSelected ? "date" : undefined}
                        onClick={() => selectDay(day, { openInspector: true })}
                        className={`flex items-center justify-center gap-1.5 border-r border-border px-2 py-2 text-xs transition-colors ${
                          isSelected ? "bg-accent/50 font-semibold" : "hover:bg-accent/30"
                        }`}
                      >
                        <span className="text-muted-foreground">{WEEKDAYS[date.getDay()]}</span>
                        <span
                          className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] ${
                            isToday
                              ? "bg-primary font-semibold text-primary-foreground"
                              : "text-foreground"
                          }`}
                        >
                          {date.getDate()}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Sticky Per-Day All-Day / Unscheduled Strip */}
                <div
                  className="grid max-h-24 overflow-y-auto border-b border-border bg-card/30"
                  style={{
                    gridTemplateColumns: `56px repeat(${timelineDays.length}, minmax(0, 1fr))`,
                    scrollbarGutter: "stable",
                  }}
                >
                  <div className="border-r border-border px-2 py-1.5 text-[10px] text-muted-foreground">
                    Untimed
                  </div>
                  {timelineDays.map((date) => {
                    const day = isoDate(date);
                    const untimed = sortDayItems(
                      filterCalendarItems(events, cards, day, layer).filter((item) =>
                        item.kind === "event"
                          ? hourOf(item.event.at_time) === null
                          : hourOf(item.card.at_time) === null,
                      ),
                    );
                    return (
                      <div
                        key={day}
                        onDragOver={(event) => {
                          if (event.dataTransfer.types.includes("text/plain")) {
                            event.preventDefault();
                          }
                        }}
                        onDrop={(event) => handleCardDrop(event, day, null)}
                        className="flex min-h-8 min-w-0 flex-col gap-0.5 border-r border-border p-1"
                      >
                        {untimed.map((item) => renderPill(item))}
                      </div>
                    );
                  })}
                </div>

                {/* Scrollable 24-Hour Time Grid */}
                <div
                  ref={timelineScrollRef}
                  className="min-h-0 flex-1 overflow-y-auto"
                  style={{ scrollbarGutter: "stable" }}
                >
                  <div
                    className="relative grid"
                    style={{
                      gridTemplateColumns: `56px repeat(${timelineDays.length}, minmax(0, 1fr))`,
                    }}
                  >
                    {HOURS.map((hour) => (
                      <div key={hour} className="contents">
                        <div
                          className="border-b border-r border-border/60 pr-2 pt-1 text-right font-mono text-[10px] text-muted-foreground"
                          style={{ minHeight: `${HOUR_ROW_PX}px` }}
                        >
                          {formatHourLabel(hour, military)}
                        </div>
                        {timelineDays.map((date) => {
                          const day = isoDate(date);
                          const isToday = day === today;
                          const showNowLine =
                            isToday && Math.floor(currentMinuteOfDay / 60) === hour;
                          const minuteOffsetPct = ((currentMinuteOfDay % 60) / 60) * 100;
                          const slotItems = sortDayItems(
                            filterCalendarItems(events, cards, day, layer).filter((item) =>
                              item.kind === "event"
                                ? hourOf(item.event.at_time) === hour
                                : hourOf(item.card.at_time) === hour,
                            ),
                          );
                          return (
                            <div
                              key={`${day}-${hour}`}
                              style={{ minHeight: `${HOUR_ROW_PX}px` }}
                              onDragOver={(event) => {
                                if (event.dataTransfer.types.includes("text/plain")) {
                                  event.preventDefault();
                                }
                              }}
                              onDrop={(event) => handleCardDrop(event, day, hour)}
                              className={`relative flex min-w-0 flex-col gap-0.5 border-b border-r border-border/60 p-1 ${
                                day === selected ? "bg-accent/15" : ""
                              }`}
                            >
                              {/* Background click target for empty hour slot (no nested interactive elements) */}
                              <button
                                type="button"
                                aria-label={`Add entry on ${formatStoredDate(day, dateStyle)} at ${formatHourLabel(hour, military)}`}
                                className="absolute inset-0 z-0 cursor-pointer hover:bg-accent/25"
                                onClick={() => handleHourSlotClick(day, hour)}
                              />
                              {showNowLine ? (
                                <div
                                  className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                                  style={{ top: `${minuteOffsetPct}%` }}
                                  aria-hidden="true"
                                >
                                  <span className="-ml-1 h-2 w-2 rounded-full bg-destructive" />
                                  <span className="h-[1.5px] flex-1 bg-destructive" />
                                </div>
                              ) : null}
                              <div className="relative z-10 flex min-w-0 flex-col gap-0.5">
                                {slotItems.map((item) => renderPill(item))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Collapsible Day Inspector */}
        {inspectorOpen ? (
          <aside
            aria-label={`Day details for ${formatStoredDate(selected, dateStyle)}`}
            className={`relative flex w-[360px] shrink-0 flex-col overflow-hidden border-l border-border bg-card ${isCustodesSkin(paint) ? "custodes-framed" : ""}`}
          >
            <FactionCorners paint={paint} />
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-foreground">
                  {inspectorHeading}
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  {selectedDayItems.length === 0
                    ? "Nothing scheduled"
                    : `${selectedDayItems.length} item${selectedDayItems.length === 1 ? "" : "s"}`}
                  {selected === today ? " · Today" : ""}
                </p>
              </div>
              <button
                type="button"
                aria-label="Collapse day inspector"
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => setInspectorOpen(false)}
              >
                <X size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </header>

            {/* Unified Quick-Add Composer */}
            <form
              className="space-y-2 border-b border-border bg-background/50 p-3"
              onSubmit={(event) => {
                event.preventDefault();
                void addEntry();
              }}
            >
              <input
                ref={quickAddInputRef}
                value={text}
                onChange={(event) => setText(event.currentTarget.value)}
                placeholder={`Add a ${kind} for ${formatStoredDate(selected, dateStyle)}…`}
                aria-label="New calendar entry"
                className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex rounded border border-border bg-background p-0.5"
                  role="group"
                  aria-label="Entry kind"
                >
                  {(["note", "task"] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={kind === option}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium capitalize ${
                        kind === option
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                      onClick={() => setKind(option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5">
                    <Clock size={11} className="text-muted-foreground" aria-hidden="true" />
                    <input
                      type="time"
                      value={at}
                      onChange={(event) => setAt(event.currentTarget.value)}
                      aria-label="Entry time"
                      className="bg-transparent text-[11px] text-foreground outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={text.trim().length === 0}
                    className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                  >
                    <Plus size={12} strokeWidth={1.75} aria-hidden="true" />
                    Add
                  </button>
                </div>
              </div>
            </form>

            {/* Day Agenda List */}
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {selectedDayItems.length === 0 ? (
                <div className="rounded-[var(--desk-radius)] border border-dashed border-border bg-background/40 px-3 py-6 text-center text-xs text-muted-foreground">
                  {layer === "all"
                    ? "Nothing on this day yet. Add a note or task above, or drag a dated board card onto the grid."
                    : `No ${layer === "card" ? "board cards" : `${layer}s`} on this day.`}
                </div>
              ) : (
                <ul className="space-y-2">
                  {selectedDayItems.map((item) => {
                    if (item.kind === "card") {
                      const { card } = item;
                      return (
                        <li
                          key={itemKey(item)}
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData("text/plain", `card:${card.id}`);
                            event.dataTransfer.effectAllowed = "move";
                          }}
                          className={`rounded-[var(--desk-radius)] border border-primary/30 bg-background p-2.5 shadow-xs ${
                            card.completed_at ? "opacity-60" : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                                <span className="rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary">
                                  {card.board_name}
                                </span>
                                {card.priority !== null ? (
                                  <FactionSeal paint={paint} label={`#${card.priority}`} />
                                ) : null}
                                {card.at_time ? (
                                  <span className="text-muted-foreground">
                                    {formatStoredTime(card.at_time, military)}
                                  </span>
                                ) : null}
                                {card.diablo_marked_at !== null ? (
                                  <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                                    Queued for Diablo
                                  </span>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void navigate(`/boards?board=${card.board_id}&card=${card.id}`)
                                }
                                className={`inline-flex items-center gap-1 text-left text-xs font-medium text-foreground underline-offset-2 hover:underline ${
                                  card.completed_at ? "line-through" : ""
                                }`}
                              >
                                <span>{card.title}</span>
                                <ExternalLink size={11} className="shrink-0 opacity-60" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    }

                    const { event: entry } = item;
                    const isEditing = editingEventId === entry.id;
                    return (
                      <li
                        key={itemKey(item)}
                        className="rounded-[var(--desk-radius)] border border-border bg-background p-2.5 shadow-xs"
                      >
                        {isEditing ? (
                          <form
                            className="space-y-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void saveEdit(entry.id);
                            }}
                          >
                            <input
                              autoFocus
                              value={editText}
                              onChange={(event) => setEditText(event.currentTarget.value)}
                              aria-label={`Edit text for ${entry.text}`}
                              className="w-full rounded border border-border bg-card px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1">
                                <input
                                  type="time"
                                  value={editAt}
                                  onChange={(event) => setEditAt(event.currentTarget.value)}
                                  aria-label={`Edit time for ${entry.text}`}
                                  className="rounded border border-border bg-card px-1.5 py-0.5 text-[11px] text-foreground"
                                />
                                {editAt.length > 0 ? (
                                  <button
                                    type="button"
                                    className="text-[10px] text-muted-foreground hover:text-foreground"
                                    onClick={() => setEditAt("")}
                                  >
                                    Clear time
                                  </button>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  className="rounded border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                  onClick={cancelEdit}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={editText.trim().length === 0}
                                  className="inline-flex items-center gap-1 rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                                >
                                  <Check size={11} aria-hidden="true" />
                                  Save
                                </button>
                              </div>
                            </div>
                          </form>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="mb-1 flex items-center gap-1.5 text-[10px]">
                                <span
                                  className={`rounded px-1.5 py-0.5 font-medium capitalize ${
                                    entry.kind === "task"
                                      ? "bg-accent text-accent-foreground"
                                      : "bg-muted text-muted-foreground"
                                  }`}
                                >
                                  {entry.kind}
                                </span>
                                {entry.at_time ? (
                                  <span className="font-mono text-muted-foreground">
                                    {formatStoredTime(entry.at_time, military)}
                                  </span>
                                ) : null}
                              </div>
                              <p className="break-words text-xs leading-snug text-foreground">
                                {entry.text}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={`Edit ${entry.text}`}
                                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                onClick={() => startEdit(entry)}
                              >
                                <Pencil size={12} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${entry.text}`}
                                className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                                onClick={() =>
                                  setConfirm({ kind: "delete-event", id: entry.id, text: entry.text })
                                }
                              >
                                <Trash2 size={12} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        ) : null}
      </div>

      {/* Single Unified ConfirmDialog */}
      {confirm ? (
        <ConfirmDialog
          title={
            confirm.kind === "delete-event"
              ? `Delete “${confirm.text}”?`
              : `Sync ${confirm.cards.length} queued card${confirm.cards.length === 1 ? "" : "s"} with Diablo?`
          }
          body={
            confirm.kind === "delete-event"
              ? "This removes the note or task from the calendar."
              : confirm.cards
                  .map((card) => `• ${card.title}${card.card_date ? ` (${card.card_date})` : ""}`)
                  .join("\n")
          }
          confirmLabel={confirm.kind === "delete-event" ? "Delete" : "Send to Diablo"}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const pending = confirm;
            setConfirm(null);
            if (pending.kind === "delete-event") {
              void removeEvent(pending.id);
            } else {
              runDiabloSync(pending.cards);
            }
          }}
        />
      ) : null}
    </section>
  );
}
