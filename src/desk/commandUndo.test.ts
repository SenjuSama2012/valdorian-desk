import { describe, expect, test } from "bun:test";
import { UNDO_TOAST_TTL_MS, createUndoEntry, isUndoEntryActive } from "./commandUndo";

describe("commandUndo entry lifecycle", () => {
  test("creates an 8-second reversible undo entry and expires after TTL", async () => {
    let reverted = false;
    const now = 1_700_000_000_000;
    const entry = createUndoEntry(
      {
        label: "Archived card #12",
        undo: () => {
          reverted = true;
        },
      },
      now,
    );
    expect(entry.label).toBe("Archived card #12");
    expect(entry.expiresAt).toBe(now + UNDO_TOAST_TTL_MS);
    expect(isUndoEntryActive(entry, now + 4_000)).toBe(true);
    expect(isUndoEntryActive(entry, now + UNDO_TOAST_TTL_MS)).toBe(false);
    expect(isUndoEntryActive(null, now)).toBe(false);

    await entry.undo();
    expect(reverted).toBe(true);
  });
});
