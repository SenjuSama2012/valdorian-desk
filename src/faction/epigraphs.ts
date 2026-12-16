import type { PaintId } from "@/look";
import { getFactionManifest } from "./registry";

const EMPTY_EPIGRAPHS: readonly string[] = [];

function localDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayIndexFromDateKey(dateKey: string, length: number): number {
  if (length <= 0) {
    return 0;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return 0;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return 0;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return 0;
  }
  const dayNumber = Math.floor(check.getTime() / 86_400_000);
  return ((dayNumber % length) + length) % length;
}

/**
 * Full list of grimdark lore-grounded epigraphs and decrees for flagship faction skins.
 * Returns an empty readonly array for non-flagship / quiet paints.
 */
export function getFactionEpigraphList(paint: PaintId): readonly string[] {
  return getFactionManifest(paint)?.epigraphs ?? EMPTY_EPIGRAPHS;
}

/**
 * Rotated lore-grounded epigraph for flagship faction skins, offset from the daily index.
 * Returns null for non-flagship / quiet paints.
 */
export function getRotatedFactionEpigraph(
  paint: PaintId,
  offset: number,
  dateKey?: string,
): string | null {
  const lines = getFactionEpigraphList(paint);
  if (lines.length === 0) {
    return null;
  }
  const effectiveKey = dateKey === undefined ? localDateKey() : dateKey;
  const baseIdx = dayIndexFromDateKey(effectiveKey, lines.length);
  const step = Number.isFinite(offset) ? Math.trunc(offset) : 0;
  const idx = (((baseIdx + step) % lines.length) + lines.length) % lines.length;
  return lines[idx] ?? lines[0] ?? null;
}

/**
 * Deterministic daily lore-grounded epigraph for flagship faction skins.
 * Returns null for non-flagship / quiet paints.
 * Omitted `dateKey` uses local `YYYY-MM-DD`; empty/invalid `dateKey` falls back to index `0`.
 */
export function getDailyFactionEpigraph(paint: PaintId, dateKey?: string): string | null {
  return getRotatedFactionEpigraph(paint, 0, dateKey);
}
