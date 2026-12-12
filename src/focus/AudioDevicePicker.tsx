import { Mic, RefreshCw, Speaker } from "lucide-react";
import { useMediaStatus } from "./mediaStatus";

function formatAlsaPortLabel(profilePart: string): string {
  const trimmed = profilePart.trim();
  if (trimmed.length === 0) {
    return "";
  }
  const lower = trimmed.toLowerCase();
  if (
    lower === "analog-stereo" ||
    lower === "digital-stereo" ||
    lower === "iec958-stereo" ||
    lower === "pro-audio" ||
    lower === "multichannel"
  ) {
    return "";
  }
  if (lower.startsWith("hdmi")) {
    return "HDMI";
  }
  if (trimmed.includes("__")) {
    const parts = trimmed.split("__").filter((part) => part.length > 0);
    const filtered = parts.filter((part, idx) => {
      const partLower = part.toLowerCase();
      if (idx === 0 && partLower === "hifi") {
        return false;
      }
      if (idx === parts.length - 1 && (partLower === "sink" || partLower === "source")) {
        return false;
      }
      return true;
    });
    if (filtered.length === 0) {
      return "";
    }
    return filtered
      .map((part) =>
        part
          .replace(/[_-]+/g, " ")
          .replace(/([a-zA-Z])(\d+)\b/g, "$1 $2")
          .replace(/\s{2,}/g, " ")
          .trim(),
      )
      .filter((part) => part.length > 0)
      .join(" ");
  }
  return trimmed
    .replace(/[_-]+/g, " ")
    .replace(/([a-zA-Z])(\d+)\b/g, "$1 $2")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function formatPipeWireAlsaNode(rawNode: string): string | null {
  const withoutPrefix = rawNode.startsWith("alsa_output.")
    ? rawNode.slice("alsa_output.".length)
    : rawNode.startsWith("alsa_input.")
      ? rawNode.slice("alsa_input.".length)
      : null;
  if (withoutPrefix === null) {
    return null;
  }

  const dotIdx = withoutPrefix.indexOf(".");
  const deviceSegment = dotIdx >= 0 ? withoutPrefix.slice(0, dotIdx) : withoutPrefix;
  const profileSegment = dotIdx >= 0 ? withoutPrefix.slice(dotIdx + 1) : "";

  let deviceName = deviceSegment
    .replace(/^(?:usb|pci|platform|bluez)[-_]/i, "")
    .replace(/-\d{2}$/, "");
  // PipeWire/udev encodes "+" (e.g. "SSL 2+ Mk II") as double underscores ("SSL_2__Mk_II")
  deviceName = deviceName
    .replace(/(\d)__/g, "$1+ ")
    .replace(/_+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  const portLabel = formatAlsaPortLabel(profileSegment);
  if (deviceName.length === 0) {
    return portLabel.length > 0 ? portLabel : null;
  }
  return portLabel.length > 0 ? `${deviceName} — ${portLabel}` : deviceName;
}

export function formatAudioDeviceLabel(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return "";
  }
  const isDefaultMarker = trimmed.startsWith("* ");
  const withoutMarker = isDefaultMarker ? trimmed.slice(2).trim() : trimmed;
  if (withoutMarker.length === 0) {
    return trimmed;
  }

  if (/^(?:easyeffects_sink|easy\s*effects\s*sink)$/i.test(withoutMarker)) {
    return "EasyEffects Sink";
  }

  const alsaFormatted = formatPipeWireAlsaNode(withoutMarker);
  if (alsaFormatted !== null && alsaFormatted.length > 0) {
    return alsaFormatted;
  }

  const nvidiaHdmiMatch =
    /^(?:GA|AD|TU|GP|GM|GB)\d+\s+High Definition Audio Controller\b.*?\bHDMI\b(?:\))?\s*(?:\[([^\]]+)\])?/i.exec(
      withoutMarker,
    );
  if (nvidiaHdmiMatch) {
    const monitorTag = nvidiaHdmiMatch[1]?.trim() ?? "";
    return monitorTag.length > 0 ? `NVIDIA HDMI (${monitorTag})` : "NVIDIA HDMI";
  }

  const cleaned = withoutMarker
    .replace(/\bEasy Effects Sink\b/gi, "EasyEffects Sink")
    .replace(/\bHigh Definition Audio Controller\b/gi, "")
    .replace(/\s*\bDigital Stereo \(IEC958\)\s*$/i, "")
    .replace(/\s*\bDigital Stereo\b/gi, "")
    .replace(/\s*\bAnalog Stereo\s*$/i, "")
    .replace(/\s*\bPro Audio\s*$/i, "")
    .replace(/\s*\bMultichannel\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : withoutMarker;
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
