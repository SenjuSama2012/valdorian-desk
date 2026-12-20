import { describe, expect, test } from "bun:test";
import {
  computeWikiReplacementEnd,
  isInsideInlineBackticks,
  planBracketAutoPair,
} from "./CodeMirrorEditor";
import {
  buildFolderTree,
  computeBacklinks,
  computeWritingStats,
  docKey,
  extractHeadings,
  extractWikiLinks,
  findNextNonDescendantHeadingIndex,
  LYCEUM_SNAPSHOTS_KEY,
  NOTE_TEMPLATES,
  parseFrontmatter,
  readDocSnapshots,
  recombineFrontmatter,
  renderTemplate,
  reorderMarkdownHeadingSection,
  saveDocSnapshot,
  stripForCleanMarkdown,
  type IndexDoc,
} from "./lyceumModel";

function makeStorage(): Storage {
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
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("Frontmatter lossless parsing", () => {
  test("preserves multi-line YAML arrays, comments, and CRLF verbatim", () => {
    const raw = "---\r\ntitle: Stoicism\r\n# comment\r\ntags:\r\n  - philosophy\r\n  - notes\r\n---\r\n# Heading\r\nBody";
    const parsed = parseFrontmatter(raw);
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.properties).toEqual([
      { key: "title", value: "Stoicism" },
      { key: "tags", value: "philosophy, notes" },
    ]);
    expect(parsed.body).toBe("# Heading\r\nBody");
    expect(recombineFrontmatter(parsed.rawFrontmatter, "# Heading\r\nEdited")).toBe(
      "---\r\ntitle: Stoicism\r\n# comment\r\ntags:\r\n  - philosophy\r\n  - notes\r\n---\r\n# Heading\r\nEdited",
    );
  });

  test("returns raw text unchanged when no frontmatter exists", () => {
    const parsed = parseFrontmatter("# Just markdown\nHello");
    expect(parsed.hasFrontmatter).toBe(false);
    expect(parsed.rawFrontmatter).toBeNull();
    expect(parsed.body).toBe("# Just markdown\nHello");
  });
});

