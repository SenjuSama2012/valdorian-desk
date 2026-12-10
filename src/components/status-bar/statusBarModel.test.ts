import { describe, expect, test } from "bun:test";
import {
  clampPopoverLeft,
  DEFAULT_ORDER,
  loadWidgetOrder,
  reorderWidgets,
  WIDGET_ORDER_KEY,
} from "./statusBarModel";

function fakeStorage(raw: string | null): Pick<Storage, "getItem"> {
  return {
    getItem: (key: string) => (key === WIDGET_ORDER_KEY ? raw : null),
  };
}

describe("loadWidgetOrder", () => {
  test("returns default order when empty or invalid JSON", () => {
    expect(loadWidgetOrder(fakeStorage(null))).toEqual([...DEFAULT_ORDER]);
    expect(loadWidgetOrder(fakeStorage("{not-json"))).toEqual([...DEFAULT_ORDER]);
    expect(loadWidgetOrder(fakeStorage('"not-an-array"'))).toEqual([...DEFAULT_ORDER]);
  });

  test("deduplicates valid IDs, ignores unknown entries, and backfills missing defaults", () => {
    const raw = JSON.stringify(["media", "hermes", "media", "bogus", "hermes"]);
    expect(loadWidgetOrder(fakeStorage(raw))).toEqual([
      "media",
      "hermes",
      "mcp",
      "sync",
      "focus-timer",
      "focus-sheet",
      "reminders",
    ]);
  });
});

describe("reorderWidgets", () => {
  test("inserts before target on left edge and after target on right edge", () => {
    expect(reorderWidgets(DEFAULT_ORDER, "reminders", "hermes", "left")).toEqual([
      "reminders",
      "hermes",
      "mcp",
      "sync",
      "focus-timer",
      "focus-sheet",
      "media",
    ]);
    expect(reorderWidgets(DEFAULT_ORDER, "hermes", "focus-timer", "right")).toEqual([
      "mcp",
      "sync",
      "focus-timer",
      "hermes",
      "focus-sheet",
      "media",
      "reminders",
    ]);
  });

  test("is a no-op on self-drop or unknown IDs", () => {
    expect(reorderWidgets(DEFAULT_ORDER, "mcp", "mcp", "left")).toEqual([...DEFAULT_ORDER]);
    expect(reorderWidgets(["hermes", "mcp"], "media", "mcp", "right")).toEqual(["hermes", "mcp"]);
  });
});

describe("clampPopoverLeft", () => {
  test("centers over trigger when within viewport bounds", () => {
    expect(clampPopoverLeft(500, 320, 1440, 8)).toBe(340);
  });

  test("clamps at left and right viewport margins", () => {
    expect(clampPopoverLeft(40, 320, 1440, 8)).toBe(8);
    expect(clampPopoverLeft(1400, 320, 1440, 8)).toBe(1112);
  });

  test("handles narrow viewports without returning negative left", () => {
    expect(clampPopoverLeft(100, 320, 300, 8)).toBe(8);
  });
});
