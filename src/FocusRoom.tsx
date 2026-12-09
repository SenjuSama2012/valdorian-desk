import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  Bell,
  BellOff,
  Bot,
  Check,
  Headphones,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useNavigate } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeskToast } from "@/components/ui/toast";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useOpenAgentDrawer, useStoreRefresh } from "./conclave/deskScope";
import {
  desk,
  errorMessage,
  type BoardCard,
  type BoardColumn,
  type BoardRecord,
  type FocusLineRecord,
} from "./desk";
import { Eagle, FactionEmblem, Spear } from "./emblems";
import {
  CustodesCrest,
  FactionCorners,
  FactionDivider,
  FactionSeal,
  isCustodesSkin,
} from "./faction/FactionSeam";
import { AMBIENT_SOUNDS, useAmbientSound } from "./focus/ambientAudio";
import { useFastMediaPolling, useMediaStatus } from "./focus/mediaStatus";
import {
  computeFocusProgressPct,
  emitFocusChanged,
  filterBoardPickerCards,
  filterFocusLines,
  FOCUS_CHANGED_EVENT,
  FOCUS_MODES,
  focusModeOption,
  readTodayQueue,
  reconcileTodayQueue,
  writeTodayQueue,
  type FocusLineFilter,
} from "./focus/focusModel";
import { formatCountdown, useFocusTimer } from "./focus/focusTimer";
import { isQuietPaint, shieldHostOptions, useLook, wornName } from "./look";

