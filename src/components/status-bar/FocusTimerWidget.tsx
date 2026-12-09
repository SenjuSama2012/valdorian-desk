import { useState } from "react";
import { Bell, BellOff, Timer } from "lucide-react";
import { useNavigate } from "react-router";
import { focusModeOption } from "@/focus/focusModel";
import {
  formatCountdown,
  useFocusTimerClock,
  useFocusTimerControls,
} from "@/focus/focusTimer";
import { useLook, wornName } from "@/look";
import type { SharedWidgetProps } from "./HermesWidget";
import { WidgetPopover } from "./WidgetPopover";

function FocusTimerCountdown({ suffix = "" }: { suffix?: string }) {
  const remainingSec = useFocusTimerClock();
  return (
    <>
      {formatCountdown(remainingSec)}
      {suffix}
    </>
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
  const activeModeOpt = focusModeOption(timer.mode);
  const focusLabel = wornName("Focus", "focus", paint);

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        data-drop-edge={dropEdge ?? undefined}
        className={timer.pulsing ? "desk-status-widget animate-pulse" : "desk-status-widget"}
        aria-expanded={open}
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
            <FocusTimerCountdown suffix={timer.paused ? " (paused)" : ""} />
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
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-sm font-semibold text-foreground">
              {active ? <FocusTimerCountdown /> : "Ready"}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {timer.dailyLog.focusedMinutes}m / {timer.dailyLog.goalMinutes}m today
            </span>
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
