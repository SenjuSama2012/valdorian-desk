import { isSafeHttpUrl, normalizeSafeHttpUrl } from "../desk/urlGuard";

export { isSafeHttpUrl, normalizeSafeHttpUrl };

export type CalloutKind =
  | "NOTE"
  | "TIP"
  | "IMPORTANT"
  | "WARNING"
  | "CAUTION"
  | "QUOTE"
  | "QUESTION";

export type MarkdownListItem = {
  text: string;
  checked?: boolean;
  lineIndex: number;
};

export type MarkdownBlock =
  | { kind: "heading"; level: 1 | 2 | 3 | 4; text: string; lineIndex: number }
  | { kind: "hr"; lineIndex: number }
  | { kind: "code"; language: string; code: string; fenceAt: number }
  | { kind: "table"; headers: string[]; rows: string[][]; lineIndex: number }
  | { kind: "callout"; callout: CalloutKind; title?: string; body: string; lineIndex: number }
  | { kind: "blockquote"; lines: string[]; lineIndex: number }
  | { kind: "list"; ordered: boolean; items: MarkdownListItem[]; lineIndex: number }
  | { kind: "paragraph"; lines: string[]; lineIndex: number };

export type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "link"; label: string; href: string }
  | { kind: "wikilink"; target: string; label: string };

export const MAX_MARKDOWN_BLOCKS = 2_000;
export const MAX_TABLE_CELLS = 2_500;
export const MAX_INLINE_TOKENS = 5_000;

const CALLOUT_HEADER_RE =
  /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|QUOTE|QUESTION)\]\s*(.*)$/i;
const HEADING_RE = /^(#{1,4})\s+(.*)$/;
const HR_RE = /^[-*_]{3,}\s*$/;
const UL_ITEM_RE = /^[-*]\s+(.*)$/;
const TASK_ITEM_RE = /^[-*]\s+\[([ xX])\]\s*(.*)$/;
const OL_ITEM_RE = /^\d+\.\s+(.*)$/;

function toCalloutKind(raw: string): CalloutKind {
  switch (raw.toUpperCase()) {
    case "TIP":
      return "TIP";
    case "IMPORTANT":
      return "IMPORTANT";
    case "WARNING":
      return "WARNING";
    case "CAUTION":
      return "CAUTION";
    case "QUOTE":
      return "QUOTE";
    case "QUESTION":
      return "QUESTION";
    default:
      return "NOTE";
  }
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith("|")) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) {
    return false;
  }
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) {
    return false;
  }
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function isBlockBoundary(line: string): boolean {
  return (
    line.trim().length === 0 ||
    line.startsWith("```") ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    line.startsWith(">") ||
    UL_ITEM_RE.test(line) ||
    OL_ITEM_RE.test(line)
  );
}

/**
 * Pure, linear-time Markdown block parser capped at 2,000 blocks and 2,500 table cells.
 * Preserves 0-based `lineIndex` on headings & list items and `fenceAt` on code fences.
 */
