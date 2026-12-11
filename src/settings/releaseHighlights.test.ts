import { describe, expect, test } from "bun:test";
import {
  findPreviousCatalogHighlight,
  findReleaseHighlight,
  formatReleaseHighlightMarkdown,
  trackInstalledVersion,
} from "./releaseHighlights";

function memoryStorage(): Storage {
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
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("releaseHighlights", () => {
  test("resolves current and previous highlights cleanly", () => {
    const cur = findReleaseHighlight("v0.7.0");
    expect(cur?.version).toBe("0.7.0");
    const prev = findPreviousCatalogHighlight("0.7.0", null);
    expect(prev?.version).toBe("0.6.0");
    expect(formatReleaseHighlightMarkdown(cur)).toContain("Command Palette");
  });

  test("tracks previous version when app upgrades", () => {
    const storage = memoryStorage();
    expect(trackInstalledVersion("0.6.0", storage)).toBeNull();
    expect(trackInstalledVersion("0.7.0", storage)).toBe("0.6.0");
    expect(trackInstalledVersion("0.7.0", storage)).toBe("0.6.0");
  });
});
