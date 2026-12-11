import { describe, expect, test } from "bun:test";
import {
  adjustAdjacentSplitRatios,
  clampResearchWidthPx,
  defaultSplitRatios,
  normalizeSplitRatios,
} from "./lyceumLayout";
import { findVaultDailyNote, selectDeskSearchHits } from "./lyceumSelectors";

describe("lyceumLayout helpers", () => {
  test("defaultSplitRatios handles 1, 2 (regular + wiki-coauthor), and 3 panes", () => {
    expect(defaultSplitRatios(1)).toEqual([100]);
    expect(defaultSplitRatios(2)).toEqual([50, 50]);
    expect(defaultSplitRatios(2, "wiki-coauthor")).toEqual([45, 55]);
    expect(defaultSplitRatios(3)).toEqual([33.3, 33.3, 33.4]);
  });

  test("adjustAdjacentSplitRatios enforces min 25% per pane and preserves sum", () => {
    const step = adjustAdjacentSplitRatios([50, 50], 0, 2);
    expect(step).toEqual([52, 48]);

    const clamped = adjustAdjacentSplitRatios([50, 50], 0, -40);
    expect(clamped).toEqual([25, 75]);

    const three = adjustAdjacentSplitRatios([33.3, 33.3, 33.4], 1, 100);
    expect(three[0]).toBe(33.3);
    expect(three[1]).toBeCloseTo(41.7, 1);
    expect(three[2]).toBe(25);
  });

  test("normalizeSplitRatios falls back on mismatched length or invalid values", () => {
    expect(normalizeSplitRatios([10, 90], 3)).toEqual([33.3, 33.3, 33.4]);
    expect(normalizeSplitRatios([Number.NaN, 50], 2)).toEqual([50, 50]);
  });

  test("clampResearchWidthPx enforces 300px floor and 65% workspace cap", () => {
    expect(clampResearchWidthPx(120, 1200)).toBe(300);
    expect(clampResearchWidthPx(999, 1200)).toBe(780);
    expect(clampResearchWidthPx(460, 1200)).toBe(460);
  });
});

describe("lyceumSelectors helpers", () => {
  test("findVaultDailyNote checks Daily/YYYY-MM-DD.md case-insensitively before root", () => {
    const files = [
      { rel_path: "2026-12-11.md", title: "2026-12-11", folder: "", mtime_ms: 1 },
      { rel_path: "Daily/2026-12-11.md", title: "2026-12-11", folder: "Daily", mtime_ms: 2 },
    ];
    const hit = findVaultDailyNote(files, "2026-12-11");
    expect(hit.existing?.rel_path).toBe("Daily/2026-12-11.md");
    expect(hit.dailyFolder).toBe("Daily");

    const rootOnly = findVaultDailyNote(
      [{ rel_path: "2026-12-11.md", title: "2026-12-11", folder: "", mtime_ms: 1 }],
      "2026-12-11",
    );
    expect(rootOnly.existing?.rel_path).toBe("2026-12-11.md");
    expect(rootOnly.dailyFolder).toBe("");

    const missingWithDailyDir = findVaultDailyNote(
      [{ rel_path: "daily/2026-12-10.md", title: "2026-12-10", folder: "daily", mtime_ms: 1 }],
      "2026-12-11",
    );
    expect(missingWithDailyDir.existing).toBeNull();
    expect(missingWithDailyDir.dailyFolder).toBe("daily");
  });

  test("selectDeskSearchHits matches live dirty buffer edits before DB flush", () => {
    const drafts = [
      {
        id: 7,
        title: "Old Title",
        body: "Original text",
        folder: "",
        tags: [],
        updated: "2026-12-11",
      },
    ];
    const buffers = {
      "draft:7": {
        key: "draft:7",
        ref: { kind: "draft" as const, draftId: 7 },
        title: "Old Title",
        body: "Fresh unsaved quantum note",
        rawFrontmatter: null,
        properties: [],
        folder: "",
        tagsText: "",
        readOnly: false,
        vaultName: null,
        mtimeMs: null,
        dirty: true,
        saving: false,
        savedTitle: "Old Title",
        savedBody: "Original text",
        savedFolder: "",
        savedTagsText: "",
      },
    };
    const hits = selectDeskSearchHits(drafts, buffers, "quantum");
    expect(hits.length).toBe(1);
    expect(hits[0]?.draftId).toBe(7);
    expect(hits[0]?.dirty).toBe(true);
  });
});
