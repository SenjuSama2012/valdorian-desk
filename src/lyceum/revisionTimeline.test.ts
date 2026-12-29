import { describe, expect, test } from "bun:test";
import { buildRevisionTimeline } from "./revisionTimeline";

describe("Visual Revision Timeline word deltas", () => {
  test("computes +added / -removed word deltas newest-first against preceding checkpoint", () => {
    const timeline = buildRevisionTimeline([
      {
        id: "s2",
        docKey: "draft:1",
        label: "v2",
        createdAt: "2026-12-28T02:00:00Z",
        title: "T",
        body: "one two four five",
      },
      {
        id: "s1",
        docKey: "draft:1",
        label: "v1",
        createdAt: "2026-12-28T01:00:00Z",
        title: "T",
        body: "one two three",
      },
    ]);
    expect(timeline[0]?.addedWords).toBe(2); // four, five
    expect(timeline[0]?.removedWords).toBe(1); // three
    expect(timeline[0]?.netDelta).toBe(1);
    expect(timeline[1]?.addedWords).toBe(3);
    expect(timeline[1]?.removedWords).toBe(0);
  });
});