const GOAL_PRESETS = [60, 120, 180, 240] as const;
const RING_RADIUS = 56;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function FocusRoom() {
  const { paint, host } = useLook();
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const timer = useFocusTimer();
  const audio = useAmbientSound();
  const mediaCtx = useMediaStatus();
  useFastMediaPolling(true);

  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [lines, setLines] = useState<FocusLineRecord[]>([]);
  const [filter, setFilter] = useState<FocusLineFilter>("open");
  const [draft, setDraft] = useState("");
  const [submittingLine, setSubmittingLine] = useState(false);
  const [busyLineIds, setBusyLineIds] = useState<ReadonlySet<number>>(() => new Set());
  const [celebratingIds, setCelebratingIds] = useState<ReadonlySet<number>>(() => new Set());
  const [clearingDone, setClearingDone] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Sitting notes with dirty/unmount-flush protection
  const [sitting, setSitting] = useState("");
  const [sittingStatus, setSittingStatus] = useState<"idle" | "saving" | "saved">("idle");
  const sittingTimerRef = useRef<number | null>(null);
  const sittingDirtyRef = useRef(false);
  const latestSittingRef = useRef("");

  // Pinned card + Today's Board Queue
  const [pinnedCardId, setPinnedCardId] = useState<number | null>(null);
  const [todayQueueIds, setTodayQueueIds] = useState<number[]>(() => readTodayQueue());
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [allCards, setAllCards] = useState<BoardCard[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerBoardId, setPickerBoardId] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [busyCardIds, setBusyCardIds] = useState<ReadonlySet<number>>(() => new Set());

  // Timer custom minutes
  const [customMinutes, setCustomMinutes] = useState("15");

  // Graduate to board state
  const [graduatingId, setGraduatingId] = useState<number | null>(null);
  const [gradBoardId, setGradBoardId] = useState<number | null>(null);
  const [gradColumns, setGradColumns] = useState<BoardColumn[]>([]);
  const [gradColumnId, setGradColumnId] = useState<number | null>(null);
  const [columnsLoading, setColumnsLoading] = useState(false);

  const loadSeqRef = useRef(0);
  const celebrateTimersRef = useRef<Map<number, number>>(new Map());

  const loadAll = useCallback(
    async (opts?: { silent?: boolean }) => {
      const seq = ++loadSeqRef.current;
      const silent = opts?.silent === true;
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const [nextLines, nextSitting, nextBoards] = await Promise.all([
          desk.listFocusLines(),
          desk.focusSitting(),
          desk.listBoards(),
        ]);
        const cardBatches = await Promise.all(
          nextBoards.map((board) => desk.listBoardCards(board.id)),
        );
        if (seq !== loadSeqRef.current) {
          return;
        }
        const active = cardBatches.flat().filter((card) => card.archived_at === null);
        setLines(nextLines);
        if (!sittingDirtyRef.current) {
          setSitting(nextSitting.body);
          latestSittingRef.current = nextSitting.body;
        }
        setPinnedCardId(nextSitting.pinned_card_id);
        setBoards(nextBoards);
        setAllCards(active);
        setHasLoaded(true);
        setLoadError(null);
      } catch (err: unknown) {
        if (seq !== loadSeqRef.current) {
          return;
        }
        const message = errorMessage(err);
        if (silent) {
          pushToast(`Refresh failed: ${message}`, "error");
        } else {
          setLoadError(message);
        }
      } finally {
        if (seq === loadSeqRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [pushToast],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useStoreRefresh(() => {
    void loadAll({ silent: true });
  });

  // Sync with DeskStatusBar Focus Sheet widget mutations
  useEffect(() => {
    const onFocusChanged = () => {
      void loadAll({ silent: true });
    };
    window.addEventListener(FOCUS_CHANGED_EVENT, onFocusChanged);
    return () => window.removeEventListener(FOCUS_CHANGED_EVENT, onFocusChanged);
  }, [loadAll]);

  // Flush pending sitting note save & clear celebration timers on unmount
  useEffect(() => {
    const timersMap = celebrateTimersRef.current;
    return () => {
      if (sittingTimerRef.current !== null) {
        window.clearTimeout(sittingTimerRef.current);
        sittingTimerRef.current = null;
      }
      if (sittingDirtyRef.current) {
        sittingDirtyRef.current = false;
        void desk.saveFocusSitting(latestSittingRef.current).catch(() => undefined);
      }
      for (const timerId of timersMap.values()) {
        window.clearTimeout(timerId);
      }
      timersMap.clear();
    };
  }, []);

  // Load columns when graduating a Focus line to a Board
  useEffect(() => {
    if (gradBoardId === null) {
      setGradColumns([]);
      setGradColumnId(null);
      setColumnsLoading(false);
      return;
    }
    let cancelled = false;
    setColumnsLoading(true);
    setGradColumns([]);
    setGradColumnId(null);
    desk
      .listColumns(gradBoardId)
      .then((cols) => {
        if (cancelled) {
          return;
        }
        setGradColumns(cols);
        setGradColumnId(cols[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setActionError(`Could not load columns: ${errorMessage(err)}`);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setColumnsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [gradBoardId]);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditDraft("");
  }, []);

  useDismissLayer("focus-inline-edit", DISMISS_PRIORITY.boardOverlay, editingId !== null, cancelEdit);

  const pinnedCard = useMemo(
    () => (pinnedCardId === null ? null : allCards.find((c) => c.id === pinnedCardId) ?? null),
    [allCards, pinnedCardId],
  );
  const queuedCards = useMemo(
    () => reconcileTodayQueue(todayQueueIds, allCards, pinnedCardId),
    [todayQueueIds, allCards, pinnedCardId],
  );
  const pickerExcludeIds = useMemo(() => {
    const set = new Set<number>(todayQueueIds);
    if (pinnedCardId !== null) {
      set.add(pinnedCardId);
    }
    return set;
  }, [todayQueueIds, pinnedCardId]);
  const pickerCards = useMemo(
    () => filterBoardPickerCards(allCards, pickerBoardId, pickerQuery, pickerExcludeIds),
    [allCards, pickerBoardId, pickerQuery, pickerExcludeIds],
  );

  const openLinesCount = useMemo(() => lines.filter((l) => !l.done).length, [lines]);
  const doneLinesCount = useMemo(() => lines.filter((l) => l.done).length, [lines]);
  const visibleLines = useMemo(
    () => filterFocusLines(lines, filter, celebratingIds),
    [lines, filter, celebratingIds],
  );

  const custodes = isCustodesSkin(paint);
  const quiet = isQuietPaint(paint);
  const activeHostOption = shieldHostOptions.find((opt) => opt.id === host) ?? shieldHostOptions[0];
  const focusLabel = wornName("Focus", "focus", paint);
  const boardsLabel = wornName("Boards", "boards", paint);

  const activeModeOpt = focusModeOption(timer.mode);
  const goalPct = computeFocusProgressPct(timer.dailyLog.focusedMinutes, timer.dailyLog.goalMinutes);
  const isTimerActive = timer.running || timer.paused;
  const ringProgress = isTimerActive ? Math.max(0, Math.min(1, timer.remainingSec / timer.totalSec)) : 1;
  const ringDashOffset = RING_CIRCUMFERENCE * (1 - ringProgress);
  const displayTime = isTimerActive
    ? formatCountdown(timer.remainingSec)
    : formatCountdown(activeModeOpt.defaultMinutes * 60);

  const activePlayer =
    mediaCtx.media.players.find((p) => p.bus_name === mediaCtx.media.active_bus) ??
    mediaCtx.media.players[0] ??
    null;

  function triggerCelebration(lineId: number) {
    const existing = celebrateTimersRef.current.get(lineId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    setCelebratingIds((prev) => {
      const next = new Set(prev);
      next.add(lineId);
      return next;
    });
    const timerId = window.setTimeout(() => {
      celebrateTimersRef.current.delete(lineId);
      setCelebratingIds((prev) => {
        const next = new Set(prev);
        next.delete(lineId);
        return next;
      });
    }, 600);
    celebrateTimersRef.current.set(lineId, timerId);
  }

  async function addLine(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || submittingLine) {
      return;
    }
    setActionError(null);
    setSubmittingLine(true);
    try {
      const created = await desk.addFocusLine(text);
      setLines((current) => [created, ...current]);
      setDraft("");
      if (filter === "done") {
        setFilter("open");
      }
      emitFocusChanged();
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setSubmittingLine(false);
    }
  }

  async function toggleLine(line: FocusLineRecord) {
    if (busyLineIds.has(line.id)) {
      return;
    }
    const nextDone = !line.done;
    setActionError(null);
    setBusyLineIds((prev) => {
      const next = new Set(prev);
      next.add(line.id);
      return next;
    });
    try {
      const updated = await desk.setFocusLineDone(line.id, nextDone);
      setLines((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      if (nextDone) {
        triggerCelebration(updated.id);
      }
      emitFocusChanged();
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyLineIds((prev) => {
        const next = new Set(prev);
        next.delete(line.id);
        return next;
      });
    }
  }

  function startEdit(line: FocusLineRecord) {
    setEditingId(line.id);
    setEditDraft(line.text);
  }

  async function saveEdit(line: FocusLineRecord) {
    const trimmed = editDraft.trim();
    if (!trimmed) {
      setActionError("Focus line cannot be empty.");
      return;
    }
    if (trimmed === line.text) {
      cancelEdit();
      return;
    }
    setActionError(null);
    setSavingEdit(true);
    try {
      const updated = await desk.updateFocusLine(line.id, trimmed);
      setLines((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      cancelEdit();
      emitFocusChanged();
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setSavingEdit(false);
    }
  }

  async function removeLine(id: number) {
    if (busyLineIds.has(id)) {
      return;
    }
    setActionError(null);
    setBusyLineIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    try {
      await desk.deleteFocusLine(id);
      setLines((current) => current.filter((item) => item.id !== id));
      if (editingId === id) {
        cancelEdit();
      }
      emitFocusChanged();
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyLineIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function clearCompletedLines() {
    if (clearingDone) {
      return;
    }
    const completed = lines.filter((l) => l.done);
    if (completed.length === 0) {
      return;
    }
    setActionError(null);
    setClearingDone(true);
    let deletedCount = 0;
    try {
      for (const line of completed) {
        await desk.deleteFocusLine(line.id);
        deletedCount += 1;
        setLines((current) => current.filter((item) => item.id !== line.id));
      }
      pushToast(
        `Cleared ${deletedCount} completed item${deletedCount === 1 ? "" : "s"}.`,
        "success",
      );
      emitFocusChanged();
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
      if (deletedCount > 0) {
        emitFocusChanged();
      }
    } finally {
      setClearingDone(false);
    }
  }

  function updateSitting(next: string) {
    setSitting(next);
    latestSittingRef.current = next;
    sittingDirtyRef.current = true;
    setSittingStatus("saving");
    if (sittingTimerRef.current !== null) {
      window.clearTimeout(sittingTimerRef.current);
    }
    sittingTimerRef.current = window.setTimeout(() => {
      sittingTimerRef.current = null;
      void desk
        .saveFocusSitting(next)
        .then(() => {
          sittingDirtyRef.current = false;
          setSittingStatus("saved");
        })
        .catch((err: unknown) => {
          setActionError(`Could not save sitting notes: ${errorMessage(err)}`);
          setSittingStatus("idle");
        });
    }, 350);
  }

  async function pinCard(cardId: number | null) {
    setActionError(null);
    try {
      const saved = await desk.setFocusPinnedCard(cardId);
      setPinnedCardId(saved.pinned_card_id);
      if (cardId !== null) {
        pushToast("Pinned to Focus.", "success");
      }
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    }
  }

  function addToTodayQueue(cardId: number) {
    setTodayQueueIds((prev) => {
      if (prev.includes(cardId)) {
        return prev;
      }
      const next = [...prev, cardId];
      writeTodayQueue(next);
      return next;
    });
    pushToast("Added to Today's Queue.", "success");
  }

  function removeFromTodayQueue(cardId: number) {
    setTodayQueueIds((prev) => {
      const next = prev.filter((id) => id !== cardId);
      writeTodayQueue(next);
      return next;
    });
  }

  async function completeCard(card: BoardCard) {
    if (busyCardIds.has(card.id)) {
      return;
    }
    setActionError(null);
    setBusyCardIds((prev) => {
      const next = new Set(prev);
      next.add(card.id);
      return next;
    });
    try {
      await desk.setBoardCardCompleted(card.id, true);
      pushToast(`Completed "${card.title}".`, "success");
      await loadAll({ silent: true });
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyCardIds((prev) => {
        const next = new Set(prev);
        next.delete(card.id);
        return next;
      });
    }
  }

  function openGraduate(lineId: number) {
    setGraduatingId(lineId);
    if (gradBoardId === null && boards[0]) {
      setGradBoardId(boards[0].id);
    }
  }

  async function confirmGraduate() {
    if (graduatingId === null || gradBoardId === null || gradColumnId === null || columnsLoading) {
      return;
    }
    setActionError(null);
    try {
      const card = await desk.graduateFocusLine(graduatingId, gradBoardId, gradColumnId);
      setLines((current) =>
        current.map((item) => (item.id === graduatingId ? { ...item, done: true } : item)),
      );
      setGraduatingId(null);
      pushToast(`Graduated to "${card.board_name}".`, "success");
      emitFocusChanged();
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6">
      {/* Dual-Register Masthead */}
      <header
        className={`relative flex flex-wrap items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-4 py-3.5 ${custodes ? "custodes-framed" : "shadow-xs"}`}
      >
        <FactionCorners paint={paint} />
        <div className="flex min-w-0 items-center gap-3">
          {paint === "custodes" ? (
            <CustodesCrest className="h-8 w-8 shrink-0 text-[var(--desk-gold)]" />
          ) : !quiet ? (
            <FactionEmblem paint={paint} className="h-6 w-6 shrink-0 text-[var(--mark)]" />
          ) : (
            <Sparkles size={20} className="shrink-0 text-primary" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                className={`truncate text-lg font-semibold tracking-tight ${custodes ? "custodes-masthead text-xl" : ""}`}
              >
                {quiet ? "Focus · Daily Launchpad" : focusLabel}
              </h1>
              {paint === "custodes" ? (
                <span className="inline-flex items-center rounded border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--desk-cloth-ink)]">
                  {activeHostOption.label}
                </span>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {openLinesCount === 0
                ? "The sheet is clear"
                : `${openLinesCount} open line${openLinesCount === 1 ? "" : "s"}`}{" "}
              · {timer.dailyLog.focusedMinutes}m / {timer.dailyLog.goalMinutes}m focused today (
              {timer.dailyLog.completedSittings} sitting
              {timer.dailyLog.completedSittings === 1 ? "" : "s"})
            </p>
          </div>
        </div>

        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => {
            const openItems = lines.filter((item) => !item.done).map((item) => `- ${item.text}`);
            const prompt = [
              sitting.trim() ? `Focus sitting: ${sitting.trim()}` : "Focus session",
              pinnedCard ? `\nPinned board card: ${pinnedCard.title} (${pinnedCard.board_name})` : "",
              openItems.length > 0 ? `\nOpen items:\n${openItems.join("\n")}` : "",
            ].join("");
            openAgentDrawer(`${prompt}\n\nHelp me prioritize or break this down.`);
          }}
        >
          <Bot size={13} aria-hidden="true" />
          Send to Hermes
        </button>
      </header>

      {/* Top-level load error */}
      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>Could not load {focusLabel}: {loadError}</span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded border border-destructive/40 bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw size={12} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      {/* Dismissible action error */}
      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span>{actionError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setActionError(null)}
            className="rounded p-0.5 hover:bg-destructive/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {loading && !hasLoaded ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12" aria-label="Loading Focus studio">
          <div className="flex flex-col gap-5 lg:col-span-7">
            <Skeleton className="h-72 w-full rounded-[var(--desk-radius)]" />
            <Skeleton className="h-44 w-full rounded-[var(--desk-radius)]" />
          </div>
          <div className="flex flex-col gap-5 lg:col-span-5">
            <Skeleton className="h-64 w-full rounded-[var(--desk-radius)]" />
            <Skeleton className="h-48 w-full rounded-[var(--desk-radius)]" />
            <Skeleton className="h-40 w-full rounded-[var(--desk-radius)]" />
          </div>
        </div>
      ) : hasLoaded ? (
        <>
          {custodes ? <FactionDivider paint={paint} /> : null}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column (~60%): Daily Focus To-Do Sheet + Sitting Notes */}
            <div className="flex flex-col gap-5 lg:col-span-7">
              {/* Daily Focus To-Do Sheet */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${custodes ? "custodes-framed" : "shadow-xs"}`}
                aria-label="Daily Focus To-Do Sheet"
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {paint === "custodes" ? (
                      <>
                        <Spear className="emblem" />
                        <Eagle className="emblem" />
                      </>
                    ) : (
                      <FactionEmblem paint={paint} className="emblem text-[var(--mark)]" />
                    )}
                    <h2 className={`text-base font-semibold ${custodes ? "custodes-masthead" : ""}`}>
                      {custodes ? "Daily Vigil Sheet" : "Today's Focus Sheet"}
                    </h2>
                    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {openLinesCount} open
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className="inline-flex rounded border border-border bg-background p-0.5 text-xs"
                      role="group"
                      aria-label="Filter focus lines"
                    >
                      {(
                        [
                          { id: "open", label: "Open" },
                          { id: "all", label: "All" },
                          { id: "done", label: "Done" },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          aria-pressed={filter === tab.id}
                          onClick={() => setFilter(tab.id)}
                          className={`rounded px-2 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            filter === tab.id
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    {doneLinesCount > 0 ? (
                      <button
                        type="button"
                        disabled={clearingDone}
                        onClick={() => void clearCompletedLines()}
                        className="rounded border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                      >
                        {clearingDone ? "Clearing…" : `Clear done (${doneLinesCount})`}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Standalone Quick-Add Form */}
                <form onSubmit={(event) => void addLine(event)} className="mb-3 flex items-center gap-2">
                  <input
                    id="focus-draft"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder="Add a line for today…"
                    aria-label="Add a Focus line"
                    className="min-w-0 flex-1 rounded border border-border bg-background px-3 py-1.5 text-sm outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <button
                    type="submit"
                    disabled={draft.trim().length === 0 || submittingLine}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                  >
                    <Plus size={14} aria-hidden="true" />
                    {submittingLine ? "Adding…" : "Add"}
                  </button>
                </form>

                {/* Focus Lines List */}
                {visibleLines.length === 0 ? (
                  <p className="rounded border border-dashed border-border bg-background/40 px-3 py-4 text-center text-xs text-muted-foreground">
                    {filter === "done"
                      ? "No completed items yet."
                      : lines.length === 0
                        ? "The sheet is clear. Add a line to start your day."
                        : "All open items complete!"}
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {visibleLines.map((line) => {
                      const busy = busyLineIds.has(line.id);
                      const celebrating = celebratingIds.has(line.id);
                      const isEditing = editingId === line.id;
                      return (
                        <li
                          key={line.id}
                          className={`flex items-center gap-2 rounded border border-border/70 bg-background/60 px-2.5 py-2 text-sm transition-colors ${
                            celebrating ? "focus-celebrate" : ""
                          }`}
                        >
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={line.done}
                            aria-label={
                              line.done
                                ? `Mark "${line.text}" open`
                                : `Mark "${line.text}" complete`
                            }
                            onClick={() => void toggleLine(line)}
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 ${
                              line.done
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:border-primary hover:text-primary"
                            }`}
                          >
                            {line.done ? (
                              <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                            ) : (
                              <Square size={12} className="opacity-0" aria-hidden="true" />
                            )}
                          </button>

                          {isEditing ? (
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              <input
                                autoFocus
                                value={editDraft}
                                onChange={(event) => setEditDraft(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    void saveEdit(line);
                                  }
                                }}
                                aria-label="Edit focus line text"
                                className="min-w-0 flex-1 rounded border border-primary bg-background px-2 py-0.5 text-sm outline-none"
                              />
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={() => void saveEdit(line)}
                                className="rounded bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground disabled:opacity-40"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={cancelEdit}
                                className="rounded border border-border px-2 py-0.5 text-xs hover:bg-accent"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <span
                                onDoubleClick={() => startEdit(line)}
                                className={`min-w-0 flex-1 break-words ${
                                  line.done ? "text-muted-foreground line-through" : ""
                                }`}
                              >
                                {line.text}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  title="Edit line"
                                  aria-label={`Edit "${line.text}"`}
                                  onClick={() => startEdit(line)}
                                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                </button>
                                {!line.done && boards.length > 0 ? (
                                  <button
                                    type="button"
                                    title={`Graduate to ${boardsLabel}`}
                                    aria-label={`Graduate "${line.text}" to ${boardsLabel}`}
                                    onClick={() => openGraduate(line.id)}
                                    className="rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <ArrowUpRight size={13} aria-hidden="true" />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={busy}
                                  title="Delete line"
                                  aria-label={`Delete "${line.text}"`}
                                  onClick={() => void removeLine(line.id)}
                                  className="rounded p-1 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                </button>
                              </div>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Graduate to Board Inline Picker */}
                {graduatingId !== null ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded border border-border bg-background p-2.5 text-xs">
                    <span className="font-medium">Graduate to {boardsLabel}:</span>
                    <select
                      aria-label="Board for graduated line"
                      className="max-w-full rounded border border-border bg-card px-2 py-1"
                      value={gradBoardId ?? ""}
                      onChange={(event) => setGradBoardId(Number(event.target.value))}
                    >
                      {boards.map((board) => (
                        <option key={board.id} value={board.id}>
                          {board.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Column for graduated line"
                      disabled={columnsLoading || gradColumns.length === 0}
                      className="max-w-full rounded border border-border bg-card px-2 py-1 disabled:opacity-50"
                      value={gradColumnId ?? ""}
                      onChange={(event) => setGradColumnId(Number(event.target.value))}
                    >
                      {columnsLoading ? (
                        <option value="">Loading…</option>
                      ) : (
                        gradColumns.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.name}
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={columnsLoading || gradColumnId === null}
                      className="rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground disabled:opacity-40"
                      onClick={() => void confirmGraduate()}
                    >
                      Move
                    </button>
                    <button
                      type="button"
                      className="rounded border border-border px-2 py-1 hover:bg-accent"
                      onClick={() => setGraduatingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
              </section>

              {/* Sitting Notes / Distraction Parking Lot */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${custodes ? "custodes-framed" : "shadow-xs"}`}
                aria-label="Sitting notes and distraction parking lot"
              >
                <FactionCorners paint={paint} />
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="focus-sitting"
                    className={`text-sm font-semibold ${custodes ? "custodes-masthead" : ""}`}
                  >
                    Sitting Notes &amp; Parking Lot
                  </label>
                  <span className="text-[11px] text-muted-foreground">
                    {sittingStatus === "saving"
                      ? "Saving…"
                      : sittingStatus === "saved"
                        ? "Saved"
                        : "Auto-saves"}
                  </span>
                </div>
                <textarea
                  id="focus-sitting"
                  rows={5}
                  value={sitting}
                  onChange={(event) => updateSitting(event.target.value)}
                  placeholder="Park intrusive thoughts, links, or scratchpad notes here so you stay in flow…"
                  className="w-full resize-y rounded border border-border bg-background p-3 text-sm outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                />
              </section>
            </div>

            {/* Right Column (~40%): Vigil Timer + Today's Board Queue + Audio Deck */}
            <div className="flex flex-col gap-5 lg:col-span-5">
              {/* Vigil Timer Studio */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${custodes ? "custodes-framed" : "shadow-xs"}`}
                aria-label="Vigil Timer Studio"
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Timer
                      size={16}
                      className={custodes ? "text-[var(--desk-gold)]" : "text-primary"}
                      aria-hidden="true"
                    />
                    <h2 className={`text-base font-semibold ${custodes ? "custodes-masthead" : ""}`}>
                      {custodes ? "Vigil Timer" : "Focus Timer"}
                    </h2>
                  </div>
                  <button
                    type="button"
                    aria-pressed={timer.chimeEnabled}
                    aria-label={timer.chimeEnabled ? "Mute completion chime" : "Enable completion chime"}
                    onClick={() => timer.setChimeEnabled(!timer.chimeEnabled)}
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {timer.chimeEnabled ? (
                      <>
                        <Bell size={12} aria-hidden="true" />
                        Chime on
                      </>
                    ) : (
                      <>
                        <BellOff size={12} aria-hidden="true" />
                        Muted
                      </>
                    )}
                  </button>
                </div>

                {/* Rize-inspired Session Mode Pills */}
                <div
                  className="mb-4 grid grid-cols-2 gap-1.5 sm:grid-cols-4"
                  role="group"
                  aria-label="Focus session mode"
                >
                  {FOCUS_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={isTimerActive}
                      aria-pressed={timer.mode === m.id}
                      onClick={() => timer.setMode(m.id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                        timer.mode === m.id
                          ? "border-primary bg-accent text-accent-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${m.dotClass}`} aria-hidden="true" />
                      <span className="truncate">{m.label}</span>
                    </button>
                  ))}
                </div>

                {/* SVG Circular Progress Ring */}
                <div className="mb-4 flex flex-col items-center">
                  <div className="relative flex h-36 w-36 items-center justify-center">
                    <svg className="-rotate-90 h-36 w-36" viewBox="0 0 140 140" aria-hidden="true">
                      <circle
                        cx="70"
                        cy="70"
                        r={RING_RADIUS}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="7"
                        className="text-muted/40"
                      />
                      <circle
                        cx="70"
                        cy="70"
                        r={RING_RADIUS}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="7"
                        strokeLinecap="round"
                        strokeDasharray={RING_CIRCUMFERENCE}
                        strokeDashoffset={ringDashOffset}
                        className={
                          custodes
                            ? "text-[var(--desk-gold)] transition-[stroke-dashoffset] duration-500"
                            : "text-primary transition-[stroke-dashoffset] duration-500"
                        }
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-mono text-2xl font-bold tracking-tight">
                        {displayTime}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {timer.running
                          ? activeModeOpt.label
                          : timer.paused
                            ? `${activeModeOpt.label} · Paused`
                            : `${activeModeOpt.label} · Ready`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Primary Controls */}
                <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
                  {!isTimerActive ? (
                    <button
                      type="button"
                      onClick={() => timer.startMinutes(activeModeOpt.defaultMinutes, timer.mode)}
                      className="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Play size={13} aria-hidden="true" />
                      Start {activeModeOpt.defaultMinutes}m
                    </button>
                  ) : timer.running ? (
                    <button
                      type="button"
                      onClick={timer.pause}
                      className="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Pause size={13} aria-hidden="true" />
                      Pause
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={timer.resume}
                      className="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Play size={13} aria-hidden="true" />
                      Resume
                    </button>
                  )}
                  {isTimerActive ? (
                    <button
                      type="button"
                      onClick={timer.reset}
                      className="inline-flex items-center gap-1 rounded border border-border bg-background px-3 py-1.5 text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      Reset
                    </button>
                  ) : null}
                </div>

                {/* Quick Presets & Custom Duration */}
                <div className="mb-3 flex flex-wrap items-center justify-center gap-1.5 text-xs">
                  {(
                    [
                      { mins: 25, label: "25m", mode: "deep-work" },
                      { mins: 50, label: "50m", mode: "deep-work" },
                      { mins: 5, label: "5m", mode: "break" },
                      { mins: 15, label: "15m", mode: "planning" },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => timer.startMinutes(preset.mins, preset.mode)}
                      className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {preset.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={240}
                    aria-label="Custom timer minutes"
                    value={customMinutes}
                    onChange={(event) => setCustomMinutes(event.target.value)}
                    className="w-14 rounded border border-border bg-background px-1.5 py-0.5 text-center text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const mins = Number(customMinutes);
                      if (Number.isFinite(mins) && mins >= 1) {
                        timer.startMinutes(mins, timer.mode);
                      }
                    }}
                    className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Custom
                  </button>
                </div>

                {/* Daily Focus Goal Progress */}
                <div className="border-t border-border pt-3 text-xs">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="font-medium">
                      Daily Goal · {timer.dailyLog.focusedMinutes}m / {timer.dailyLog.goalMinutes}m
                    </span>
                    <span className="text-muted-foreground">{goalPct}%</span>
                  </div>
                  <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all ${
                        custodes ? "bg-[var(--desk-gold)]" : "bg-primary"
                      }`}
                      style={{ width: `${goalPct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                    <span>
                      {timer.dailyLog.completedSittings} sitting
                      {timer.dailyLog.completedSittings === 1 ? "" : "s"} logged
                    </span>
                    <div className="flex items-center gap-1">
                      <span>Target:</span>
                      {GOAL_PRESETS.map((goal) => (
                        <button
                          key={goal}
                          type="button"
                          onClick={() => timer.setGoalMinutes(goal)}
                          className={`rounded px-1.5 py-0.5 ${
                            timer.dailyLog.goalMinutes === goal
                              ? "bg-accent font-medium text-accent-foreground"
                              : "hover:bg-accent/50"
                          }`}
                        >
                          {goal}m
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Today's Pulled Board Cards Queue & Pinned Card */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${custodes ? "custodes-framed" : "shadow-xs"}`}
                aria-label="Today's Board Queue and Pinned Card"
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Pin
                      size={15}
                      className={custodes ? "text-[var(--desk-gold)]" : "text-primary"}
                      aria-hidden="true"
                    />
                    <h2 className={`text-sm font-semibold ${custodes ? "custodes-masthead" : ""}`}>
                      Today&apos;s {boardsLabel} Queue
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickerOpen((open) => !open)}
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus size={12} aria-hidden="true" />
                    {pickerOpen ? "Close Picker" : "Pull Board Cards"}
                  </button>
                </div>

                {/* Active Hero Pinned Card */}
                <div className="mb-3 rounded border border-border bg-background/80 p-2.5 text-xs">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Active Pin
                  </div>
                  {pinnedCard ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        {pinnedCard.priority !== null ? (
                          <FactionSeal paint={paint} label={`#${pinnedCard.priority}`} />
                        ) : null}
                        <span
                          className={`min-w-0 flex-1 truncate font-medium ${
                            pinnedCard.completed_at ? "text-muted-foreground line-through" : ""
                          }`}
                        >
                          {pinnedCard.title}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[11px] text-muted-foreground">
                          {pinnedCard.board_name} · {pinnedCard.lane}
                        </span>
                        <div className="flex items-center gap-1">
                          {!pinnedCard.completed_at ? (
                            <button
                              type="button"
                              disabled={busyCardIds.has(pinnedCard.id)}
                              onClick={() => void completeCard(pinnedCard)}
                              className="rounded border border-border px-2 py-0.5 hover:bg-accent disabled:opacity-40"
                            >
                              Complete
                            </button>
                          ) : (
                            <span className="text-muted-foreground">Done</span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void navigate(
                                `/boards?board=${pinnedCard.board_id}&card=${pinnedCard.id}`,
                              )
                            }
                            className="rounded border border-border px-2 py-0.5 hover:bg-accent"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            aria-label="Unpin card"
                            onClick={() => void pinCard(null)}
                            className="rounded border border-border p-1 hover:bg-accent"
                          >
                            <PinOff size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-muted-foreground">
                      No active card pinned. Pull cards below or pin one to spotlight it here and on
                      Home.
                    </p>
                  )}
                </div>

                {/* Queued Board Cards */}
                {queuedCards.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No extra cards staged for today yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {queuedCards.map((card) => {
                      const busy = busyCardIds.has(card.id);
                      return (
                        <li
                          key={card.id}
                          className="flex flex-col gap-1.5 rounded border border-border/70 bg-background/50 p-2"
                        >
                          <div className="flex items-center gap-1.5">
                            {card.priority !== null ? (
                              <FactionSeal paint={paint} label={`#${card.priority}`} />
                            ) : null}
                            <span
                              className={`min-w-0 flex-1 truncate font-medium ${
                                card.completed_at ? "text-muted-foreground line-through" : ""
                              }`}
                            >
                              {card.title}
                            </span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">
                              {card.board_name}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => void pinCard(card.id)}
                              className="rounded border border-border px-1.5 py-0.5 hover:bg-accent"
                            >
                              Pin
                            </button>
                            {!card.completed_at ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void completeCard(card)}
                                className="rounded border border-border px-1.5 py-0.5 hover:bg-accent disabled:opacity-40"
                              >
                                Complete
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() =>
                                void navigate(`/boards?board=${card.board_id}&card=${card.id}`)
                              }
                              className="rounded border border-border px-1.5 py-0.5 hover:bg-accent"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove "${card.title}" from today's queue`}
                              onClick={() => removeFromTodayQueue(card.id)}
                              className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                            >
                              <X size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Searchable, Board-Filterable Picker */}
                {pickerOpen ? (
                  <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-32 flex-1">
                        <Search
                          size={12}
                          className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <input
                          value={pickerQuery}
                          onChange={(event) => setPickerQuery(event.target.value)}
                          placeholder="Search open cards…"
                          aria-label="Search board cards to pull"
                          className="w-full rounded border border-border bg-background py-1 pl-7 pr-2 text-xs outline-none focus:border-primary"
                        />
                      </div>
                      <select
                        aria-label="Filter board cards by board"
                        value={pickerBoardId ?? ""}
                        onChange={(event) =>
                          setPickerBoardId(event.target.value ? Number(event.target.value) : null)
                        }
                        className="max-w-full rounded border border-border bg-background px-2 py-1 text-xs"
                      >
                        <option value="">All boards</option>
                        {boards.map((board) => (
                          <option key={board.id} value={board.id}>
                            {board.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {pickerCards.length === 0 ? (
                      <p className="text-muted-foreground">No matching open cards found.</p>
                    ) : (
                      <ul className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
                        {pickerCards.map((card) => (
                          <li
                            key={card.id}
                            className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-accent/50"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              {card.priority !== null ? (
                                <FactionSeal paint={paint} label={`#${card.priority}`} />
                              ) : null}
                              <span className="truncate font-medium">{card.title}</span>
                              <span className="shrink-0 text-[10px] text-muted-foreground">
                                {card.board_name}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => addToTodayQueue(card.id)}
                                className="rounded border border-border bg-background px-1.5 py-0.5 hover:bg-accent"
                              >
                                + Queue
                              </button>
                              <button
                                type="button"
                                onClick={() => void pinCard(card.id)}
                                className="rounded border border-border bg-background px-1.5 py-0.5 hover:bg-accent"
                              >
                                Pin
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </section>

              {/* Audio Deck Card (System Media + Ambient Soundscapes) */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${custodes ? "custodes-framed" : "shadow-xs"}`}
                aria-label="Audio Deck"
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Headphones
                      size={16}
                      className={custodes ? "text-[var(--desk-gold)]" : "text-primary"}
                      aria-hidden="true"
                    />
                    <h2 className={`text-sm font-semibold ${custodes ? "custodes-masthead" : ""}`}>
                      Audio Deck
                    </h2>
                  </div>
                  <span className="text-[11px] text-muted-foreground">Also in Status Bar</span>
                </div>

                {/* System Media (MPRIS2) */}
                <div className="mb-3 rounded border border-border bg-background/70 p-2.5 text-xs">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      System Media Player
                    </span>
                    {mediaCtx.media.supported && mediaCtx.media.players.length > 1 ? (
                      <select
                        aria-label="Active system media player"
                        value={activePlayer?.bus_name ?? ""}
                        onChange={(event) => mediaCtx.setPreferredBus(event.target.value)}
                        className="max-w-36 rounded border border-border bg-card px-1.5 py-0.5 text-[11px]"
                      >
                        {mediaCtx.media.players.map((player) => (
                          <option key={player.bus_name} value={player.bus_name}>
                            {player.name}
                          </option>
                        ))}
                      </select>
                    ) : activePlayer ? (
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {activePlayer.name}
                      </span>
                    ) : null}
                  </div>

                  {!mediaCtx.mediaChecked ? (
                    <p className="text-muted-foreground">Checking system media…</p>
                  ) : !mediaCtx.media.supported ? (
                    <p className="text-muted-foreground">
                      System media control available on Linux desktop.
                    </p>
                  ) : !activePlayer ? (
                    <p className="text-muted-foreground">
                      No active media player detected (start Spotify, YouTube, or SciSonic).
                    </p>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {activePlayer.title || activePlayer.name}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {activePlayer.artist || activePlayer.status}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label="Previous track"
                          onClick={() => void mediaCtx.sendMediaAction("previous")}
                          className="rounded border border-border bg-card p-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <SkipBack size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={activePlayer.status === "Playing" ? "Pause" : "Play"}
                          onClick={() => void mediaCtx.sendMediaAction("play-pause")}
                          className="rounded bg-primary p-1.5 text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {activePlayer.status === "Playing" ? (
                            <Pause size={13} aria-hidden="true" />
                          ) : (
                            <Play size={13} aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label="Next track"
                          onClick={() => void mediaCtx.sendMediaAction("next")}
                          className="rounded border border-border bg-card p-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <SkipForward size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Built-in Ambient Soundscapes */}
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Ambient Soundscapes
                    </span>
                    {audio.playing ? (
                      <button
                        type="button"
                        onClick={audio.stopAmbient}
                        className="text-[11px] text-primary hover:underline"
                      >
                        Stop
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {AMBIENT_SOUNDS.map((sound) => {
                      const active = audio.activeSound === sound.id && audio.playing;
                      return (
                        <button
                          key={sound.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => audio.toggleSound(sound.id)}
                          className={`rounded border px-2.5 py-1.5 text-left font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-foreground hover:bg-accent"
                          }`}
                        >
                          {sound.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      aria-label={audio.muted ? "Unmute ambient audio" : "Mute ambient audio"}
                      onClick={audio.toggleMute}
                      className="rounded border border-border bg-background p-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {audio.muted ? (
                        <VolumeX size={13} aria-hidden="true" />
                      ) : (
                        <Volume2 size={13} aria-hidden="true" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      aria-label="Ambient volume"
                      value={Math.round(audio.volume * 100)}
                      onChange={(event) => audio.setVolume(Number(event.target.value) / 100)}
                      className="h-1.5 flex-1 cursor-pointer accent-primary"
                    />
                    <span className="w-8 text-right text-[11px] text-muted-foreground">
                      {audio.muted ? "0%" : `${Math.round(audio.volume * 100)}%`}
                    </span>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </>
      ) : null}
    </main>
  );
}
