import { describe, expect, test } from "bun:test";
import type { AudioDeviceInfo, MediaPlayerInfo, MediaStatusSnapshot } from "../desk";
import { formatAudioDeviceLabel } from "./AudioDevicePicker";
import {
  DEFAULT_AUDIO_SINK_TARGET,
  EMPTY_MEDIA,
  mediaSnapshotsEqual,
  resolveTargetAudioSink,
} from "./mediaStatus";
import {
  clampSystemVolume,
  createSystemVolumeController,
} from "./SystemVolumeSlider";

const basePlayer: MediaPlayerInfo = {
  bus_name: "org.mpris.MediaPlayer2.spotify",
  name: "Spotify",
  status: "Playing",
  title: "Golden Throne",
  artist: "Custodes",
};

const baseSnapshot: MediaStatusSnapshot = {
  supported: true,
  active_bus: "org.mpris.MediaPlayer2.spotify",
  players: [basePlayer],
};

describe("mediaSnapshotsEqual", () => {
  test("returns true for structurally identical snapshots", () => {
    const clone: MediaStatusSnapshot = {
      supported: true,
      active_bus: "org.mpris.MediaPlayer2.spotify",
      players: [{ ...basePlayer }],
    };
    expect(mediaSnapshotsEqual(baseSnapshot, clone)).toBe(true);
    expect(mediaSnapshotsEqual(EMPTY_MEDIA, { supported: false, active_bus: null, players: [] })).toBe(
      true,
    );
  });

  test("returns false when supported, active_bus, player count, or player metadata changes", () => {
    expect(mediaSnapshotsEqual(baseSnapshot, { ...baseSnapshot, supported: false })).toBe(false);
    expect(mediaSnapshotsEqual(baseSnapshot, { ...baseSnapshot, active_bus: null })).toBe(false);
    expect(mediaSnapshotsEqual(baseSnapshot, { ...baseSnapshot, players: [] })).toBe(false);
    expect(
      mediaSnapshotsEqual(baseSnapshot, {
        ...baseSnapshot,
        players: [{ ...basePlayer, status: "Paused" }],
      }),
    ).toBe(false);
    expect(
      mediaSnapshotsEqual(baseSnapshot, {
        ...baseSnapshot,
        players: [{ ...basePlayer, title: "Vigil" }],
      }),
    ).toBe(false);
  });
});

describe("resolveTargetAudioSink", () => {
  const devices: AudioDeviceInfo[] = [
    { id: 42, name: "USB DAC", kind: "sink", is_default: true },
    { id: 58, name: "HDMI Monitor", kind: "sink", is_default: false },
    { id: 71, name: "USB Microphone", kind: "source", is_default: true },
  ];

  test("resolves matching sink name to its numeric id string", () => {
    const resolved = resolveTargetAudioSink("HDMI Monitor", devices);
    expect(resolved.targetSink).toBe("58");
    expect(resolved.matchedDevice?.id).toBe(58);
  });

  test("falls back to @DEFAULT_AUDIO_SINK@ when preferred name is null, missing, or matches only a source", () => {
    expect(resolveTargetAudioSink(null, devices)).toEqual({
      targetSink: DEFAULT_AUDIO_SINK_TARGET,
      matchedDevice: null,
    });
    expect(resolveTargetAudioSink("Offline Headphones", devices)).toEqual({
      targetSink: DEFAULT_AUDIO_SINK_TARGET,
      matchedDevice: null,
    });
    expect(resolveTargetAudioSink("USB Microphone", devices)).toEqual({
      targetSink: DEFAULT_AUDIO_SINK_TARGET,
      matchedDevice: null,
    });
  });
});

