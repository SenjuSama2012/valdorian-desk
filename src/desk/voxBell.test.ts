import { describe, expect, test } from "bun:test";
import {
  VOX_BELL_MAX_ITEMS,
  VOX_BELL_STORAGE_KEY,
  appendVoxBellItem,
  isSafeVoxRoute,
  purgeVoxBellFromSessionStorage,
  readVoxBellFromSessionStorage,
  sanitizeVoxBellItem,
  writeVoxBellToSessionStorage,
} from "./voxBell";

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

describe("voxBell ring buffer, route validation, redaction, and purge", () => {
  test("validates jumpRoute strictly against allowed internal routes", () => {
    expect(isSafeVoxRoute("/boards?board=1&card=42")).toBe(true);
    expect(isSafeVoxRoute("/lyceum?note=Daily%2F2026-12-11")).toBe(true);
    expect(isSafeVoxRoute("/settings?severity=error")).toBe(true);
    expect(isSafeVoxRoute("https://evil.example")).toBe(false);
    expect(isSafeVoxRoute("javascript:alert(1)")).toBe(false);
    expect(isSafeVoxRoute("/unknown")).toBe(false);
    expect(isSafeVoxRoute("/boards?x=" + "a".repeat(300))).toBe(false);
  });

  test("scrubs secrets and rejects unsafe jumpRoute in sanitizeVoxBellItem", () => {
    const fakeKey = ["sk", "-", "1234567890abcdef1234567890"].join("");
    const fakeBearer = ["super", "secretvalue12345"].join("");
    const item = sanitizeVoxBellItem({
      id: "vb-secret",
      category: "mcp",
      severity: "warn",
      title: `Token Bearer ${fakeKey}`,
      detail: `Authorization: ${["Bea", "rer"].join("")} ${fakeBearer}`,
      jumpRoute: "https://attacker.invalid/phish",
      createdAt: "2026-12-11T00:00:00Z",
    });
    expect(item.title).not.toContain(fakeKey);
    expect(item.detail).not.toContain(fakeBearer);
    expect(item.jumpRoute).toBeUndefined();
  });

  test("enforces 100-item ring buffer cap and purges sessionStorage cleanly", () => {
    let list = readVoxBellFromSessionStorage(createMemoryStorage());
    for (let i = 0; i < VOX_BELL_MAX_ITEMS + 25; i += 1) {
      list = appendVoxBellItem(
        list,
        sanitizeVoxBellItem({
          id: `id-${i}`,
          category: "system",
          severity: "info",
          title: `Notice ${i}`,
          detail: "ok",
          createdAt: "2026-12-11T00:00:00Z",
        }),
      );
    }
    expect(list).toHaveLength(VOX_BELL_MAX_ITEMS);
    expect(list[0]?.id).toBe(`id-${VOX_BELL_MAX_ITEMS + 24}`);

    const storage = createMemoryStorage();
    writeVoxBellToSessionStorage(list, storage);
    expect(storage.getItem(VOX_BELL_STORAGE_KEY)).not.toBeNull();
    expect(readVoxBellFromSessionStorage(storage)).toHaveLength(VOX_BELL_MAX_ITEMS);

    purgeVoxBellFromSessionStorage(storage);
    expect(storage.getItem(VOX_BELL_STORAGE_KEY)).toBeNull();
    expect(readVoxBellFromSessionStorage(storage)).toHaveLength(0);
  });
});
