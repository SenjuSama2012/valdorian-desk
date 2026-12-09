import type { DeskClient } from "../desk";

export const FOCUS_MIGRATED_KEY = "focus_migrated_v1";
export const LEGACY_LINES_KEY = "desk-focus-lines";
export const LEGACY_SITTING_KEY = "desk-focus-sitting";

export type LegacyFocusEntry = {
  text: string;
  done: boolean;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function parseLegacyLines(raw: string | null): LegacyFocusEntry[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const entries: LegacyFocusEntry[] = [];
    for (const item of parsed) {
      if (
        typeof item === "object" &&
        item !== null &&
        "text" in item &&
        "done" in item &&
        typeof item.text === "string" &&
        typeof item.done === "boolean"
      ) {
        const trimmed = item.text.trim();
        if (trimmed.length > 0) {
          entries.push({ text: trimmed, done: item.done });
        }
      }
    }
    return entries;
  } catch {
    return [];
  }
}

/**
 * Idempotently migrate legacy localStorage Focus lines and sitting notes into SQLite once at Shell boot.
 * Only runs when backed by the real Tauri store (`isDesktop === true`), never in browser preview mode.
 */
export async function migrateLegacyFocusOnce(
  client: Pick<DeskClient, "importFocusLegacy">,
  storage: StorageLike,
  isDesktop: boolean,
): Promise<boolean> {
  if (!isDesktop) {
    return false;
  }
  if (storage.getItem(FOCUS_MIGRATED_KEY) === "1") {
    return false;
  }
  const lines = parseLegacyLines(storage.getItem(LEGACY_LINES_KEY));
  const sittingBody = storage.getItem(LEGACY_SITTING_KEY) ?? "";
  if (lines.length > 0 || sittingBody.trim().length > 0) {
    await client.importFocusLegacy(lines, sittingBody);
  }
  storage.setItem(FOCUS_MIGRATED_KEY, "1");
  return true;
}