describe("Markdown intelligence helpers", () => {
  test("extractHeadings skips both ``` and ~~~ fenced code blocks and supports levels 1..4", () => {
    const md = [
      "# Top",
      "```markdown",
      "## Not A Heading",
      "```",
      "~~~md",
      "### Also Not A Heading",
      "~~~",
      "## Section Two",
      "#### Deep Point",
    ].join("\n");
    expect(extractHeadings(md).map((h) => [h.level, h.text, h.line])).toEqual([
      [1, "Top", 1],
      [2, "Section Two", 8],
      [4, "Deep Point", 9],
    ]);
  });

  test("reorderMarkdownHeadingSection moves sections up and down with nested subheadings intact", () => {
    const md = [
      "Intro preamble",
      "",
      "## Alpha",
      "Alpha body",
      "",
      "## Beta",
      "Beta body",
      "### Beta Child",
      "Child details",
      "",
      "## Gamma",
      "Gamma body",
    ].join("\n");

    // Move Gamma (index 3) before Alpha (index 0)
    const movedUp = reorderMarkdownHeadingSection(md, 3, 0);
    expect(extractHeadings(movedUp).map((h) => h.text)).toEqual([
      "Gamma",
      "Alpha",
      "Beta",
      "Beta Child",
    ]);
    expect(movedUp.startsWith("Intro preamble\n\n## Gamma\nGamma body\n\n## Alpha")).toBe(true);

    // Move Alpha (index 0) after Beta (index 1, which includes Beta Child)
    const movedDown = reorderMarkdownHeadingSection(md, 0, 1);
    expect(extractHeadings(movedDown).map((h) => h.text)).toEqual([
      "Beta",
      "Beta Child",
      "Alpha",
      "Gamma",
    ]);
    expect(movedDown).toContain("### Beta Child\nChild details\n\n## Alpha\nAlpha body");

    // Moving a parent heading into its own nested child is a no-op
    expect(reorderMarkdownHeadingSection(md, 1, 2)).toBe(md);

    // Out-of-bounds or equal indices return markdown unchanged
    expect(reorderMarkdownHeadingSection(md, -1, 1)).toBe(md);
    expect(reorderMarkdownHeadingSection(md, 0, 99)).toBe(md);
    expect(reorderMarkdownHeadingSection(md, 1, 1)).toBe(md);
  });

  test("findNextNonDescendantHeadingIndex skips nested children and returns -1 at end", () => {
    const headings = [
      { level: 2 as const },
      { level: 2 as const },
      { level: 3 as const },
      { level: 4 as const },
      { level: 2 as const },
      { level: 3 as const },
    ];
    expect(findNextNonDescendantHeadingIndex(headings, 0)).toBe(1);
    expect(findNextNonDescendantHeadingIndex(headings, 1)).toBe(4);
    expect(findNextNonDescendantHeadingIndex(headings, 2)).toBe(4);
    expect(findNextNonDescendantHeadingIndex(headings, 4)).toBe(-1);
    expect(findNextNonDescendantHeadingIndex(headings, 5)).toBe(-1);
    expect(findNextNonDescendantHeadingIndex(headings, -1)).toBe(-1);
    expect(findNextNonDescendantHeadingIndex(headings, 99)).toBe(-1);
  });

  test("reorderMarkdownHeadingSection skips fenced headings and preserves CRLF and trailing newline", () => {
    const md = [
      "## One",
      "~~~",
      "## Fake Heading",
      "~~~",
      "",
      "## Two",
      "Body two",
      "",
    ].join("\r\n");

    const swapped = reorderMarkdownHeadingSection(md, 0, 1);
    expect(swapped.endsWith("\r\n")).toBe(true);
    expect(extractHeadings(swapped).map((h) => h.text)).toEqual(["Two", "One"]);
    expect(swapped).toContain("~~~\r\n## Fake Heading\r\n~~~");
  });

  test("CodeMirror bracket auto-pair and trailing ]] consumption helpers", () => {
    expect(isInsideInlineBackticks("hello `code` world", 15)).toBe(false);
    expect(isInsideInlineBackticks("hello `code` world", 9)).toBe(true);
    expect(isInsideInlineBackticks("use ``a`b`` here", 8)).toBe(true);
    expect(isInsideInlineBackticks("use ``a`b`` here", 13)).toBe(false);

    // First [ outside code inserts [] with cursor inside
    expect(planBracketAutoPair("See ", 4, false)).toEqual({ insert: "[]", cursorOffset: 1 });
    // Second [ inside [|] inserts [] yielding [[|]]
    expect(planBracketAutoPair("See []", 5, false)).toEqual({ insert: "[]", cursorOffset: 1 });
    // Third [ right after [[ does not triple-pair
    expect(planBracketAutoPair("See [[]]", 6, false)).toBeNull();
    // Inside fence or inline backticks skips auto-pair
    expect(planBracketAutoPair("See ", 4, true)).toBeNull();
    expect(planBracketAutoPair("`arr`", 4, false)).toBeNull();

    // Trailing ]] consumption prevents [[Title]]]]
    expect(computeWikiReplacementEnd("]] rest", 10)).toBe(12);
    expect(computeWikiReplacementEnd("] rest", 10)).toBe(11);
    expect(computeWikiReplacementEnd(" rest", 10)).toBe(10);
    expect(computeWikiReplacementEnd("", 10)).toBe(10);
  });

  test("extractWikiLinks parses targets and aliases while skipping code", () => {
    const md = "See [[Stoicism]] and [[Marcus Aurelius|Marcus]] not `[[Ignored]]`\n```\n[[InFence]]\n```";
    expect(extractWikiLinks(md)).toEqual(["Stoicism", "Marcus Aurelius"]);
  });

  test("computeBacklinks separates linked and unlinked mentions", () => {
    const docs: IndexDoc[] = [
      { key: "draft:1", ref: { kind: "draft", draftId: 1 }, title: "Stoicism", body: "Self", readOnly: false },
      { key: "draft:2", ref: { kind: "draft", draftId: 2 }, title: "Notes", body: "Read [[Stoicism]] today", readOnly: false },
      { key: "draft:3", ref: { kind: "draft", draftId: 3 }, title: "Essay", body: "Modern stoicism helps focus.", readOnly: false },
    ];
    const result = computeBacklinks("Stoicism", docs, "draft:1");
    expect(result.linked.map((h) => h.docKey)).toEqual(["draft:2"]);
    expect(result.unlinked.map((h) => h.docKey)).toEqual(["draft:3"]);
  });

  test("computeBacklinks matches [[note:relPath]] and [[note:vaultId:relPath]] links", () => {
    const docs: IndexDoc[] = [
      {
        key: "vault:main:notes/stoic.md",
        ref: { kind: "vault", vaultId: "main", relPath: "notes/stoic.md" },
        title: "Stoic Notes",
        body: "Self",
        readOnly: false,
      },
      {
        key: "draft:10",
        ref: { kind: "draft", draftId: 10 },
        title: "Ref A",
        body: "See [[note:notes/stoic.md]] for details.",
        readOnly: false,
      },
      {
        key: "draft:11",
        ref: { kind: "draft", draftId: 11 },
        title: "Ref B",
        body: "Cross-vault [[note:main:notes/stoic.md]] reference.",
        readOnly: false,
      },
    ];
    const result = computeBacklinks("Stoic Notes", docs, "vault:main:notes/stoic.md", "notes/stoic.md");
    expect(result.linked.map((h) => h.docKey)).toEqual(["draft:10", "draft:11"]);
  });

  test("buildFolderTree nests folders alphabetically", () => {
    const tree = buildFolderTree([
      { key: "a", ref: { kind: "draft", draftId: 1 }, title: "Root Note", folder: "", readOnly: false },
      { key: "b", ref: { kind: "draft", draftId: 2 }, title: "Sub Note", folder: "Research/Wiki", readOnly: true },
    ]);
    expect(tree.items.map((i) => i.title)).toEqual(["Root Note"]);
    expect(tree.children[0]?.name).toBe("Research");
    expect(tree.children[0]?.children[0]?.name).toBe("Wiki");
    expect(tree.children[0]?.children[0]?.items[0]?.title).toBe("Sub Note");
  });

  test("buildFolderTree merges empty folders, sorts by mtime_desc, and filters descendants", () => {
    const tree = buildFolderTree(
      [
        {
          key: "a",
          ref: { kind: "draft", draftId: 1 },
          title: "Older",
          folder: "Research",
          readOnly: false,
          mtimeMs: 100,
        },
        {
          key: "b",
          ref: { kind: "draft", draftId: 2 },
          title: "Newer",
          folder: "Research",
          readOnly: false,
          mtimeMs: 500,
        },
      ],
      ["Research/Empty Sub"],
      "mtime_desc",
      "",
    );
    const research = tree.children[0];
    expect(research?.name).toBe("Research");
    expect(research?.children[0]?.name).toBe("Empty Sub");
    expect(research?.items.map((i) => i.title)).toEqual(["Newer", "Older"]);

    const filtered = buildFolderTree(
      [
        { key: "a", ref: { kind: "draft", draftId: 1 }, title: "Alpha", folder: "Research", readOnly: false },
        { key: "b", ref: { kind: "draft", draftId: 2 }, title: "Beta", folder: "Other", readOnly: false },
      ],
      ["Research/Empty"],
      "alpha_asc",
      "research",
    );
    expect(filtered.children.map((c) => c.name)).toEqual(["Research"]);
    expect(filtered.children[0]?.items.map((i) => i.title)).toEqual(["Alpha"]);
  });

  test("computeWritingStats, renderTemplate, and stripForCleanMarkdown", () => {
    expect(computeWritingStats("one two three")).toEqual({ words: 3, chars: 13, readingMinutes: 1 });
    expect(computeWritingStats("   ")).toEqual({ words: 0, chars: 3, readingMinutes: 0 });
    const rendered = renderTemplate(NOTE_TEMPLATES[0], { title: "Test", date: "2026-12-08", time: "20:00" });
    expect(rendered.title).toBe("2026-12-08");
    expect(rendered.body).toContain("# 2026-12-08");
    expect(stripForCleanMarkdown("---\ntags: a\n---\nHello [[World|Earth]] and [[Mars]]")).toBe(
      "Hello Earth and Mars",
    );
  });
});

describe("Bounded version snapshots", () => {
  test("recovers from corrupt JSON, skips consecutive duplicates, and enforces 10-snapshot cap", () => {
    const storage = makeStorage();
    storage.setItem(LYCEUM_SNAPSHOTS_KEY, "{bad");
    const key = docKey({ kind: "draft", draftId: 7 });
    expect(readDocSnapshots(key, storage)).toEqual([]);

    for (let i = 1; i <= 12; i += 1) {
      saveDocSnapshot(key, `v${i}`, "Title", `Body ${i}`, storage);
    }
    // Duplicate consecutive body should not create a new entry
    saveDocSnapshot(key, "dup", "Title", "Body 12", storage);

    const snaps = readDocSnapshots(key, storage);
    expect(snaps.length).toBe(10);
    expect(snaps[0]?.label).toBe("v12");
  });
});
