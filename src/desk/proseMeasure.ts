export type ProseMeasure = "60ch" | "68ch" | "76ch";

export type ProseMeasureOption = {
  readonly id: ProseMeasure;
  readonly label: string;
  readonly description: string;
};

export const PROSE_MEASURE_KEY = "desk-prose-measure";
export const DEFAULT_PROSE_MEASURE: ProseMeasure = "68ch";

export const PROSE_MEASURES: readonly ProseMeasureOption[] = [
  { id: "60ch", label: "Narrow (60ch)", description: "Tight book column" },
  { id: "68ch", label: "Balanced (68ch)", description: "Default reading measure" },
  { id: "76ch", label: "Wide (76ch)", description: "Generous study width" },
] as const;

export function isProseMeasure(value: unknown): value is ProseMeasure {
  return value === "60ch" || value === "68ch" || value === "76ch";
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readProseMeasure(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): ProseMeasure {
  if (!storage) {
    return DEFAULT_PROSE_MEASURE;
  }
  try {
    const raw = storage.getItem(PROSE_MEASURE_KEY);
    if (isProseMeasure(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_PROSE_MEASURE;
}

export function applyProseMeasure(
  measure: ProseMeasure,
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): void {
  const safe: ProseMeasure = isProseMeasure(measure) ? measure : DEFAULT_PROSE_MEASURE;
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty("--desk-prose-measure", safe);
  }
  if (storage) {
    try {
      storage.setItem(PROSE_MEASURE_KEY, safe);
    } catch {
      // Ignore storage errors
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("valdorian:prose-measure", { detail: safe }));
  }
}

export function initProseMeasure(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): ProseMeasure {
  const current = readProseMeasure(storage);
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty("--desk-prose-measure", current);
  }
  return current;
}
