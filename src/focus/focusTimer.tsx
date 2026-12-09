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
import { isoDate } from "../calendar/calendarModel";
import {
  clampGoalMinutes,
  isFocusMode,
  readDailyFocusLog,
  recordCompletedSitting,
  writeDailyFocusLog,
  type DailyFocusLog,
  type FocusMode,
} from "./focusModel";

const LEGACY_TIMER_END_KEY = "desk-focus-timer-end";
const TIMER_STATE_KEY = "desk-focus-timer-state";
const CHIME_KEY = "desk-focus-chime";

type StoredTimerState = {
  endAt: number | null;
  pausedRemaining: number | null;
  totalSec: number;
  mode: FocusMode;
};

export type FocusTimerControlsValue = {
  running: boolean;
  paused: boolean;
  totalSec: number;
  mode: FocusMode;
  pulsing: boolean;
  chimeEnabled: boolean;
  dailyLog: DailyFocusLog;
  startMinutes: (minutes: number, modeOverride?: FocusMode) => void;
  setMode: (mode: FocusMode) => void;
  setChimeEnabled: (enabled: boolean) => void;
  setGoalMinutes: (minutes: number) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  clearPulse: () => void;
};

export type FocusTimerValue = FocusTimerControlsValue & {
  remainingSec: number;
};

const FocusTimerControlContext = createContext<FocusTimerControlsValue | null>(null);
const FocusTimerClockContext = createContext<number | null>(null);

export function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function readChimePref(): boolean {
  try {
    const raw = localStorage.getItem(CHIME_KEY);
    return raw === null ? true : raw !== "off";
  } catch {
    return true;
  }
}

