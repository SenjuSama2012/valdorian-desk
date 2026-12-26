import {
  isSafeHttpUrl,
  type AdlerLevel,
  BookAdlerState,
  BookGenre,
  CalibreConfig,
  CriticismCriterion,
  FourQuestionsState,
  MarkInk,
  MarkMeta,
  MarkRole,
  PyramidTier,
  ReaderBook,
  ReaderHighlight,
  ReaderNote,
} from "../desk";

export const DEFAULT_CALIBRE_CONFIG: CalibreConfig = {
  primaryUrl: "",
  lanUrl: "",
  activeEndpoint: "primary",
};

export function createDefaultBookAdlerState(): BookAdlerState {
  return {
    pinned: false,
    description: "",
    coverDataUrl: "",
    adlerLevel: "inspectional",
    genre: "general",
    pyramidTier: "one-read",
    lastLocation: "",
    progressPercent: 0,
    xray: {
      classification: "",
      wholeSummary: "",
      skeletonOutline: "",
    },
    fourQuestions: {
      q1Whole: "",
      q2Detail: "",
      q3Truth: "",
      q4Significance: "",
      understoodClaimed: false,
      verdict: "",
      criteria: [],
    },
    terms: [],
    arguments: [],
    returnPins: [],
    sittings: [],
    markMetas: {},
  };
}

export function getBookAdler(
  booksMap: Record<string, BookAdlerState>,
  bookId: number,
): BookAdlerState {
  return booksMap[String(bookId)] ?? createDefaultBookAdlerState();
}

export function highlightMetaKey(id: number): string {
  return `highlight:${id}`;
}

export function noteMetaKey(id: number): string {
  return `note:${id}`;
}

export function defaultMarkMeta(): MarkMeta {
  return {
    ink: "gold",
    role: "quote",
    synthesis: "",
    topics: [],
  };
}

export const ADLER_LEVEL_OPTIONS: ReadonlyArray<{ id: AdlerLevel; label: string; hint: string }> = [
  { id: "elementary", label: "Elementary", hint: "Follow the sentences cleanly." },
  { id: "inspectional", label: "Inspectional", hint: "15-min X-Ray skim & triage." },
  { id: "analytical", label: "Analytical", hint: "Terms, arguments, Rule 9 gate & criticism." },
  { id: "syntopical", label: "Syntopical", hint: "Cross-book dialogue across authors." },
];

export const PYRAMID_TIER_OPTIONS: ReadonlyArray<{ id: PyramidTier; label: string }> = [
  { id: "skim", label: "Skim Only" },
  { id: "one-read", label: "One-Read" },
  { id: "inexhaustible", label: "Inexhaustible" },
];

export const BOOK_GENRE_OPTIONS: ReadonlyArray<{ id: BookGenre; label: string }> = [
  { id: "general", label: "General" },
  { id: "philosophy", label: "Philosophy / Theory" },
  { id: "practical", label: "Practical / How-To" },
  { id: "history", label: "History / Biography" },
  { id: "science", label: "Science / Technical" },
  { id: "literature", label: "Literature / Fiction" },
];

export const MARK_INK_OPTIONS: ReadonlyArray<{
  id: MarkInk;
  label: string;
  meaning: string;
  swatchClass: string;
  borderClass: string;
}> = [
  {
    id: "gold",
    label: "Gold",
    meaning: "Key Quote / Insight",
    swatchClass: "bg-amber-400",
    borderClass: "border-l-amber-400",
  },
  {
    id: "indigo",
    label: "Indigo",
    meaning: "Key Term",
    swatchClass: "bg-indigo-400",
    borderClass: "border-l-indigo-400",
  },
  {
    id: "amber",
    label: "Amber",
    meaning: "Question / Tension",
    swatchClass: "bg-orange-400",
    borderClass: "border-l-orange-400",
  },
  {
    id: "emerald",
    label: "Emerald",
    meaning: "Practical Action",
    swatchClass: "bg-emerald-400",
    borderClass: "border-l-emerald-400",
  },
];

export const MARK_ROLE_OPTIONS: ReadonlyArray<{ id: MarkRole; label: string }> = [
  { id: "quote", label: "Quote" },
  { id: "term", label: "Key Term" },
  { id: "proposition", label: "Proposition" },
  { id: "argument", label: "Argument" },
  { id: "question", label: "Question / Objection" },
  { id: "synthesis", label: "Synthesis" },
];

