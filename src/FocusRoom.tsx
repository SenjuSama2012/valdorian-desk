import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Bell,
  BellOff,
  Bot,
  CalendarRange,
  Check,
  Copy,
  FileText,
  FolderOpen,
  GripVertical,
  Headphones,
  Moon,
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
import { useNavigate, useSearchParams } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { BoardTargetPicker } from "@/boards/BoardTargetPicker";
import { ConfirmDialog } from "./ConfirmDialog";
import { useDeskToast } from "@/components/ui/toast";
import { EntityLinkText } from "@/components/EntityLinkText";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useOpenAgentDrawer, useStoreRefresh } from "./conclave/deskScope";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";
import {
  useDesk,
  errorMessage,
  type BoardCard,
  type BoardGroup,
  type BoardRecord,
  type FocusLineRecord,
} from "./desk";
import { Eagle, FactionEmblem, Spear } from "./emblems";
import {
  FactionCorners,
  FactionCrest,
  FactionDivider,
  FactionSeal,
  FactionWatermark,
  hasFactionSkin,
} from "./faction/FactionSeam";
import { getFactionManifest } from "./faction/registry";
import {
  AMBIENT_SOUNDS,
  customLoopLayerId,
  useAmbientSound,
} from "./focus/ambientAudio";
import { formatAudioTime } from "./focus/audiobookPlayer";
import { AudioDevicePicker } from "./focus/AudioDevicePicker";
import { SystemVolumeSlider } from "./focus/SystemVolumeSlider";
import {
  CHIME_OPTIONS,
  isChimeId,
  playCompletionChime,
  unlockChimeAudio,
} from "./focus/chimes";
import { useFastMediaPolling, useMediaStatus } from "./focus/mediaStatus";
import {
  computeFocusProgressPct,
  filterBoardPickerCards,
  filterFocusLines,
  FOCUS_MODES,
  focusModeOption,
  readTodayQueue,
  reconcileTodayQueue,
  writeTodayQueue,
  type FocusLineFilter,
} from "./focus/focusModel";
import {
  formatCountdown,
  POMODORO_ROUNDS_PER_CYCLE,
  useFocusTimer,
  useFocusTimerControls,
} from "./focus/focusTimer";
import { loadAllBoardsAndCards } from "./desk/boardsCache";
import { FocusTimeline } from "./focus/FocusTimeline";
import { PlanDayModal } from "./focus/PlanDayModal";
import { ShutdownRitualModal } from "./focus/ShutdownRitualModal";
import { collectWeeklyDigest, type WeeklyDigestSummary } from "./desk/weeklyDigest";
import {
  cycleSittingEstimate,
  readFocusEstimates,
  setFocusEstimateEntry,
  writeFocusEstimates,
  type SittingEstimate,
} from "./desk/tierCHelpers";
import { isQuietPaint, useLook, wornName } from "./look";

const GOAL_PRESETS = [60, 120, 180, 240] as const;
const RING_RADIUS = 56;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function safeError(err: unknown): string {
  return sanitizeDiagnosticsText(errorMessage(err));
}

function FocusVigilClockDisplay({
  hasSkin,
  activeModeLabel,
  activeModeDefaultMinutes,
}: {
  hasSkin: boolean;
  activeModeLabel: string;
  activeModeDefaultMinutes: number;
}) {
  const timer = useFocusTimer();
  const isTimerActive = timer.running || timer.paused;
  const isStopwatch = timer.timerKind === "stopwatch";
  const ringProgress = isStopwatch
    ? isTimerActive
      ? (timer.elapsedSec % 60) / 60
      : 1
    : isTimerActive
      ? Math.max(0, Math.min(1, timer.remainingSec / timer.totalSec))
      : 1;
  const ringDashOffset = RING_CIRCUMFERENCE * (1 - ringProgress);
  const displayTime = isStopwatch
    ? formatCountdown(timer.elapsedSec)
    : isTimerActive
      ? formatCountdown(timer.remainingSec)
      : formatCountdown(activeModeDefaultMinutes * 60);
  return (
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
              hasSkin
                ? "text-[var(--desk-ornament)] transition-[stroke-dashoffset] duration-500"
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
              ? activeModeLabel
              : timer.paused
                ? `${activeModeLabel} · Paused`
                : `${activeModeLabel} · Ready`}
          </span>
        </div>
      </div>
    </div>
  );
}