function readStoredTimerState(): StoredTimerState {
  const empty: StoredTimerState = {
    endAt: null,
    pausedRemaining: null,
    totalSec: 25 * 60,
    mode: "deep-work",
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
    const rawEnd = Reflect.get(parsed, "endAt");
    const rawPaused = Reflect.get(parsed, "pausedRemaining");
    const rawTotal = Reflect.get(parsed, "totalSec");
    const rawMode = Reflect.get(parsed, "mode");
    const mode: FocusMode = isFocusMode(rawMode) ? rawMode : "deep-work";

    if (typeof rawEnd === "number" && Number.isFinite(rawEnd) && rawEnd > Date.now()) {
      const rem = Math.max(1, Math.ceil((rawEnd - Date.now()) / 1000));
      const total =
        typeof rawTotal === "number" && Number.isFinite(rawTotal)
          ? Math.max(rem, Math.round(rawTotal), 1)
          : rem;
      return { endAt: rawEnd, pausedRemaining: null, totalSec: total, mode };
    }
    if (typeof rawPaused === "number" && Number.isFinite(rawPaused) && rawPaused > 0) {
      const rem = Math.max(1, Math.round(rawPaused));
      const total =
        typeof rawTotal === "number" && Number.isFinite(rawTotal)
          ? Math.max(rem, Math.round(rawTotal), 1)
          : rem;
      return { endAt: null, pausedRemaining: rem, totalSec: total, mode };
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
    if (!state || (state.endAt === null && state.pausedRemaining === null)) {
      localStorage.removeItem(TIMER_STATE_KEY);
      return;
    }
    localStorage.setItem(TIMER_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

function playCompletionChime(): void {
  try {
    const AudioCtx = window.AudioContext;
    if (typeof AudioCtx !== "function") {
      return;
    }
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    gain.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(523.25, now); // C5
    osc1.connect(gain);
    osc1.start(now);
    osc1.stop(now + 0.35);

    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(659.25, now + 0.22); // E5
    osc2.connect(gain);
    osc2.start(now + 0.22);
    osc2.stop(now + 0.9);
    osc2.onended = () => {
      void ctx.close().catch(() => undefined);
    };
  } catch {
    // AudioContext unavailable or blocked
  }
}

export function FocusTimerProvider({ children }: { children: ReactNode }) {
  const { pushToast } = useDeskToast();
  const initial = useMemo(() => readStoredTimerState(), []);

  const [endAt, setEndAt] = useState<number | null>(initial.endAt);
  const [pausedRemaining, setPausedRemaining] = useState<number | null>(initial.pausedRemaining);
  const [totalSec, setTotalSec] = useState<number>(initial.totalSec);
  const [mode, setModeState] = useState<FocusMode>(initial.mode);
  const [now, setNow] = useState<number>(() => Date.now());
  const [pulsing, setPulsing] = useState(false);
  const [chimeEnabled, setChimeEnabledState] = useState<boolean>(() => readChimePref());
  const [dailyLog, setDailyLog] = useState<DailyFocusLog>(() =>
    readDailyFocusLog(isoDate(new Date())),
  );

  const notifyRef = useRef(pushToast);
  notifyRef.current = pushToast;
  const chimeRef = useRef(chimeEnabled);
  chimeRef.current = chimeEnabled;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const totalSecRef = useRef(totalSec);
  totalSecRef.current = totalSec;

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

  useEffect(() => {
    if (endAt === null) {
      return;
    }
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= endAt) {
        setEndAt(null);
        setPulsing(true);
        persistTimerState(null);

        const today = isoDate(new Date());
        const mins = Math.max(1, Math.round(totalSecRef.current / 60));
        setDailyLog((prev) => {
          const updated = recordCompletedSitting(prev, today, modeRef.current, mins);
          writeDailyFocusLog(updated);
          return updated;
        });

        if (chimeRef.current) {
          playCompletionChime();
        }
        notifyRef.current("Focus timer finished (00:00).", "success");
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [endAt]);

  const startMinutes = useCallback((minutes: number, modeOverride?: FocusMode) => {
    const clean = Math.max(1, Math.min(240, Math.round(minutes)));
    const nextTotal = clean * 60;
    const nextMode = modeOverride ?? modeRef.current;
    const target = Date.now() + nextTotal * 1000;
    setModeState(nextMode);
    setTotalSec(nextTotal);
    setEndAt(target);
    setPausedRemaining(null);
    setPulsing(false);
    setNow(Date.now());
    persistTimerState({ endAt: target, pausedRemaining: null, totalSec: nextTotal, mode: nextMode });
  }, []);

  const setMode = useCallback(
    (nextMode: FocusMode) => {
      if (endAt !== null || pausedRemaining !== null) {
        return;
      }
      setModeState(nextMode);
    },
    [endAt, pausedRemaining],
  );

  const setChimeEnabled = useCallback((enabled: boolean) => {
    setChimeEnabledState(enabled);
    try {
      localStorage.setItem(CHIME_KEY, enabled ? "on" : "off");
    } catch {
      // Ignore storage errors
    }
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
    if (endAt === null) {
      return;
    }
    const left = Math.max(1, Math.ceil((endAt - Date.now()) / 1000));
    const safeTotal = Math.max(left, totalSecRef.current, 1);
    setEndAt(null);
    setPausedRemaining(left);
    setTotalSec(safeTotal);
    persistTimerState({
      endAt: null,
      pausedRemaining: left,
      totalSec: safeTotal,
      mode: modeRef.current,
    });
  }, [endAt]);

  const resume = useCallback(() => {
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
      endAt: target,
      pausedRemaining: null,
      totalSec: safeTotal,
      mode: modeRef.current,
    });
  }, [pausedRemaining]);

  const reset = useCallback(() => {
    setEndAt(null);
    setPausedRemaining(null);
    setPulsing(false);
    persistTimerState(null);
  }, []);

  const clearPulse = useCallback(() => setPulsing(false), []);

  const remainingSec =
    endAt !== null ? Math.max(0, Math.ceil((endAt - now) / 1000)) : (pausedRemaining ?? 0);
  const stableTotalSec = Math.max(totalSec, 1);

  const controlsValue = useMemo<FocusTimerControlsValue>(
    () => ({
      running: endAt !== null,
      paused: endAt === null && pausedRemaining !== null,
      totalSec: stableTotalSec,
      mode,
      pulsing,
      chimeEnabled,
      dailyLog,
      startMinutes,
      setMode,
      setChimeEnabled,
      setGoalMinutes,
      pause,
      resume,
      reset,
      clearPulse,
    }),
    [
      endAt,
      pausedRemaining,
      stableTotalSec,
      mode,
      pulsing,
      chimeEnabled,
      dailyLog,
      startMinutes,
      setMode,
      setChimeEnabled,
      setGoalMinutes,
      pause,
      resume,
      reset,
      clearPulse,
    ],
  );

  return (
    <FocusTimerControlContext.Provider value={controlsValue}>
      <FocusTimerClockContext.Provider value={remainingSec}>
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
  const remainingSec = useFocusTimerClock();
  return useMemo<FocusTimerValue>(
    () => ({
      ...controls,
      remainingSec,
      totalSec: Math.max(controls.totalSec, remainingSec, 1),
    }),
    [controls, remainingSec],
  );
}
