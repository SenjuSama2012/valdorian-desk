import { describe, expect, test } from "bun:test";
import { buildMarginaliaAnchor, findMarginaliaAnchorRange } from "./marginaliaAnchor";

describe("Marginalia exact anchor extraction & relocation", () => {
  test("disambiguates repeated quotes using prefix/suffix context and returns null when unanchored", () => {
    const text = "Alpha target beta. Later gamma target delta.";
    const idx = text.indexOf("target", 20);
    const anchor = buildMarginaliaAnchor(text, idx, idx + "target".length);
    expect(anchor).not.toBeNull();
    if (!anchor) throw new Error("Expected anchor to be created");
    expect(anchor.quote_text).toBe("target");
    expect(findMarginaliaAnchorRange(text, anchor)).toEqual({ from: idx, to: idx + 6 });
    expect(findMarginaliaAnchorRange("Completely rewritten note.", anchor)).toBeNull();
  });
});
