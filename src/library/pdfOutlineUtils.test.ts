import { describe, expect, test } from "bun:test";
import {
  flattenPdfOutline,
  MAX_OUTLINE_DEPTH,
  MAX_OUTLINE_ITEMS,
  MAX_OUTLINE_TITLE_CHARS,
  sanitizeOutlineTitle,
} from "./pdfOutlineUtils";

describe("pdfOutlineUtils", () => {
  test("sanitizeOutlineTitle strips control/bidi characters, normalizes whitespace, and truncates to 200 chars", () => {
    expect(sanitizeOutlineTitle("  \u202EChapter\u0007\n1\t\u200F  Overview\u007F ")).toBe(
      "Chapter 1 Overview",
    );
    expect(sanitizeOutlineTitle("\u0000\u2066\u2069\uFEFF")).toBe("");
    const long = "A".repeat(MAX_OUTLINE_TITLE_CHARS + 50);
    expect(sanitizeOutlineTitle(long)).toHaveLength(MAX_OUTLINE_TITLE_CHARS);
  });

  test("flattenPdfOutline ignores url/unsafeUrl, rejects out-of-range/non-integer pages, and maps valid 0-based indices to 1-based pages", async () => {
    const raw = [
      {
        title: "External Malicious Link",
        dest: null,
        url: "javascript:alert(1)",
        unsafeUrl: "https://evil.example/phish",
        items: [],
      },
      {
        title: "Chapter 1",
        dest: "ch1",
        url: "https://ignored.example",
        items: [
          { title: "Section 1.1", dest: "sec11", items: [] },
          { title: "Out of range high", dest: "tooHigh", items: [] },
          { title: "Out of range low", dest: "negative", items: [] },
          { title: "Fractional page", dest: "float", items: [] },
        ],
      },
      {
        // Parent grouping node with no dest still traverses children
        title: "Part II",
        dest: null,
        items: [{ title: "   \u202E  ", dest: "part2ch1", items: [] }],
      },
    ];

    const destMap = new Map<unknown, number | null>([
      ["ch1", 0],
      ["sec11", 4],
      ["tooHigh", 10],
      ["negative", -1],
      ["float", 2.5],
      ["part2ch1", 9],
    ]);

    const entries = await flattenPdfOutline(
      raw,
      async (dest) => destMap.get(dest) ?? null,
      10,
    );

    expect(entries).toEqual([
      { id: "outline-0-1", title: "Chapter 1", pageNumber: 1, depth: 0 },
      { id: "outline-1-5", title: "Section 1.1", pageNumber: 5, depth: 1 },
      { id: "outline-2-10", title: "Page 10", pageNumber: 10, depth: 1 },
    ]);
  });

  test("flattenPdfOutline enforces MAX_OUTLINE_DEPTH = 16 and MAX_OUTLINE_ITEMS = 500", async () => {
    // Deeply nested outline exceeding MAX_OUTLINE_DEPTH
    let deepNode: { title: string; dest: number; items: unknown[] } = {
      title: "Leaf",
      dest: 1,
      items: [],
    };
    for (let d = MAX_OUTLINE_DEPTH + 5; d >= 0; d -= 1) {
      deepNode = { title: `Level ${d}`, dest: 0, items: [deepNode] };
    }
    const deepEntries = await flattenPdfOutline([deepNode], async () => 0, 5);
    expect(deepEntries).toHaveLength(MAX_OUTLINE_DEPTH);
    expect(deepEntries[deepEntries.length - 1]?.depth).toBe(MAX_OUTLINE_DEPTH - 1);

    // Wide outline exceeding MAX_OUTLINE_ITEMS
    const wide = Array.from({ length: MAX_OUTLINE_ITEMS + 120 }, (_, i) => ({
      title: `Entry ${i}`,
      dest: i % 5,
      items: [],
    }));
    const wideEntries = await flattenPdfOutline(wide, async (d) => (typeof d === "number" ? d : null), 5);
    expect(wideEntries).toHaveLength(MAX_OUTLINE_ITEMS);
  });

  test("flattenPdfOutline handles null/empty outline, invalid numPages, and resolver errors gracefully", async () => {
    expect(await flattenPdfOutline(null, async () => 0, 10)).toEqual([]);
    expect(await flattenPdfOutline([], async () => 0, 10)).toEqual([]);
    expect(await flattenPdfOutline([{ title: "A", dest: "x" }], async () => 0, 0)).toEqual([]);
    const throwing = await flattenPdfOutline(
      [
        { title: "Throws", dest: "boom" },
        { title: "Valid", dest: "ok" },
      ],
      async (dest) => {
        if (dest === "boom") {
          throw new Error("corrupt dest");
        }
        return 2;
      },
      10,
    );
    expect(throwing).toHaveLength(1);
    expect(throwing[0]?.title).toBe("Valid");
    expect(throwing[0]?.pageNumber).toBe(3);
  });
});
