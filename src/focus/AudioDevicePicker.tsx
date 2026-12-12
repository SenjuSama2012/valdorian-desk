import { Mic, RefreshCw, Speaker } from "lucide-react";
import { useMediaStatus } from "./mediaStatus";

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
  const sources = audioDevices.devices.filter((device) => device.kind === "source");
  const selectedExists =
    preferredAudioSinkName !== null && sinks.some((sink) => sink.name === preferredAudioSinkName);
  const selectValue = selectedExists && preferredAudioSinkName ? preferredAudioSinkName : "";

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
            className="w-full rounded border border-border bg-card px-1.5 py-1 text-[11px] text-foreground outline-none focus:border-primary"
          >
            <option value="">System Default</option>
            {sinks.map((sink) => (
              <option key={sink.id} value={sink.name}>
                {sink.is_default ? `* ${sink.name}` : sink.name}
              </option>
            ))}
          </select>

          {preferredAudioSinkName && !selectedExists ? (
            <p className="text-[10px] text-amber-800 dark:text-amber-300">
              Saved output &ldquo;{preferredAudioSinkName}&rdquo; is offline — using System Default.
            </p>
          ) : null}

          {sources.length > 0 ? (
            <div className="space-y-1 pt-0.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                <Mic size={10} aria-hidden="true" />
                Input Sources
              </span>
              <ul className="space-y-0.5 text-[10px] text-muted-foreground">
                {sources.map((source) => (
                  <li
                    key={source.id}
                    className="flex items-center justify-between gap-1.5 truncate rounded bg-muted/40 px-1.5 py-0.5"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {source.is_default ? (
                        <span
                          className="mr-1 font-semibold text-primary"
                          title="Default input source"
                        >
                          *
                        </span>
                      ) : null}
                      {source.name}
                    </span>
                    {source.is_default ? (
                      <span className="shrink-0 rounded bg-primary/10 px-1 text-[9px] font-medium text-primary">
                        Default
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
