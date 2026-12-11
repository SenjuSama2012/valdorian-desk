import { describe, expect, test } from "bun:test";
import {
  buildDeskAudioAmbientUrl,
  buildDeskAudioUrl,
  computeSleepFadeVolume,
  formatAudioTime,
} from "./audiobookPlayer";

describe("audiobookPlayer pure helpers", () => {
  test("buildDeskAudioUrl builds Linux/macOS and Windows URLs", () => {
    expect(buildDeskAudioUrl(42, 3, false)).toBe("desk-audio://localhost/42/3");
    expect(buildDeskAudioUrl(42, 3, true)).toBe("http://desk-audio.localhost/42/3");
    expect(buildDeskAudioUrl(-5, 0, false)).toBe("desk-audio://localhost/0/0");
  });

  test("buildDeskAudioAmbientUrl percent-encodes filenames across platforms", () => {
    expect(buildDeskAudioAmbientUrl("rain loop #1.ogg", false)).toBe(
      "desk-audio://localhost/ambient/rain%20loop%20%231.ogg",
    );
    expect(buildDeskAudioAmbientUrl("rain loop #1.ogg", true)).toBe(
      "http://desk-audio.localhost/ambient/rain%20loop%20%231.ogg",
    );
  });

  test("formatAudioTime formats MM:SS and H:MM:SS safely", () => {
    expect(formatAudioTime(0)).toBe("00:00");
    expect(formatAudioTime(-10)).toBe("00:00");
    expect(formatAudioTime(Number.NaN)).toBe("00:00");
    expect(formatAudioTime(65)).toBe("01:05");
    expect(formatAudioTime(3599)).toBe("59:59");
    expect(formatAudioTime(3661)).toBe("1:01:01");
  });

  test("computeSleepFadeVolume ramps smoothly over the final 5 seconds", () => {
    expect(computeSleepFadeVolume(1, 30, 5)).toBe(1);
    expect(computeSleepFadeVolume(1, 5, 5)).toBe(1);
    expect(computeSleepFadeVolume(1, 2.5, 5)).toBeCloseTo(0.5, 5);
    expect(computeSleepFadeVolume(0.8, 2.5, 5)).toBeCloseTo(0.4, 5);
    expect(computeSleepFadeVolume(1, 0, 5)).toBe(0);
    expect(computeSleepFadeVolume(1, -2, 5)).toBe(0);
  });
});