function FocusDailyGoalRing({ hasSkin }: { hasSkin: boolean }) {
  const timer = useFocusTimer();
  const goalPct = computeFocusProgressPct(
    timer.dailyLog.focusedMinutes,
    timer.dailyLog.goalMinutes,
  );
  return (
    <>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-medium">
          Daily Goal · {timer.dailyLog.focusedMinutes}m / {timer.dailyLog.goalMinutes}m
        </span>
        <span className="text-muted-foreground">{goalPct}%</span>
      </div>
      <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full w-full origin-left rounded-full transition-transform ${
            hasSkin ? "bg-[var(--desk-ornament)]" : "bg-primary"
          }`}
          style={{ transform: `scaleX(${Math.max(0, Math.min(100, goalPct)) / 100})` }}
        />
      </div>
    </>
  );
}

export function FocusRoom() {
  const desk = useDesk();
  const { paint, subFaction } = useLook();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const timer = useFocusTimerControls();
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
  const [reorderingLines, setReorderingLines] = useState(false);
  const [draggedLineId, setDraggedLineId] = useState<number | null>(null);
  const [dragOverLineId, setDragOverLineId] = useState<number | null>(null);
  const suppressLineClickUntilRef = useRef(0);

  // Today's Board Queue drag-reorder state
  const [draggedQueueCardId, setDraggedQueueCardId] = useState<number | null>(null);
  const [dragOverQueueCardId, setDragOverQueueCardId] = useState<number | null>(null);
  const suppressQueueClickUntilRef = useRef(0);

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
  const [boardGroups, setBoardGroups] = useState<BoardGroup[]>([]);
  const [allCards, setAllCards] = useState<BoardCard[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerBoardId, setPickerBoardId] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [busyCardIds, setBusyCardIds] = useState<ReadonlySet<number>>(() => new Set());

  // Timer custom minutes & per-task sitting estimates / direct play (#120)
  const [customMinutes, setCustomMinutes] = useState("15");
  const [estimates, setEstimates] = useState<Record<string, SittingEstimate>>(() =>
    readFocusEstimates(),
  );
  const [confirmClearCompleted, setConfirmClearCompleted] = useState(false);

  // Graduate to board state
  const [graduatingId, setGraduatingId] = useState<number | null>(null);
  // Promote Parking Lot line to Board state
  const [promotingLotIndex, setPromotingLotIndex] = useState<number | null>(null);
  const [busyLotIndex, setBusyLotIndex] = useState<number | null>(null);

  // Phase 11: Shutdown Ritual, Plan Day & Weekly Synthesis Digest
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [planDayOpen, setPlanDayOpen] = useState(false);
  const [digestOpen, setDigestOpen] = useState(false);
  const [digestLoading, setDigestLoading] = useState(false);
  const [digestSaving, setDigestSaving] = useState(false);
  const [digestCopied, setDigestCopied] = useState(false);
  const [digestSummary, setDigestSummary] = useState<WeeklyDigestSummary | null>(null);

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
        const [nextLines, nextSitting, boardsSnapshot, nextBoardGroups] = await Promise.all([
          desk.listFocusLines(),
          desk.focusSitting(),
          loadAllBoardsAndCards(desk, { force: silent }),
          desk.listBoardGroups(),
        ]);
        const nextBoards = boardsSnapshot.boards;
        const cardBatches = nextBoards.map((board) => boardsSnapshot.cardsByBoardId.get(board.id) ?? []);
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
        setBoardGroups(nextBoardGroups);
        setAllCards(active);
        setHasLoaded(true);
        setLoadError(null);
      } catch (err: unknown) {
        if (seq !== loadSeqRef.current) {
          return;
        }
        const message = safeError(err);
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
    [desk, pushToast],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useStoreRefresh(() => {
    void loadAll({ silent: true });
  });

  // Sync with DeskStatusBar Focus Sheet widget mutations
  useEffect(() => {
    return desk.subscribe("focus-changed", () => {
      void loadAll({ silent: true });
    });
  }, [desk, loadAll]);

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
  }, [desk]);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditDraft("");
  }, []);

  const closeDigest = useCallback(() => setDigestOpen(false), []);

  const openWeeklyDigest = useCallback(async () => {
    setDigestOpen(true);
    setDigestLoading(true);
    try {
      const summary = await collectWeeklyDigest(desk);
      setDigestSummary(summary);
    } catch (err: unknown) {
      pushToast(safeError(err), "error");
    } finally {
      setDigestLoading(false);
    }
  }, [desk, pushToast]);

  const requestedAction = searchParams.get("action");
  useEffect(() => {
    if (requestedAction !== "weekly-digest") {
      return;
    }
    void openWeeklyDigest();
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("action");
        return next;
      },
      { replace: true },
    );
  }, [openWeeklyDigest, requestedAction, setSearchParams]);

  const digestCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const digestPreviousFocusRef = useRef<HTMLElement | null>(null);

  useDismissLayer("focus-inline-edit", DISMISS_PRIORITY.boardOverlay, editingId !== null, cancelEdit);
  useDismissLayer("focus-weekly-digest", DISMISS_PRIORITY.blockingModal, digestOpen, closeDigest, {
    occludesWebview: true,
  });

  useEffect(() => {
    if (digestOpen) {
      digestPreviousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      digestCloseBtnRef.current?.focus();
    } else if (digestPreviousFocusRef.current) {
      digestPreviousFocusRef.current.focus();
      digestPreviousFocusRef.current = null;
    }
  }, [digestOpen]);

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
  const activeTaskId =
    timer.activeTaskRef?.kind === "focus_line" ? timer.activeTaskRef.id : null;
  const activeTaskLine = useMemo(() => {
    const taskRef = timer.activeTaskRef;
    if (!taskRef || taskRef.kind !== "focus_line") {
      return null;
    }
    return (
      lines.find((l) => l.id === taskRef.id) ?? {
        id: taskRef.id,
        text: taskRef.title,
      }
    );
  }, [timer.activeTaskRef, lines]);

  const manifest = getFactionManifest(paint);
  const hasSkin = hasFactionSkin(paint);
  const quiet = isQuietPaint(paint);
  const activeSubFaction = manifest
    ? (manifest.subFactions.find((opt) => opt.id === subFaction) ?? manifest.subFactions[0])
    : null;
  const focusLabel = wornName("Focus", "focus", paint);
  const boardsLabel = wornName("Boards", "boards", paint);

  const activeModeOpt = focusModeOption(timer.mode);
  const isTimerActive = timer.running || timer.paused;
  const isStopwatch = timer.timerKind === "stopwatch";

  const parkingLotLines = useMemo(() => {
    const rawLines = sitting.split(/\r?\n/);
    const out: Array<{ lineIndex: number; text: string }> = [];
    for (let i = 0; i < rawLines.length; i += 1) {
      const trimmed = (rawLines[i] ?? "").trim();
      if (trimmed.length > 0) {
        out.push({ lineIndex: i, text: trimmed });
      }
    }
    return out;
  }, [sitting]);

  const activePlayer = mediaCtx.activePlayer;
  const mediaLengthSec =
    activePlayer && typeof activePlayer.length_us === "number" && activePlayer.length_us > 0
      ? activePlayer.length_us / 1_000_000
      : null;
  const mediaPositionSec =
    activePlayer && typeof activePlayer.position_us === "number" && activePlayer.position_us >= 0
      ? activePlayer.position_us / 1_000_000
      : 0;
  const mediaProgressPct =
    mediaLengthSec !== null && mediaLengthSec > 0
      ? Math.max(0, Math.min(100, (mediaPositionSec / mediaLengthSec) * 100))
      : 0;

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
    } catch (err: unknown) {
      const message = safeError(err);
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
        timer.clearActiveTaskIfId(updated.id);
      }
    } catch (err: unknown) {
      const message = safeError(err);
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

  function handleCycleEstimate(lineId: number) {
    setEstimates((prev) => {
      const current = Object.prototype.hasOwnProperty.call(prev, String(lineId))
        ? prev[String(lineId)]
        : undefined;
      const nextVal = cycleSittingEstimate(current);
      const updated = setFocusEstimateEntry(prev, lineId, nextVal);
      return writeFocusEstimates(updated);
    });
  }

  function handlePlayTask(line: FocusLineRecord) {
    timer.setActiveTaskRef({ kind: "focus_line", id: line.id, title: line.text });
    if (timer.running) {
      pushToast(`Timer linked to "${line.text}".`, "info");
      return;
    }
    if (timer.paused) {
      timer.resume();
      pushToast(`Resumed sitting for "${line.text}".`, "info");
      return;
    }
    const targetMode = timer.mode === "break" ? "deep-work" : timer.mode;
    if (isStopwatch) {
      timer.startStopwatch(targetMode);
    } else {
      const minutes = timer.mode === "break" ? 25 : activeModeOpt.defaultMinutes;
      timer.startMinutes(minutes, targetMode);
    }
    pushToast(`Started focus sitting for "${line.text}".`, "success");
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
    } catch (err: unknown) {
      const message = safeError(err);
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
      timer.clearActiveTaskIfId(id);
      if (editingId === id) {
        cancelEdit();
      }
    } catch (err: unknown) {
      const message = safeError(err);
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
        timer.clearActiveTaskIfId(line.id);
      }
      pushToast(
        `Cleared ${deletedCount} completed item${deletedCount === 1 ? "" : "s"}.`,
        "success",
      );
    } catch (err: unknown) {
      const message = safeError(err);
      setActionError(message);
      pushToast(message, "error");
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
          setActionError(`Could not save sitting notes: ${safeError(err)}`);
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
      const message = safeError(err);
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

  async function reorderLinesByIds(sourceId: number, targetId: number) {
    if (sourceId === targetId || reorderingLines) {
      return;
    }
    const fromIdx = lines.findIndex((item) => item.id === sourceId);
    const toIdx = lines.findIndex((item) => item.id === targetId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) {
      return;
    }
    const previousLines = lines;
    const nextLines = [...lines];
    const [moved] = nextLines.splice(fromIdx, 1);
    if (!moved) {
      return;
    }
    nextLines.splice(toIdx, 0, moved);
    const nextIds = nextLines.map((item) => item.id);

    setActionError(null);
    setReorderingLines(true);
    setLines(nextLines);
    try {
      const saved = await desk.reorderFocusLines(nextIds);
      setLines(saved);
    } catch (err: unknown) {
      setLines(previousLines);
      const message = safeError(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setReorderingLines(false);
    }
  }

  function nudgeFocusLine(lineId: number, delta: -1 | 1) {
    const idx = visibleLines.findIndex((item) => item.id === lineId);
    if (idx < 0) {
      return;
    }
    const target = visibleLines[idx + delta];
    if (!target) {
      return;
    }
    void reorderLinesByIds(lineId, target.id);
  }

  function reorderTodayQueueByIds(sourceCardId: number, targetCardId: number) {
    if (sourceCardId === targetCardId) {
      return;
    }
    const visibleIds = queuedCards.map((card) => card.id);
    const fromIdx = visibleIds.indexOf(sourceCardId);
    const toIdx = visibleIds.indexOf(targetCardId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) {
      return;
    }
    const reorderedVisible = [...visibleIds];
    const [moved] = reorderedVisible.splice(fromIdx, 1);
    if (moved === undefined) {
      return;
    }
    reorderedVisible.splice(toIdx, 0, moved);
    const visibleSet = new Set(reorderedVisible);
    const nextIds = [
      ...reorderedVisible,
      ...todayQueueIds.filter((id) => !visibleSet.has(id)),
    ];
    setTodayQueueIds(nextIds);
    writeTodayQueue(nextIds);
  }

  function nudgeTodayQueueCard(cardId: number, delta: -1 | 1) {
    const idx = queuedCards.findIndex((card) => card.id === cardId);
    if (idx < 0) {
      return;
    }
    const target = queuedCards[idx + delta];
    if (!target) {
      return;
    }
    reorderTodayQueueByIds(cardId, target.id);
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
      const message = safeError(err);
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
    setGraduatingId((current) => (current === lineId ? null : lineId));
  }

  function removeParkingLotLine(lineIndex: number) {
    const rawLines = sitting.split(/\r?\n/);
    if (lineIndex < 0 || lineIndex >= rawLines.length) {
      return;
    }
    rawLines.splice(lineIndex, 1);
    updateSitting(rawLines.join("\n"));
  }

  async function promoteLotLineToTodo(lineIndex: number, text: string) {
    if (busyLotIndex !== null) {
      return;
    }
    setBusyLotIndex(lineIndex);
    setActionError(null);
    try {
      const created = await desk.addFocusLine(text);
      setLines((current) => [created, ...current]);
      removeParkingLotLine(lineIndex);
      if (promotingLotIndex === lineIndex) {
        setPromotingLotIndex(null);
      }
      pushToast("Promoted note to Focus To-Do.", "success");
    } catch (err: unknown) {
      const message = safeError(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyLotIndex(null);
    }
  }

  async function promoteLotLineToBoard(
    lineIndex: number,
    text: string,
    targetBoardId: number,
    targetColumnId: number,
  ) {
    if (busyLotIndex !== null) {
      return;
    }
    setBusyLotIndex(lineIndex);
    setActionError(null);
    try {
      await desk.addBoardCard(targetBoardId, targetColumnId, text);
      removeParkingLotLine(lineIndex);
      setPromotingLotIndex(null);
      pushToast("Promoted note to Board card.", "success");
    } catch (err: unknown) {
      const message = safeError(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyLotIndex(null);
    }
  }

  async function confirmGraduate(targetBoardId: number, targetColumnId: number) {
    if (graduatingId === null) {
      return;
    }
    setActionError(null);
    try {
      const card = await desk.graduateFocusLine(graduatingId, targetBoardId, targetColumnId);
      setLines((current) =>
        current.map((item) => (item.id === graduatingId ? { ...item, done: true } : item)),
      );
      setGraduatingId(null);
      pushToast(`Graduated to "${card.board_name}".`, "success");
    } catch (err: unknown) {
      const message = safeError(err);
      setActionError(message);
      pushToast(message, "error");
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 p-4 sm:p-6">
      {/* Dual-Register Masthead */}
      <header
        className={`relative overflow-hidden flex flex-wrap items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-4 py-3.5 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
      >
        <FactionCorners paint={paint} />
        <FactionWatermark paint={paint} roomId="focus" />
        <div className="relative z-10 flex min-w-0 items-center gap-3">
          {hasSkin ? (
            <FactionCrest paint={paint} className="h-8 w-8 shrink-0 text-[var(--desk-ornament)]" />
          ) : !quiet ? (
            <FactionEmblem paint={paint} className="h-6 w-6 shrink-0 text-[var(--mark)]" />
          ) : (
            <Sparkles size={20} className="shrink-0 text-primary" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                className={`truncate text-lg font-semibold tracking-tight ${hasSkin ? "faction-masthead text-xl" : ""}`}
              >
                {quiet ? "Focus · Daily Launchpad" : focusLabel}
              </h1>
              {activeSubFaction ? (
                <span className="inline-flex items-center rounded border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--desk-cloth-ink)]">
                  {activeSubFaction.label}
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded border border-primary/50 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setPlanDayOpen(true)}
          >
            <Sparkles size={13} aria-hidden="true" />
            Plan Day with Agent
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setShutdownOpen(true)}
          >
            <Moon size={13} aria-hidden="true" />
            Shutdown Ritual
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => void openWeeklyDigest()}
          >
            <CalendarRange size={13} aria-hidden="true" />
            Weekly Digest
          </button>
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
        </div>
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
        <div
          className="grid grid-cols-1 gap-5 lg:grid-cols-12 xl:grid-cols-12"
          aria-label="Loading Focus studio"
        >
          <div className="flex flex-col gap-5 lg:col-span-6 xl:col-span-4">
            <Skeleton className="h-72 w-full rounded-[var(--desk-radius)]" />
            <Skeleton className="h-44 w-full rounded-[var(--desk-radius)]" />
          </div>
          <div className="flex flex-col gap-5 lg:col-span-6 xl:col-span-4">
            <Skeleton className="h-64 w-full rounded-[var(--desk-radius)]" />
            <Skeleton className="h-48 w-full rounded-[var(--desk-radius)]" />
          </div>
          <div className="flex flex-col gap-5 lg:col-span-12 xl:col-span-4">
            <Skeleton className="h-56 w-full rounded-[var(--desk-radius)]" />
          </div>
        </div>
      ) : hasLoaded ? (
        <>
          {hasSkin ? <FactionDivider paint={paint} /> : null}

          <FocusTimeline faction={hasSkin} />

          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 xl:grid-cols-12">
            {/* Column 1: Daily Vigil Sheet + Scratchpad Notes */}
            <div className="flex flex-col gap-5 lg:col-span-6 xl:col-span-4">
              {/* Daily Focus To-Do Sheet */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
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
                    <h2 className={`text-base font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
                      {hasSkin ? "Daily Vigil Sheet" : "Today's Focus Sheet"}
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
                        onClick={() => setConfirmClearCompleted(true)}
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
                    {visibleLines.map((line, visibleIdx) => {
                      const busy = busyLineIds.has(line.id);
                      const celebrating = celebratingIds.has(line.id);
                      const isEditing = editingId === line.id;
                      const isLinkedTask = activeTaskId === line.id;
                      const isDragging = draggedLineId === line.id;
                      const isDragOver = dragOverLineId === line.id && draggedLineId !== line.id;
                      const estimate = Object.prototype.hasOwnProperty.call(
                        estimates,
                        String(line.id),
                      )
                        ? estimates[String(line.id)]
                        : undefined;
                      return (
                        <li
                          key={line.id}
                          draggable={!isEditing && !busy && !reorderingLines}
                          onDragStart={(event) => {
                            if (isEditing || busy || reorderingLines) {
                              event.preventDefault();
                              return;
                            }
                            event.dataTransfer.setData("text/plain", `focus-line:${line.id}`);
                            event.dataTransfer.effectAllowed = "move";
                            setDraggedLineId(line.id);
                          }}
                          onDragOver={(event) => {
                            if (draggedLineId === null || draggedLineId === line.id) {
                              return;
                            }
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                            setDragOverLineId(line.id);
                          }}
                          onDragLeave={() => {
                            setDragOverLineId((cur) => (cur === line.id ? null : cur));
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            const raw = event.dataTransfer.getData("text/plain");
                            const parsedId = raw.startsWith("focus-line:")
                              ? Number(raw.slice("focus-line:".length))
                              : draggedLineId;
                            setDraggedLineId(null);
                            setDragOverLineId(null);
                            suppressLineClickUntilRef.current = Date.now() + 250;
                            if (
                              parsedId !== null &&
                              Number.isInteger(parsedId) &&
                              parsedId !== line.id
                            ) {
                              void reorderLinesByIds(parsedId, line.id);
                            }
                          }}
                          onDragEnd={() => {
                            setDraggedLineId(null);
                            setDragOverLineId(null);
                            suppressLineClickUntilRef.current = Date.now() + 250;
                          }}
                          className={`flex flex-col gap-2 rounded border px-2.5 py-2 text-sm transition-colors ${
                            isDragOver
                              ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                              : isLinkedTask
                                ? "border-primary/60 bg-primary/5"
                                : "border-border/70 bg-background/60"
                          } ${isDragging ? "opacity-50" : ""} ${celebrating ? "focus-celebrate" : ""}`}
                        >
                          <div className="flex items-center gap-2">
                          {!isEditing ? (
                            <span
                              title="Drag to reorder"
                              aria-hidden="true"
                              className="cursor-grab text-muted-foreground/60 hover:text-muted-foreground active:cursor-grabbing"
                            >
                              <GripVertical size={13} />
                            </span>
                          ) : null}
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={line.done}
                            aria-label={
                              line.done
                                ? `Mark "${line.text}" open`
                                : `Mark "${line.text}" complete`
                            }
                            onClick={() => {
                              if (Date.now() < suppressLineClickUntilRef.current) return;
                              void toggleLine(line);
                            }}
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
                                onDoubleClick={() => {
                                  if (Date.now() < suppressLineClickUntilRef.current) return;
                                  startEdit(line);
                                }}
                                className={`min-w-0 flex-1 break-words ${
                                  line.done ? "text-muted-foreground line-through" : ""
                                }`}
                              >
                                <EntityLinkText text={line.text} />
                              </span>
                              <div className="flex shrink-0 items-center gap-0.5">
                                {visibleLines.length > 1 ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={reorderingLines || busy || visibleIdx === 0}
                                      title="Move line up"
                                      aria-label={`Move "${line.text}" up`}
                                      onClick={() => nudgeFocusLine(line.id, -1)}
                                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                                    >
                                      <ArrowUp size={12} aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={
                                        reorderingLines || busy || visibleIdx === visibleLines.length - 1
                                      }
                                      title="Move line down"
                                      aria-label={`Move "${line.text}" down`}
                                      onClick={() => nudgeFocusLine(line.id, 1)}
                                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                                    >
                                      <ArrowDown size={12} aria-hidden="true" />
                                    </button>
                                  </>
                                ) : null}
                                <button
                                  type="button"
                                  title={
                                    estimate !== undefined
                                      ? `Estimated sittings: ${estimate}× 25m (click to cycle)`
                                      : "Set sitting estimate (click to cycle)"
                                  }
                                  aria-label={
                                    estimate !== undefined
                                      ? `Sitting estimate ${estimate} times 25 minutes for ${line.text}`
                                      : `Set sitting estimate for ${line.text}`
                                  }
                                  onClick={() => {
                                    if (Date.now() < suppressLineClickUntilRef.current) return;
                                    handleCycleEstimate(line.id);
                                  }}
                                  className={`min-w-7 rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                    estimate !== undefined
                                      ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                                      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                                  }`}
                                >
                                  {estimate !== undefined ? `${estimate}×` : "—"}
                                </button>
                                {!line.done ? (
                                  <button
                                    type="button"
                                    title={
                                      isLinkedTask && timer.running
                                        ? "Linked to active timer"
                                        : timer.running
                                          ? `Link running timer to "${line.text}"`
                                          : `Start focus sitting for "${line.text}"`
                                    }
                                    aria-label={`Play focus timer for "${line.text}"`}
                                    onClick={() => {
                                      if (Date.now() < suppressLineClickUntilRef.current) return;
                                      handlePlayTask(line);
                                    }}
                                    className={`rounded border p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                      isLinkedTask && isTimerActive
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-border bg-background text-muted-foreground hover:border-primary hover:text-primary"
                                    }`}
                                  >
                                    <Play size={12} aria-hidden="true" />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  title="Edit line"
                                  aria-label={`Edit "${line.text}"`}
                                  onClick={() => {
                                    if (Date.now() < suppressLineClickUntilRef.current) return;
                                    startEdit(line);
                                  }}
                                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                </button>
                                {!line.done && boards.length > 0 ? (
                                  <button
                                    type="button"
                                    title={`Graduate to ${boardsLabel}`}
                                    aria-label={`Graduate "${line.text}" to ${boardsLabel}`}
                                    onClick={() => {
                                      if (Date.now() < suppressLineClickUntilRef.current) return;
                                      openGraduate(line.id);
                                    }}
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
                                  onClick={() => {
                                    if (Date.now() < suppressLineClickUntilRef.current) return;
                                    void removeLine(line.id);
                                  }}
                                  className="rounded p-1 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                </button>
                              </div>
                            </>
                          )}
                          </div>
                          {graduatingId === line.id ? (
                            <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2 text-xs">
                              <span className="font-medium">Graduate to {boardsLabel}:</span>
                              <BoardTargetPicker
                                key={graduatingId}
                                boards={boards}
                                groups={boardGroups}
                                layout="inline"
                                boardAriaLabel="Board for graduated line"
                                columnAriaLabel="Column for graduated line"
                                submitLabel="Move"
                                onSubmit={(boardId, columnId) => confirmGraduate(boardId, columnId)}
                                onError={(msg) => setActionError(`Could not load columns: ${msg}`)}
                              />
                              <button
                                type="button"
                                className="rounded border border-border px-2 py-1 hover:bg-accent"
                                onClick={() => setGraduatingId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Sitting Notes / Distraction Parking Lot */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                aria-label="Sitting notes and distraction parking lot"
              >
                <FactionCorners paint={paint} />
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="focus-sitting"
                    className={`text-sm font-semibold ${hasSkin ? "faction-masthead" : ""}`}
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

                {/* Promote Parking Lot Lines Strip */}
                {parkingLotLines.length > 0 ? (
                  <div className="mt-2.5 space-y-1.5 border-t border-border/70 pt-2 text-xs">
                    <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <span>Promote Parked Lines</span>
                      <span>{parkingLotLines.length}</span>
                    </div>
                    <ul className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                      {parkingLotLines.map((item) => {
                        const busy = busyLotIndex === item.lineIndex;
                        const pickingBoard = promotingLotIndex === item.lineIndex;
                        return (
                          <li
                            key={`${item.lineIndex}-${item.text}`}
                            className="space-y-1.5 rounded border border-border/60 bg-background/60 px-2 py-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="min-w-0 flex-1 truncate text-foreground">
                                {item.text}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void promoteLotLineToTodo(item.lineIndex, item.text)}
                                  className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent disabled:opacity-40"
                                >
                                  → To-Do
                                </button>
                                {boards.length > 0 ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      setPromotingLotIndex((cur) =>
                                        cur === item.lineIndex ? null : item.lineIndex,
                                      )
                                    }
                                    className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium hover:bg-accent disabled:opacity-40"
                                  >
                                    → Board
                                  </button>
                                ) : null}
                              </div>
                            </div>
                            {pickingBoard ? (
                              <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-1.5">
                                <BoardTargetPicker
                                  boards={boards}
                                  groups={boardGroups}
                                  layout="inline"
                                  boardAriaLabel="Board for parked line"
                                  columnAriaLabel="Column for parked line"
                                  submitLabel="Create"
                                  onSubmit={(bId, cId) =>
                                    promoteLotLineToBoard(item.lineIndex, item.text, bId, cId)
                                  }
                                  onError={(msg) => setActionError(`Could not load columns: ${msg}`)}
                                />
                                <button
                                  type="button"
                                  onClick={() => setPromotingLotIndex(null)}
                                  className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </section>
            </div>

            {/* Column 2: Vigil Timer Studio + Pinned Board Queue */}
            <div className="flex flex-col gap-5 lg:col-span-6 xl:col-span-4">
              {/* Vigil Timer Studio */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                aria-label="Vigil Timer Studio"
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Timer
                      size={16}
                      className={hasSkin ? "text-[var(--desk-ornament)]" : "text-primary"}
                      aria-hidden="true"
                    />
                    <h2 className={`text-base font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
                      {hasSkin ? "Vigil Timer" : "Focus Timer"}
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

                {/* Timer Kind Toggle (Countdown vs Flow Stopwatch) */}
                <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px]">
                  <div
                    className="inline-flex rounded border border-border bg-background p-0.5"
                    role="group"
                    aria-label="Timer style"
                  >
                    <button
                      type="button"
                      disabled={isTimerActive}
                      aria-pressed={!isStopwatch}
                      onClick={() => timer.setTimerKind("countdown")}
                      className={`rounded px-2 py-0.5 font-medium transition-colors disabled:opacity-50 ${
                        !isStopwatch
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Countdown
                    </button>
                    <button
                      type="button"
                      disabled={isTimerActive}
                      aria-pressed={isStopwatch}
                      onClick={() => timer.setTimerKind("stopwatch")}
                      className={`rounded px-2 py-0.5 font-medium transition-colors disabled:opacity-50 ${
                        isStopwatch
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Flow Stopwatch
                    </button>
                  </div>
                  {!isStopwatch && timer.autoCyclePomodoro ? (
                    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
                      Round {timer.pomodoroRound} of {POMODORO_ROUNDS_PER_CYCLE}
                    </span>
                  ) : null}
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

                {/* Active Linked Task Pill (#120) */}
                {activeTaskLine ? (
                  <div className="mb-3 flex items-center justify-between gap-2 rounded border border-primary/35 bg-primary/10 px-2.5 py-1.5 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Play size={11} className="shrink-0 text-primary" aria-hidden="true" />
                      <span className="truncate font-medium text-foreground">
                        {activeTaskLine.text}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label="Unlink active focus task"
                      onClick={() => timer.setActiveTaskRef(null)}
                      className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                {/* SVG Circular Progress Ring */}
                <FocusVigilClockDisplay
                  hasSkin={hasSkin}
                  activeModeLabel={activeModeOpt.label}
                  activeModeDefaultMinutes={activeModeOpt.defaultMinutes}
                />

                {/* Primary Controls */}
                <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
                  {!isTimerActive ? (
                    <button
                      type="button"
                      onClick={() =>
                        isStopwatch
                          ? timer.startStopwatch(timer.mode)
                          : timer.startMinutes(activeModeOpt.defaultMinutes, timer.mode)
                      }
                      className="inline-flex items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Play size={13} aria-hidden="true" />
                      {isStopwatch ? "Start Flow" : `Start ${activeModeOpt.defaultMinutes}m`}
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
                  {isTimerActive && isStopwatch ? (
                    <button
                      type="button"
                      onClick={timer.stopAndLog}
                      className="inline-flex items-center gap-1 rounded border border-primary/50 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Check size={12} aria-hidden="true" />
                      Finish &amp; Log
                    </button>
                  ) : null}
                  {isTimerActive ? (
                    <button
                      type="button"
                      onClick={timer.reset}
                      className="inline-flex items-center gap-1 rounded border border-border bg-background px-3 py-1.5 text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      {isStopwatch ? "Discard" : "Reset"}
                    </button>
                  ) : null}
                </div>

                {/* Quick Presets & Custom Duration (Countdown only) */}
                {!isStopwatch ? (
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
                ) : null}

                {/* Pomodoro Auto-Cycle & Zen Lock Toggles */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 bg-background/60 px-2.5 py-1.5 text-[11px]">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={timer.autoCyclePomodoro}
                      onChange={(e) => timer.setAutoCyclePomodoro(e.target.checked)}
                      className="accent-primary"
                    />
                    <span>Auto-cycle Pomodoro</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={timer.zenLockEnabled}
                      onChange={(e) => timer.setZenLockEnabled(e.target.checked)}
                      className="accent-primary"
                    />
                    <span>Auto-collapse sidebar on Start</span>
                  </label>
                </div>

                {/* Daily Focus Goal Progress */}
                <div className="border-t border-border pt-3 text-xs">
                  <FocusDailyGoalRing hasSkin={hasSkin} />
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
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                aria-label="Today's Board Queue and Pinned Card"
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Pin
                      size={15}
                      className={hasSkin ? "text-[var(--desk-ornament)]" : "text-primary"}
                      aria-hidden="true"
                    />
                    <h2 className={`text-sm font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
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
                    {queuedCards.map((card, queueIdx) => {
                      const busy = busyCardIds.has(card.id);
                      const isDragging = draggedQueueCardId === card.id;
                      const isDragOver =
                        dragOverQueueCardId === card.id && draggedQueueCardId !== card.id;
                      return (
                        <li
                          key={card.id}
                          draggable={!busy}
                          onDragStart={(event) => {
                            if (busy) {
                              event.preventDefault();
                              return;
                            }
                            event.dataTransfer.setData("text/plain", `focus-queue:${card.id}`);
                            event.dataTransfer.effectAllowed = "move";
                            setDraggedQueueCardId(card.id);
                          }}
                          onDragOver={(event) => {
                            if (draggedQueueCardId === null || draggedQueueCardId === card.id) {
                              return;
                            }
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                            setDragOverQueueCardId(card.id);
                          }}
                          onDragLeave={() => {
                            setDragOverQueueCardId((cur) => (cur === card.id ? null : cur));
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            const raw = event.dataTransfer.getData("text/plain");
                            const parsedId = raw.startsWith("focus-queue:")
                              ? Number(raw.slice("focus-queue:".length))
                              : draggedQueueCardId;
                            setDraggedQueueCardId(null);
                            setDragOverQueueCardId(null);
                            suppressQueueClickUntilRef.current = Date.now() + 250;
                            if (
                              parsedId !== null &&
                              Number.isInteger(parsedId) &&
                              parsedId !== card.id
                            ) {
                              reorderTodayQueueByIds(parsedId, card.id);
                            }
                          }}
                          onDragEnd={() => {
                            setDraggedQueueCardId(null);
                            setDragOverQueueCardId(null);
                            suppressQueueClickUntilRef.current = Date.now() + 250;
                          }}
                          className={`flex flex-col gap-1.5 rounded border p-2 transition-colors ${
                            isDragOver
                              ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                              : "border-border/70 bg-background/50"
                          } ${isDragging ? "opacity-50" : ""}`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span
                              title="Drag to reorder"
                              aria-hidden="true"
                              className="cursor-grab text-muted-foreground/60 hover:text-muted-foreground active:cursor-grabbing"
                            >
                              <GripVertical size={12} />
                            </span>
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
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <div className="flex items-center gap-0.5">
                              {queuedCards.length > 1 ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy || queueIdx === 0}
                                    title="Move card up in queue"
                                    aria-label={`Move "${card.title}" up in today's queue`}
                                    onClick={() => nudgeTodayQueueCard(card.id, -1)}
                                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                                  >
                                    <ArrowUp size={12} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy || queueIdx === queuedCards.length - 1}
                                    title="Move card down in queue"
                                    aria-label={`Move "${card.title}" down in today's queue`}
                                    onClick={() => nudgeTodayQueueCard(card.id, 1)}
                                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                                  >
                                    <ArrowDown size={12} aria-hidden="true" />
                                  </button>
                                </>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (Date.now() < suppressQueueClickUntilRef.current) return;
                                  void pinCard(card.id);
                                }}
                                className="rounded border border-border px-1.5 py-0.5 hover:bg-accent"
                              >
                                Pin
                              </button>
                              {!card.completed_at ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    if (Date.now() < suppressQueueClickUntilRef.current) return;
                                    void completeCard(card);
                                  }}
                                  className="rounded border border-border px-1.5 py-0.5 hover:bg-accent disabled:opacity-40"
                                >
                                  Complete
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => {
                                  if (Date.now() < suppressQueueClickUntilRef.current) return;
                                  void navigate(`/boards?board=${card.board_id}&card=${card.id}`);
                                }}
                                className="rounded border border-border px-1.5 py-0.5 hover:bg-accent"
                              >
                                Open
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove "${card.title}" from today's queue`}
                                onClick={() => {
                                  if (Date.now() < suppressQueueClickUntilRef.current) return;
                                  removeFromTodayQueue(card.id);
                                }}
                                className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                              >
                                <X size={12} aria-hidden="true" />
                              </button>
                            </div>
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
            </div>

            {/* Column 3: System Media & Ambient Audio Deck */}
            <div className="flex flex-col gap-5 lg:col-span-12 xl:col-span-4">
              {/* Audio Deck Card (System Media + Ambient Soundscapes) */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                aria-label="Audio Deck"
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Headphones
                      size={16}
                      className={hasSkin ? "text-[var(--desk-ornament)]" : "text-primary"}
                      aria-hidden="true"
                    />
                    <h2 className={`text-sm font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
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
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2.5">
                        {activePlayer.art_url ? (
                          <img
                            src={activePlayer.art_url}
                            alt=""
                            className="h-10 w-10 shrink-0 rounded border border-border object-cover"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="desk-marquee-viewport font-medium">
                            <span
                              className={
                                (activePlayer.title || activePlayer.name).length > 26
                                  ? "desk-marquee-track"
                                  : "block truncate"
                              }
                            >
                              {activePlayer.title || activePlayer.name}
                            </span>
                          </div>
                          <div className="desk-marquee-viewport text-[11px] text-muted-foreground">
                            <span
                              className={
                                (activePlayer.artist || activePlayer.status).length > 28
                                  ? "desk-marquee-track"
                                  : "block truncate"
                              }
                            >
                              {activePlayer.artist || activePlayer.status}
                            </span>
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
                      {mediaLengthSec !== null ? (
                        <div className="space-y-1">
                          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full w-full origin-left transition-transform ${
                                hasSkin
                                  ? "bg-[linear-gradient(90deg,var(--desk-ornament),var(--desk-accent))]"
                                  : "bg-primary"
                              }`}
                              style={{ transform: `scaleX(${Math.max(0, Math.min(100, mediaProgressPct)) / 100})` }}
                            />
                          </div>
                          <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                            <span>{formatAudioTime(mediaPositionSec)}</span>
                            <span>{formatAudioTime(mediaLengthSec)}</span>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* PipeWire System Master Volume (Linux) */}
                  {mediaCtx.systemVolume.supported ? (
                    <div className="mt-2">
                      <SystemVolumeSlider
                        volume={mediaCtx.systemVolume.volume}
                        muted={mediaCtx.systemVolume.muted}
                        onCommitVolume={mediaCtx.setSystemVolume}
                        onToggleMute={mediaCtx.toggleSystemMute}
                        onDragStateChange={mediaCtx.setVolumeDragging}
                      />
                    </div>
                  ) : null}

                  <AudioDevicePicker />
                </div>

                {/* Multi-Layer Ambient Mixer */}
                <div className="rounded border border-border/70 bg-background/60 p-2.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Ambient Mixer
                      </span>
                      {audio.isDucked ? (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          Ducked
                        </span>
                      ) : null}
                    </div>
                    {audio.playing ? (
                      <button
                        type="button"
                        onClick={audio.stopAmbient}
                        className="text-[11px] text-primary hover:underline"
                      >
                        Stop All
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {AMBIENT_SOUNDS.map((sound) => {
                      const layer = audio.layers[sound.id];
                      const active = layer?.active === true;
                      const layerVol = layer?.volume ?? 0.7;
                      return (
                        <div
                          key={sound.id}
                          className={`rounded border p-1.5 transition-colors ${
                            active
                              ? hasSkin
                                ? "border-[var(--desk-ornament)] bg-[var(--desk-accent-soft)]"
                                : "border-primary bg-primary/10"
                              : "border-border bg-background"
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => audio.toggleLayer(sound.id)}
                            className="flex w-full items-center justify-between gap-1 text-left font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="truncate">{sound.label}</span>
                            {active ? (
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                  hasSkin ? "bg-[var(--desk-ornament)]" : "bg-primary"
                                }`}
                              />
                            ) : null}
                          </button>
                          {active ? (
                            <input
                              type="range"
                              min={0}
                              max={100}
                              aria-label={`${sound.label} volume`}
                              value={Math.round(layerVol * 100)}
                              onChange={(event) =>
                                audio.setLayerVolume(sound.id, Number(event.target.value) / 100)
                              }
                              className="mt-1.5 h-1 w-full cursor-pointer accent-primary"
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  {/* Custom Local Ambient Loops */}
                  <div className="space-y-1.5 rounded border border-border/70 bg-background/50 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Local Loops ({audio.customLoops.length})
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void audio.refreshCustomLoops()}
                          title="Refresh local loops"
                          aria-label="Refresh local loops"
                          className="rounded border border-border bg-card p-1 hover:bg-accent"
                        >
                          <RefreshCw size={11} aria-hidden="true" />
                        </button>
                        {desk.isDesktop ? (
                          <button
                            type="button"
                            onClick={() =>
                              void desk.openAmbientLoopsFolder().catch((err: unknown) => {
                                pushToast(safeError(err), "error");
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] hover:bg-accent"
                          >
                            <FolderOpen size={11} aria-hidden="true" />
                            Open Folder
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {audio.customLoops.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground">
                        Drop .ogg, .mp3, .flac, or .wav loops into the ambient folder to blend them.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-1">
                        {audio.customLoops.map((loop) => {
                          const id = customLoopLayerId(loop.filename);
                          const layer = audio.layers[id];
                          const active = layer?.active === true;
                          const layerVol = layer?.volume ?? 0.7;
                          return (
                            <div
                              key={loop.filename}
                              className={`flex items-center gap-2 rounded border px-2 py-1 ${
                                active
                                  ? hasSkin
                                    ? "border-[var(--desk-ornament)] bg-[var(--desk-accent-soft)]"
                                    : "border-primary bg-primary/10"
                                  : "border-border bg-background"
                              }`}
                            >
                              <button
                                type="button"
                                aria-pressed={active}
                                onClick={() => audio.toggleLayer(id)}
                                className="min-w-0 flex-1 truncate text-left font-medium"
                              >
                                {loop.label}
                              </button>
                              {active ? (
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  aria-label={`${loop.label} volume`}
                                  value={Math.round(layerVol * 100)}
                                  onChange={(event) =>
                                    audio.setLayerVolume(id, Number(event.target.value) / 100)
                                  }
                                  className="h-1 w-20 cursor-pointer accent-primary"
                                />
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Master Ambient Volume */}
                  <div className="flex items-center gap-2 pt-0.5">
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
                      aria-label="Ambient master volume"
                      value={Math.round(audio.volume * 100)}
                      onChange={(event) => audio.setVolume(Number(event.target.value) / 100)}
                      className="h-1.5 flex-1 cursor-pointer accent-primary"
                    />
                    <span className="w-8 text-right text-[11px] text-muted-foreground">
                      {audio.muted ? "0%" : `${Math.round(audio.volume * 100)}%`}
                    </span>
                  </div>

                  {/* Auto-Duck, Auto-Pause & Chime Selector */}
                  <div className="space-y-1.5 border-t border-border/70 pt-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={audio.autoDuck}
                          onChange={(e) => audio.setAutoDuck(e.target.checked)}
                          className="accent-primary"
                        />
                        <span>Auto-duck on media/audio</span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={audio.autoPauseOnBreak}
                          onChange={(e) => audio.setAutoPauseOnBreak(e.target.checked)}
                          className="accent-primary"
                        />
                        <span>Auto-pause on break</span>
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="focus-chime-select" className="text-muted-foreground">
                        Completion chime
                      </label>
                      <div className="flex items-center gap-1">
                        <select
                          id="focus-chime-select"
                          value={timer.chimeId}
                          onChange={(e) => {
                            if (isChimeId(e.target.value)) {
                              timer.setChimeId(e.target.value);
                            }
                          }}
                          className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px]"
                        >
                          {CHIME_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={timer.chimeId === "silent"}
                          onClick={() => {
                            void unlockChimeAudio();
                            void playCompletionChime(timer.chimeId);
                          }}
                          className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent disabled:opacity-40"
                        >
                          Preview
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </>
      ) : null}

      <PlanDayModal
        open={planDayOpen}
        onClose={() => setPlanDayOpen(false)}
        lines={lines}
        cards={allCards}
        boards={boards}
        boardGroups={boardGroups}
        onFocusLineAdded={(created) => {
          setLines((current) => [created, ...current]);
          if (filter === "done") {
            setFilter("open");
          }
        }}
        onBoardCardAdded={() => {
          void loadAll({ silent: true });
        }}
      />

      <ShutdownRitualModal
        open={shutdownOpen}
        onClose={() => setShutdownOpen(false)}
        lines={lines}
        allCards={allCards}
        todayQueueIds={todayQueueIds}
        onQueueUpdated={setTodayQueueIds}
      />

      {digestOpen
        ? createPortal(
            <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeDigest();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Weekly Synthesis Digest"
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-2xl"
          >
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <CalendarRange size={15} className="text-primary" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-foreground">Weekly Synthesis Digest</h2>
              </div>
              <button
                ref={digestCloseBtnRef}
                type="button"
                aria-label="Close Weekly Digest"
                onClick={closeDigest}
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {digestLoading ? (
                <p className="text-muted-foreground">Computing 7-day synthesis…</p>
              ) : digestSummary ? (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded border border-border bg-background/60 p-2.5">
                      <div className="text-[10px] text-muted-foreground">Focused</div>
                      <div className="text-base font-semibold text-foreground">
                        {digestSummary.focusedHours}h
                      </div>
                    </div>
                    <div className="rounded border border-border bg-background/60 p-2.5">
                      <div className="text-[10px] text-muted-foreground">Cards Done</div>
                      <div className="text-base font-semibold text-foreground">
                        {digestSummary.completedCards.length}
                      </div>
                    </div>
                    <div className="rounded border border-border bg-background/60 p-2.5">
                      <div className="text-[10px] text-muted-foreground">Reading Sittings</div>
                      <div className="text-base font-semibold text-foreground">
                        {digestSummary.readingSittingsCount}
                      </div>
                    </div>
                    <div className="rounded border border-border bg-background/60 p-2.5">
                      <div className="text-[10px] text-muted-foreground">Mastery Reviewed</div>
                      <div className="text-base font-semibold text-foreground">
                        {digestSummary.masteryReviewedCount}
                      </div>
                    </div>
                  </div>
                  <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded border border-border bg-background/70 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                    {digestSummary.markdown}
                  </pre>
                </>
              ) : (
                <p className="text-muted-foreground">No digest data available.</p>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 text-xs">
              <button
                type="button"
                disabled={!digestSummary}
                onClick={() => {
                  if (!digestSummary) return;
                  void navigator.clipboard
                    .writeText(digestSummary.markdown)
                    .then(() => {
                      setDigestCopied(true);
                      pushToast("Copied Weekly Digest Markdown.", "success");
                      window.setTimeout(() => setDigestCopied(false), 1800);
                    })
                    .catch(() => pushToast("Could not access clipboard.", "error"));
                }}
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent disabled:opacity-40"
              >
                {digestCopied ? (
                  <Check size={12} aria-hidden="true" />
                ) : (
                  <Copy size={12} aria-hidden="true" />
                )}
                {digestCopied ? "Copied" : "Copy Markdown"}
              </button>
              <button
                type="button"
                disabled={!digestSummary || digestSaving}
                onClick={() => {
                  if (!digestSummary || digestSaving) return;
                  setDigestSaving(true);
                  void (async () => {
                    try {
                      const vaults = await desk.vaultListMounted().catch(() => []);
                      const writable = vaults.find((v) => !v.read_only);
                      if (writable) {
                        const relPath = `weekly/digest-${digestSummary.windowEndIso}.md`;
                        await desk.vaultWriteNote(writable.id, relPath, digestSummary.markdown);
                        pushToast(
                          `Saved Weekly Digest to ${writable.name}/${relPath}.`,
                          "success",
                        );
                      } else {
                        await desk.saveDraftMeta(
                          null,
                          `Weekly Digest ${digestSummary.windowEndIso}`,
                          digestSummary.markdown,
                          "Weekly",
                          ["weekly-digest"],
                        );
                        pushToast("Saved Weekly Digest as a Lyceum draft.", "success");
                      }
                    } catch (err: unknown) {
                      pushToast(safeError(err), "error");
                    } finally {
                      setDigestSaving(false);
                    }
                  })();
                }}
                className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <FileText size={12} aria-hidden="true" />
                {digestSaving ? "Saving…" : "Save to Lyceum Vault"}
              </button>
            </footer>
          </div>
        </div>,
            document.body,
          )
        : null}
      {confirmClearCompleted ? (
        <ConfirmDialog
          title={`Clear ${doneLinesCount} completed item${doneLinesCount === 1 ? "" : "s"}?`}
          body="This permanently removes completed Focus lines from today's sheet."
          confirmLabel="Clear Completed"
          destructive
          onCancel={() => setConfirmClearCompleted(false)}
          onConfirm={() => {
            setConfirmClearCompleted(false);
            void clearCompletedLines();
          }}
        />
      ) : null}
    </main>
  );
}
