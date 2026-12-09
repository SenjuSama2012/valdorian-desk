import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "../desk/previewAdapter";
import {
  FOCUS_MIGRATED_KEY,
  LEGACY_LINES_KEY,
  LEGACY_SITTING_KEY,
  migrateLegacyFocusOnce,
} from "./focusMigration";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("migrateLegacyFocusOnce", () => {
  test("skips completely in browser preview mode", async () => {
    const client = createPreviewDeskClient();
    const storage = memoryStorage({
      [LEGACY_LINES_KEY]: JSON.stringify([{ id: "1", text: "Preview item", done: false }]),
    });
    const ran = await migrateLegacyFocusOnce(client, storage, false);
    expect(ran).toBe(false);
    expect(storage.getItem(FOCUS_MIGRATED_KEY)).toBeNull();
    expect(await client.listFocusLines()).toHaveLength(0);
  });

  test("merges legacy lines without overwriting MCP-created rows and runs only once", async () => {
    const client = createPreviewDeskClient();
    await client.addFocusLine("Created by MCP");
    const storage = memoryStorage({
      [LEGACY_LINES_KEY]: JSON.stringify([
        { id: "1", text: "Legacy task", done: false },
        { id: "2", text: "Created by MCP", done: true },
      ]),
      [LEGACY_SITTING_KEY]: "Legacy sitting text",
    });

    const first = await migrateLegacyFocusOnce(client, storage, true);
    expect(first).toBe(true);
    expect(storage.getItem(FOCUS_MIGRATED_KEY)).toBe("1");

    const lines = await client.listFocusLines();
    expect(lines.map((line) => line.text)).toEqual(["Created by MCP", "Legacy task"]);
    expect((await client.focusSitting()).body).toBe("Legacy sitting text");

    const second = await migrateLegacyFocusOnce(client, storage, true);
    expect(second).toBe(false);
  });
});
