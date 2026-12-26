import { useState } from "react";
import { Bell, BellOff, Check, Timer } from "lucide-react";
import { useNavigate } from "react-router";
import { computeFocusProgressPct, focusModeOption } from "@/focus/focusModel";
import {
  formatCountdown,
  POMODORO_ROUNDS_PER_CYCLE,
  useFocusTimerClock,
  useFocusTimerControls,
} from "@/focus/focusTimer";
import { useLook, wornName } from "@/look";
import type { SharedWidgetProps } from "./HermesWidget";
import { WidgetPopover } from "./WidgetPopover";

const MINI_RING_RADIUS = 20;
const MINI_RING_CIRC = 2 * Math.PI * MINI_RING_RADIUS;

function FocusTimerCountdown({ suffix = "" }: { suffix?: string }) {
  const clockSec = useFocusTimerClock();
  return (
    <>
      {formatCountdown(clockSec)}
      {suffix}
    </>
  );
}

function MiniProgressRing({
  active,
  totalSec,
  isStopwatch,
}: {
  active: boolean;
  totalSec: number;
  isStopwatch: boolean;
}) {
  const clockSec = useFocusTimerClock();
  const progress = isStopwatch
    ? active
      ? (clockSec % 60) / 60
      : 1
    : active
      ? Math.max(0, Math.min(1, clockSec / Math.max(totalSec, 1)))
      : 1;
  const dashOffset = MINI_RING_CIRC * (1 - progress);

  return (
    <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
      <svg className="-rotate-90 h-12 w-12" viewBox="0 0 48 48" aria-hidden="true">
        <circle
          cx="24"
          cy="24"
          r={MINI_RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          className="text-muted/40"
        />
        <circle
          cx="24"
          cy="24"
          r={MINI_RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={MINI_RING_CIRC}
          strokeDashoffset={dashOffset}
          className="text-primary transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <Timer size={13} className="absolute text-primary" aria-hidden="true" />
    </div>
  );
}

export function FocusTimerWidget({
  open,
  order,
  barEl,
  triggerEl,
  setTriggerRef,
  dropEdge,
  onToggle,
  onClose,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: SharedWidgetProps) {
  const navigate = useNavigate();
  const { paint } = useLook();
  const timer = useFocusTimerControls();
  const [miniCustomMinutes, setMiniCustomMinutes] = useState("15");

  const active = timer.running || timer.paused;
  const isStopwatch = timer.timerKind === "stopwatch";
  const activeModeOpt = focusModeOption(timer.mode);
  const focusLabel = wornName("Focus", "focus", paint);
  const goalPct = computeFocusProgressPct(
    timer.dailyLog.focusedMinutes,
    timer.dailyLog.goalMinutes,
  );

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        data-drop-edge={dropEdge ?? undefined}
        className={timer.pulsing ? "desk-status-widget animate-pulse" : "desk-status-widget"}
        aria-expanded={open}
        title={timer.activeTaskRef ? `Active task: ${timer.activeTaskRef.title}` : undefined}
        onClick={() => {
          timer.clearPulse();
          onToggle();
        }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
      >
        {active ? (
          <span className={`h-1.5 w-1.5 rounded-full ${activeModeOpt.dotClass}`} aria-hidden="true" />
        ) : null}
        <Timer size={12} aria-hidden="true" />
        <span>
          {timer.pulsing ? (
            "00:00 Done"
          ) : active ? (
            <FocusTimerCountdown suffix={timer.paused ? " (paused)" : isStopwatch ? " ↑" : ""} />
          ) : (
            "Timer"
          )}
        </span>
      </button>

      <WidgetPopover
        open={open}
        title="Focus Timer"
        widgetId="focus-timer"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-2.5">
          {/* Compact SVG Progress Ring + Mode Badge + Round/Stopwatch Readout */}
          <div className="flex items-center gap-3">
            <MiniProgressRing
              active={active}
              totalSec={timer.totalSec}
              isStopwatch={isStopwatch}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-base font-bold text-foreground">
                  {active ? <FocusTimerCountdown /> : isStopwatch ? "00:00" : "Ready"}
                </span>
                <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${activeModeOpt.dotClass}`}
                    aria-hidden="true"
                  />
                  {activeModeOpt.label}
                </span>
              </div>
              <div className="text-[11px] text-muted-foreground">
                {isStopwatch
                  ? "Flow Stopwatch"
                  : timer.autoCyclePomodoro
                    ? `Pomodoro · Round ${timer.pomodoroRound} of ${POMODORO_ROUNDS_PER_CYCLE}`
                    : `${timer.dailyLog.completedSittings} sitting${timer.dailyLog.completedSittings === 1 ? "" : "s"} today`}
              </div>
              {timer.activeTaskRef ? (
                <div className="truncate rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                  {timer.activeTaskRef.title}
                </div>
              ) : null}
            </div>
          </div>

          {/* Daily Goal Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                Daily Goal · {timer.dailyLog.focusedMinutes}m / {timer.dailyLog.goalMinutes}m
              </span>
              <span>{goalPct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full w-full origin-left rounded-full bg-primary transition-transform"
                style={{ transform: `scaleX(${Math.max(0, Math.min(100, goalPct)) / 100})` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {timer.running ? (
              <button
                type="button"
                className="rounded bg-primary px-2.5 py-1 text-primary-foreground"
                onClick={timer.pause}
              >
                Pause
              </button>
            ) : timer.paused ? (
              <button
                type="button"
                className="rounded bg-primary px-2.5 py-1 text-primary-foreground"
                onClick={timer.resume}
              >
                Resume
              </button>
            ) : (
              <button
                type="button"
                className="rounded bg-primary px-2.5 py-1 text-primary-foreground"
                onClick={timer.toggleStartPause}
              >
                {isStopwatch ? "Start Flow" : `Start ${activeModeOpt.defaultMinutes}m`}
              </button>
            )}
            {active && isStopwatch ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded border border-primary/50 bg-primary/10 px-2 py-1 font-medium text-primary hover:bg-primary/20"
                onClick={timer.stopAndLog}
              >
                <Check size={11} aria-hidden="true" />
                Log
              </button>
            ) : null}
            {active ? (
              <button
                type="button"
                className="rounded border border-border px-2 py-1 hover:bg-accent"
                onClick={timer.reset}
              >
                Reset
              </button>
            ) : null}
            <button
              type="button"
              aria-pressed={timer.chimeEnabled}
              aria-label={timer.chimeEnabled ? "Mute chime" : "Enable chime"}
              onClick={() => timer.setChimeEnabled(!timer.chimeEnabled)}
              className="ml-auto inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-accent"
            >
              {timer.chimeEnabled ? (
                <Bell size={11} aria-hidden="true" />
              ) : (
                <BellOff size={11} aria-hidden="true" />
              )}
              <span>{timer.chimeEnabled ? "Chime" : "Muted"}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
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
                className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
              >
                {preset.label}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={240}
              aria-label="Custom timer minutes"
              value={miniCustomMinutes}
              onChange={(event) => setMiniCustomMinutes(event.target.value)}
              className="w-12 rounded border border-border bg-background px-1 py-0.5 text-center"
            />
            <button
              type="button"
              onClick={() => {
                const mins = Number(miniCustomMinutes);
                if (Number.isFinite(mins) && mins >= 1) {
                  timer.startMinutes(mins, timer.mode);
                }
              }}
              className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
            >
              Go
            </button>
          </div>

          <button
            type="button"
            className="text-primary underline-offset-2 hover:underline"
            onClick={() => {
              onClose();
              void navigate("/focus");
            }}
          >
            Open {focusLabel} →
          </button>
        </div>
      </WidgetPopover>
    </>
  );
}
