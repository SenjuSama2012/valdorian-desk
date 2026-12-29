import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useDeskToast } from "@/components/ui/toast";
import { useDesk } from "@/desk";
import { isoDate } from "../calendar/calendarModel";
import {
  getStoredChimeId,
  playCompletionChime,
  setStoredChimeId,
  unlockChimeAudio,
  type ChimeId,
} from "./chimes";
import {
  appendSittingHistory,
  clampGoalMinutes,
  focusModeOption,
  isFocusMode,
  readDailyFocusLog,
  recordCompletedSitting,
  writeDailyFocusLog,
  type DailyFocusLog,
  type FocusMode,
} from "./focusModel";

const LEGACY_TIMER_END_KEY = "desk-focus-timer-end";
const TIMER_STATE_KEY = "desk-focus-timer-state";
const AUTO_CYCLE_KEY = "valdorian.focus.autoCyclePomodoro.v1";
const ZEN_LOCK_KEY = "valdorian.focus.zenLock.v1";
const SHORT_BREAK_MINUTES = 5;
const LONG_BREAK_MINUTES = 15;
export const POMODORO_ROUNDS_PER_CYCLE = 4;

export type TimerKind = "countdown" | "stopwatch";

export type FocusLineTaskRef = {
  kind: "focus_line";
  id: number;
  title: string;
};

export type WritingSprintTaskRef = {
  kind: "writing_sprint";
  docKind: "draft" | "vault";
  docRef: string;
  title: string;
  startWords: number;
};

export type ReadingSprintTaskRef = {
  kind: "reading_sprint";
  bookId: number;
  title: string;
  startPage: number | null;
};

export type ActiveTaskRef =
  | FocusLineTaskRef
  | WritingSprintTaskRef
  | ReadingSprintTaskRef;

export type SprintTargetInput =
  | Omit<WritingSprintTaskRef, "kind">
  | Omit<ReadingSprintTaskRef, "kind">
  | WritingSprintTaskRef
  | ReadingSprintTaskRef;

function sanitizeTaskTitle(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const cleanTitle = raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
  return cleanTitle.length > 0 ? cleanTitle : null;
}

export function activeTaskDisplayTitle(ref: ActiveTaskRef): string {
  return ref.title;
}

export function formatSprintSittingLine(
  ref: WritingSprintTaskRef | ReadingSprintTaskRef,
  minutes: number,
  currentMetric?: number | null,
): string {
  const safeMinutes = Math.max(1, Math.round(minutes));
  if (ref.kind === "writing_sprint") {
    const delta =
      typeof currentMetric === "number" && Number.isFinite(currentMetric)
        ? Math.max(0, Math.round(currentMetric - ref.startWords))
        : null;
    const linkToken =
      ref.docKind === "draft"
        ? `[[draft:${ref.docRef}]]`
        : `[[note:${ref.docRef}]]`;
    const deltaText = delta !== null ? ` (+${delta} words)` : "";
    return `Writing sprint (${safeMinutes}m)${deltaText}: ${ref.title} ${linkToken}`.slice(0, 500);
  }
  const deltaPages =
    typeof currentMetric === "number" &&
    Number.isFinite(currentMetric) &&
    ref.startPage !== null
      ? Math.max(0, Math.round(currentMetric - ref.startPage))
      : null;
  const pageText = deltaPages !== null ? ` (+${deltaPages} pp)` : "";
  return `Reading sprint (${safeMinutes}m)${pageText}: ${ref.title} [[book:${ref.bookId}]]`.slice(0, 500);
}

type StoredTimerState = {
  timerKind: TimerKind;
  endAt: number | null;
  pausedRemaining: number | null;
  startedAt: number | null;
  pausedElapsed: number | null;
  totalSec: number;
  mode: FocusMode;
  activeTaskRef: ActiveTaskRef | null;
};

