export const SPLIT_RATIOS_STORAGE_KEY = "valdorian.lyceum.splitRatios.v1";
export const RESEARCH_WIDTH_STORAGE_KEY = "valdorian.lyceum.researchWidthPx.v1";

export const MIN_PANE_RATIO = 25;
export const DEFAULT_RESEARCH_WIDTH_PX = 460;
export const MIN_RESEARCH_WIDTH_PX = 300;
export const MAX_RESEARCH_WIDTH_FRACTION = 0.65;

export function defaultSplitRatios(count: number, preset?: "wiki-coauthor"): number[] {
  if (count <= 1) return [100];
  if (count === 2) {
    return preset === "wiki-coauthor" ? [45, 55] : [50, 50];
  }
  return [33.3, 33.3, 33.4];
}

export function normalizeSplitRatios(ratios: readonly number[], count: number): number[] {
  if (count <= 1) return [100];
  if (ratios.length !== count || ratios.some((n) => !Number.isFinite(n) || n <= 0)) {
    return defaultSplitRatios(count);
  }
  const sum = ratios.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) {
    return defaultSplitRatios(count);
  }
  const scaled = ratios.map((v) => Math.max(MIN_PANE_RATIO, (v / sum) * 100));
  const scaledSum = scaled.reduce((acc, v) => acc + v, 0);
  return scaled.map((v) => Number(((v / scaledSum) * 100).toFixed(2)));
}

export function adjustAdjacentSplitRatios(
  ratios: readonly number[],
  dividerIndex: number,
  deltaPercent: number,
): number[] {
  if (dividerIndex < 0 || dividerIndex >= ratios.length - 1) {
    return [...ratios];
  }
  const left = ratios[dividerIndex];
  const right = ratios[dividerIndex + 1];
  if (left === undefined || right === undefined) {
    return [...ratios];
  }
  const pairTotal = left + right;
  const maxLeft = Math.max(MIN_PANE_RATIO, pairTotal - MIN_PANE_RATIO);
  const nextLeft = Math.min(maxLeft, Math.max(MIN_PANE_RATIO, left + deltaPercent));
  const nextRight = pairTotal - nextLeft;
  const next = [...ratios];
  next[dividerIndex] = Number(nextLeft.toFixed(2));
  next[dividerIndex + 1] = Number(nextRight.toFixed(2));
  return next;
}

export function loadSplitRatios(count: number): number[] {
  if (typeof window === "undefined") {
    return defaultSplitRatios(count);
  }
  try {
    const raw = window.localStorage.getItem(SPLIT_RATIOS_STORAGE_KEY);
    if (!raw) return defaultSplitRatios(count);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaultSplitRatios(count);
    const nums = parsed.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (nums.length !== count) return defaultSplitRatios(count);
    return normalizeSplitRatios(nums, count);
  } catch {
    return defaultSplitRatios(count);
  }
}

export function saveSplitRatios(ratios: readonly number[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SPLIT_RATIOS_STORAGE_KEY, JSON.stringify(ratios));
  } catch {
    // Ignore storage quota errors
  }
}

export function clampResearchWidthPx(widthPx: number, containerWidthPx: number): number {
  const maxWidth =
    containerWidthPx > 0
      ? Math.max(MIN_RESEARCH_WIDTH_PX, Math.floor(containerWidthPx * MAX_RESEARCH_WIDTH_FRACTION))
      : Math.max(MIN_RESEARCH_WIDTH_PX, DEFAULT_RESEARCH_WIDTH_PX);
  if (!Number.isFinite(widthPx)) {
    return Math.min(maxWidth, DEFAULT_RESEARCH_WIDTH_PX);
  }
  return Math.round(Math.min(maxWidth, Math.max(MIN_RESEARCH_WIDTH_PX, widthPx)));
}

export function loadResearchWidthPx(): number {
  if (typeof window === "undefined") {
    return DEFAULT_RESEARCH_WIDTH_PX;
  }
  try {
    const raw = window.localStorage.getItem(RESEARCH_WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_RESEARCH_WIDTH_PX;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < MIN_RESEARCH_WIDTH_PX) {
      return DEFAULT_RESEARCH_WIDTH_PX;
    }
    return Math.round(parsed);
  } catch {
    return DEFAULT_RESEARCH_WIDTH_PX;
  }
}

export function saveResearchWidthPx(widthPx: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RESEARCH_WIDTH_STORAGE_KEY, String(Math.round(widthPx)));
  } catch {
    // Ignore storage quota errors
  }
}
