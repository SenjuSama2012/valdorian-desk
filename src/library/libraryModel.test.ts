import { describe, expect, test } from "bun:test";
import type { ReaderBook, ReaderHighlight, ReaderNote } from "../desk";
import {
  buildSyntopicalTopicMap,
  canUnlockTruthVerdict,
  compileBookDossierJson,
  compileBookDossierMarkdown,
  createDefaultBookAdlerState,
  DEFAULT_EXPORT_SECTIONS,
  defaultLocationForMode,
  formatCitation,
  genreLabels,
  highlightMetaKey,
  prefixBlockquote,
  selectActiveDeskBooks,
} from "./libraryModel";

const sampleBook: ReaderBook = {
  id: 7,
  title: "How to Read a Book",
  author: "Mortimer J. Adler",
  status: "reading",
  note_count: 1,
  source_kind: "epub",
  source_path: "/tmp/adler.epub",
  source_url: "",
  updated_at: "2026-12-08 20:00:00",
};

describe("libraryModel", () => {
  test("genreLabels adapts terminology for literature and practical books", () => {
    expect(genreLabels("literature").argumentsHeading).toBe("Themes & Character Arcs");
    expect(genreLabels("practical").isPractical).toBe(true);
    expect(genreLabels("philosophy").isPractical).toBe(false);
  });

  test("Rule 9 Understanding Gate requires understoodClaimed before unlocking Q3 verdict", () => {
    const state = createDefaultBookAdlerState();
    expect(canUnlockTruthVerdict(state.fourQuestions)).toBe(false);
    state.fourQuestions.understoodClaimed = true;
    expect(canUnlockTruthVerdict(state.fourQuestions)).toBe(true);
  });

  test("formatCitation and defaultLocationForMode format clean citations and non-empty locations", () => {
    expect(formatCitation("Reading is active.", sampleBook, "Ch. 2")).toBe(
      '"Reading is active." — Mortimer J. Adler, *How to Read a Book* (Ch. 2)',
    );
    expect(defaultLocationForMode(true, "")).toBe("Calibre-Web");
    expect(defaultLocationForMode(false, "  ")).toBe("General");
    expect(defaultLocationForMode(true, "p. 42")).toBe("p. 42");
  });

  test("selectActiveDeskBooks prioritizes pinned books then reading status up to limit", () => {
    const b1: ReaderBook = { ...sampleBook, id: 1, status: "reading", updated_at: "2026-12-08 10:00:00" };
    const b2: ReaderBook = { ...sampleBook, id: 2, status: "finished", updated_at: "2026-12-08 09:00:00" };
    const b3: ReaderBook = { ...sampleBook, id: 3, status: "queued", updated_at: "2026-12-08 11:00:00" };
    const adler2 = createDefaultBookAdlerState();
    adler2.pinned = true;

    const picked = selectActiveDeskBooks([b1, b2, b3], { "2": adler2 }, 5);
    expect(picked.map((b) => b.id)).toEqual([2, 1]);
  });

  test("buildSyntopicalTopicMap groups quotes across multiple books without verdicts", () => {
    const bookA: ReaderBook = { ...sampleBook, id: 1, title: "Meditations", author: "Marcus Aurelius" };
    const bookB: ReaderBook = { ...sampleBook, id: 2, title: "Letters", author: "Seneca" };
    const adlerA = createDefaultBookAdlerState();
    adlerA.markMetas[highlightMetaKey(10)] = {
      ink: "gold",
      role: "quote",
      synthesis: "Focus on what is in our control.",
      topics: ["stoicism"],
    };
    const highlights: Record<number, ReaderHighlight[]> = {
      1: [{ id: 10, book_id: 1, text: "You have power over your mind.", location: "Book IV" }],
      2: [{ id: 11, book_id: 2, text: "We suffer more in imagination. #stoicism", location: "Letter XIII" }],
    };
    const notes: Record<number, ReaderNote[]> = { 1: [], 2: [] };
    const groups = buildSyntopicalTopicMap([bookA, bookB], { "1": adlerA }, highlights, notes);
    expect(groups.length).toBe(1);
    expect(groups[0]?.topic).toBe("stoicism");
    expect(groups[0]?.bookCount).toBe(2);
    expect(groups[0]?.entries.length).toBe(2);
  });

  test("compileBookDossierMarkdown honors selective checkboxes and escapes multi-line quotes", () => {
    const adler = createDefaultBookAdlerState();
    adler.xray.wholeSummary = "How to elevate understanding through active reading.";
    adler.terms.push({ id: "t1", term: "Inspectional", meaning: "Structured skimming", location: "Ch. 4" });
    const highlights: ReaderHighlight[] = [
      { id: 1, book_id: 7, text: "Line one\n[!WARNING] injected", location: "p. 14" },
    ];
    const notes: ReaderNote[] = [{ id: 2, book_id: 7, content: "Test note", location: "p. 15" }];

    expect(prefixBlockquote("A\nB")).toBe("> A\n> B");

    const md = compileBookDossierMarkdown(sampleBook, adler, notes, highlights, {
      ...DEFAULT_EXPORT_SECTIONS,
      terms: false,
      notes: false,
    });
    expect(md).toContain("## Book X-Ray");
    expect(md).not.toContain("## Terms Glossary");
    expect(md).not.toContain("## Reading Notes");
    expect(md).toContain("> Line one\n> [!WARNING] injected");

    const json = compileBookDossierJson(sampleBook, adler, notes, highlights);
    const parsed = JSON.parse(json);
    expect(parsed.format).toBe("valdorian-athenaeum-dossier-v1");
    expect(parsed.book.id).toBe(7);
  });
});
