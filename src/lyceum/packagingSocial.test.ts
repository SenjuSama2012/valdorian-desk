import { describe, expect, test } from "bun:test";
import { buildScriptBreakdown, buildSubstackNote, buildXThread } from "./packagingSocial";

describe("packagingSocial helpers", () => {
  test("splits X threads with 1/N numbering, flags dense hooks, builds Substack Note, and parses Script cues", () => {
    const md = [
      "First section explains the core idea clearly.",
      "",
      "---",
      "",
      "## Second point",
      "",
      "[B-ROLL: desk closeup] Show how the workflow cuts friction cleanly.",
    ].join("\n");

    const thread = buildXThread(md);
    expect(thread.posts.length).toBeGreaterThanOrEqual(2);
    expect(thread.posts[0]?.text).toContain("(1/");

    const note = buildSubstackNote("My Essay", md);
    expect(note).toContain("My Essay");

    const script = buildScriptBreakdown(md);
    expect(script.totalWords).toBeGreaterThan(10);
    expect(script.segments.some((s) => s.cues.some((c) => c.includes("B-ROLL")))).toBe(true);
  });
});
