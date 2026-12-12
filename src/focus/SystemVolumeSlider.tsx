import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";

const DEFAULT_DEBOUNCE_MS = 80;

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
  label?: string;
  compact?: boolean;
  debounceMs?: number;
};

export function SystemVolumeSlider({
  volume,
  muted,
  onCommitVolume,
  onToggleMute,
  label = "System",
  compact = false,
  debounceMs = DEFAULT_DEBOUNCE_MS,
}: SystemVolumeSliderProps) {
  const [draftPct, setDraftPct] = useState<number | null>(null);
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

  // Clean up any pending debounce timer on unmount without flushing IPC
  useEffect(() => {
    controller.mount();
    return () => {
      controller.dispose();
    };
  }, [controller]);

  const externalPct = clampPercent(clampSystemVolume(volume) * 100);
  const displayPct = draftPct !== null ? draftPct : externalPct;
  const shownText = muted && draftPct === null ? "0%" : `${displayPct}%`;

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
      <input
        type="range"
        min={0}
        max={100}
        aria-label="System master volume"
        value={displayPct}
        onPointerDown={(event) => {
          controller.pointerDown();
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Ignore synthetic events without an active pointer
          }
        }}
        onPointerUp={() => controller.finishDrag(true)}
        onLostPointerCapture={() => controller.finishDrag(true)}
        onPointerCancel={() => controller.finishDrag(false)}
        onChange={(event) => {
          controller.change(Number(event.currentTarget.value));
        }}
        onBlur={() => controller.finishDrag(true)}
        className="h-1.5 flex-1 cursor-pointer accent-primary"
      />
      <span
        className={`${compact ? "w-7" : "w-8"} text-right font-mono text-[10px] tabular-nums text-muted-foreground`}
      >
        {shownText}
      </span>
    </div>
  );
}
