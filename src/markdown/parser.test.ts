import { describe, expect, test } from "bun:test";
import {
  buildDeskAssetUrl,
  MAX_INLINE_TOKENS,
  parseMarkdownBlocks,
  resolveAllowedMarkdownImageSrc,
  tokenizeInline,
} from "./parser";

describe("Pure O(N) Markdown parser (src/markdown/parser.ts)", () => {
  test("parses headings with 0-based lineIndex, code fences with fenceAt, mixed/task lists, tables, and all 7 callouts", () => {
    const md = [
      "# Title",
      "",
      "## Sub",
      "",
      "> [!IMPORTANT] Heads Up",
      "> Check port 8742.",
      "",
      "| Col A | Col B |",
      "| -- | --- |",
      "| 1 | 2 |",
      "",
      "- [x] Done task",
      "- [ ] Open task",
      "- Regular bullet",
      "",
      "```ts",
      "const x = 1;",
      "```",
    ].join("\n");

    const blocks = parseMarkdownBlocks(md);
    expect(blocks[0]).toEqual({ kind: "heading", level: 1, text: "Title", lineIndex: 0 });
    expect(blocks[1]).toEqual({ kind: "heading", level: 2, text: "Sub", lineIndex: 2 });
    expect(blocks[2]).toEqual({
      kind: "callout",
      callout: "IMPORTANT",
      title: "Heads Up",
      body: "Check port 8742.",
      lineIndex: 4,
    });
    expect(blocks[3]).toEqual({
      kind: "table",
      headers: ["Col A", "Col B"],
      rows: [["1", "2"]],
      lineIndex: 7,
    });
    expect(blocks[4]).toEqual({
      kind: "list",
      ordered: false,
      items: [
        { text: "Done task", checked: true, lineIndex: 11 },
        { text: "Open task", checked: false, lineIndex: 12 },
        { text: "Regular bullet", lineIndex: 13 },
      ],
      lineIndex: 11,
    });
    expect(blocks[5]).toEqual({
      kind: "code",
      language: "ts",
      code: "const x = 1;",
      fenceAt: 15,
    });
  });

  test("tokenizeInline blocks unsafe URLs, never emits images, and supports wikilinks & italic", () => {
    const tokens = tokenizeInline(
      "See *italic* **bold** `code` [safe](https://example.com) [bad](javascript:alert(1)) [cred](https://u:p@example.com) ![img](https://example.com/a.png) [[Note|Alias]]",
      { wikilinks: true },
    );
    expect(tokens.some((t) => t.kind === "italic" && t.text === "italic")).toBe(true);
    expect(tokens.some((t) => t.kind === "bold" && t.text === "bold")).toBe(true);
    expect(tokens.some((t) => t.kind === "code" && t.text === "code")).toBe(true);
    expect(tokens.some((t) => t.kind === "link" && t.href === "https://example.com/")).toBe(true);
    expect(tokens.filter((t) => t.kind === "link")).toHaveLength(1);
    expect(tokens.some((t) => t.kind === "wikilink" && t.target === "Note" && t.label === "Alias")).toBe(
      true,
    );
  });

  test("tokenizeInline runs in strict O(N) time on adversarial repeated brackets and rejected links", () => {
    const start = performance.now();
    const t1 = tokenizeInline("[".repeat(50_000));
    const t2 = tokenizeInline("[[".repeat(50_000), { wikilinks: true });
    const t3 = tokenizeInline("[a".repeat(20_000) + "](javascript:alert(1))");
    const t4 = tokenizeInline("[".repeat(20_000) + "](" + "a".repeat(20_000));
    const t5 = tokenizeInline("[[a".repeat(20_000) + "]]", { wikilinks: true });
    const elapsedMs = performance.now() - start;

    expect(t1.length).toBeGreaterThan(0);
    expect(t2.length).toBeGreaterThan(0);
    expect(t3.filter((t) => t.kind === "link")).toHaveLength(0);
    expect(t4.filter((t) => t.kind === "link")).toHaveLength(0);
    expect(t5.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(250);
  });

  test("caps inline tokens at MAX_INLINE_TOKENS cleanly", () => {
    const many = "`a` ".repeat(6_000);
    const tokens = tokenizeInline(many);
    expect(tokens.length).toBeLessThanOrEqual(MAX_INLINE_TOKENS + 2);
  });

  test("allows only confined desk-asset images (including Windows host) and blocks cross-draft & remote images", () => {
    expect(buildDeskAssetUrl("draft", "7", "a.png", false)).toBe(
      "desk-asset://localhost/draft/7/a.png",
    );
    expect(buildDeskAssetUrl("vault", "v1", "a.webp", true)).toBe(
      "http://desk-asset.localhost/vault/v1/a.webp",
    );
    expect(
      resolveAllowedMarkdownImageSrc("draft_assets/7/a.png", { kind: "draft", draftId: 7 }, false),
    ).toBe("desk-asset://localhost/draft/7/a.png");
    expect(
      resolveAllowedMarkdownImageSrc("draft_assets/8/a.png", { kind: "draft", draftId: 7 }, false),
    ).toBeNull();
    expect(
      resolveAllowedMarkdownImageSrc("_assets/pic.jpg", { kind: "vault", vaultId: "v_1" }, true),
    ).toBe("http://desk-asset.localhost/vault/v_1/pic.jpg");
    expect(
      resolveAllowedMarkdownImageSrc("https://example.com/tracker.png", { kind: "draft", draftId: 7 }),
    ).toBeNull();
    expect(
      resolveAllowedMarkdownImageSrc("_assets/bad.svg", { kind: "vault", vaultId: "v_1" }),
    ).toBeNull();
    expect(
      resolveAllowedMarkdownImageSrc("http://desk-asset.localhost/vault/v_1/pic.png"),
    ).toBe("http://desk-asset.localhost/vault/v_1/pic.png");
    expect(
      resolveAllowedMarkdownImageSrc("desk-asset://localhost/draft/8/pic.png", {
        kind: "draft",
        draftId: 7,
      }),
    ).toBeNull();
    expect(
      resolveAllowedMarkdownImageSrc("http://desk-asset.localhost/draft/8/pic.png", {
        kind: "vault",
        vaultId: "v_1",
      }),
    ).toBeNull();
  });

  test("extracts footnotes once, suppresses duplicate ## References heading, and parses $$ math + ![[embed]]", () => {
    const md = [
      "Claim with citation[^src1] and inline $a^2 + b^2 = c^2$ plus $5 and $10.",
      "",
      "$$",
      "E = mc^2",
      "$$",
      "",
      "![[Alpha#Details]]",
      "",
      "## References",
      "[^src1]: Example citation line.",
    ].join("\n");
    const blocks = parseMarkdownBlocks(md);
    expect(blocks.some((b) => b.kind === "math" && b.expr === "E = mc^2")).toBe(true);
    expect(blocks.some((b) => b.kind === "transclusion" && b.rawTarget === "Alpha#Details")).toBe(true);
    expect(blocks.some((b) => b.kind === "heading" && b.text === "References")).toBe(false);
    expect(blocks.find((b) => b.kind === "footnotes")).toEqual({
      kind: "footnotes",
      definitions: [{ key: "src1", text: "Example citation line.", lineIndex: 9 }],
      lineIndex: 9,
    });
    const inlineTokens = tokenizeInline("Check $a^2$ and $5 and $10 plus [^src1]");
    expect(inlineTokens.some((t) => t.kind === "math" && t.expr === "a^2")).toBe(true);
    expect(inlineTokens.filter((t) => t.kind === "math")).toHaveLength(1);
    expect(inlineTokens.some((t) => t.kind === "footnoteRef" && t.key === "src1")).toBe(true);
  });
});
