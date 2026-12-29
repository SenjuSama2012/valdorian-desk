import { describe, expect, test } from "bun:test";
import { analyzeReadability } from "./readability";

describe("Readability, pacing & hook analyzer", () => {
  test("computes grade, passive, hedge, wall-of-text, and hook score cleanly", () => {
    const md = [
      "---",
      "title: Test",
      "---",
      "",
      "Why do 80% of drafts stall?",
      "",
      "Maybe it is just really very likely that drafts were written poorly. " +
        Array.from({ length: 120 }, () => "systems").join(" ") +
        ".",
    ].join("\n");
    const report = analyzeReadability(md);
    expect(report.words).toBeGreaterThan(120);
    expect(report.passiveCount).toBeGreaterThanOrEqual(1);
    expect(report.hedgeCount).toBeGreaterThanOrEqual(3);
    expect(report.wallOfTextCount).toBe(1);
    expect(report.echoWords).toContain("systems");
    expect(report.hookLabel).toBe("Fair");
    expect(report.hints.some((h) => h.kind === "wall")).toBe(true);

    const punchy = analyzeReadability("Why do 80% of drafts stall? Fix your outline first.");
    expect(punchy.hookLabel).toBe("Strong");
  });

  test("handles empty input gracefully", () => {
    const report = analyzeReadability("");
    expect(report.words).toBe(0);
    expect(report.hints).toEqual([]);
  });
});
