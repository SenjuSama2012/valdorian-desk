import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Calendar1,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Inbox,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { EntityLinkText } from "@/components/EntityLinkText";
import { DeskContextMenuWrapper, type DeskContextAction } from "@/components/ui/context-menu";
import { useDeskToast } from "@/components/ui/toast";
import { formatEntityLink } from "@/desk/entityLinks";
import { parseQuickCapture } from "@/desk/quickCapture";
import { loadAllBoardsAndCards } from "@/desk/boardsCache";
import { useRoomUiActions, useRoomUiSelector } from "@/desk/roomUiState";
import {
  DISMISS_PRIORITY,
  useDismissLayer,
  useHasBlockingModal,
} from "@/hooks/use-global-shortcuts";
import { ConfirmDialog } from "./ConfirmDialog";
import { FactionCorners, FactionSeal, hasFactionSkin } from "./faction/FactionSeam";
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
  type BoardRecord,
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
  DURATION_PRESETS,
  WEEKDAYS,
  addDays,
  buildPlanTodayPrompt,
  collectDaysWithItems,
  filterCalendarItems,
  formatCalendarMasthead,
  formatDayInspectorHeading,
  formatDurationLabel,
  formatHourLabel,
  hourOf,
  isoDate,
  itemKey,
  layoutTimedDayBlocks,
  monthGridDays,
  parseCardDragId,
  parseDurationSelectValue,
  parseIsoDate,
  selectOverdueCards,
  selectUnscheduledCards,
  sortDayItems,
  weekGridDays,
  type CalendarEventKind,
  type CalendarItem,
  type CalendarLayerFilter,
  type CalendarView,
  type TimedDayBlockLayout,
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
  const hasBlockingModal = useHasBlockingModal();

  const [now, setNow] = useState(() => new Date());
  const today = isoDate(now);
  const tomorrow = isoDate(addDays(now, 1));
  const currentMinuteOfDay = now.getHours() * 60 + now.getMinutes();

  const calendarView = useRoomUiSelector((s) => s.calendarView);
  const { setCalendarView } = useRoomUiActions();
  const [cursor, setCursor] = useState(() => new Date());
  const [miniMonthCursor, setMiniMonthCursor] = useState(() => new Date());
  const [selected, setSelected] = useState(() => isoDate(new Date()));
  const view: CalendarView = calendarView;
  const [layer, setLayer] = useState<CalendarLayerFilter>("all");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [trayOpen, setTrayOpen] = useState(false);
  const [trayBoardFilter, setTrayBoardFilter] = useState<number | "all">("all");
  const [overdueOpen, setOverdueOpen] = useState(false);
  const [movingOverdue, setMovingOverdue] = useState(false);

  const [dateStyle] = useState<DateStyle>(() => readDateStyle());
  const [military] = useState(() => readMilitaryTime());

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [cards, setCards] = useState<BoardCard[]>([]);
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [allBoardCards, setAllBoardCards] = useState<BoardCard[]>([]);
  const [queuedCards, setQueuedCards] = useState<BoardCard[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Quick-Add composer state
  const [kind, setKind] = useState<CalendarEventKind>("note");
  const [text, setText] = useState("");
  const [at, setAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<number | null>(null);
  const [focusQuickAddTick, setFocusQuickAddTick] = useState(0);
  const quickAddInputRef = useRef<HTMLInputElement>(null);

  // Inline edit state for Notes/Tasks
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [editAt, setEditAt] = useState("");
  const [editDuration, setEditDuration] = useState<number | null>(null);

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

  const calendarSpan = useMemo(() => {
    const mainDays =
      view === "month"
        ? monthGridDays(cursor)
        : view === "week"
          ? weekGridDays(cursor)
          : [];
    const miniDays = monthGridDays(miniMonthCursor);
    const candidates: string[] = [];
    for (const d of mainDays) {
      candidates.push(isoDate(d));
    }
    for (const d of miniDays) {
      candidates.push(isoDate(d));
    }
    if (view === "day") {
      candidates.push(selected);
    }
    candidates.sort();
    const fromDay = candidates[0] ?? today;
    const toDay = candidates[candidates.length - 1] ?? today;
    return { fromDay, toDay };
  }, [cursor, miniMonthCursor, view, selected, today]);

  const loadAll = useCallback(async (opts?: { forceBoards?: boolean }) => {
    const [nextEvents, nextCards, nextQueued, boardsSnap] = await Promise.all([
      desk.listCalendarEventsRange(calendarSpan.fromDay, calendarSpan.toDay, 500),
      desk.listDatedBoardCards(),
      desk.listQueuedDiabloCards(),
      loadAllBoardsAndCards(desk, { force: opts?.forceBoards }),
    ]);
    const nextBoards = boardsSnap.boards;
    const boardCardLists = nextBoards.map((board) => boardsSnap.cardsByBoardId.get(board.id) ?? []);
    setEvents(nextEvents);
    setCards(nextCards);
    setQueuedCards(nextQueued);
    setBoards(nextBoards);
    setAllBoardCards(boardCardLists.flat());
  }, [desk, calendarSpan.fromDay, calendarSpan.toDay]);

  useEffect(() => {
    void loadAll().catch((err: unknown) => setError(errorMessage(err)));
  }, [loadAll]);

  useStoreRefresh(() => {
    void loadAll({ forceBoards: true }).catch((err: unknown) => setError(errorMessage(err)));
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
    setEditDuration(null);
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

  // Refresh immediately when CommandPalette or another room mutates calendar events
  useEffect(() => {
    function onCalendarChanged(event: Event) {
      void loadAll().catch((err: unknown) => setError(errorMessage(err)));
      if (event instanceof CustomEvent) {
        const detail: unknown = event.detail;
        if (
          typeof detail === "object" &&
          detail !== null &&
          "date" in detail &&
          typeof detail.date === "string"
        ) {
          const parsed = parseIsoDate(detail.date);
          if (parsed !== null) {
            selectDay(isoDate(parsed), { openInspector: true });
          }
        }
      }
    }
    window.addEventListener("valdorian:calendar-changed", onCalendarChanged);
    return () => window.removeEventListener("valdorian:calendar-changed", onCalendarChanged);
  }, [loadAll, selectDay]);

  const switchView = useCallback(
    (nextView: CalendarView) => {
      setCalendarView(nextView);
      const parsed = parseIsoDate(selected);
      if (parsed) {
        setCursor(parsed);
      }
    },
    [selected, setCalendarView],
  );

  const jumpToday = useCallback(() => {
    const current = new Date();
    setNow(current);
    const day = isoDate(current);
    setSelected(day);
    setCursor(current);
    cancelEdit();
    setError(null);
  }, [cancelEdit]);

  const shift = useCallback(
    (direction: -1 | 1) => {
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
    },
    [cancelEdit, cursor, selected, view],
  );

  function handleHourSlotClick(day: string, hour: number) {
    const hh = `${String(hour).padStart(2, "0")}:00`;
    selectDay(day, { openInspector: true, keepTime: true });
    setAt(hh);
    setFocusQuickAddTick((tick) => tick + 1);
  }

  // Natural-language quick-add parsing preview
  const parsedQuickAdd = useMemo(
    () => (text.trim().length > 0 ? parseQuickCapture(text, now) : null),
    [text, now],
  );
  const quickAddHasNl =
    parsedQuickAdd !== null &&
    parsedQuickAdd.title.length > 0 &&
    (parsedQuickAdd.date !== null || parsedQuickAdd.time !== null);

  async function addEntry() {
    const body = text.trim();
    if (body.length === 0) {
      return;
    }
    setError(null);
    try {
      const targetDay = quickAddHasNl && parsedQuickAdd.date ? parsedQuickAdd.date : selected;
      const targetTime =
        quickAddHasNl && parsedQuickAdd.time
          ? parsedQuickAdd.time
          : at.trim().length > 0
            ? at.trim()
            : null;
      const targetTitle = quickAddHasNl ? parsedQuickAdd.title : body;
      const updated = await desk.addCalendarEvent(
        targetDay,
        kind,
        targetTitle,
        targetTime,
        durationMinutes,
      );
      setEvents(updated);
      setText("");
      setAt("");
      setDurationMinutes(null);
      if (targetDay !== selected) {
        selectDay(targetDay, { openInspector: true });
        pushToast(
          `Scheduled "${targetTitle}" on ${formatStoredDate(targetDay, dateStyle)}${
            targetTime ? ` at ${formatStoredTime(targetTime, military)}` : ""
          }.`,
          "success",
        );
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function startEdit(event: CalendarEvent) {
    setEditingEventId(event.id);
    setEditText(event.text);
    setEditAt(event.at_time ?? "");
    setEditDuration(event.duration_minutes ?? null);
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
      const updated = await desk.updateCalendarEvent(id, trimmed, nextAt, editDuration);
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
    const card =
      cards.find((item) => item.id === id) ?? allBoardCards.find((item) => item.id === id);
    if (!card) {
      return;
    }
    const nextAt =
      hour === undefined
        ? card.at_time
        : hour === null
          ? null
          : `${String(hour).padStart(2, "0")}:00`;
    const needsPromote = card.card_type !== "advanced";
    const dateChanged = card.card_date !== day;
    const timeChanged = hour !== undefined && card.at_time !== nextAt;
    if (!needsPromote && !dateChanged && !timeChanged) {
      return;
    }
    setError(null);
    try {
      if (needsPromote) {
        await desk.setBoardCardType(id, "advanced");
      }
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
        await loadAll();
      } catch {
        // Keep existing error banner if reload also fails.
      }
    }
  }

  async function moveAllOverdueToToday(batch: readonly BoardCard[]) {
    if (batch.length === 0 || movingOverdue) {
      return;
    }
    setMovingOverdue(true);
    setError(null);
    let moved = 0;
    try {
      for (const card of batch) {
        await desk.setBoardCardDate(card.id, today);
        moved += 1;
      }
      pushToast(
        `Moved ${moved} overdue card${moved === 1 ? "" : "s"} to Today.`,
        "success",
      );
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setMovingOverdue(false);
      try {
        await loadAll();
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
          pushToast("No board cards are currently queued for Hermes Calendar.", "info");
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
            `Synced ${result.synced} card${result.synced === 1 ? "" : "s"} with Hermes.`,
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
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        confirm !== null ||
        hasBlockingModal()
      ) {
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
  }, [confirm, hasBlockingModal, jumpToday, shift, switchView]);

  const monthDays = monthGridDays(cursor);
  const miniMonthDays = monthGridDays(miniMonthCursor);
  const weekDays = weekGridDays(cursor);
  const masthead = formatCalendarMasthead(view, cursor, selected, weekDays);
  const periodLabel = `${masthead.primary} ${masthead.secondary}`.trim();
  const inspectorHeading = formatDayInspectorHeading(selected);

  const selectedDayItems = sortDayItems(filterCalendarItems(events, cards, selected, layer));
  const todayItems = sortDayItems(filterCalendarItems(events, cards, today, "all"));
  const daysWithItems = useMemo(() => collectDaysWithItems(events, cards), [events, cards]);
  const overdueCards = selectOverdueCards(cards, today);
  const allUnscheduledCards = selectUnscheduledCards(allBoardCards, "all");
  const unscheduledCards = selectUnscheduledCards(allBoardCards, trayBoardFilter);
  const timelineDays = view === "week" ? weekDays : [parseIsoDate(selected) ?? cursor];

  function calendarItemContextActions(item: CalendarItem): DeskContextAction[] {
    if (item.kind === "card") {
      const { card } = item;
      const deskLink = formatEntityLink({ kind: "card", id: card.id });
      return [
        {
          id: "copy-link",
          label: "Copy Desk Link",
          onSelect: () => {
            void navigator.clipboard?.writeText(deskLink);
            pushToast(`Copied ${deskLink}`, "info");
          },
        },
        {
          id: "pin-focus",
          label: "Pin to Focus",
          onSelect: () => {
            void desk.setFocusPinnedCard(card.id).then(
              () => pushToast(`Pinned "${card.title}" to Focus.`, "success"),
              (err: unknown) => pushToast(errorMessage(err), "error"),
            );
          },
        },
        {
          id: "send-hermes",
          label: "Send to Hermes",
          onSelect: () => {
            openAgentDrawer(`Help me with scheduled board card ${deskLink} ("${card.title}").`);
          },
        },
      ];
    }

    const { event: entry } = item;
    const deskLink = `/calendar?date=${entry.day}`;
    const focusText = entry.at_time ? `${entry.at_time} ${entry.text}` : entry.text;
    return [
      {
        id: "copy-link",
        label: "Copy Desk Link",
        onSelect: () => {
          void navigator.clipboard?.writeText(deskLink);
          pushToast(`Copied ${deskLink}`, "info");
        },
      },
      {
        id: "pin-focus",
        label: "Pin to Focus",
        onSelect: () => {
          void desk.addFocusLine(focusText).then(
            () => pushToast("Pinned to Focus.", "success"),
            (err: unknown) => pushToast(errorMessage(err), "error"),
          );
        },
      },
      {
        id: "send-hermes",
        label: "Send to Hermes",
        onSelect: () => {
          openAgentDrawer(
            `Help me with calendar ${entry.kind} on ${entry.day}${entry.at_time ? ` at ${entry.at_time}` : ""}: "${entry.text}".`,
          );
        },
      },
    ];
  }

  function renderPill(item: CalendarItem) {
    if (item.kind === "card") {
      const { card } = item;
      return (
        <DeskContextMenuWrapper key={itemKey(item)} actions={calendarItemContextActions(item)}>
          <button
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
                title="Queued for Hermes Calendar"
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
        </DeskContextMenuWrapper>
      );
    }

    const { event: entry } = item;
    const durationText = formatDurationLabel(entry.duration_minutes);
    return (
      <DeskContextMenuWrapper key={itemKey(item)} actions={calendarItemContextActions(item)}>
        <button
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
          {durationText ? (
            <span className="shrink-0 font-mono text-[9px] opacity-70">{durationText}</span>
          ) : null}
        </button>
      </DeskContextMenuWrapper>
    );
  }

  function renderTimedBlock(block: TimedDayBlockLayout, day: string) {
    const { item } = block;
    const dropHour = Math.max(0, Math.min(23, Math.floor(block.startMin / 60)));
    const blockStyle = {
      top: `${block.topPx}px`,
      height: `${block.heightPx}px`,
      left: `calc(${block.leftPct}% + 2px)`,
      width: `calc(${block.widthPct}% - 4px)`,
    };

    if (item.kind === "card") {
      const { card } = item;
      return (
        <div
          key={itemKey(item)}
          style={blockStyle}
          className="pointer-events-auto absolute"
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes("text/plain")) {
              event.preventDefault();
            }
          }}
          onDrop={(event) => handleCardDrop(event, day, dropHour)}
        >
          <DeskContextMenuWrapper actions={calendarItemContextActions(item)}>
            <button
              type="button"
              draggable
              className={`flex h-full w-full min-w-0 flex-col items-start justify-start overflow-hidden rounded border border-primary/40 bg-primary/15 px-1.5 py-1 text-left text-[11px] leading-tight text-foreground shadow-xs transition-colors hover:border-primary/70 hover:bg-primary/20 ${
                hasFactionSkin(paint) ? "border-l-[3px] border-l-[var(--desk-cloth)]" : ""
              } ${
                card.completed_at ? "opacity-55 line-through" : ""
              }`}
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
              <span className="flex w-full min-w-0 items-center gap-1">
                {card.priority !== null ? (
                  <span
                    className={`shrink-0 font-mono text-[10px] font-semibold ${
                      card.priority <= 9 ? "text-[var(--desk-warn)]" : "text-primary"
                    }`}
                  >
                    #{card.priority}
                  </span>
                ) : null}
                {card.at_time ? (
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                    {formatStoredTime(card.at_time, military)}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate font-medium">{card.title}</span>
              </span>
            </button>
          </DeskContextMenuWrapper>
        </div>
      );
    }

    const { event: entry } = item;
    const durationText = formatDurationLabel(entry.duration_minutes);
    const tall = block.heightPx >= 42;
    return (
      <div
        key={itemKey(item)}
        style={blockStyle}
        className="pointer-events-auto absolute"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("text/plain")) {
            event.preventDefault();
          }
        }}
        onDrop={(event) => handleCardDrop(event, day, dropHour)}
      >
        <DeskContextMenuWrapper actions={calendarItemContextActions(item)}>
          <button
            type="button"
            className={`flex h-full w-full min-w-0 flex-col items-start justify-start overflow-hidden rounded border px-1.5 py-1 text-left text-[11px] leading-tight shadow-xs transition-colors ${
              entry.kind === "task"
                ? `border-primary/30 bg-accent/95 text-accent-foreground hover:bg-accent ${
                    hasFactionSkin(paint) ? "border-l-[3px] border-l-[var(--desk-ornament)]" : ""
                  }`
                : "border-border bg-muted/95 text-foreground hover:bg-muted"
            }`}
            onClick={(e) => {
              e.stopPropagation();
              selectDay(entry.day, { openInspector: true });
            }}
          >
            <span className="flex w-full min-w-0 items-center gap-1">
              {entry.at_time ? (
                <span className="shrink-0 font-mono text-[10px] opacity-80">
                  {formatStoredTime(entry.at_time, military)}
                </span>
              ) : null}
              {!tall ? <span className="min-w-0 flex-1 truncate font-medium">{entry.text}</span> : null}
              {durationText ? (
                <span className="ml-auto shrink-0 rounded bg-background/60 px-1 font-mono text-[9px] text-muted-foreground">
                  {durationText}
                </span>
              ) : null}
            </span>
            {tall ? (
              <span className="mt-0.5 line-clamp-3 w-full break-words font-medium">{entry.text}</span>
            ) : null}
          </button>
        </DeskContextMenuWrapper>
      </div>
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
            aria-expanded={trayOpen}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition-colors ${
              trayOpen
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border bg-background text-foreground hover:bg-accent"
            }`}
            onClick={() => setTrayOpen((open) => !open)}
          >
            <Inbox size={12} strokeWidth={1.5} aria-hidden="true" />
            Unscheduled ({allUnscheduledCards.length})
          </button>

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
              ? "Syncing with Hermes…"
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

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2.5 py-1 font-medium text-foreground hover:bg-accent"
            onClick={() =>
              openAgentDrawer(buildPlanTodayPrompt(today, todayItems, overdueCards))
            }
          >
            <Sparkles size={13} strokeWidth={1.5} aria-hidden="true" />
            Plan Today
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2.5 py-1 font-medium text-primary hover:bg-primary/15"
            onClick={() =>
              openAgentDrawer(`Calendar (${formatStoredDate(selected, dateStyle)}): `)
            }
          >
            <Bot size={13} strokeWidth={1.5} aria-hidden="true" />
            Ask Hermes
          </button>
        </div>
      </div>

      {/* Collapsible Overdue Dated Cards Strip */}
      {overdueCards.length > 0 ? (
        <div className="border-b border-[var(--desk-warn)]/35 bg-[var(--desk-warn)]/10 px-4 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={overdueOpen}
              onClick={() => setOverdueOpen((open) => !open)}
              className="inline-flex items-center gap-1.5 font-medium text-[var(--desk-warn)] hover:underline"
            >
              {overdueOpen ? (
                <ChevronDown size={13} aria-hidden="true" />
              ) : (
                <ChevronRight size={13} aria-hidden="true" />
              )}
              <AlertTriangle size={12} aria-hidden="true" />
              <span>
                Overdue ({overdueCards.length} dated board card
                {overdueCards.length === 1 ? "" : "s"})
              </span>
            </button>
            <button
              type="button"
              disabled={movingOverdue}
              onClick={() => void moveAllOverdueToToday(overdueCards)}
              className="rounded border border-[var(--desk-warn)]/40 bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent disabled:opacity-50"
            >
              {movingOverdue ? "Moving…" : "Move All to Today"}
            </button>
          </div>
          {overdueOpen ? (
            <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
              {overdueCards.map((card) => (
                <li
                  key={`overdue-${card.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 bg-background/90 px-2 py-1"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      {card.board_name}
                    </span>
                    {card.card_date ? (
                      <span className="shrink-0 font-mono text-[10px] text-[var(--desk-warn)]">
                        {formatStoredDate(card.card_date, dateStyle)}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        void navigate(`/boards?board=${card.board_id}&card=${card.id}`)
                      }
                      className="min-w-0 flex-1 truncate text-left font-medium text-foreground hover:underline"
                    >
                      {card.title}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={movingOverdue}
                    onClick={() => void placeCard(card.id, today, undefined)}
                    className="shrink-0 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-accent disabled:opacity-50"
                  >
                    Move to Today
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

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

      {/* Main Split Stage: Unscheduled Tray + Calendar Grid + Collapsible Day Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Collapsible Unscheduled Board Cards Tray */}
        {trayOpen ? (
          <aside
            aria-label="Unscheduled board cards"
            className="flex w-[264px] shrink-0 flex-col overflow-hidden border-r border-border bg-card/70"
          >
            <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
              <div className="min-w-0">
                <h2 className="truncate text-xs font-semibold text-foreground">
                  Unscheduled Cards
                </h2>
                <p className="text-[10px] text-muted-foreground">
                  Drag onto a day/hour slot or schedule below
                </p>
              </div>
              <button
                type="button"
                aria-label="Close unscheduled tray"
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => setTrayOpen(false)}
              >
                <X size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </header>

            <div className="border-b border-border px-3 py-2">
              <select
                aria-label="Filter unscheduled cards by board"
                value={trayBoardFilter === "all" ? "all" : String(trayBoardFilter)}
                onChange={(event) => {
                  const val = event.currentTarget.value;
                  if (val === "all") {
                    setTrayBoardFilter("all");
                  } else {
                    const parsedId = Number(val);
                    setTrayBoardFilter(Number.isInteger(parsedId) ? parsedId : "all");
                  }
                }}
                className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
              >
                <option value="all">All boards ({allUnscheduledCards.length})</option>
                {boards.map((board) => (
                  <option key={board.id} value={String(board.id)}>
                    {board.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {unscheduledCards.length === 0 ? (
                <p className="rounded border border-dashed border-border bg-background/50 p-3 text-center text-[11px] text-muted-foreground">
                  No unscheduled incomplete cards
                  {trayBoardFilter !== "all" ? " on this board." : "."}
                </p>
              ) : (
                unscheduledCards.map((card) => (
                  <div
                    key={`unscheduled-${card.id}`}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/plain", `card:${card.id}`);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    className="cursor-grab space-y-1.5 rounded-[var(--desk-radius)] border border-border bg-background p-2 active:cursor-grabbing"
                  >
                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary">
                        {card.board_name}
                      </span>
                      {card.priority !== null ? (
                        <span className="font-mono font-semibold text-muted-foreground">
                          #{card.priority}
                        </span>
                      ) : null}
                    </div>
                    <p className="line-clamp-2 text-[11px] font-medium leading-snug text-foreground">
                      {card.title}
                    </p>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void placeCard(card.id, today, undefined)}
                        className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-accent"
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => void placeCard(card.id, tomorrow, undefined)}
                        className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-accent"
                      >
                        Tomorrow
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        ) : null}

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
                    {/* Left Hour Gutter Column */}
                    <div
                      className="relative border-r border-border/60"
                      style={{ height: `${24 * HOUR_ROW_PX}px` }}
                    >
                      {HOURS.map((hour) => (
                        <div
                          key={`gutter-${hour}`}
                          className="border-b border-border/60 pr-2 pt-1 text-right font-mono text-[10px] text-muted-foreground"
                          style={{ height: `${HOUR_ROW_PX}px` }}
                        >
                          {formatHourLabel(hour, military)}
                        </div>
                      ))}
                    </div>

                    {/* Per-Day Columns with Proportional Timed-Block Overlay */}
                    {timelineDays.map((date) => {
                      const day = isoDate(date);
                      const isToday = day === today;
                      const nowTopPx = (currentMinuteOfDay / 60) * HOUR_ROW_PX;
                      const dayItems = filterCalendarItems(events, cards, day, layer);
                      const timedBlocks = layoutTimedDayBlocks(dayItems, HOUR_ROW_PX);
                      return (
                        <div
                          key={`col-${day}`}
                          className={`relative min-w-0 overflow-hidden border-r border-border/60 ${
                            day === selected ? "bg-accent/15" : ""
                          }`}
                          style={{ height: `${24 * HOUR_ROW_PX}px` }}
                        >
                          {/* Background 24 clickable/droppable hour slots */}
                          {HOURS.map((hour) => (
                            <div
                              key={`${day}-${hour}`}
                              style={{ height: `${HOUR_ROW_PX}px` }}
                              onDragOver={(event) => {
                                if (event.dataTransfer.types.includes("text/plain")) {
                                  event.preventDefault();
                                }
                              }}
                              onDrop={(event) => handleCardDrop(event, day, hour)}
                              className="relative border-b border-border/60"
                            >
                              <button
                                type="button"
                                aria-label={`Add entry on ${formatStoredDate(day, dateStyle)} at ${formatHourLabel(hour, military)}`}
                                className="absolute inset-0 z-0 cursor-pointer hover:bg-accent/25"
                                onClick={() => handleHourSlotClick(day, hour)}
                              />
                            </div>
                          ))}

                          {/* Proportional Timed-Block Overlay */}
                          <div className="pointer-events-none absolute inset-0 z-10">
                            {timedBlocks.map((block) => renderTimedBlock(block, day))}
                          </div>

                          {/* Current-Time Hairline */}
                          {isToday ? (
                            <div
                              className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                              style={{ top: `${nowTopPx}px` }}
                              aria-hidden="true"
                            >
                              <span
                                className={`-ml-1 h-2 w-2 rounded-full ${
                                  hasFactionSkin(paint) ? "bg-[var(--desk-cloth)]" : "bg-destructive"
                                }`}
                              />
                              <span
                                className={`h-[1.5px] flex-1 ${
                                  hasFactionSkin(paint) ? "bg-[var(--desk-cloth)]" : "bg-destructive"
                                }`}
                              />
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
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
            className={`relative flex w-[360px] shrink-0 flex-col overflow-hidden border-l border-border bg-card ${hasFactionSkin(paint) ? "faction-framed" : ""}`}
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

            {/* Compact Mini-Month Jump */}
            <div className="border-b border-border bg-card/60 px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-foreground">
                  {miniMonthCursor.toLocaleDateString("en-US", {
                    month: "long",
                    year: "numeric",
                  })}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="Previous mini-month"
                    onClick={() =>
                      setMiniMonthCursor(
                        new Date(
                          miniMonthCursor.getFullYear(),
                          miniMonthCursor.getMonth() - 1,
                          1,
                        ),
                      )
                    }
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <ChevronLeft size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Jump mini-month to today"
                    onClick={() => {
                      const current = new Date();
                      setMiniMonthCursor(current);
                      selectDay(isoDate(current), { openInspector: true });
                    }}
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    aria-label="Next mini-month"
                    onClick={() =>
                      setMiniMonthCursor(
                        new Date(
                          miniMonthCursor.getFullYear(),
                          miniMonthCursor.getMonth() + 1,
                          1,
                        ),
                      )
                    }
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div
                className="grid grid-cols-7 text-center text-[10px] font-medium text-muted-foreground"
                aria-hidden="true"
              >
                {WEEKDAYS.map((wd) => (
                  <div key={`mini-wd-${wd}`} className="py-0.5">
                    {wd.slice(0, 1)}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-0.5 text-center">
                {miniMonthDays.map((date) => {
                  const day = isoDate(date);
                  const inMiniMonth = date.getMonth() === miniMonthCursor.getMonth();
                  const isToday = day === today;
                  const isSelected = day === selected;
                  const hasItems = daysWithItems.has(day);
                  return (
                    <button
                      key={`mini-${day}`}
                      type="button"
                      aria-label={`Jump to ${formatStoredDate(day, dateStyle)}${hasItems ? " (has scheduled items)" : ""}`}
                      aria-current={isSelected ? "date" : undefined}
                      onClick={() => {
                        selectDay(day, { openInspector: true });
                        if (!inMiniMonth) {
                          setMiniMonthCursor(new Date(date.getFullYear(), date.getMonth(), 1));
                        }
                      }}
                      className={`flex h-7 flex-col items-center justify-center rounded text-[10px] leading-none transition-colors ${
                        isSelected
                          ? "bg-primary font-semibold text-primary-foreground"
                          : isToday
                            ? "border border-primary/70 font-semibold text-primary hover:bg-accent"
                            : inMiniMonth
                              ? "text-foreground hover:bg-accent"
                              : "text-muted-foreground/50 hover:bg-accent/60"
                      }`}
                    >
                      <span>{date.getDate()}</span>
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                          hasItems
                            ? isSelected
                              ? "bg-primary-foreground"
                              : "bg-primary"
                            : "bg-transparent"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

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
                placeholder={`Add a ${kind} (e.g. "Backup Fri 14:00")…`}
                aria-label="New calendar entry"
                className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
              />
              {quickAddHasNl && parsedQuickAdd ? (
                <div
                  aria-live="polite"
                  className="flex flex-wrap items-center gap-1.5 rounded border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] text-foreground"
                >
                  <Sparkles size={11} className="shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate font-medium">{parsedQuickAdd.title}</span>
                  <span className="text-muted-foreground">·</span>
                  <span className="shrink-0 font-medium text-primary">
                    {formatStoredDate(parsedQuickAdd.date ?? selected, dateStyle)}
                  </span>
                  {parsedQuickAdd.time ? (
                    <span className="shrink-0 font-mono text-primary">
                      {formatStoredTime(parsedQuickAdd.time, military)}
                    </span>
                  ) : null}
                </div>
              ) : null}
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

                <div className="flex flex-wrap items-center gap-1.5">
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
                  <select
                    aria-label="Entry duration"
                    value={durationMinutes === null ? "" : String(durationMinutes)}
                    onChange={(event) =>
                      setDurationMinutes(parseDurationSelectValue(event.currentTarget.value))
                    }
                    className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground outline-none focus:border-primary"
                  >
                    {DURATION_PRESETS.map((preset) => (
                      <option
                        key={preset.label}
                        value={preset.minutes === null ? "" : String(preset.minutes)}
                      >
                        {preset.minutes === null ? "Duration: None" : preset.label}
                      </option>
                    ))}
                  </select>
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
                        <DeskContextMenuWrapper
                          key={itemKey(item)}
                          actions={calendarItemContextActions(item)}
                        >
                          <li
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
                                      Queued for Hermes Calendar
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
                        </DeskContextMenuWrapper>
                      );
                    }

                    const { event: entry } = item;
                    const isEditing = editingEventId === entry.id;
                    return (
                      <DeskContextMenuWrapper
                        key={itemKey(item)}
                        actions={calendarItemContextActions(item)}
                      >
                        <li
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
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1">
                                <input
                                  type="time"
                                  value={editAt}
                                  onChange={(event) => setEditAt(event.currentTarget.value)}
                                  aria-label={`Edit time for ${entry.text}`}
                                  className="rounded border border-border bg-card px-1.5 py-0.5 text-[11px] text-foreground"
                                />
                                <select
                                  aria-label={`Edit duration for ${entry.text}`}
                                  value={editDuration === null ? "" : String(editDuration)}
                                  onChange={(event) =>
                                    setEditDuration(
                                      parseDurationSelectValue(event.currentTarget.value),
                                    )
                                  }
                                  className="rounded border border-border bg-card px-1.5 py-0.5 text-[11px] text-foreground"
                                >
                                  {DURATION_PRESETS.map((preset) => (
                                    <option
                                      key={preset.label}
                                      value={preset.minutes === null ? "" : String(preset.minutes)}
                                    >
                                      {preset.minutes === null ? "Duration: None" : preset.label}
                                    </option>
                                  ))}
                                  {editDuration !== null &&
                                  !DURATION_PRESETS.some((p) => p.minutes === editDuration) ? (
                                    <option value={String(editDuration)}>
                                      {formatDurationLabel(editDuration) ?? `${editDuration}m`}
                                    </option>
                                  ) : null}
                                </select>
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
                                {formatDurationLabel(entry.duration_minutes) ? (
                                  <span className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
                                    {formatDurationLabel(entry.duration_minutes)}
                                  </span>
                                ) : null}
                              </div>
                              <p className="break-words text-xs leading-snug text-foreground">
                                <EntityLinkText text={entry.text} />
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
                      </DeskContextMenuWrapper>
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
              : `Sync ${confirm.cards.length} queued card${confirm.cards.length === 1 ? "" : "s"} with Hermes?`
          }
          body={
            confirm.kind === "delete-event"
              ? "This removes the note or task from the calendar."
              : confirm.cards
                  .map((card) => `• ${card.title}${card.card_date ? ` (${card.card_date})` : ""}`)
                  .join("\n")
          }
          confirmLabel={confirm.kind === "delete-event" ? "Delete" : "Send to Hermes"}
          destructive={confirm.kind === "delete-event"}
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
