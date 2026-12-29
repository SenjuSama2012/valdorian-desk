import { describe, expect, test } from "bun:test";
import {
  MAX_TRANSCLUSION_BYTES,
  MAX_TRANSCLUSIONS_PER_DOC,
  resolveTransclusion,
  sliceSectionByHeading,
} from "./transclusion";

describe("Transclusion & heading slicing", () => {
  const notes = new Map([
    [
      "alpha",
      {
        key: "draft:1",
        title: "Alpha",
        body: "# Intro\nFirst paragraph.\n\n## Details\nLine A.\n\n### Sub\nNested.\n\n## End\nFinal.",
      },
    ],
  ]);
  const lookup = (target: string) => notes.get(target.toLowerCase()) ?? null;

  test("slices target heading including nested subheadings and stops at sibling heading", () => {
    const body = notes.get("alpha")?.body ?? "";
    const sliced = sliceSectionByHeading(body, "Details");
    expect(sliced).toContain("Line A.");
    expect(sliced).toContain("Nested.");
    expect(sliced).not.toContain("Final.");
  });

  test("blocks circular embeds, enforces depth & count caps, and truncates at 4 KiB", () => {
    const visited = new Set(["draft:1"]);
    const remaining = { count: MAX_TRANSCLUSIONS_PER_DOC };
    expect(resolveTransclusion("Alpha", lookup, { depth: 1, visitedKeys: visited, remainingRef: remaining }).status).toBe(
      "cycle",
    );
    expect(
      resolveTransclusion("Alpha", lookup, { depth: 3, visitedKeys: new Set(), remainingRef: remaining }).status,
    ).toBe("depth");
    expect(
      resolveTransclusion("Alpha", lookup, {
        depth: 1,
        visitedKeys: new Set(),
        remainingRef: { count: 0 },
      }).status,
    ).toBe("limit");

    const bigLookup = () => ({ key: "draft:9", title: "Big", body: "x".repeat(MAX_TRANSCLUSION_BYTES + 200) });
    const res = resolveTransclusion("Big", bigLookup, {
      depth: 1,
      visitedKeys: new Set(),
      remainingRef: { count: 5 },
    });
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.truncated).toBe(true);
      expect(res.body.length).toBe(MAX_TRANSCLUSION_BYTES);
    }
  });
});
