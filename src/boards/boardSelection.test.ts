import { describe, expect, test } from "bun:test";
import {
  applyRangeSelection,
  exceedsMarqueeDeadzone,
  intersectMarqueeRect,
  normalizeMarqueeRect,
  pruneSelection,
  toggleCardSelection,
} from "./boardSelection";

describe("boardSelection", () => {
  test("toggleCardSelection adds and removes cards immutably", () => {
    const s0 = new Set<number>();
    const s1 = toggleCardSelection(s0, 10);
    expect([...s1]).toEqual([10]);
    expect(s0.size).toBe(0);
    const s2 = toggleCardSelection(s1, 20);
    expect([...s2]).toEqual([10, 20]);
    const s3 = toggleCardSelection(s2, 10);
    expect([...s3]).toEqual([20]);
  });

  test("applyRangeSelection selects contiguous range only inside same column and swimlane", () => {
    const cell = [1, 2, 3, 4, 5];
    const sameCell = applyRangeSelection({
      current: new Set([1]),
      anchor: { columnId: 10, swimId: "__all__", cardId: 2 },
      columnId: 10,
      swimId: "__all__",
      clickedCardId: 4,
      cellCardIds: cell,
      additive: false,
    });
    expect([...sameCell.nextSelection]).toEqual([2, 3, 4]);

    // Additive Shift+Ctrl keeps prior selection
    const additive = applyRangeSelection({
      current: new Set([99]),
      anchor: { columnId: 10, swimId: "__all__", cardId: 4 },
      columnId: 10,
      swimId: "__all__",
      clickedCardId: 2,
      cellCardIds: cell,
      additive: true,
    });
    expect([...additive.nextSelection]).toEqual([99, 2, 3, 4]);

    // Different swimlane falls back to single clicked card + new anchor
    const diffSwim = applyRangeSelection({
      current: new Set([1, 2]),
      anchor: { columnId: 10, swimId: "frey", cardId: 1 },
      columnId: 10,
      swimId: "gabiru",
      clickedCardId: 4,
      cellCardIds: cell,
      additive: false,
    });
    expect([...diffSwim.nextSelection]).toEqual([4]);
    expect(diffSwim.nextAnchor).toEqual({ columnId: 10, swimId: "gabiru", cardId: 4 });
  });

  test("normalizeMarqueeRect and intersectMarqueeRect deduplicate multi-swimlane hits", () => {
    const rect = normalizeMarqueeRect(200, 180, 50, 40);
    expect(rect).toEqual({ x: 50, y: 40, width: 150, height: 140 });
    expect(exceedsMarqueeDeadzone(10, 10, 13, 13)).toBe(false);
    expect(exceedsMarqueeDeadzone(10, 10, 16, 10)).toBe(true);

    const hits = intersectMarqueeRect(rect, [
      { cardId: 1, left: 60, top: 60, right: 180, bottom: 100 },
      { cardId: 1, left: 60, top: 110, right: 180, bottom: 150 },
      { cardId: 2, left: 210, top: 60, right: 300, bottom: 100 },
      { cardId: 3, left: 10, top: 10, right: 55, bottom: 45 },
    ]);
    expect(hits).toEqual([1, 3]);
  });

  test("pruneSelection drops removed IDs and returns same reference when unchanged", () => {
    const cur = new Set([1, 2, 3]);
    expect(pruneSelection(cur, new Set([1, 2, 3, 4]))).toBe(cur);
    expect([...pruneSelection(cur, new Set([2, 4]))]).toEqual([2]);
  });
});
