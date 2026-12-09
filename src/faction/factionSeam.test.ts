import { describe, expect, test } from "bun:test";
import { factionPaints, quietPaintIds, shieldHostOptions, normalizeStoredHost } from "@/look";
import { factionSealClassName, isCustodesSkin } from "./FactionSeam";

describe("FactionSeam (Adeptus Custodes)", () => {
  test("isCustodesSkin returns true only for custodes and false for all quiet & other faction paints", () => {
    expect(isCustodesSkin("custodes")).toBe(true);
    for (const quiet of quietPaintIds) {
      expect(isCustodesSkin(quiet)).toBe(false);
    }
    for (const faction of factionPaints) {
      if (faction.id !== "custodes") {
        expect(isCustodesSkin(faction.id)).toBe(false);
      }
    }
  });

  test("factionSealClassName returns cloth seal classes only for custodes", () => {
    expect(factionSealClassName("custodes")).toContain("custodes-seal");
    expect(factionSealClassName("custodes")).toContain("var(--desk-cloth)");
    expect(factionSealClassName("neutral")).toBe("");
    expect(factionSealClassName("iron-hands")).toBe("");
  });

  test("shieldHostOptions exposes all 4 Custodes hosts with complete metadata", () => {
    expect(shieldHostOptions.map((h) => h.id)).toEqual([
      "shadowkeepers",
      "aquilan-shield",
      "solar-watch",
      "dread-host",
    ]);
    for (const host of shieldHostOptions) {
      expect(host.label.trim().length).toBeGreaterThan(0);
      expect(host.gist.trim().length).toBeGreaterThan(0);
      expect(host.swatch).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  test("normalizeStoredHost falls back safely to shadowkeepers", () => {
    expect(normalizeStoredHost(null)).toBe("shadowkeepers");
    expect(normalizeStoredHost("")).toBe("shadowkeepers");
    expect(normalizeStoredHost("invalid-host")).toBe("shadowkeepers");
    expect(normalizeStoredHost("aquilan-shield")).toBe("aquilan-shield");
    expect(normalizeStoredHost("solar-watch")).toBe("solar-watch");
    expect(normalizeStoredHost("dread-host")).toBe("dread-host");
    expect(normalizeStoredHost("shadowkeepers")).toBe("shadowkeepers");
  });
});
