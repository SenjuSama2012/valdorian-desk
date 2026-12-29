import { computeWritingStats, type DocSnapshot } from "./lyceumModel";

export type RevisionTimelineEntry = {
  snapshot: DocSnapshot;
  words: number;
  addedWords: number;
  removedWords: number;
  netDelta: number;
  magnitudePct: number; // 0..=100 relative bar height
};

function tokenizeWordBag(text: string): Map<string, number> {
  const bag = new Map<string, number>();
  const matches = text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  for (const w of matches) {
    bag.set(w, (bag.get(w) ?? 0) + 1);
  }
  return bag;
}

/**
 * Pure word-delta summary comparing each snapshot against the older snapshot directly below it
 * (newest-first input matching `readSnapshots`).
 */
export function buildRevisionTimeline(snapshots: readonly DocSnapshot[]): RevisionTimelineEntry[] {
  const bags = snapshots.map((s) => tokenizeWordBag(s.body));
  const raw: Omit<RevisionTimelineEntry, "magnitudePct">[] = snapshots.map((snapshot, idx) => {
    const words = computeWritingStats(snapshot.body).words;
    const prevBag = bags[idx + 1];
    if (!prevBag) {
      return {
        snapshot,
        words,
        addedWords: words,
        removedWords: 0,
        netDelta: words,
      };
    }
    const curBag = bags[idx] ?? new Map<string, number>();
    let addedWords = 0;
    let removedWords = 0;
    for (const [word, count] of curBag) {
      const prev = prevBag.get(word) ?? 0;
      if (count > prev) addedWords += count - prev;
    }
    for (const [word, prev] of prevBag) {
      const count = curBag.get(word) ?? 0;
      if (prev > count) removedWords += prev - count;
    }
    return {
      snapshot,
      words,
      addedWords,
      removedWords,
      netDelta: addedWords - removedWords,
    };
  });

  const maxMag = raw.reduce((m, r) => Math.max(m, r.addedWords + r.removedWords), 1);
  return raw.map((r) => ({
    ...r,
    magnitudePct: Math.max(8, Math.round(((r.addedWords + r.removedWords) / maxMag) * 100)),
  }));
}
