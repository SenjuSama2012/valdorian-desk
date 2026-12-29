import { describe, expect, test } from "bun:test";
import { serializeMarkdownToHtml, splitMarkdownIntoEpubChapters } from "./packagingHtml";

describe("packagingHtml serializer", () => {
  test("strips frontmatter, escapes HTML/XSS, emits safe placeholders for local assets & embeds, and splits EPUB chapters", () => {
    const md = [
      "---",
      "series: test",
      "---",
      "",
      "## Chapter One",
      "",
      "Hello <script>alert(1)</script> & [link](https://example.com) ![chart](_assets/a.png)",
      "",
      "![[OtherNote#Sec]]",
      "",
      "---",
      "",
      "## Chapter Two",
      "",
      "Second body.",
    ].join("\n");

    const clip = serializeMarkdownToHtml(md, { title: "Demo", mode: "clipboard" });
    expect(clip).not.toContain("series: test");
    expect(clip).not.toContain("<script>");
    expect(clip).toContain("&lt;script&gt;");
    expect(clip).toContain("[Embedded note: OtherNote#Sec]");

    const printDoc = serializeMarkdownToHtml(md, { title: "Demo", mode: "print" });
    expect(printDoc).toContain("@page");
    expect(printDoc).toContain("<!DOCTYPE html>");

    const chapters = splitMarkdownIntoEpubChapters(md, "Demo");
    expect(chapters).toHaveLength(2);
    expect(chapters[0]?.title).toBe("Chapter One");
    expect(chapters[1]?.title).toBe("Chapter Two");
  });
});
