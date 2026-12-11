import { describe, expect, test } from "bun:test";
import {
  BUILT_IN_WORKSPACE_MODES,
  MAX_CUSTOM_WORKSPACE_MODES,
  WORKSPACE_MODES_STORAGE_KEY,
  deleteCustomWorkspaceMode,
  getWorkspaceModeById,
  listWorkspaceModes,
  readCustomWorkspaceModes,
  saveCustomWorkspaceMode,
} from "./workspaceModes";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("workspaceModes presets and custom storage", () => {
  test("includes 3 built-in presets and supports custom mode CRUD", () => {
    const storage = createMemoryStorage();
    expect(BUILT_IN_WORKSPACE_MODES).toHaveLength(3);
    expect(getWorkspaceModeById("deep-research", storage)?.route).toBe("/lyceum");
    expect(getWorkspaceModeById("War Room", storage)?.openAgentDrawer).toBe(true);
    expect(getWorkspaceModeById("reading-vigil", storage)?.enableQuietMode).toBe(true);

    saveCustomWorkspaceMode(
      {
        id: "morning-triage",
        name: "Morning Triage",
        description: "Review calendar and boards",
        route: "/calendar",
      },
      storage,
    );
    expect(listWorkspaceModes(storage)).toHaveLength(4);
    expect(getWorkspaceModeById("morning-triage", storage)?.name).toBe("Morning Triage");

    deleteCustomWorkspaceMode("morning-triage", storage);
    expect(listWorkspaceModes(storage)).toHaveLength(3);
  });

  test("enforces max 20 custom modes, field caps, safe routes, and prototype-key stripping", () => {
    const storage = createMemoryStorage();
    for (let i = 0; i < MAX_CUSTOM_WORKSPACE_MODES + 5; i += 1) {
      saveCustomWorkspaceMode(
        {
          id: `mode-${i}`,
          name: `Mode ${i}`.padEnd(200, "x"),
          description: "desc",
          route: "/focus",
        },
        storage,
      );
    }
    const stored = readCustomWorkspaceModes(storage);
    expect(stored).toHaveLength(MAX_CUSTOM_WORKSPACE_MODES);
    expect(stored[0]?.name.length).toBeLessThanOrEqual(120);

    expect(() =>
      saveCustomWorkspaceMode(
        { id: "bad", name: "Bad", description: "", route: "https://evil.example" },
        storage,
      ),
    ).toThrow();

    storage.setItem(
      WORKSPACE_MODES_STORAGE_KEY,
      '[{"id":"safe","name":"Safe","route":"/home","__proto__":{"polluted":true}}]',
    );
    const cleaned = readCustomWorkspaceModes(storage);
    expect(cleaned).toHaveLength(1);
    expect("polluted" in Object.prototype).toBe(false);
  });
});