export const CRITICISM_CRITERIA: ReadonlyArray<{ id: CriticismCriterion; label: string }> = [
  { id: "uninformed", label: "Uninformed" },
  { id: "misinformed", label: "Misinformed" },
  { id: "illogical", label: "Illogical" },
  { id: "incomplete", label: "Incomplete" },
];

export type GenreLabels = {
  termsHeading: string;
  argumentsHeading: string;
  premisePlaceholder: string;
  conclusionPlaceholder: string;
  q3Prompt: string;
  q4Prompt: string;
  isPractical: boolean;
};

export function genreLabels(genre: BookGenre): GenreLabels {
  if (genre === "literature") {
    return {
      termsHeading: "Key Motifs & Symbols",
      argumentsHeading: "Themes & Character Arcs",
      premisePlaceholder: "Scene, motif, or character tension...",
      conclusionPlaceholder: "What theme or human truth does it illuminate?",
      q3Prompt: "Is it true to human experience & craft?",
      q4Prompt: "What significance does this work carry for you?",
      isPractical: false,
    };
  }
  if (genre === "practical") {
    return {
      termsHeading: "Key Concepts & Rules",
      argumentsHeading: "Principles -> Prescriptions",
      premisePlaceholder: "Underlying principle or condition...",
      conclusionPlaceholder: "Concrete rule or action demanded...",
      q3Prompt: "Are the principles sound and the means effective?",
      q4Prompt: "What concrete action does agreeing with this book demand?",
      isPractical: true,
    };
  }
  return {
    termsHeading: "Author's Key Terms (Rule 5)",
    argumentsHeading: "Arguments Scratchpad (Rule 7)",
    premisePlaceholder: "Premise(s) or supporting evidence...",
    conclusionPlaceholder: "Author's conclusion / claim...",
    q3Prompt: "Is it true, in whole or part? (Rule 9 Gate)",
    q4Prompt: "What of it? Why does this matter?",
    isPractical: false,
  };
}

/** Rule 9 Understanding Gate: Q3 Agree/Disagree/Suspend unlocks only after claiming understanding. */
export function canUnlockTruthVerdict(q: FourQuestionsState): boolean {
  return q.understoodClaimed === true;
}

export function countFourQuestionsAnswered(q: FourQuestionsState): number {
  let count = 0;
  if (q.q1Whole.trim().length > 0) count += 1;
  if (q.q2Detail.trim().length > 0) count += 1;
  if (q.q3Truth.trim().length > 0 || (q.understoodClaimed && q.verdict !== "")) count += 1;
  if (q.q4Significance.trim().length > 0) count += 1;
  return count;
}

export function bookStatusLabel(status: string): string {
  switch (status) {
    case "reading":
      return "Reading";
    case "queued":
      return "To Read";
    case "finished":
      return "Finished";
    case "reference":
      return "Reference";
    default:
      return status || "Reading";
  }
}

export function defaultLocationForMode(isCalibreMode: boolean, explicit?: string): string {
  const trimmed = (explicit ?? "").trim();
  if (trimmed.length > 0) {
    return trimmed;
  }
  return isCalibreMode ? "Calibre-Web" : "General";
}

export function isValidHttpUrl(raw: string): boolean {
  return isSafeHttpUrl(raw);
}

export function formatCitation(
  quote: string,
  book: Pick<ReaderBook, "title" | "author">,
  location: string,
): string {
  const cleanQuote = quote.trim().replace(/\s+/g, " ");
  const authorPart = book.author.trim() ? `${book.author.trim()}, ` : "";
  const locPart = location.trim() ? ` (${location.trim()})` : "";
  return `"${cleanQuote}" — ${authorPart}*${book.title.trim() || "Untitled"}*${locPart}`;
}

export function selectActiveDeskBooks(
  books: ReadonlyArray<ReaderBook>,
  adlerByBook: Record<string, BookAdlerState>,
  limit = 5,
): ReaderBook[] {
  const eligible = books.filter((book) => {
    const adler = getBookAdler(adlerByBook, book.id);
    return adler.pinned || book.status === "reading";
  });
  return [...eligible]
    .sort((a, b) => {
      const aPin = getBookAdler(adlerByBook, a.id).pinned ? 1 : 0;
      const bPin = getBookAdler(adlerByBook, b.id).pinned ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return b.updated_at.localeCompare(a.updated_at) || b.id - a.id;
    })
    .slice(0, limit);
}

