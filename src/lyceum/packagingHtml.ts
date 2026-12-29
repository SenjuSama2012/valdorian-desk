import { parseFrontmatter } from "./lyceumModel";
import { normalizeSafeHttpUrl, parseMarkdownBlocks, tokenizeInline } from "@/markdown/parser";

export type PackagingHtmlMode = "clipboard" | "print" | "epub";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function serializeInline(text: string, mode: PackagingHtmlMode): string {
  const esc = mode === "epub" ? escapeXml : escapeHtml;
  const tokens = tokenizeInline(text, { wikilinks: true });
  return tokens
    .map((t) => {
      switch (t.kind) {
        case "text":
          return esc(t.text);
        case "code":
          return `<code>${esc(t.text)}</code>`;
        case "math":
          return `<code>${esc(`$${t.expr}$`)}</code>`;
        case "bold":
          return `<strong>${esc(t.text)}</strong>`;
        case "italic":
          return `<em>${esc(t.text)}</em>`;
        case "image":
          return `<span>${esc(`[Image: ${t.alt || "attachment"}]`)}</span>`;
        case "footnoteRef":
          return `<sup>[${esc(t.key)}]</sup>`;
        case "wikilink":
          return esc(t.label);
        case "link": {
          const safe = normalizeSafeHttpUrl(t.href);
          if (!safe) return esc(t.label);
          return `<a href="${esc(safe)}">${esc(t.label)}</a>`;
        }
      }
    })
    .join("");
}

/**
 * Single AST-to-HTML serializer shared by Rich HTML clipboard, Print/PDF sheet,
 * and EPUB 3 XHTML chapter fragments. Strips YAML frontmatter, escapes all text,
 * emits zero `<script>` or external CDN references, and replaces local assets/embeds
 * with clean placeholders.
 */
export function serializeMarkdownToHtml(
  rawMarkdown: string,
  options: { title?: string; mode: PackagingHtmlMode },
): string {
  const { body } = parseFrontmatter(rawMarkdown);
  const esc = options.mode === "epub" ? escapeXml : escapeHtml;
  const blocks = parseMarkdownBlocks(body);

  const bodyHtml = blocks
    .map((block) => {
      switch (block.kind) {
        case "heading": {
          const tag = `h${block.level}`;
          return `<${tag}>${serializeInline(block.text, options.mode)}</${tag}>`;
        }
        case "hr":
          return options.mode === "epub" ? "<hr/>" : "<hr>";
        case "code":
          return `<pre><code>${esc(block.code)}</code></pre>`;
        case "math":
          return `<pre><code>${esc(`$$${block.expr}$$`)}</code></pre>`;
        case "transclusion":
          return `<p><em>${esc(`[Embedded note: ${block.rawTarget}]`)}</em></p>`;
        case "callout": {
          const heading = block.title ? esc(block.title) : esc(block.callout);
          return `<blockquote><p><strong>${heading}</strong></p><p>${serializeInline(block.body, options.mode)}</p></blockquote>`;
        }
        case "blockquote":
          return `<blockquote><p>${serializeInline(block.lines.join(" "), options.mode)}</p></blockquote>`;
        case "table": {
          const head = block.headers
            .map((h) => `<th>${serializeInline(h, options.mode)}</th>`)
            .join("");
          const rows = block.rows
            .map(
              (r) =>
                `<tr>${block.headers
                  .map((_, i) => `<td>${serializeInline(r[i] ?? "", options.mode)}</td>`)
                  .join("")}</tr>`,
            )
            .join("");
          return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
        }
        case "list": {
          const tag = block.ordered ? "ol" : "ul";
          const items = block.items
            .map((it) => {
              const prefix =
                it.checked !== undefined ? (it.checked ? "[x] " : "[ ] ") : "";
              return `<li>${esc(prefix)}${serializeInline(it.text, options.mode)}</li>`;
            })
            .join("");
          return `<${tag}>${items}</${tag}>`;
        }
        case "footnotes": {
          const items = block.definitions
            .map((d) => `<li><strong>[^${esc(d.key)}]</strong> ${esc(d.text)}</li>`)
            .join("");
          return `<section><h2>References</h2><ol>${items}</ol></section>`;
        }
        case "paragraph":
          return `<p>${serializeInline(block.lines.join(" "), options.mode)}</p>`;
      }
    })
    .join("\n");

  if (options.mode === "epub") {
    return bodyHtml;
  }

  if (options.mode === "clipboard") {
    const titleHtml = options.title?.trim()
      ? `<h1>${esc(options.title.trim())}</h1>\n`
      : "";
    return `${titleHtml}${bodyHtml}`;
  }

  const safeTitle = esc(options.title?.trim() || "Untitled");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  @page { margin: 18mm; }
  body { font-family: Georgia, "Times New Roman", serif; line-height: 1.65; max-width: 72ch; margin: 2rem auto; padding: 0 1.25rem; color: #18181b; background: #fff; }
  h1, h2, h3, h4 { font-family: system-ui, -apple-system, sans-serif; line-height: 1.25; margin-top: 1.5em; }
  pre, code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.9em; background: #f4f4f5; }
  pre { padding: 0.9rem; overflow-x: auto; border-radius: 6px; }
  blockquote { border-left: 3px solid #a1a1aa; margin: 1rem 0; padding: 0.2rem 1rem; color: #3f3f46; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
  th, td { border: 1px solid #d4d4d8; padding: 0.45rem 0.6rem; text-align: left; }
</style>
</head>
<body>
<h1>${safeTitle}</h1>
${bodyHtml}
</body>
</html>
`;
}

/**
 * Splits compiled Markdown into EPUB chapters on `---` rules or `## ` headings.
 */
export function splitMarkdownIntoEpubChapters(
  rawMarkdown: string,
  fallbackTitle: string,
): Array<{ title: string; xhtml_body: string }> {
  const { body } = parseFrontmatter(rawMarkdown);
  const sections = body
    .split(/\n-{3,}\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sections.length === 0) {
    return [{ title: fallbackTitle || "Untitled", xhtml_body: "<p></p>" }];
  }
  return sections.map((sec, idx) => {
    const headingMatch = /^#{1,2}\s+(.+)$/m.exec(sec);
    const title = headingMatch?.[1]?.trim() || (sections.length === 1 ? fallbackTitle || "Chapter 1" : `Part ${idx + 1}`);
    const bodyWithoutHeading = headingMatch ? sec.replace(headingMatch[0], "").trim() : sec;
    return {
      title,
      xhtml_body: serializeMarkdownToHtml(bodyWithoutHeading || sec, { mode: "epub" }),
    };
  });
}
