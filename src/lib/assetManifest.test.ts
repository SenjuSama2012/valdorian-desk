import { describe, expect, test } from "bun:test";
import {
  assetUrl,
  getBackdropEntry,
  getCrestEntry,
  getFrameEntry,
  getPatinaEntry,
  getPropEntry,
  getSurfaceEntry,
  listSurfaceEntries,
} from "./assetManifest";

describe("assetManifest accessors & traversal guards", () => {
  test("assetUrl resolves valid relative paths and rejects traversal / encoding attacks", () => {
    expect(assetUrl("frames/heirloom-walnut.webp")).toBe("/assets/frames/heirloom-walnut.webp");
    expect(assetUrl("/crests/custodes.webp")).toBe("/assets/crests/custodes.webp");
    expect(assetUrl("")).toBe("");
    expect(assetUrl("../secret.txt")).toBe("");
    expect(assetUrl("frames\\win.webp")).toBe("");
    expect(assetUrl("frames/%2e%2e/secret")).toBe("");
    expect(assetUrl("http://evil.example.test/x.webp")).toBe("");
    expect(assetUrl("frames/bad\0.webp")).toBe("");
  });

  test("lookup helpers reject prototype keys fail-closed", () => {
    for (const bad of ["__proto__", "constructor", "prototype", "toString", ""]) {
      expect(getFrameEntry(bad)).toBeNull();
      expect(getSurfaceEntry(bad)).toBeNull();
      expect(getPatinaEntry(bad)).toBeNull();
      expect(getCrestEntry(bad)).toBeNull();
      expect(getPropEntry(bad)).toBeNull();
      expect(getBackdropEntry(bad)).toBeNull();
    }
  });

  test("indexes all expected Wave 6A frames, surfaces, patina, crests, props, and backdrops", () => {
    expect(getFrameEntry("heirloom-walnut")?.sliceInsetPx).toBeGreaterThan(0);
    expect(getFrameEntry("auramite-filigree")?.sliceInsetPx).toBeGreaterThan(0);
    expect(getFrameEntry("obsidian-iron")?.sliceInsetPx).toBeGreaterThan(0);
    expect(getFrameEntry("cogitator-brass")?.sliceInsetPx).toBeGreaterThan(0);
    expect(getFrameEntry("marble-alabaster")?.sliceInsetPx).toBeGreaterThan(0);
    expect(getFrameEntry("wraithbone-spire")?.sliceInsetPx).toBeGreaterThan(0);

    expect(listSurfaceEntries().map((s) => s.id)).toEqual([
      "cotton-vellum",
      "ruled-linen",
      "parchment-scriptorium",
      "slate-felt",
    ]);

    expect(getPatinaEntry("wood-l3")).not.toBeNull();
    expect(getPatinaEntry("vellum-l5")).not.toBeNull();
    expect(getCrestEntry("custodes")).not.toBeNull();
    expect(getCrestEntry("alpha-legion")).not.toBeNull();
    expect(getPropEntry("editorial-monogram")).not.toBeNull();
    expect(getBackdropEntry("ultramarines-dark")).not.toBeNull();
  });
});