export function parseActiveTaskRef(raw: unknown): ActiveTaskRef | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const getOwn = (key: string): unknown =>
    Object.prototype.hasOwnProperty.call(raw, key) ? Reflect.get(raw, key) : null;
  const kind = getOwn("kind");
  const cleanTitle = sanitizeTaskTitle(getOwn("title"));
  if (!cleanTitle) {
    return null;
  }

  if (kind === "focus_line") {
    const id = getOwn("id");
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
      return null;
    }
    return { kind: "focus_line", id, title: cleanTitle };
  }

  if (kind === "writing_sprint") {
    const docKind = getOwn("docKind");
    const docRef = getOwn("docRef");
    const startWords = getOwn("startWords");
    if (
      (docKind !== "draft" && docKind !== "vault") ||
      typeof docRef !== "string" ||
      docRef.trim().length === 0 ||
      docRef.length > 641 ||
      /[\u0000-\u001f\u007f]/.test(docRef) ||
      typeof startWords !== "number" ||
      !Number.isFinite(startWords) ||
      startWords < 0
    ) {
      return null;
    }
    return {
      kind: "writing_sprint",
      docKind,
      docRef: docRef.trim(),
      title: cleanTitle,
      startWords: Math.floor(startWords),
    };
  }

  if (kind === "reading_sprint") {
    const bookId = getOwn("bookId");
    const startPage = getOwn("startPage");
    if (typeof bookId !== "number" || !Number.isSafeInteger(bookId) || bookId <= 0) {
      return null;
    }
    const validStartPage =
      startPage === null || startPage === undefined
        ? null
        : typeof startPage === "number" && Number.isFinite(startPage) && startPage >= 0
          ? Math.floor(startPage)
          : undefined;
    if (validStartPage === undefined) {
      return null;
    }
    return {
      kind: "reading_sprint",
      bookId,
      title: cleanTitle,
      startPage: validStartPage,
    };
  }

  return null;
}

export type FocusTimerControlsValue = {
  running: boolean;
  paused: boolean;
  timerKind: TimerKind;
  totalSec: number;
  mode: FocusMode;
  activeTaskRef: ActiveTaskRef | null;
  pulsing: boolean;
  chimeId: ChimeId;
  chimeEnabled: boolean;
  autoCyclePomodoro: boolean;
  pomodoroRound: number;
  zenLockEnabled: boolean;
  dailyLog: DailyFocusLog;
  startMinutes: (minutes: number, modeOverride?: FocusMode) => void;
  startStopwatch: (modeOverride?: FocusMode) => void;
  startSprint: (target: WritingSprintTaskRef | ReadingSprintTaskRef, minutes?: number) => void;
  clearSprint: () => void;
  stopAndLog: () => void;
  toggleStartPause: () => void;
  setMode: (mode: FocusMode) => void;
  setTimerKind: (kind: TimerKind) => void;
  setActiveTaskRef: (ref: ActiveTaskRef | null) => void;
  clearActiveTaskIfId: (id: number) => void;
  setChimeId: (id: ChimeId) => void;
  setChimeEnabled: (enabled: boolean) => void;
  setAutoCyclePomodoro: (enabled: boolean) => void;
  setZenLockEnabled: (enabled: boolean) => void;
  setGoalMinutes: (minutes: number) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  clearPulse: () => void;
};

export type FocusTimerValue = FocusTimerControlsValue & {
  remainingSec: number;
  elapsedSec: number;
};

const FocusTimerControlContext = createContext<FocusTimerControlsValue | null>(null);
const FocusTimerClockContext = createContext<number | null>(null);

export function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "1";
  } catch {
    return fallback;
  }
}

function writeBoolPref(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Ignore storage errors
  }
}

