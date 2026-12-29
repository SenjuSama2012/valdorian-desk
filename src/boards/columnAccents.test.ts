import { describe, expect, it } from "bun:test";
import {
  COLUMN_ACCENT_OPTIONS,
  columnAccentLabel,
  columnAccentToWire,
  normalizeColumnAccentId,
} from "./columnAccents";

describe("columnAccents", () => {
  it("exposes all 9 semantic accent options starting with neutral", () => {
    expect(COLUMN_ACCENT_OPTIONS.map((o) => o.id)).toEqual([
      "neutral",
      "slate",
      "indigo",
      "sky",
      "emerald",
      "amber",
      "coral",
      "violet",
      "rose",
    ]);
    for (const opt of COLUMN_ACCENT_OPTIONS) {
      expect(opt.label.length).toBeGreaterThan(0);
      expect(opt.dotClass.length).toBeGreaterThan(0);
    }
  });

  it("normalizes null/undefined accents to neutral and converts neutral back to null for the wire", () => {
    expect(normalizeColumnAccentId(null)).toBe("neutral");
    expect(normalizeColumnAccentId(undefined)).toBe("neutral");
    expect(normalizeColumnAccentId("indigo")).toBe("indigo");
    expect(columnAccentToWire("neutral")).toBeNull();
    expect(columnAccentToWire("emerald")).toBe("emerald");
  });

  it("returns readable labels for every accent token", () => {
    expect(columnAccentLabel(null)).toBe("Neutral");
    expect(columnAccentLabel("amber")).toBe("Amber");
    expect(columnAccentLabel("rose")).toBe("Rose");
  });
});