export function extractInlineTopics(text: string): string[] {
  const matches = text.match(/#([a-zA-Z][a-zA-Z0-9_-]{1,31})/g);
  if (!matches) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const tag = m.slice(1).toLowerCase();
    if (!seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

export type SyntopicalQuoteEntry = {
  id: number;
  bookId: number;
  bookTitle: string;
  bookAuthor: string;
  kind: "highlight" | "note";
  text: string;
  location: string;
  synthesis: string;
};

export type SyntopicalTopicGroup = {
  topic: string;
  entries: SyntopicalQuoteEntry[];
  bookCount: number;
};

/**
 * Light Syntopical Topic Board aggregator (quote-backed, author-grouped, zero verdict field).
 */
export function buildSyntopicalTopicMap(
  books: ReadonlyArray<ReaderBook>,
  adlerByBook: Record<string, BookAdlerState>,
  highlightsByBook: Record<number, ReadonlyArray<ReaderHighlight>>,
  notesByBook: Record<number, ReadonlyArray<ReaderNote>>,
): SyntopicalTopicGroup[] {
  const byTopic = new Map<string, SyntopicalQuoteEntry[]>();

  const pushTopic = (topic: string, entry: SyntopicalQuoteEntry) => {
    const clean = topic.trim().replace(/^#/, "").toLowerCase();
    if (!clean) return;
    const list = byTopic.get(clean) ?? [];
    list.push(entry);
    byTopic.set(clean, list);
  };

  for (const book of books) {
    const adler = getBookAdler(adlerByBook, book.id);
    const highlights = highlightsByBook[book.id] ?? [];
    for (const h of highlights) {
      const meta = adler.markMetas[highlightMetaKey(h.id)];
      const topics = new Set<string>([
        ...(meta?.topics ?? []),
        ...extractInlineTopics(h.text),
        ...extractInlineTopics(meta?.synthesis ?? ""),
      ]);
      for (const topic of topics) {
        pushTopic(topic, {
          id: h.id,
          bookId: book.id,
          bookTitle: book.title,
          bookAuthor: book.author,
          kind: "highlight",
          text: h.text,
          location: h.location,
          synthesis: meta?.synthesis ?? "",
        });
      }
    }
    const notes = notesByBook[book.id] ?? [];
    for (const n of notes) {
      const meta = adler.markMetas[noteMetaKey(n.id)];
      const topics = new Set<string>([
        ...(meta?.topics ?? []),
        ...extractInlineTopics(n.content),
        ...extractInlineTopics(meta?.synthesis ?? ""),
      ]);
      for (const topic of topics) {
        pushTopic(topic, {
          id: n.id,
          bookId: book.id,
          bookTitle: book.title,
          bookAuthor: book.author,
          kind: "note",
          text: n.content,
          location: n.location,
          synthesis: meta?.synthesis ?? "",
        });
      }
    }
  }

  return Array.from(byTopic.entries())
    .map(([topic, entries]) => ({
      topic,
      entries,
      bookCount: new Set(entries.map((e) => e.bookId)).size,
    }))
    .sort((a, b) => b.bookCount - a.bookCount || b.entries.length - a.entries.length || a.topic.localeCompare(b.topic));
}

export function prefixBlockquote(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
}

export type ExportSections = {
  xray: boolean;
  fourQuestions: boolean;
  terms: boolean;
  arguments: boolean;
  quotes: boolean;
  notes: boolean;
  returnPins: boolean;
  includeJson: boolean;
};

export const DEFAULT_EXPORT_SECTIONS: ExportSections = {
  xray: true,
  fourQuestions: true,
  terms: true,
  arguments: true,
  quotes: true,
  notes: true,
  returnPins: false,
  includeJson: false,
};

function yamlSafe(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/g, " ").trim());
}

export function compileBookDossierMarkdown(
  book: ReaderBook,
  adler: BookAdlerState,
  notes: ReadonlyArray<ReaderNote>,
  highlights: ReadonlyArray<ReaderHighlight>,
  sections: ExportSections,
): string {
  const lines: string[] = [
    "---",
    `title: ${yamlSafe(book.title)}`,
    `author: ${yamlSafe(book.author)}`,
    `status: ${yamlSafe(bookStatusLabel(book.status))}`,
    `adler_level: ${yamlSafe(adler.adlerLevel)}`,
    `genre: ${yamlSafe(adler.genre)}`,
    `pyramid_tier: ${yamlSafe(adler.pyramidTier)}`,
    `progress_percent: ${Math.round(adler.progressPercent)}`,
    "---",
    "",
    `# ${book.title}${book.author.trim() ? ` — ${book.author.trim()}` : ""}`,
    "",
  ];

  if (adler.description.trim()) {
    lines.push(adler.description.trim(), "");
  }

  if (sections.xray) {
    const { classification, wholeSummary, skeletonOutline } = adler.xray;
    if (classification.trim() || wholeSummary.trim() || skeletonOutline.trim()) {
      lines.push("## Book X-Ray (Inspectional Pass)", "");
      if (classification.trim()) lines.push(`- **Classification:** ${classification.trim()}`);
      if (wholeSummary.trim()) lines.push(`- **The Whole:** ${wholeSummary.trim()}`);
      if (skeletonOutline.trim()) {
        lines.push("", "### Skeleton Outline", "", skeletonOutline.trim());
      }
      lines.push("");
    }
  }

  if (sections.fourQuestions) {
    const q = adler.fourQuestions;
    if (q.q1Whole.trim() || q.q2Detail.trim() || q.q3Truth.trim() || q.q4Significance.trim() || q.verdict) {
      lines.push("## Adler's Four Questions", "");
      if (q.q1Whole.trim()) lines.push(`### Q1 — What is the book about as a whole?\n${q.q1Whole.trim()}\n`);
      if (q.q2Detail.trim()) lines.push(`### Q2 — What is being said in detail, and how?\n${q.q2Detail.trim()}\n`);
      if (q.q3Truth.trim() || q.verdict) {
        const verdictLine = q.understoodClaimed && q.verdict ? `**Verdict:** ${q.verdict}` : "";
        const criteriaLine = q.criteria.length > 0 ? ` (${q.criteria.join(", ")})` : "";
        lines.push(`### Q3 — Is it true, in whole or part?`);
        if (verdictLine) lines.push(`${verdictLine}${criteriaLine}`);
        if (q.q3Truth.trim()) lines.push(q.q3Truth.trim());
        lines.push("");
      }
      if (q.q4Significance.trim()) lines.push(`### Q4 — What of it?\n${q.q4Significance.trim()}\n`);
    }
  }

  if (sections.terms && adler.terms.length > 0) {
    lines.push("## Terms Glossary", "");
    for (const item of adler.terms) {
      const loc = item.location.trim() ? ` _(${item.location.trim()})_` : "";
      lines.push(`- **${item.term.trim()}**: ${item.meaning.trim()}${loc}`);
    }
    lines.push("");
  }

  if (sections.arguments && adler.arguments.length > 0) {
    lines.push("## Key Arguments", "");
    for (const arg of adler.arguments) {
      const loc = arg.location.trim() ? ` _(${arg.location.trim()})_` : "";
      lines.push(`- **Premise:** ${arg.premise.trim()} -> **Conclusion:** ${arg.conclusion.trim()}${loc}`);
    }
    lines.push("");
  }

  if (sections.quotes && highlights.length > 0) {
    lines.push("## Quotes & Highlights", "");
    for (const h of highlights) {
      const meta = adler.markMetas[highlightMetaKey(h.id)];
      const loc = h.location.trim() ? ` — _${h.location.trim()}_` : "";
      const role = meta?.role ? ` [${meta.role}]` : "";
      lines.push(prefixBlockquote(h.text.trim()), `${loc}${role}`);
      if (meta?.synthesis.trim()) {
        lines.push("", `In my words: ${meta.synthesis.trim()}`);
      }
      lines.push("");
    }
  }

  if (sections.notes && notes.length > 0) {
    lines.push("## Reading Notes", "");
    for (const n of notes) {
      const loc = n.location.trim() ? ` _(${n.location.trim()})_` : "";
      lines.push(`- ${n.content.trim()}${loc}`);
    }
    lines.push("");
  }

  if (sections.returnPins && adler.returnPins.length > 0) {
    lines.push("## Return Pins", "");
    for (const pin of adler.returnPins) {
      const check = pin.resolved ? "x" : " ";
      const loc = pin.location.trim() ? ` _(${pin.location.trim()})_` : "";
      lines.push(`- [${check}] ${pin.label.trim()}${loc}`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trim()}\n`;
}

export function compileBookDossierJson(
  book: ReaderBook,
  adler: BookAdlerState,
  notes: ReadonlyArray<ReaderNote>,
  highlights: ReadonlyArray<ReaderHighlight>,
): string {
  return JSON.stringify(
    {
      format: "valdorian-athenaeum-dossier-v1",
      exportedAt: new Date().toISOString(),
      book,
      adler,
      notes,
      highlights,
    },
    null,
    2,
  );
}

export function compileSyntopicalTopicMarkdown(group: SyntopicalTopicGroup): string {
  const lines: string[] = [
    `# Syntopical Study: #${group.topic}`,
    "",
    `_Across ${group.bookCount} book(s) · ${group.entries.length} passage(s) — quote-backed, no forced verdict._`,
    "",
  ];
  const byBook = new Map<number, { title: string; author: string; items: SyntopicalQuoteEntry[] }>();
  for (const entry of group.entries) {
    const existing = byBook.get(entry.bookId);
    if (existing) {
      existing.items.push(entry);
    } else {
      byBook.set(entry.bookId, {
        title: entry.bookTitle,
        author: entry.bookAuthor,
        items: [entry],
      });
    }
  }
  for (const [, bucket] of byBook) {
    lines.push(`## ${bucket.title}${bucket.author.trim() ? ` — ${bucket.author.trim()}` : ""}`, "");
    for (const item of bucket.items) {
      lines.push(prefixBlockquote(item.text.trim()));
      if (item.location.trim()) lines.push(`— _${item.location.trim()}_`);
      if (item.synthesis.trim()) lines.push("", `In my words: ${item.synthesis.trim()}`);
      lines.push("");
    }
  }
  return `${lines.join("\n").trim()}\n`;
}

export const STUDY_COACH_PROMPT_CHIPS: ReadonlyArray<{
  label: string;
  build: (ctx: string, agentLabel?: string) => string;
}> = [
  {
    label: "Quiz my Q1/Q2",
    build: (ctx, agentLabel = "Study Coach") =>
      `[Adler Socratic Check — ${agentLabel}]\n${ctx}\n\nPress my understanding with 3 sharp questions based ONLY on what I've read and stated so far. Do not summarize ahead.`,
  },
  {
    label: "Hidden premises",
    build: (ctx, agentLabel = "Study Coach") =>
      `[Hidden Premises — ${agentLabel}]\n${ctx}\n\nWhat unstated premises or assumptions is the author relying on here? Ask me 2 questions to test whether I accept them.`,
  },
  {
    label: "Steelman claim",
    build: (ctx, agentLabel = "Study Coach") =>
      `[Steelman — ${agentLabel}]\n${ctx}\n\nHelp me steelman the author's strongest version of this argument before I critique it (Rule 9).`,
  },
  {
    label: "Challenge objection",
    build: (ctx, agentLabel = "Study Coach") =>
      `[Challenge Objection — ${agentLabel}]\n${ctx}\n\nTest my objection using Adler's four criteria (uninformed, misinformed, illogical, incomplete). Where might I be misreading the author?`,
  },
];

export const RESEARCH_PROMPT_CHIPS: ReadonlyArray<{
  label: string;
  build: (ctx: string, agentLabel?: string) => string;
}> = [
  {
    label: "Cross-ref wiki",
    build: (ctx, agentLabel = "Research Assistant") =>
      `[Wiki Retrieval — ${agentLabel}]\n${ctx}\n\nSearch my Obsidian wiki for notes, concepts, or past sources that connect to this passage. Cite exact note titles.`,
  },
  {
    label: "Check Term note",
    build: (ctx, agentLabel = "Research Assistant") =>
      `[Term Check — ${agentLabel}]\n${ctx}\n\nDo I already have a definition or concept note in my wiki for the key terms here? Show any differences in how this author uses them.`,
  },
  {
    label: "Contradicting sources",
    build: (ctx, agentLabel = "Research Assistant") =>
      `[Dialectical Sources — ${agentLabel}]\n${ctx}\n\nWhich notes or authors in my wiki take a contrasting stance on this issue? List them side-by-side without choosing a winner.`,
  },
];