export function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const normalized = source.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length && blocks.length < MAX_MARKDOWN_BLOCKS) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      index += 1;
      continue;
    }

    // Code fence (streaming-safe: unclosed fences flush cleanly at EOF)
    if (line.startsWith("```")) {
      const fenceAt = index;
      const language = line.slice(3).trim();
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").startsWith("```")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length && (lines[index] ?? "").startsWith("```")) {
        index += 1;
      }
      blocks.push({
        kind: "code",
        language,
        code: codeLines.join("\n"),
        fenceAt,
      });
      continue;
    }

    // Heading h1..h4
    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const hashes = headingMatch[1]?.length ?? 1;
      const level: 1 | 2 | 3 | 4 = hashes === 4 ? 4 : hashes === 3 ? 3 : hashes === 2 ? 2 : 1;
      blocks.push({
        kind: "heading",
        level,
        text: (headingMatch[2] ?? "").trim(),
        lineIndex: index,
      });
      index += 1;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ kind: "hr", lineIndex: index });
      index += 1;
      continue;
    }

    // Unified GFM table (`-{2,}` separator rule)
    if (
      line.includes("|") &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1] ?? "")
    ) {
      const tableStart = index;
      const headers = splitTableRow(line);
      index += 2;
      const rows: string[][] = [];
      let cellCount = headers.length;
      while (
        index < lines.length &&
        (lines[index] ?? "").includes("|") &&
        (lines[index] ?? "").trim().length > 0
      ) {
        if (cellCount >= MAX_TABLE_CELLS) {
          index += 1;
          continue;
        }
        const row = splitTableRow(lines[index] ?? "");
        rows.push(row);
        cellCount += Math.max(row.length, headers.length);
        index += 1;
      }
      blocks.push({ kind: "table", headers, rows, lineIndex: tableStart });
      continue;
    }

    // Callout or Blockquote
    if (line.startsWith(">")) {
      const quoteStart = index;
      const calloutMatch = CALLOUT_HEADER_RE.exec(line);
      if (calloutMatch) {
        const callout = toCalloutKind(calloutMatch[1] ?? "NOTE");
        const customTitle = (calloutMatch[2] ?? "").trim();
        const bodyLines: string[] = [];
        index += 1;
        while (index < lines.length && (lines[index] ?? "").startsWith(">")) {
          bodyLines.push((lines[index] ?? "").replace(/^>\s?/, ""));
          index += 1;
        }
        blocks.push({
          kind: "callout",
          callout,
          title: customTitle.length > 0 ? customTitle : undefined,
          body: bodyLines.join("\n").trim(),
          lineIndex: quoteStart,
        });
        continue;
      }
      const quoteLines: string[] = [];
      while (index < lines.length && (lines[index] ?? "").startsWith(">")) {
        quoteLines.push((lines[index] ?? "").replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ kind: "blockquote", lines: quoteLines, lineIndex: quoteStart });
      continue;
    }

    // Unordered list (supports mixed regular + task items)
    if (UL_ITEM_RE.test(line)) {
      const listStart = index;
      const items: MarkdownListItem[] = [];
      while (index < lines.length && UL_ITEM_RE.test(lines[index] ?? "")) {
        const curLine = lines[index] ?? "";
        const taskMatch = TASK_ITEM_RE.exec(curLine);
        if (taskMatch) {
          items.push({
            text: taskMatch[2] ?? "",
            checked: (taskMatch[1] ?? " ").toLowerCase() === "x",
            lineIndex: index,
          });
        } else {
          const itemMatch = UL_ITEM_RE.exec(curLine);
          items.push({
            text: itemMatch?.[1] ?? "",
            lineIndex: index,
          });
        }
        index += 1;
      }
      blocks.push({ kind: "list", ordered: false, items, lineIndex: listStart });
      continue;
    }

    // Ordered list
    if (OL_ITEM_RE.test(line)) {
      const listStart = index;
      const items: MarkdownListItem[] = [];
      while (index < lines.length && OL_ITEM_RE.test(lines[index] ?? "")) {
        const curLine = lines[index] ?? "";
        const itemMatch = OL_ITEM_RE.exec(curLine);
        items.push({
          text: itemMatch?.[1] ?? "",
          lineIndex: index,
        });
        index += 1;
      }
      blocks.push({ kind: "list", ordered: true, items, lineIndex: listStart });
      continue;
    }

    // Paragraph
    const paraStart = index;
    const paraLines = [line];
    index += 1;
    while (index < lines.length && !isBlockBoundary(lines[index] ?? "")) {
      const nextLine = lines[index] ?? "";
      if (
        nextLine.includes("|") &&
        index + 1 < lines.length &&
        isTableSeparator(lines[index + 1] ?? "")
      ) {
        break;
      }
      paraLines.push(nextLine);
      index += 1;
    }
    blocks.push({ kind: "paragraph", lines: paraLines, lineIndex: paraStart });
  }

  return blocks;
}

/**
 * Strictly O(N) inline tokenizer with monotonic failure bounds and a 5,000-token cap.
 * Never emits `<img>` for `![alt](url)` and validates all link URLs via `normalizeSafeHttpUrl`.
 */
