import { describe, expect, test } from "bun:test";
import type { AudioDeviceInfo, MediaPlayerInfo, MediaStatusSnapshot } from "../desk";
import {
  DEFAULT_AUDIO_SINK_TARGET,
  EMPTY_MEDIA,
  mediaSnapshotsEqual,
  resolveTargetAudioSink,
} from "./mediaStatus";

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
