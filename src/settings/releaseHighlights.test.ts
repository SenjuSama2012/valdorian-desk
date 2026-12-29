import { describe, expect, test } from "bun:test";
import {
  NIGHTLY_IN_PROGRESS,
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

  test("ships v0.12.1 in RELEASE_HIGHLIGHTS and populates NIGHTLY_IN_PROGRESS for v0.13.0", () => {
    const v121 = findReleaseHighlight("0.12.1");
    expect(v121).not.toBeNull();
    expect(v121?.highlights.length).toBeGreaterThan(0);
    const v12 = findReleaseHighlight("0.12.0");
    expect(v12).not.toBeNull();
    expect(v12?.highlights.length).toBeGreaterThan(0);
    expect(NIGHTLY_IN_PROGRESS?.targetVersion).toBe("0.13.0");
    expect(NIGHTLY_IN_PROGRESS?.items.length).toBeGreaterThan(0);
  });
});