function readStoredTimerState(): StoredTimerState {
  const empty: StoredTimerState = {
    timerKind: "countdown",
    endAt: null,
    pausedRemaining: null,
    startedAt: null,
    pausedElapsed: null,
    totalSec: 25 * 60,
    mode: "deep-work",
    activeTaskRef: null,
  };
  try {
    localStorage.removeItem(LEGACY_TIMER_END_KEY);
    const raw = localStorage.getItem(TIMER_STATE_KEY);
    if (!raw) {
      return empty;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return empty;
    }
    const rawKind = Reflect.get(parsed, "timerKind");
    const timerKind: TimerKind = rawKind === "stopwatch" ? "stopwatch" : "countdown";
    const rawEnd = Reflect.get(parsed, "endAt");
    const rawPaused = Reflect.get(parsed, "pausedRemaining");
    const rawStarted = Reflect.get(parsed, "startedAt");
    const rawPausedElapsed = Reflect.get(parsed, "pausedElapsed");
    const rawTotal = Reflect.get(parsed, "totalSec");
    const rawMode = Reflect.get(parsed, "mode");
    const activeTaskRef = parseActiveTaskRef(
      Object.prototype.hasOwnProperty.call(parsed, "activeTaskRef")
        ? Reflect.get(parsed, "activeTaskRef")
        : null,
    );
    const mode: FocusMode = isFocusMode(rawMode) ? rawMode : "deep-work";

    if (timerKind === "stopwatch") {
      if (typeof rawStarted === "number" && Number.isFinite(rawStarted) && rawStarted <= Date.now()) {
        return {
          timerKind: "stopwatch",
          endAt: null,
          pausedRemaining: null,
          startedAt: rawStarted,
          pausedElapsed: null,
          totalSec: 1,
          mode,
          activeTaskRef,
        };
      }
      if (
        typeof rawPausedElapsed === "number" &&
        Number.isFinite(rawPausedElapsed) &&
        rawPausedElapsed > 0
      ) {
        return {
          timerKind: "stopwatch",
          endAt: null,
          pausedRemaining: null,
          startedAt: null,
          pausedElapsed: Math.floor(rawPausedElapsed),
          totalSec: 1,
          mode,
          activeTaskRef,
        };
      }
      if (activeTaskRef) {
        return { ...empty, timerKind: "stopwatch", mode, activeTaskRef };
      }
      localStorage.removeItem(TIMER_STATE_KEY);
      return { ...empty, timerKind: "stopwatch", mode };
    }

    if (typeof rawEnd === "number" && Number.isFinite(rawEnd) && rawEnd > Date.now()) {
      const rem = Math.max(1, Math.ceil((rawEnd - Date.now()) / 1000));
      const total =
        typeof rawTotal === "number" && Number.isFinite(rawTotal)
          ? Math.max(rem, Math.round(rawTotal), 1)
          : rem;
      return {
        timerKind: "countdown",
        endAt: rawEnd,
        pausedRemaining: null,
        startedAt: null,
        pausedElapsed: null,
        totalSec: total,
        mode,
        activeTaskRef,
      };
    }
    if (typeof rawPaused === "number" && Number.isFinite(rawPaused) && rawPaused > 0) {
      const rem = Math.max(1, Math.round(rawPaused));
      const total =
        typeof rawTotal === "number" && Number.isFinite(rawTotal)
          ? Math.max(rem, Math.round(rawTotal), 1)
          : rem;
      return {
        timerKind: "countdown",
        endAt: null,
        pausedRemaining: rem,
        startedAt: null,
        pausedElapsed: null,
        totalSec: total,
        mode,
        activeTaskRef,
      };
    }
    if (activeTaskRef) {
      return { ...empty, mode, activeTaskRef };
    }
    localStorage.removeItem(TIMER_STATE_KEY);
    return { ...empty, mode };
  } catch {
    return empty;
  }
}

