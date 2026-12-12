import { Mic, RefreshCw, Speaker } from "lucide-react";
import { useMediaStatus } from "./mediaStatus";

export function formatAudioDeviceLabel(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return "";
  }
  const cleaned = trimmed
    .replace(/\bEasy Effects Sink\b/gi, "EasyEffects")
    .replace(/\s*\bDigital Stereo \(IEC958\)\s*$/i, "")
    .replace(/\s*\bAnalog Stereo\s*$/i, "")
    .replace(/\s*\bPro Audio\s*$/i, "")
    .replace(/\s*\bMultichannel\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : trimmed;
}

export type AudioDevicePickerProps = {
  compact?: boolean;
};

export function AudioDevicePicker({ compact = false }: AudioDevicePickerProps) {
  const {
    audioDevices,
    audioDevicesLoading,
    audioDevicesError,
    preferredAudioSinkName,
    refreshAudioDevices,
    selectAudioSink,
  } = useMediaStatus();

  const sinks = audioDevices.devices.filter((device) => device.kind === "sink");
  const orderedSources = audioDevices.devices
    .filter((device) => device.kind === "source")
    .sort((a, b) => Number(b.is_default) - Number(a.is_default));
  const selectedExists =
    preferredAudioSinkName !== null && sinks.some((sink) => sink.name === preferredAudioSinkName);
  const selectValue = selectedExists && preferredAudioSinkName ? preferredAudioSinkName : "";
  const activeSourceValue = orderedSources[0]?.name ?? "";

  return (
    <div
      className={
        compact
          ? "space-y-1.5 border-t border-border/60 pt-1.5"
          : "mt-2 space-y-2 border-t border-border/60 pt-2"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <Speaker size={10} aria-hidden="true" />
          Audio Output
        </span>
        <button
          type="button"
          aria-label="Refresh audio devices"
          title="Refresh PipeWire audio devices"
          disabled={audioDevicesLoading}
          onClick={() => void refreshAudioDevices()}
          className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
        >
          <RefreshCw
            size={10}
            className={audioDevicesLoading ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          <span>{audioDevicesLoading ? "Scanning…" : "Refresh"}</span>
        </button>
      </div>

      {audioDevicesLoading && audioDevices.devices.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">Loading audio devices…</p>
      ) : audioDevicesError ? (
        <div
          role="alert"
          className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] text-destructive"
        >
          {audioDevicesError}
        </div>
      ) : !audioDevices.supported ? (
        <p className="text-[11px] text-muted-foreground">
          System audio selection requires Linux PipeWire (wpctl).
        </p>
      ) : sinks.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">No output sinks detected.</p>
      ) : (
        <div className="space-y-1.5">
          <select
            aria-label="PipeWire output sink"
            value={selectValue}
            onChange={(event) => {
              const next = event.currentTarget.value;
              selectAudioSink(next.length > 0 ? next : null);
            }}
            className="w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="">System Default</option>
            {sinks.map((sink) => {
              const friendly = formatAudioDeviceLabel(sink.name);
              return (
                <option key={sink.id} value={sink.name} title={sink.name}>
                  {sink.is_default ? `* ${friendly}` : friendly}
                </option>
              );
            })}
          </select>

          {preferredAudioSinkName && !selectedExists ? (
            <p className="text-[10px] text-amber-800 dark:text-amber-300">
              Saved output &ldquo;{formatAudioDeviceLabel(preferredAudioSinkName)}&rdquo; is offline — using System Default.
            </p>
          ) : null}

          {orderedSources.length > 0 ? (
            <div className="space-y-1 pt-0.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                <Mic size={10} aria-hidden="true" />
                Input Sources
              </span>
              <select
                disabled
                aria-label="PipeWire input sources (read-only)"
                value={activeSourceValue}
                className="w-full cursor-not-allowed rounded border border-border/70 bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground opacity-90"
              >
                {orderedSources.map((source) => {
                  const friendly = formatAudioDeviceLabel(source.name);
                  return (
                    <option key={source.id} value={source.name} title={source.name}>
                      {source.is_default ? `${friendly} (Default)` : friendly}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
