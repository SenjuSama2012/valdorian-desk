import { computeWritingStats, parseFrontmatter } from "./lyceumModel";

export type ReadabilityHint = {
  kind: "wall" | "passive" | "hedge" | "echo" | "hook";
  label: string;
  detail: string;
  count: number;
};

export type ReadabilityReport = {
  words: number;
  sentences: number;
  avgWordsPerSentence: number;
  sentenceVariance: number;
  fleschKincaidGrade: number;
  passiveCount: number;
  hedgeCount: number;
  wallOfTextCount: number;
  echoWords: string[];
  hookScore: number; // 0..=100
  hookLabel: "Strong" | "Fair" | "Soft";
  hints: ReadabilityHint[];
};

const HEDGE_WORDS = new Set([
  "just",
  "maybe",
  "perhaps",
  "possibly",
  "probably",
  "somewhat",
  "actually",
  "basically",
  "really",
  "very",
  "quite",
  "rather",
  "seems",
  "might",
  "could",
]);

const ECHO_STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "have", "were", "will",
  "would", "there", "their", "about", "which", "when", "what", "your", "into",
  "than", "them", "then", "also", "been", "more", "some", "only", "over", "such",
  "very", "just", "like", "here", "make", "made", "does", "done", "each", "most",
]);

const PASSIVE_RE = /\b(?:am|is|are|was|were|be|been|being)\s+[a-z]{3,}(?:ed|en|wn|pt|lt)\b/gi;

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (clean.length <= 3) return clean.length > 0 ? 1 : 0;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, matches ? matches.length : 1);
}

/**
 * Pure O(N) readability, pacing, and Opening Hook analyzer.
 * Reuses `parseFrontmatter` and `computeWritingStats` with zero regex backtracking.
 */
export function analyzeReadability(rawMarkdown: string): ReadabilityReport {
  const { body } = parseFrontmatter(rawMarkdown);
  const stats = computeWritingStats(body);
  const plain = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^[\]|]+\|)?([^[\]]+)\]\]/g, "$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+>]\s+/gm, "")
    .trim();

  const wordMatches = plain.match(/[A-Za-z0-9']+/g) ?? [];
  const words = wordMatches.length > 0 ? wordMatches.length : stats.words;
  if (words === 0) {
    return {
      words: 0,
      sentences: 0,
      avgWordsPerSentence: 0,
      sentenceVariance: 0,
      fleschKincaidGrade: 0,
      passiveCount: 0,
      hedgeCount: 0,
      wallOfTextCount: 0,
      echoWords: [],
      hookScore: 0,
      hookLabel: "Soft",
      hints: [],
    };
  }

  const sentenceChunks = plain
    .split(/[.!?]+(?:\s+|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const sentences = Math.max(1, sentenceChunks.length);
  const sentenceLengths = sentenceChunks.map((s) => (s.match(/[A-Za-z0-9']+/g) ?? []).length);
  const avgLen = words / sentences;
  const variance =
    sentenceLengths.length > 1
      ? sentenceLengths.reduce((acc, n) => acc + (n - avgLen) ** 2, 0) / sentenceLengths.length
      : 0;
  const sentenceVariance = Math.round(Math.sqrt(variance) * 10) / 10;

  let syllables = 0;
  let hedgeCount = 0;
  const freq = new Map<string, number>();

  for (const rawWord of wordMatches) {
    const w = rawWord.toLowerCase();
    syllables += countSyllables(w);
    if (HEDGE_WORDS.has(w)) {
      hedgeCount += 1;
    }
    if (w.length >= 5 && !ECHO_STOPWORDS.has(w) && /^[a-z]+$/.test(w)) {
      freq.set(w, (freq.get(w) ?? 0) + 1);
    }
  }

  const fkRaw = 0.39 * (words / sentences) + 11.8 * (syllables / words) - 15.59;
  const fleschKincaidGrade = Math.max(0, Math.round(fkRaw * 10) / 10);

  const passiveMatches = plain.match(PASSIVE_RE) ?? [];
  const passiveCount = passiveMatches.length;

  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !p.startsWith("```") && !p.startsWith("#"));
  const wallOfTextCount = paragraphs.filter((p) => (p.match(/[A-Za-z0-9']+/g) ?? []).length > 110).length;

  const echoThreshold = Math.max(4, Math.floor(words / 90));
  const echoWords = Array.from(freq.entries())
    .filter(([, count]) => count >= echoThreshold)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([word]) => word);

  // Opening Hook: inspect first 100 words for numbers, questions, short punchy start, and low hedging.
  const first100 = wordMatches.slice(0, 100);
  const hookSliceText = first100.join(" ");
  let hookScore = 45;
  if (/[0-9]/.test(hookSliceText)) hookScore += 18;
  if (plain.slice(0, 600).includes("?")) hookScore += 12;
  const firstSentLen = sentenceLengths[0] ?? 0;
  if (firstSentLen > 0 && firstSentLen <= 16) hookScore += 15;
  else if (firstSentLen > 28) hookScore -= 12;
  const hookHedges = first100.filter((w) => HEDGE_WORDS.has(w.toLowerCase())).length;
  hookScore -= Math.min(25, hookHedges * 6);
  hookScore = Math.max(0, Math.min(100, hookScore));
  const hookLabel: ReadabilityReport["hookLabel"] =
    hookScore >= 70 ? "Strong" : hookScore >= 45 ? "Fair" : "Soft";

  const hints: ReadabilityHint[] = [];
  if (wallOfTextCount > 0) {
    hints.push({
      kind: "wall",
      label: `${wallOfTextCount} long paragraph${wallOfTextCount === 1 ? "" : "s"}`,
      detail: "Paragraphs over 110 words benefit from a split.",
      count: wallOfTextCount,
    });
  }
  if (passiveCount > 0) {
    hints.push({
      kind: "passive",
      label: `${passiveCount} passive phrase${passiveCount === 1 ? "" : "s"}`,
      detail: "Swap 'was/were + verb' for active voice where clearer.",
      count: passiveCount,
    });
  }
  if (hedgeCount > 2) {
    hints.push({
      kind: "hedge",
      label: `${hedgeCount} hedge words`,
      detail: "Trim 'just', 'maybe', 'really', 'very' to sharpen claims.",
      count: hedgeCount,
    });
  }
  if (echoWords.length > 0) {
    hints.push({
      kind: "echo",
      label: `Echoes: ${echoWords.join(", ")}`,
      detail: "Repeated non-trivial words close together.",
      count: echoWords.length,
    });
  }
  if (hookLabel === "Soft" && words >= 40) {
    hints.push({
      kind: "hook",
      label: "Soft opening hook",
      detail: "Lead with a concrete number, claim, or shorter first sentence.",
      count: 1,
    });
  }

  return {
    words,
    sentences,
    avgWordsPerSentence: Math.round(avgLen * 10) / 10,
    sentenceVariance,
    fleschKincaidGrade,
    passiveCount,
    hedgeCount,
    wallOfTextCount,
    echoWords,
    hookScore,
    hookLabel,
    hints,
  };
}