function persistTimerState(state: StoredTimerState | null): void {
  try {
    localStorage.removeItem(LEGACY_TIMER_END_KEY);
    if (
      !state ||
      (state.endAt === null &&
        state.pausedRemaining === null &&
        state.startedAt === null &&
        state.pausedElapsed === null &&
        state.activeTaskRef === null)
    ) {
      localStorage.removeItem(TIMER_STATE_KEY);
      return;
    }
    localStorage.setItem(TIMER_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function FocusTimerProvider({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const initial = useMemo(() => readStoredTimerState(), []);
  const deskRef = useRef(desk);
  deskRef.current = desk;

  const [timerKind, setTimerKindState] = useState<TimerKind>(initial.timerKind);
  const [endAt, setEndAt] = useState<number | null>(initial.endAt);
  const [pausedRemaining, setPausedRemaining] = useState<number | null>(initial.pausedRemaining);
  const [startedAt, setStartedAt] = useState<number | null>(initial.startedAt);
  const [pausedElapsed, setPausedElapsed] = useState<number | null>(initial.pausedElapsed);
  const [totalSec, setTotalSec] = useState<number>(initial.totalSec);
  const [mode, setModeState] = useState<FocusMode>(initial.mode);
  const [activeTaskRef, setActiveTaskRefState] = useState<ActiveTaskRef | null>(
    initial.activeTaskRef,
  );
  const [now, setNow] = useState<number>(() => Date.now());
  const [pulsing, setPulsing] = useState(false);
  const [chimeId, setChimeIdState] = useState<ChimeId>(() => getStoredChimeId());
  const [autoCyclePomodoro, setAutoCyclePomodoroState] = useState<boolean>(() =>
    readBoolPref(AUTO_CYCLE_KEY, false),
  );
  const [pomodoroRound, setPomodoroRound] = useState<number>(1);
  const [zenLockEnabled, setZenLockEnabledState] = useState<boolean>(() =>
    readBoolPref(ZEN_LOCK_KEY, false),
  );
  const [dailyLog, setDailyLog] = useState<DailyFocusLog>(() =>
    readDailyFocusLog(isoDate(new Date())),
  );

  const notifyRef = useRef(pushToast);
  notifyRef.current = pushToast;
  const chimeIdRef = useRef(chimeId);
  chimeIdRef.current = chimeId;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const totalSecRef = useRef(totalSec);
  totalSecRef.current = totalSec;
  const autoCycleRef = useRef(autoCyclePomodoro);
  autoCycleRef.current = autoCyclePomodoro;
  const pomodoroRoundRef = useRef(pomodoroRound);
  pomodoroRoundRef.current = pomodoroRound;
  const pomodoroFocusModeRef = useRef<FocusMode>(
    initial.mode === "break" ? "deep-work" : initial.mode,
  );
  const pomodoroFocusMinutesRef = useRef<number>(
    Math.max(1, Math.round(initial.totalSec / 60)) || 25,
  );
  const timerKindRef = useRef(timerKind);
  timerKindRef.current = timerKind;
  const startedAtRef = useRef(startedAt);
  startedAtRef.current = startedAt;
  const pausedElapsedRef = useRef(pausedElapsed);
  pausedElapsedRef.current = pausedElapsed;
  const endAtRef = useRef(endAt);
  endAtRef.current = endAt;
  const pausedRemainingRef = useRef(pausedRemaining);
  pausedRemainingRef.current = pausedRemaining;
  const activeTaskRefRef = useRef(activeTaskRef);
  activeTaskRefRef.current = activeTaskRef;

  // Unlock completion chime AudioContext on first user pointer interaction
  useEffect(() => {
    const onFirstPointerDown = () => {
      void unlockChimeAudio();
    };
    window.addEventListener("pointerdown", onFirstPointerDown, { once: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstPointerDown);
    };
  }, []);

  // Midnight rollover check every 60s so dailyLog resets cleanly if app stays open overnight
  useEffect(() => {
    const id = window.setInterval(() => {
      const today = isoDate(new Date());
      setDailyLog((current) => {
        if (current.day === today) {
          return current;
        }
        const rolled = readDailyFocusLog(today);
        writeDailyFocusLog(rolled);
        return rolled;
      });
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Countdown tick & completion (including Auto-Cycling Pomodoro)
  useEffect(() => {
    if (endAt === null) {
      return;
    }
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= endAt) {
        const finishedMode = modeRef.current;
        const mins = Math.max(1, Math.round(totalSecRef.current / 60));
        const today = isoDate(new Date());

        setDailyLog((prev) => {
          const updated = recordCompletedSitting(prev, today, finishedMode, mins);
          writeDailyFocusLog(updated);
          return updated;
        });

        if (finishedMode !== "break") {
          const endedAtIso = new Date(current).toISOString();
          const startedAtIso = new Date(
            Math.max(0, current - totalSecRef.current * 1000),
          ).toISOString();
          appendSittingHistory({
            startedAt: startedAtIso,
            endedAt: endedAtIso,
            durationMin: mins,
            mode: finishedMode,
            label: `${focusModeOption(finishedMode).label} (${mins}m)`,
          });
          const activeRef = activeTaskRefRef.current;
          if (
            activeRef &&
            (activeRef.kind === "writing_sprint" || activeRef.kind === "reading_sprint")
          ) {
            const summaryLine = formatSprintSittingLine(activeRef, mins);
            void deskRef.current.appendFocusSittingLine(summaryLine).catch(() => {
              // Non-fatal: keep timer completion flow smooth
            });
          }
        }

        void playCompletionChime(chimeIdRef.current);

        if (autoCycleRef.current) {
          if (finishedMode !== "break") {
            const round = pomodoroRoundRef.current;
            const isLongBreak = round >= POMODORO_ROUNDS_PER_CYCLE;
            const breakMinutes = isLongBreak ? LONG_BREAK_MINUTES : SHORT_BREAK_MINUTES;
            const breakSec = breakMinutes * 60;
            const nextTarget = current + breakSec * 1000;
            setModeState("break");
            modeRef.current = "break";
            setTotalSec(breakSec);
            totalSecRef.current = breakSec;
            setEndAt(nextTarget);
            setPausedRemaining(null);
            setPulsing(false);
            persistTimerState({
              timerKind: "countdown",
              endAt: nextTarget,
              pausedRemaining: null,
              startedAt: null,
              pausedElapsed: null,
              totalSec: breakSec,
              mode: "break",
              activeTaskRef: activeTaskRefRef.current,
            });
            notifyRef.current(
              isLongBreak
                ? `Round ${round} of ${POMODORO_ROUNDS_PER_CYCLE} complete! Starting ${LONG_BREAK_MINUTES}m long break.`
                : `Round ${round} of ${POMODORO_ROUNDS_PER_CYCLE} complete! Starting ${SHORT_BREAK_MINUTES}m break.`,
              "success",
            );
            return;
          }

          // Break finished -> advance round and start next focus sitting
          const nextRound =
            pomodoroRoundRef.current >= POMODORO_ROUNDS_PER_CYCLE
              ? 1
              : pomodoroRoundRef.current + 1;
          const focusMode = pomodoroFocusModeRef.current;
          const focusMins = pomodoroFocusMinutesRef.current;
          const focusSec = focusMins * 60;
          const nextTarget = current + focusSec * 1000;
          setPomodoroRound(nextRound);
          pomodoroRoundRef.current = nextRound;
          setModeState(focusMode);
          modeRef.current = focusMode;
          setTotalSec(focusSec);
          totalSecRef.current = focusSec;
          setEndAt(nextTarget);
          setPausedRemaining(null);
          setPulsing(false);
          persistTimerState({
            timerKind: "countdown",
            endAt: nextTarget,
            pausedRemaining: null,
            startedAt: null,
            pausedElapsed: null,
            totalSec: focusSec,
            mode: focusMode,
            activeTaskRef: activeTaskRefRef.current,
          });
          notifyRef.current(
            `Break finished! Starting Round ${nextRound} of ${POMODORO_ROUNDS_PER_CYCLE} (${focusMins}m).`,
            "success",
          );
          return;
        }

        setEndAt(null);
        setPulsing(true);
        persistTimerState(null);
        notifyRef.current("Focus timer finished (00:00).", "success");
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [endAt]);

  // Flow Stopwatch tick
  useEffect(() => {
    if (startedAt === null) {
      return;
    }
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const startMinutes = useCallback((minutes: number, modeOverride?: FocusMode) => {
    void unlockChimeAudio();
    const clean = Math.max(1, Math.min(240, Math.round(minutes)));
    const nextTotal = clean * 60;
    const nextMode = modeOverride ?? modeRef.current;
    const target = Date.now() + nextTotal * 1000;
    if (nextMode !== "break") {
      pomodoroFocusModeRef.current = nextMode;
      pomodoroFocusMinutesRef.current = clean;
    }
    setTimerKindState("countdown");
    timerKindRef.current = "countdown";
    setModeState(nextMode);
    modeRef.current = nextMode;
    setTotalSec(nextTotal);
    totalSecRef.current = nextTotal;
    setEndAt(target);
    setPausedRemaining(null);
    setStartedAt(null);
    setPausedElapsed(null);
    setPulsing(false);
    setNow(Date.now());
    persistTimerState({
      timerKind: "countdown",
      endAt: target,
      pausedRemaining: null,
      startedAt: null,
      pausedElapsed: null,
      totalSec: nextTotal,
      mode: nextMode,
      activeTaskRef: activeTaskRefRef.current,
    });
  }, []);

  const startStopwatch = useCallback((modeOverride?: FocusMode) => {
    void unlockChimeAudio();
    const nextMode = modeOverride ?? (modeRef.current === "break" ? "deep-work" : modeRef.current);
    const startTs = Date.now();
    setTimerKindState("stopwatch");
    timerKindRef.current = "stopwatch";
    setModeState(nextMode);
    modeRef.current = nextMode;
    setEndAt(null);
    setPausedRemaining(null);
    setStartedAt(startTs);
    setPausedElapsed(null);
    setPulsing(false);
    setNow(startTs);
    persistTimerState({
      timerKind: "stopwatch",
      endAt: null,
      pausedRemaining: null,
      startedAt: startTs,
      pausedElapsed: null,
      totalSec: 1,
      mode: nextMode,
      activeTaskRef: activeTaskRefRef.current,
    });
  }, []);

  const setActiveTaskRef = useCallback((nextRef: ActiveTaskRef | null) => {
    const clean = parseActiveTaskRef(nextRef);
    setActiveTaskRefState(clean);
    activeTaskRefRef.current = clean;
    persistTimerState({
      timerKind: timerKindRef.current,
      endAt: endAtRef.current,
      pausedRemaining: pausedRemainingRef.current,
      startedAt: startedAtRef.current,
      pausedElapsed: pausedElapsedRef.current,
      totalSec: totalSecRef.current,
      mode: modeRef.current,
      activeTaskRef: clean,
    });
  }, []);

  const startSprint = useCallback(
    (target: WritingSprintTaskRef | ReadingSprintTaskRef, minutes = 25) => {
      const clean = parseActiveTaskRef(target);
      if (!clean || clean.kind === "focus_line") {
        return;
      }
      setActiveTaskRefState(clean);
      activeTaskRefRef.current = clean;
      startMinutes(minutes, "deep-work");
    },
    [startMinutes],
  );

  const clearSprint = useCallback(() => {
    const cur = activeTaskRefRef.current;
    if (!cur || cur.kind === "focus_line") {
      return;
    }
    setEndAt(null);
    setPausedRemaining(null);
    setStartedAt(null);
    setPausedElapsed(null);
    setActiveTaskRefState(null);
    activeTaskRefRef.current = null;
    setPulsing(false);
    persistTimerState(null);
  }, []);

  const clearActiveTaskIfId = useCallback(
    (id: number) => {
      if (activeTaskRefRef.current?.kind === "focus_line" && activeTaskRefRef.current.id === id) {
        setActiveTaskRef(null);
      }
    },
    [setActiveTaskRef],
  );

  const setMode = useCallback(
    (nextMode: FocusMode) => {
      if (
        endAt !== null ||
        pausedRemaining !== null ||
        startedAt !== null ||
        pausedElapsed !== null
      ) {
        return;
      }
      setModeState(nextMode);
      modeRef.current = nextMode;
      setPomodoroRound(1);
      pomodoroRoundRef.current = 1;
      if (nextMode !== "break") {
        pomodoroFocusModeRef.current = nextMode;
        pomodoroFocusMinutesRef.current = focusModeOption(nextMode).defaultMinutes;
      }
    },
    [endAt, pausedRemaining, startedAt, pausedElapsed],
  );

  const setTimerKind = useCallback(
    (kind: TimerKind) => {
      if (
        endAt !== null ||
        pausedRemaining !== null ||
        startedAt !== null ||
        pausedElapsed !== null
      ) {
        return;
      }
      setTimerKindState(kind);
      timerKindRef.current = kind;
    },
    [endAt, pausedRemaining, startedAt, pausedElapsed],
  );

  const setChimeId = useCallback((id: ChimeId) => {
    setChimeIdState(id);
    chimeIdRef.current = id;
    setStoredChimeId(id);
  }, []);

  const setChimeEnabled = useCallback(
    (enabled: boolean) => {
      setChimeId(enabled ? (chimeIdRef.current === "silent" ? "chime" : chimeIdRef.current) : "silent");
    },
    [setChimeId],
  );

  const setAutoCyclePomodoro = useCallback((enabled: boolean) => {
    setAutoCyclePomodoroState(enabled);
    autoCycleRef.current = enabled;
    writeBoolPref(AUTO_CYCLE_KEY, enabled);
    if (!enabled) {
      setPomodoroRound(1);
      pomodoroRoundRef.current = 1;
    }
  }, []);

  const setZenLockEnabled = useCallback((enabled: boolean) => {
    setZenLockEnabledState(enabled);
    writeBoolPref(ZEN_LOCK_KEY, enabled);
  }, []);

  const setGoalMinutes = useCallback((minutes: number) => {
    const today = isoDate(new Date());
    const clamped = clampGoalMinutes(minutes);
    setDailyLog((prev) => {
      const base =
        prev.day === today
          ? prev
          : { day: today, completedSittings: 0, focusedMinutes: 0, goalMinutes: clamped };
      const updated: DailyFocusLog = { ...base, goalMinutes: clamped };
      writeDailyFocusLog(updated);
      return updated;
    });
  }, []);

  const pause = useCallback(() => {
    if (timerKindRef.current === "stopwatch") {
      if (startedAtRef.current === null) {
        return;
      }
      const elapsed = Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000));
      setStartedAt(null);
      setPausedElapsed(elapsed);
      persistTimerState({
        timerKind: "stopwatch",
        endAt: null,
        pausedRemaining: null,
        startedAt: null,
        pausedElapsed: elapsed,
        totalSec: 1,
        mode: modeRef.current,
        activeTaskRef: activeTaskRefRef.current,
      });
      return;
    }

    if (endAt === null) {
      return;
    }
    const left = Math.max(1, Math.ceil((endAt - Date.now()) / 1000));
    const safeTotal = Math.max(left, totalSecRef.current, 1);
    setEndAt(null);
    setPausedRemaining(left);
    setTotalSec(safeTotal);
    persistTimerState({
      timerKind: "countdown",
      endAt: null,
      pausedRemaining: left,
      startedAt: null,
      pausedElapsed: null,
      totalSec: safeTotal,
      mode: modeRef.current,
      activeTaskRef: activeTaskRefRef.current,
    });
  }, [endAt]);

  const resume = useCallback(() => {
    void unlockChimeAudio();
    if (timerKindRef.current === "stopwatch") {
      if (pausedElapsedRef.current === null) {
        return;
      }
      const resumedStart = Date.now() - pausedElapsedRef.current * 1000;
      setStartedAt(resumedStart);
      setPausedElapsed(null);
      setPulsing(false);
      setNow(Date.now());
      persistTimerState({
        timerKind: "stopwatch",
        endAt: null,
        pausedRemaining: null,
        startedAt: resumedStart,
        pausedElapsed: null,
        totalSec: 1,
        mode: modeRef.current,
        activeTaskRef: activeTaskRefRef.current,
      });
      return;
    }

    if (pausedRemaining === null || pausedRemaining <= 0) {
      return;
    }
    const target = Date.now() + pausedRemaining * 1000;
    const safeTotal = Math.max(pausedRemaining, totalSecRef.current, 1);
    setEndAt(target);
    setPausedRemaining(null);
    setPulsing(false);
    setNow(Date.now());
    persistTimerState({
      timerKind: "countdown",
      endAt: target,
      pausedRemaining: null,
      startedAt: null,
      pausedElapsed: null,
      totalSec: safeTotal,
      mode: modeRef.current,
      activeTaskRef: activeTaskRefRef.current,
    });
  }, [pausedRemaining]);

  const reset = useCallback(() => {
    setEndAt(null);
    setPausedRemaining(null);
    setStartedAt(null);
    setPausedElapsed(null);
    setActiveTaskRefState(null);
    activeTaskRefRef.current = null;
    setPulsing(false);
    setPomodoroRound(1);
    pomodoroRoundRef.current = 1;
    persistTimerState(null);
  }, []);

  const stopAndLog = useCallback(() => {
    if (timerKindRef.current !== "stopwatch") {
      return;
    }
    const elapsed =
      startedAtRef.current !== null
        ? Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000))
        : (pausedElapsedRef.current ?? 0);
    const loggedMinutes = Math.max(1, Math.round(elapsed / 60));
    const today = isoDate(new Date());
    const effectiveMode: FocusMode = modeRef.current === "break" ? "deep-work" : modeRef.current;

    setDailyLog((prev) => {
      const updated = recordCompletedSitting(prev, today, effectiveMode, loggedMinutes);
      writeDailyFocusLog(updated);
      return updated;
    });
    const endedMs = Date.now();
    const startedMs =
      startedAtRef.current !== null
        ? startedAtRef.current
        : Math.max(0, endedMs - Math.max(elapsed, loggedMinutes * 60) * 1000);
    appendSittingHistory({
      startedAt: new Date(startedMs).toISOString(),
      endedAt: new Date(endedMs).toISOString(),
      durationMin: loggedMinutes,
      mode: effectiveMode,
      label: `Flow ${focusModeOption(effectiveMode).label} (${loggedMinutes}m)`,
    });
    void playCompletionChime(chimeIdRef.current);
    setStartedAt(null);
    setPausedElapsed(null);
    setActiveTaskRefState(null);
    activeTaskRefRef.current = null;
    setPulsing(false);
    persistTimerState(null);
    notifyRef.current(`Logged ${loggedMinutes}m flow sitting.`, "success");
  }, []);

  const toggleStartPause = useCallback(() => {
    if (timerKindRef.current === "stopwatch") {
      if (startedAtRef.current !== null) {
        pause();
      } else if (pausedElapsedRef.current !== null) {
        resume();
      } else {
        startStopwatch(modeRef.current);
      }
      return;
    }
    if (endAt !== null) {
      pause();
    } else if (pausedRemaining !== null) {
      resume();
    } else {
      const opt = focusModeOption(modeRef.current);
      startMinutes(opt.defaultMinutes, modeRef.current);
    }
  }, [endAt, pausedRemaining, pause, resume, startMinutes, startStopwatch]);

  const clearPulse = useCallback(() => setPulsing(false), []);

  const remainingSec =
    endAt !== null ? Math.max(0, Math.ceil((endAt - now) / 1000)) : (pausedRemaining ?? 0);
  const elapsedSec =
    startedAt !== null ? Math.max(0, Math.floor((now - startedAt) / 1000)) : (pausedElapsed ?? 0);
  const clockDisplaySec = timerKind === "stopwatch" ? elapsedSec : remainingSec;
  const stableTotalSec = Math.max(totalSec, 1);

  const running = timerKind === "stopwatch" ? startedAt !== null : endAt !== null;
  const paused =
    timerKind === "stopwatch"
      ? startedAt === null && pausedElapsed !== null
      : endAt === null && pausedRemaining !== null;

  const controlsValue = useMemo<FocusTimerControlsValue>(
    () => ({
      running,
      paused,
      timerKind,
      totalSec: stableTotalSec,
      mode,
      activeTaskRef,
      pulsing,
      chimeId,
      chimeEnabled: chimeId !== "silent",
      autoCyclePomodoro,
      pomodoroRound,
      zenLockEnabled,
      dailyLog,
      startMinutes,
      startStopwatch,
      startSprint,
      clearSprint,
      stopAndLog,
      toggleStartPause,
      setMode,
      setTimerKind,
      setActiveTaskRef,
      clearActiveTaskIfId,
      setChimeId,
      setChimeEnabled,
      setAutoCyclePomodoro,
      setZenLockEnabled,
      setGoalMinutes,
      pause,
      resume,
      reset,
      clearPulse,
    }),
    [
      running,
      paused,
      timerKind,
      stableTotalSec,
      mode,
      activeTaskRef,
      pulsing,
      chimeId,
      autoCyclePomodoro,
      pomodoroRound,
      zenLockEnabled,
      dailyLog,
      startMinutes,
      startStopwatch,
      startSprint,
      clearSprint,
      stopAndLog,
      toggleStartPause,
      setMode,
      setTimerKind,
      setActiveTaskRef,
      clearActiveTaskIfId,
      setChimeId,
      setChimeEnabled,
      setAutoCyclePomodoro,
      setZenLockEnabled,
      setGoalMinutes,
      pause,
      resume,
      reset,
      clearPulse,
    ],
  );

  return (
    <FocusTimerControlContext.Provider value={controlsValue}>
      <FocusTimerClockContext.Provider value={clockDisplaySec}>
        {children}
      </FocusTimerClockContext.Provider>
    </FocusTimerControlContext.Provider>
  );
}

export function useFocusTimerControls(): FocusTimerControlsValue {
  const ctx = useContext(FocusTimerControlContext);
  if (!ctx) {
    throw new Error("useFocusTimerControls must be used inside FocusTimerProvider");
  }
  return ctx;
}

export function useFocusTimerClock(): number {
  const ctx = useContext(FocusTimerClockContext);
  if (ctx === null) {
    throw new Error("useFocusTimerClock must be used inside FocusTimerProvider");
  }
  return ctx;
}

export function useFocusTimer(): FocusTimerValue {
  const controls = useFocusTimerControls();
  const clockSec = useFocusTimerClock();
  return useMemo<FocusTimerValue>(
    () => ({
      ...controls,
      remainingSec: controls.timerKind === "countdown" ? clockSec : 0,
      elapsedSec: controls.timerKind === "stopwatch" ? clockSec : 0,
      totalSec: Math.max(controls.totalSec, controls.timerKind === "countdown" ? clockSec : 1, 1),
    }),
    [controls, clockSec],
  );
}
