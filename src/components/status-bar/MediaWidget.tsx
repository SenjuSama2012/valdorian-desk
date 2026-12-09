import { Headphones, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { AMBIENT_SOUNDS, useAmbientSound } from "@/focus/ambientAudio";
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

  const activePlayer =
    mediaCtx.media.players.find((p) => p.bus_name === mediaCtx.media.active_bus) ??
    mediaCtx.media.players[0] ??
    null;
  const activeAmbientOpt = AMBIENT_SOUNDS.find((s) => s.id === audio.activeSound) ?? null;

  const mediaPillText =
    activePlayer && activePlayer.status === "Playing"
      ? activePlayer.title || activePlayer.name
      : audio.playing && activeAmbientOpt
        ? activeAmbientOpt.label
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
          <div className="space-y-1.5 rounded border border-border bg-background/70 p-2">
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
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-medium text-foreground">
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
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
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
            <div className="grid grid-cols-2 gap-1">
              {AMBIENT_SOUNDS.map((sound) => {
                const active = audio.activeSound === sound.id && audio.playing;
                return (
                  <button
                    key={sound.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => audio.toggleSound(sound.id)}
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
