import { describe, expect, test } from "bun:test";
import type { MediaPlayerInfo, MediaStatusSnapshot } from "../desk";
import { EMPTY_MEDIA, mediaSnapshotsEqual } from "./mediaStatus";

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
