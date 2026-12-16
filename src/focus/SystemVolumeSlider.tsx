import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useOptionalMediaStatus } from "./mediaStatus";

const DEFAULT_DEBOUNCE_MS = 80;
const KEYBOARD_STEP_PCT = 5;
const KEYBOARD_LARGE_STEP_PCT = 10;

export function clampSystemVolume(volume: number): number {
  if (!Number.isFinite(volume)) {
    return 0;
  }
  return Math.max(0, Math.min(1, volume));
}

function clampPercent(pct: number): number {
  if (!Number.isFinite(pct)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export type SystemVolumeControllerOptions = {
  debounceMs?: number;
  onCommitVolume: (volume: number) => void | Promise<void>;
  onDraftChange?: (draftPct: number | null) => void;
};

export type SystemVolumeController = {
  mount: () => void;
  dispose: () => void;
  isDragging: () => boolean;
  getDraftPct: () => number | null;
  getDisplayPct: (externalVolume: number) => number;
  pointerDown: () => void;
  change: (rawPct: number) => void;
  finishDrag: (flush: boolean) => void;
  setDebounceMs: (debounceMs: number) => void;
  setOnCommitVolume: (cb: (volume: number) => void | Promise<void>) => void;
};

/**
 * Pure stateful controller for `SystemVolumeSlider` handling drag suppression,
 * trailing debounced IPC commits, pointer-up flush, and unmount timer cancellation.
 */
export function createSystemVolumeController(
  options: SystemVolumeControllerOptions,
): SystemVolumeController {
  let currentDebounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  let onCommit = options.onCommitVolume;
  const onDraftChange = options.onDraftChange;

  let dragging = false;
  let draftPct: number | null = null;
  let pendingPct: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  function clearPendingTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function updateDraft(next: number | null) {
    if (draftPct !== next) {
      draftPct = next;
      onDraftChange?.(next);
    }
  }

  function scheduleCommit(pct: number) {
    pendingPct = pct;
    clearPendingTimer();
    timer = setTimeout(() => {
      timer = null;
      if (disposed) {
        return;
      }
      const latest = pendingPct;
      pendingPct = null;
      if (latest !== null) {
        void onCommit(clampSystemVolume(latest / 100));
      }
    }, currentDebounceMs);
  }

  return {
    mount() {
      disposed = false;
    },
    dispose() {
      disposed = true;
      clearPendingTimer();
      dragging = false;
      pendingPct = null;
    },
    isDragging() {
      return dragging;
    },
    getDraftPct() {
      return draftPct;
    },
    getDisplayPct(externalVolume: number) {
      if (draftPct !== null) {
        return draftPct;
      }
      return clampPercent(clampSystemVolume(externalVolume) * 100);
    },
    pointerDown() {
      if (disposed) {
        return;
      }
      dragging = true;
    },
    change(rawPct: number) {
      if (disposed) {
        return;
      }
      const nextPct = clampPercent(rawPct);
      if (dragging) {
        updateDraft(nextPct);
        scheduleCommit(nextPct);
      } else {
        updateDraft(null);
        clearPendingTimer();
        pendingPct = null;
        void onCommit(clampSystemVolume(nextPct / 100));
      }
    },
    finishDrag(flush: boolean) {
      if (disposed) {
        return;
      }
      const wasDragging = dragging;
      dragging = false;
      const latest = pendingPct;
      clearPendingTimer();
      pendingPct = null;
      if (flush && latest !== null) {
        void onCommit(clampSystemVolume(latest / 100));
      }
      if (wasDragging || latest !== null) {
        updateDraft(null);
      }
    },
    setDebounceMs(nextDebounceMs: number) {
      currentDebounceMs = nextDebounceMs;
    },
    setOnCommitVolume(cb: (volume: number) => void | Promise<void>) {
      onCommit = cb;
    },
  };
}

export type SystemVolumeSliderProps = {
  volume: number;
  muted: boolean;
  onCommitVolume: (volume: number) => void | Promise<void>;
  onToggleMute: () => void | Promise<void>;
  onDragStateChange?: (dragging: boolean) => void;
  label?: string;
  compact?: boolean;
  debounceMs?: number;
};

export function SystemVolumeSlider({
  volume,
  muted,
  onCommitVolume,
  onToggleMute,
  onDragStateChange,
  label = "System",
  compact = false,
  debounceMs = DEFAULT_DEBOUNCE_MS,
}: SystemVolumeSliderProps) {
  const mediaCtx = useOptionalMediaStatus();
  const [draftPct, setDraftPct] = useState<number | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const notifyDragRef = useRef<(dragging: boolean) => void>(() => {});
  notifyDragRef.current = (dragging: boolean) => {
    onDragStateChange?.(dragging);
    mediaCtx?.setVolumeDragging(dragging);
  };
  const controllerRef = useRef<SystemVolumeController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createSystemVolumeController({
      debounceMs,
      onCommitVolume,
      onDraftChange: setDraftPct,
    });
  }
  const controller = controllerRef.current;
  controller.setDebounceMs(debounceMs);
  controller.setOnCommitVolume(onCommitVolume);

  // Clean up any active window pointer listeners and pending debounce timer on unmount without flushing IPC
  useEffect(() => {
    controller.mount();
    return () => {
      if (controller.isDragging()) {
        notifyDragRef.current(false);
      }
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      controller.dispose();
    };
  }, [controller]);

  const externalPct = clampPercent(clampSystemVolume(volume) * 100);
  const displayPct = draftPct !== null ? draftPct : externalPct;
  const shownText = muted && draftPct === null ? "0%" : `${displayPct}%`;

  function pctFromClientX(clientX: number): number | null {
    const track = trackRef.current;
    if (!track) {
      return null;
    }
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) {
      return null;
    }
    return clampPercent(((clientX - rect.left) / rect.width) * 100);
  }

  function startPointerDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.focus();

    dragCleanupRef.current?.();
    dragCleanupRef.current = null;

    const activePointerId = event.pointerId;
    controller.pointerDown();
    notifyDragRef.current(true);
    const initialPct = pctFromClientX(event.clientX);
    if (initialPct !== null) {
      controller.change(initialPct);
    }

    const onWindowPointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== activePointerId) {
        return;
      }
      const nextPct = pctFromClientX(moveEvent.clientX);
      if (nextPct !== null) {
        controller.change(nextPct);
      }
    };

    const stopListening = () => {
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("pointerup", onWindowPointerUp);
      window.removeEventListener("pointercancel", onWindowPointerCancel);
      dragCleanupRef.current = null;
    };

    const onWindowPointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== activePointerId) {
        return;
      }
      stopListening();
      controller.finishDrag(true);
      notifyDragRef.current(false);
    };

    const onWindowPointerCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== activePointerId) {
        return;
      }
      stopListening();
      controller.finishDrag(false);
      notifyDragRef.current(false);
    };

    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    dragCleanupRef.current = stopListening;
  }

  function handleSliderKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? KEYBOARD_LARGE_STEP_PCT : KEYBOARD_STEP_PCT;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      controller.change(displayPct - step);
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      controller.change(displayPct + step);
    } else if (event.key === "PageDown") {
      event.preventDefault();
      controller.change(displayPct - KEYBOARD_LARGE_STEP_PCT);
    } else if (event.key === "PageUp") {
      event.preventDefault();
      controller.change(displayPct + KEYBOARD_LARGE_STEP_PCT);
    } else if (event.key === "Home") {
      event.preventDefault();
      controller.change(0);
    } else if (event.key === "End") {
      event.preventDefault();
      controller.change(100);
    }
  }

  return (
    <div className="flex items-center gap-2 border-t border-border/60 pt-1.5">
      <button
        type="button"
        aria-label={muted ? "Unmute system audio" : "Mute system audio"}
        onClick={() => void onToggleMute()}
        className="rounded border border-border bg-card p-1 hover:bg-accent"
      >
        {muted ? (
          <VolumeX size={compact ? 11 : 12} aria-hidden="true" />
        ) : (
          <Volume2 size={compact ? 11 : 12} aria-hidden="true" />
        )}
      </button>
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label="System master volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={displayPct}
        aria-valuetext={shownText}
        onPointerDown={startPointerDrag}
        onKeyDown={handleSliderKeyDown}
        className="relative flex h-6 flex-1 cursor-pointer touch-none select-none items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div
          ref={trackRef}
          className="relative h-1.5 w-full rounded-full bg-muted"
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-primary"
            style={{
              width: `${displayPct}%`,
              backgroundColor: "var(--desk-ornament, var(--primary))",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background bg-primary shadow-xs"
            style={{
              left: `${displayPct}%`,
              backgroundColor: "var(--desk-ornament, var(--primary))",
            }}
          />
        </div>
      </div>
      <span
        className={`${compact ? "w-7" : "w-8"} text-right font-mono text-[10px] tabular-nums text-muted-foreground`}
      >
        {shownText}
      </span>
    </div>
  );
}
