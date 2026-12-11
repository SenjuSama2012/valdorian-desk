import { describe, expect, test } from "bun:test";
import {
  AMBIENT_SOUNDS,
  AUTO_DUCK_FACTOR,
  computeEffectiveAmbientGain,
  customLoopLayerId,
  isProceduralAmbientId,
  parseCustomLoopFilename,
} from "./ambientAudio";

describe("ambientAudio pure helpers", () => {
  test("computeEffectiveAmbientGain handles normal, ducked, muted, and clamped inputs", () => {
    expect(computeEffectiveAmbientGain(0.5, false, false)).toBeCloseTo(0.5, 5);
    expect(computeEffectiveAmbientGain(0.5, false, true)).toBeCloseTo(0.5 * AUTO_DUCK_FACTOR, 5);
    expect(computeEffectiveAmbientGain(0.5, true, false)).toBe(0);
    expect(computeEffectiveAmbientGain(0.5, true, true)).toBe(0);
    expect(computeEffectiveAmbientGain(2.0, false, true)).toBeCloseTo(AUTO_DUCK_FACTOR, 5);
    expect(computeEffectiveAmbientGain(-1, false, false)).toBe(0);
    expect(computeEffectiveAmbientGain(Number.NaN, false, false)).toBe(0);
  });

  test("exposes all 6 procedural ambient layers", () => {
    expect(AMBIENT_SOUNDS.map((s) => s.id)).toEqual([
      "rain",
      "brown",
      "study",
      "cathedral",
      "hearth",
      "starship",
    ]);
    expect(isProceduralAmbientId("hearth")).toBe(true);
    expect(isProceduralAmbientId("starship")).toBe(true);
    expect(isProceduralAmbientId("custom:foo.ogg")).toBe(false);
  });

  test("custom loop layer id round-trips safely", () => {
    const id = customLoopLayerId("rain-loop.ogg");
    expect(id).toBe("custom:rain-loop.ogg");
    expect(parseCustomLoopFilename(id)).toBe("rain-loop.ogg");
    expect(parseCustomLoopFilename("rain")).toBeNull();
    expect(parseCustomLoopFilename("custom:")).toBeNull();
  });
});
