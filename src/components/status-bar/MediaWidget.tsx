import { Headphones, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { AMBIENT_SOUNDS, useAmbientSound } from "@/focus/ambientAudio";
import { AudioDevicePicker } from "@/focus/AudioDevicePicker";
import { formatAudioTime } from "@/focus/audiobookPlayer";
import { useFastMediaPolling, useMediaStatus } from "@/focus/mediaStatus";
import type { SharedWidgetProps } from "./HermesWidget";
import { WidgetPopover } from "./WidgetPopover";

export function MediaWidget({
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
  const audio = useAmbientSound();
  const mediaCtx = useMediaStatus();
  useFastMediaPolling(open);

  const activePlayer = mediaCtx.activePlayer;
  const activeAmbientOpt = AMBIENT_SOUNDS.find((s) => s.id === audio.activeSound) ?? null;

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

  const mediaPillText =
    activePlayer && activePlayer.status === "Playing"
      ? activePlayer.title || activePlayer.name
      : audio.playing && activeAmbientOpt
        ? activeAmbientOpt.label
        : audio.playing
          ? "Ambient Mix"
          : activePlayer
            ? activePlayer.title || activePlayer.name
            : "Audio";

  const livePlaying =
    (activePlayer && activePlayer.status === "Playing") || (audio.playing && !audio.muted);

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        data-drop-edge={dropEdge ?? undefined}
        className="desk-status-widget"
        aria-expanded={open}
        onClick={onToggle}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
      >
        {livePlaying ? (
          <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
        ) : null}
        <Headphones size={12} aria-hidden="true" />
        <span className="max-w-[140px] truncate">{mediaPillText}</span>
      </button>

      <WidgetPopover
        open={open}
        title="Audio & Media"
        widgetId="media"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-3">
          <div className="space-y-2 rounded border border-border bg-background/70 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                System Player
              </span>
              {mediaCtx.media.supported && mediaCtx.media.players.length > 1 ? (
                <select
                  aria-label="System media player"
                  value={activePlayer?.bus_name ?? ""}
                  onChange={(event) => mediaCtx.setPreferredBus(event.target.value)}
                  className="max-w-32 rounded border border-border bg-card px-1 py-0.5 text-[11px]"
                >
                  {mediaCtx.media.players.map((p) => (
                    <option key={p.bus_name} value={p.bus_name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ) : activePlayer ? (
                <span className="text-[10px] text-muted-foreground">{activePlayer.name}</span>
              ) : null}
            </div>

            {!mediaCtx.mediaChecked ? (
              <p className="text-muted-foreground">Checking system media…</p>
            ) : !mediaCtx.media.supported ? (
              <p className="text-muted-foreground">Available on Linux desktop (MPRIS2).</p>
            ) : !activePlayer ? (
              <p className="text-muted-foreground">
                No player active (Spotify, YouTube, SciSonic).
              </p>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  {activePlayer.art_url ? (
                    <img
                      src={activePlayer.art_url}
                      alt=""
                      className="h-9 w-9 shrink-0 rounded border border-border object-cover"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div className="desk-marquee-viewport font-medium text-foreground">
                      <span
                        className={
                          (activePlayer.title || activePlayer.name).length > 22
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
                          (activePlayer.artist || activePlayer.status).length > 24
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
                      className="rounded border border-border bg-card p-1 hover:bg-accent"
                    >
                      <SkipBack size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={activePlayer.status === "Playing" ? "Pause" : "Play"}
                      onClick={() => void mediaCtx.sendMediaAction("play-pause")}
                      className="rounded bg-primary p-1 text-primary-foreground"
                    >
                      {activePlayer.status === "Playing" ? (
                        <Pause size={12} aria-hidden="true" />
                      ) : (
                        <Play size={12} aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="Next track"
                      onClick={() => void mediaCtx.sendMediaAction("next")}
                      className="rounded border border-border bg-card p-1 hover:bg-accent"
                    >
                      <SkipForward size={12} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {mediaLengthSec !== null ? (
                  <div className="space-y-0.5">
                    <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary transition-all"
                        style={{ width: `${mediaProgressPct}%` }}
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
              <div className="flex items-center gap-2 border-t border-border/60 pt-1.5">
                <button
                  type="button"
                  aria-label={
                    mediaCtx.systemVolume.muted ? "Unmute system audio" : "Mute system audio"
                  }
                  onClick={() => void mediaCtx.toggleSystemMute()}
                  className="rounded border border-border bg-card p-1 hover:bg-accent"
                >
                  {mediaCtx.systemVolume.muted ? (
                    <VolumeX size={11} aria-hidden="true" />
                  ) : (
                    <Volume2 size={11} aria-hidden="true" />
                  )}
                </button>
                <span className="text-[10px] text-muted-foreground">Sys</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  aria-label="System master volume"
                  value={Math.round(mediaCtx.systemVolume.volume * 100)}
                  onChange={(event) =>
                    void mediaCtx.setSystemVolume(Number(event.target.value) / 100)
                  }
                  className="h-1.5 flex-1 cursor-pointer accent-primary"
                />
                <span className="w-7 text-right text-[10px] text-muted-foreground">
                  {mediaCtx.systemVolume.muted
                    ? "0%"
                    : `${Math.round(mediaCtx.systemVolume.volume * 100)}%`}
                </span>
              </div>
            ) : null}

            <AudioDevicePicker compact />
          </div>

          {/* Embedded Ambient Mini-Control */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Ambient Mini-Control
                </span>
                {audio.isDucked ? (
                  <span className="rounded bg-primary/15 px-1 py-0.2 text-[9px] font-medium text-primary">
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
                  Stop
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {AMBIENT_SOUNDS.map((sound) => {
                const active = audio.layers[sound.id]?.active === true;
                return (
                  <button
                    key={sound.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => audio.toggleLayer(sound.id)}
                    className={`rounded border px-2 py-1 text-left ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-accent"
                    }`}
                  >
                    {sound.label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                aria-label={audio.muted ? "Unmute ambient audio" : "Mute ambient audio"}
                onClick={audio.toggleMute}
                className="rounded border border-border bg-background p-1 hover:bg-accent"
              >
                {audio.muted ? (
                  <VolumeX size={12} aria-hidden="true" />
                ) : (
                  <Volume2 size={12} aria-hidden="true" />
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
              <span className="w-7 text-right text-[10px] text-muted-foreground">
                {audio.muted ? "0%" : `${Math.round(audio.volume * 100)}%`}
              </span>
            </div>
          </div>
        </div>
      </WidgetPopover>
    </>
  );
}
