import { describe, expect, test } from "bun:test";
import type { LyceumResearchItem } from "@/desk";
import {
  escapeBibtexValue,
  formatBibliography,
  formatBibtexEntry,
  formatReferenceLine,
  sanitizeCitationKey,
  upsertMarkdownReference,
} from "./citations";

const SAMPLE_ITEM: LyceumResearchItem = {
  id: 7,
  doc_kind: "draft",
  doc_ref: "abc-123",
  item_kind: "citation",
  title: "A Theory of Justice {Revised}",
  url: "https://example.org/justice",
  excerpt: "Justice is the first virtue of social institutions.",
  note: "Compare with impartial spectator.",
  author: "John Rawls",
  source_meta: JSON.stringify({ year: "1999", publisher: "Harvard UP", locator: "p. 3" }),
  created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
};

describe("citations & BibTeX escaping", () => {
  test("sanitizes citation keys to strict ^[a-zA-Z0-9_-]{1,64}$", () => {
    expect(sanitizeCitationKey("rawls 1999!@#")).toBe("rawls-1999");
    expect(sanitizeCitationKey("!!!", "fallback-1")).toBe("fallback-1");
    expect(sanitizeCitationKey("a".repeat(90)).length).toBe(64);
  });

  test("escapes BibTeX special characters in a single pass without double escaping", () => {
    const hostile = '@string{x="y"}\n\\write18{evil} % $ # & _ ~ ^';
    const escaped = escapeBibtexValue(hostile);
    expect(escaped).toContain("{@}string\\{x=\"y\"\\}");
    expect(escaped).toContain("\\textbackslash{}write18\\{evil\\}");
    expect(escaped).toContain("\\% \\$ \\# \\& \\_ \\textasciitilde{} \\textasciicircum{}");
    expect(escaped).not.toContain("\n");
    expect(escaped).not.toContain("\\textbackslash\\{");
  });

  test("formats APA, MLA, Chicago, and deduplicated BibTeX bibliography", () => {
    expect(formatReferenceLine(SAMPLE_ITEM, "apa")).toContain("John Rawls. (1999).");
    expect(formatReferenceLine(SAMPLE_ITEM, "mla")).toContain('"A Theory of Justice {Revised}."');
    expect(formatReferenceLine(SAMPLE_ITEM, "chicago")).toContain("Harvard UP, 1999.");

    const bib = formatBibtexEntry(SAMPLE_ITEM);
    expect(bib).toContain("@online{john-1999,");
    expect(bib).toContain("title = {A Theory of Justice \\{Revised\\}}");

    const dupBib = formatBibliography([SAMPLE_ITEM, { ...SAMPLE_ITEM, id: 8 }], "bibtex");
    expect(dupBib).toContain("@online{john-1999,");
    expect(dupBib).toContain("@online{john-1999-2,");
  });

  test("upsertMarkdownReference appends and deduplicates under ## References", () => {
    const first = upsertMarkdownReference("Body text.", "rawls-1999", "Rawls (1999).");
    expect(first.markdown).toContain("## References\n\n[^rawls-1999]: Rawls (1999).");

    const updated = upsertMarkdownReference(first.markdown, "rawls-1999", "Rawls (1999), p. 3.");
    expect(updated.markdown).toContain("[^rawls-1999]: Rawls (1999), p. 3.");
    expect(updated.markdown.match(/\[\^rawls-1999\]:/g)?.length).toBe(1);

    const second = upsertMarkdownReference(updated.markdown, "smith-1759", "Smith (1759).");
    expect(second.markdown.match(/^## References$/gm)?.length).toBe(1);
    expect(second.markdown).toContain("[^smith-1759]: Smith (1759).");
  });
});