describe("formatAudioDeviceLabel & clampSystemVolume", () => {
  test("strips PipeWire boilerplate suffixes and falls back to raw trimmed name if empty", () => {
    expect(formatAudioDeviceLabel("Built-in Audio Analog Stereo")).toBe("Built-in Audio");
    expect(formatAudioDeviceLabel("Focusrite Digital Stereo (IEC958)")).toBe("Focusrite");
    expect(formatAudioDeviceLabel("RME Babyface Pro Audio")).toBe("RME Babyface");
    expect(formatAudioDeviceLabel("HDMI / DisplayPort Multichannel")).toBe("HDMI / DisplayPort");
    expect(formatAudioDeviceLabel("Easy Effects Sink")).toBe("EasyEffects Sink");
    expect(formatAudioDeviceLabel("Analog Stereo")).toBe("Analog Stereo");
    expect(formatAudioDeviceLabel("Digital Stereo (IEC958)")).toBe("Digital Stereo (IEC958)");
    expect(formatAudioDeviceLabel("Pro Audio")).toBe("Pro Audio");
    expect(formatAudioDeviceLabel("Multichannel")).toBe("Multichannel");
    expect(formatAudioDeviceLabel("   ")).toBe("");
  });

  test("formats real Arch/PipeWire ALSA node IDs, EasyEffects, and NVIDIA HDMI monitor sinks", () => {
    expect(
      formatAudioDeviceLabel("alsa_output.usb-Solid_State_Logic_SSL_2__Mk_II-00.HiFi__Line1__sink"),
    ).toBe("Solid State Logic SSL 2+ Mk II — Line 1");
    expect(
      formatAudioDeviceLabel("alsa_output.usb-Solid_State_Logic_SSL_2__Mk_II-00.HiFi__Line2__sink"),
    ).toBe("Solid State Logic SSL 2+ Mk II — Line 2");
    expect(formatAudioDeviceLabel("* easyeffects_sink")).toBe("EasyEffects Sink");
    expect(
      formatAudioDeviceLabel(
        "GA102 High Definition Audio Controller Digital Stereo (HDMI) [LS49AG95]",
      ),
    ).toBe("NVIDIA HDMI (LS49AG95)");
  });

  test("clamps non-finite and out-of-range volumes to [0, 1]", () => {
    expect(clampSystemVolume(0.5)).toBe(0.5);
    expect(clampSystemVolume(-0.2)).toBe(0);
    expect(clampSystemVolume(1.5)).toBe(1);
    expect(clampSystemVolume(Number.NaN)).toBe(0);
    expect(clampSystemVolume(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe("SystemVolumeSlider controller", () => {
  test("suppresses external volume updates while dragging and restores external sync after release", () => {
    const commits: number[] = [];
    const drafts: Array<number | null> = [];
    const ctrl = createSystemVolumeController({
      debounceMs: 30,
      onCommitVolume: (vol) => {
        commits.push(vol);
      },
      onDraftChange: (draft) => {
        drafts.push(draft);
      },
    });

    expect(ctrl.getDisplayPct(0.4)).toBe(40);

    ctrl.pointerDown();
    expect(ctrl.isDragging()).toBe(true);
    ctrl.change(62);
    expect(ctrl.getDraftPct()).toBe(62);
    // Stale external poll value (0.4) must not overwrite active drag draft
    expect(ctrl.getDisplayPct(0.4)).toBe(62);
    expect(ctrl.getDisplayPct(0.15)).toBe(62);

    ctrl.finishDrag(true);
    expect(ctrl.isDragging()).toBe(false);
    expect(ctrl.getDraftPct()).toBeNull();
    expect(ctrl.getDisplayPct(0.62)).toBe(62);
    expect(commits).toEqual([0.62]);
    expect(drafts).toEqual([62, null]);
  });

  test("coalesces rapid drag events into a single trailing debounced commit", async () => {
    const commits: number[] = [];
    const ctrl = createSystemVolumeController({
      debounceMs: 25,
      onCommitVolume: (vol) => {
        commits.push(vol);
      },
    });

    ctrl.pointerDown();
    ctrl.change(20);
    ctrl.change(35);
    ctrl.change(50);
    ctrl.change(72);

    // Nothing committed synchronously while dragging
    expect(commits).toEqual([]);

    await waitMs(45);
    expect(commits).toEqual([0.72]);

    // Releasing after debounce already fired does not double-commit
    ctrl.finishDrag(true);
    expect(commits).toEqual([0.72]);
  });

  test("flushes pending value immediately on pointer-up without a duplicate timer fire", async () => {
    const commits: number[] = [];
    const ctrl = createSystemVolumeController({
      debounceMs: 30,
      onCommitVolume: (vol) => {
        commits.push(vol);
      },
    });

    ctrl.pointerDown();
    ctrl.change(85);
    expect(commits).toEqual([]);

    // Pointer-up flushes synchronously
    ctrl.finishDrag(true);
    expect(commits).toEqual([0.85]);

    // Waiting past debounce window must not fire a second commit
    await waitMs(50);
    expect(commits).toEqual([0.85]);
  });

  test("pointer-cancel clears drag state without flushing pending IPC", async () => {
    const commits: number[] = [];
    const ctrl = createSystemVolumeController({
      debounceMs: 25,
      onCommitVolume: (vol) => {
        commits.push(vol);
      },
    });

    ctrl.pointerDown();
    ctrl.change(90);
    ctrl.finishDrag(false);
    expect(ctrl.isDragging()).toBe(false);
    expect(ctrl.getDraftPct()).toBeNull();
    expect(commits).toEqual([]);

    await waitMs(45);
    expect(commits).toEqual([]);
  });

  test("cancels pending debounce timer on unmount (dispose) and never fires IPC after unmount", async () => {
    const commits: number[] = [];
    const ctrl = createSystemVolumeController({
      debounceMs: 25,
      onCommitVolume: (vol) => {
        commits.push(vol);
      },
    });

    ctrl.pointerDown();
    ctrl.change(66);
    ctrl.dispose();

    expect(ctrl.isDragging()).toBe(false);
    // Calls after dispose are ignored
    ctrl.change(88);
    ctrl.finishDrag(true);

    await waitMs(50);
    expect(commits).toEqual([]);

    // StrictMode remount restores functionality cleanly
    ctrl.mount();
    ctrl.change(45);
    expect(commits).toEqual([0.45]);
  });

  test("commits immediately for non-drag (keyboard) changes and clamps out-of-range inputs", () => {
    const commits: number[] = [];
    const ctrl = createSystemVolumeController({
      debounceMs: 30,
      onCommitVolume: (vol) => {
        commits.push(vol);
      },
    });

    ctrl.change(33);
    ctrl.change(140);
    ctrl.change(-10);
    expect(commits).toEqual([0.33, 1, 0]);
  });
});
