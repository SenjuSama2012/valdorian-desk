import { useState } from "react";
import {
  BookOpen,
  Headphones,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { useNavigate } from "react-router";
import {
  AUDIOBOOK_SPEEDS,
  formatAudioTime,
  useAudiobookPlayer,
  type SleepTimerPreset,
} from "@/focus/audiobookPlayer";
import { WidgetPopover } from "./WidgetPopover";

type AudiobookWidgetProps = {
  open: boolean;
  barEl: HTMLElement | null;
  onToggle: () => void;
  onClose: () => void;
};

export function AudiobookWidget({
  open,
  barEl,
  onToggle,
  onClose,
}: AudiobookWidgetProps) {
  const navigate = useNavigate();
  const audiobook = useAudiobookPlayer();
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null);

  if (audiobook.activeBookId === null) {
    return null;
  }

  const activeTrack = audiobook.tracks[audiobook.trackIndex];
  const bookId = audiobook.activeBookId;

  return (
    <>
      <button
        ref={setTriggerEl}
        type="button"
        className="desk-status-widget"
        aria-expanded={open}
        aria-label={`Audiobook: ${audiobook.activeBookTitle}`}
        onClick={onToggle}
      >
        {audiobook.playing ? (
          <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
        ) : null}
        <Headphones size={12} aria-hidden="true" />
        <span className="max-w-[110px] truncate">{audiobook.activeBookTitle || "Audiobook"}</span>
        <span className="font-mono text-[10px] opacity-80">
          {formatAudioTime(audiobook.currentTime)}
        </span>
      </button>

      <WidgetPopover
        open={open}
        title="Audiobook"
        widgetId="audiobook"
        barEl={barEl}
        triggerEl={triggerEl}
        onClose={onClose}
      >
        <div className="space-y-2.5">
          <div className="min-w-0">
            <div className="truncate font-semibold text-foreground">
              {audiobook.activeBookTitle}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              Track {audiobook.trackIndex + 1} of {audiobook.tracks.length}
              {activeTrack ? ` · ${activeTrack.title}` : ""}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] text-muted-foreground">
              {formatAudioTime(audiobook.currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.floor(audiobook.duration || 1))}
              value={Math.floor(audiobook.currentTime)}
              aria-label="Audiobook seek"
              disabled={audiobook.duration <= 0}
              onChange={(e) => audiobook.seek(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-primary disabled:opacity-40"
            />
            <span className="font-mono text-[10px] text-muted-foreground">
              {audiobook.duration > 0 ? formatAudioTime(audiobook.duration) : "--:--"}
            </span>
          </div>

          <div className="flex items-center justify-center gap-1.5">
            <button
              type="button"
              aria-label="Previous track"
              onClick={audiobook.prevTrack}
              className="rounded border border-border bg-background p-1 hover:bg-accent"
            >
              <SkipBack size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Rewind 15 seconds"
              onClick={() => audiobook.skipBy(-15)}
              className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-1 text-[10px] hover:bg-accent"
            >
              <RotateCcw size={11} aria-hidden="true" />
              15
            </button>
            <button
              type="button"
              aria-label={audiobook.playing ? "Pause audiobook" : "Play audiobook"}
              onClick={audiobook.togglePlay}
              className="rounded bg-primary p-1.5 text-primary-foreground hover:opacity-90"
            >
              {audiobook.playing ? (
                <Pause size={13} aria-hidden="true" />
              ) : (
                <Play size={13} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              aria-label="Forward 30 seconds"
              onClick={() => audiobook.skipBy(30)}
              className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-1 text-[10px] hover:bg-accent"
            >
              30
              <RotateCw size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next track"
              disabled={audiobook.trackIndex >= audiobook.tracks.length - 1}
              onClick={audiobook.nextTrack}
              className="rounded border border-border bg-background p-1 hover:bg-accent disabled:opacity-40"
            >
              <SkipForward size={12} aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <label className="inline-flex items-center gap-1">
              <span className="text-muted-foreground">Speed</span>
              <select
                aria-label="Audiobook speed"
                value={String(audiobook.playbackRate)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (Number.isFinite(next)) {
                    audiobook.setPlaybackRate(next);
                  }
                }}
                className="rounded border border-border bg-background px-1 py-0.5 text-[11px]"
              >
                {AUDIOBOOK_SPEEDS.map((spd) => (
                  <option key={spd} value={String(spd)}>
                    {spd}x
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1">
              <Moon size={11} className="text-muted-foreground" aria-hidden="true" />
              <select
                aria-label="Audiobook sleep timer"
                value={audiobook.sleepTimer === null ? "" : String(audiobook.sleepTimer)}
                onChange={(e) => {
                  const raw = e.target.value;
                  let preset: SleepTimerPreset = null;
                  if (raw === "15") preset = 15;
                  else if (raw === "30") preset = 30;
                  else if (raw === "45") preset = 45;
                  else if (raw === "end") preset = "end";
                  audiobook.setSleepTimer(preset);
                }}
                className="rounded border border-border bg-background px-1 py-0.5 text-[11px]"
              >
                <option value="">Sleep: Off</option>
                <option value="15">15m</option>
                <option value="30">30m</option>
                <option value="45">45m</option>
                <option value="end">End of track</option>
              </select>
            </label>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={audiobook.pauseSystemMusicOnPlay}
              onChange={(e) => audiobook.setPauseSystemMusicOnPlay(e.target.checked)}
              className="accent-primary"
            />
            <span>Pause system music when audiobook plays</span>
          </label>

          <div className="flex items-center justify-between border-t border-border/60 pt-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                void navigate(`/library?book=${bookId}`);
              }}
              className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
            >
              <BookOpen size={11} aria-hidden="true" />
              Open Book →
            </button>
            <button
              type="button"
              onClick={() => {
                audiobook.stopBook();
                onClose();
              }}
              className="text-[11px] text-muted-foreground hover:text-destructive"
            >
              Close Player
            </button>
          </div>
        </div>
      </WidgetPopover>
    </>
  );
}