export function tokenizeInline(
  text: string,
  options?: { wikilinks?: boolean },
): InlineToken[] {
  const enableWikilinks = options?.wikilinks === true;
  const tokens: InlineToken[] = [];
  const len = text.length;
  let i = 0;
  let plainStart = 0;

  let noBacktick = false;
  let noDoubleStar = false;
  let noSingleStar = false;
  let noWikiClose = false;
  let noLinkParen = false;

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      tokens.push({ kind: "text", text: text.slice(plainStart, end) });
    }
  };

  while (i < len) {
    if (tokens.length >= MAX_INLINE_TOKENS) {
      flushPlain(len);
      return tokens;
    }

    const ch = text[i];

    // Never emit <img> for ![alt](url); treat leading `!` as plain text and skip the `[`
    if (ch === "!" && text[i + 1] === "[") {
      i += 2;
      continue;
    }

    // Inline code: `...`
    if (ch === "`" && !noBacktick) {
      const end = text.indexOf("`", i + 1);
      if (end === -1) {
        noBacktick = true;
      } else if (end > i + 1) {
        flushPlain(i);
        tokens.push({ kind: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        plainStart = i;
        continue;
      }
      i += 1;
      continue;
    }

    // Bold: **...**
    if (ch === "*" && text[i + 1] === "*" && !noDoubleStar) {
      const end = text.indexOf("**", i + 2);
      if (end === -1) {
        noDoubleStar = true;
      } else if (end > i + 2) {
        flushPlain(i);
        tokens.push({ kind: "bold", text: text.slice(i + 2, end) });
        i = end + 2;
        plainStart = i;
        continue;
      }
      i += 2;
      continue;
    }

    // Italic: *...*
    if (ch === "*" && text[i + 1] !== "*" && !noSingleStar) {
      const end = text.indexOf("*", i + 1);
      if (end === -1) {
        noSingleStar = true;
      } else if (end > i + 1) {
        flushPlain(i);
        tokens.push({ kind: "italic", text: text.slice(i + 1, end) });
        i = end + 1;
        plainStart = i;
        continue;
      }
      i += 1;
      continue;
    }

    // Wikilink: [[target]] or [[target|label]] (disallows nested `[` and `\n` for O(N) bound)
    if (enableWikilinks && ch === "[" && text[i + 1] === "[" && !noWikiClose) {
      let j = i + 2;
      let foundEnd = -1;
      while (j < len) {
        const c = text[j];
        if (c === "\n" || c === "[") {
          break;
        }
        if (c === "]" && text[j + 1] === "]") {
          foundEnd = j;
          break;
        }
        j += 1;
      }
      if (foundEnd > i + 2) {
        const inner = text.slice(i + 2, foundEnd);
        const pipe = inner.indexOf("|");
        const target = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim();
        const label = (pipe >= 0 ? inner.slice(pipe + 1) : inner).trim();
        if (target.length > 0 && label.length > 0) {
          flushPlain(i);
          tokens.push({ kind: "wikilink", target, label });
          i = foundEnd + 2;
          plainStart = i;
          continue;
        }
        i = foundEnd + 2;
        continue;
      }
      if (j >= len) {
        noWikiClose = true;
      }
      // Advance directly to `j` (either the next `[`, `\n`, or EOF) — guarantees O(N)!
      i = Math.max(i + 2, j);
      continue;
    }

    // Markdown link: [label](url) (disallows nested `[` and `\n` for O(N) bound)
    if (ch === "[" && !noLinkParen) {
      let j = i + 1;
      let closeBracket = -1;
      while (j < len) {
        const c = text[j];
        if (c === "\n" || c === "[") {
          break;
        }
        if (c === "]") {
          closeBracket = j;
          break;
        }
        j += 1;
      }
      if (closeBracket > i + 1 && text[closeBracket + 1] === "(") {
        let k = closeBracket + 2;
        let closeParen = -1;
        while (k < len) {
          const c = text[k];
          if (c === "\n") {
            break;
          }
          if (c === ")") {
            closeParen = k;
            break;
          }
          k += 1;
        }
        if (closeParen > closeBracket + 2) {
          const label = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen).trim();
          const safeHref = normalizeSafeHttpUrl(rawHref);
          if (safeHref) {
            flushPlain(i);
            tokens.push({ kind: "link", label, href: safeHref });
            i = closeParen + 1;
            plainStart = i;
            continue;
          }
          // Rejected URL (e.g. javascript:): advance past closeParen as plain text (strict O(N))
          i = closeParen + 1;
          continue;
        }
        if (k >= len) {
          noLinkParen = true;
        }
        i = Math.max(i + 1, k);
        continue;
      }
      if (j >= len) {
        noLinkParen = true;
      }
      i = Math.max(i + 1, j);
      continue;
    }

    i += 1;
  }

  flushPlain(len);
  return tokens;
}
