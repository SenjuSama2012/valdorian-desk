import type { LyceumResearchItem } from "@/desk";

export type CitationStyle = "apa" | "mla" | "chicago" | "bibtex";

export type CitationSourceMeta = {
  year?: string;
  publisher?: string;
  locator?: string;
  fp_holding_id?: string;
  book_id?: number;
};

const VALID_KEY_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Normalizes and validates a BibTeX/Markdown footnote citation key to strict `^[a-zA-Z0-9_-]{1,64}$`.
 */
export function sanitizeCitationKey(raw: string, fallback = "source"): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (cleaned && VALID_KEY_RE.test(cleaned)) {
    return cleaned;
  }
  const safeFallback = fallback
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return safeFallback && VALID_KEY_RE.test(safeFallback) ? safeFallback : "source";
}

export function deriveCitationKey(item: Pick<LyceumResearchItem, "id" | "author" | "title" | "source_meta">): string {
  const meta = parseCitationSourceMeta(item.source_meta);
  const authorPart = item.author
    .trim()
    .split(/\s+/)[0]
    ?.replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase() ?? "";
  const yearPart = meta.year?.replace(/[^0-9]/g, "").slice(0, 4) ?? "";
  const titlePart = item.title
    .trim()
    .split(/\s+/)[0]
    ?.replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase() ?? "";
  const base = [authorPart || titlePart || "ref", yearPart || String(item.id)].filter(Boolean).join("-");
  return sanitizeCitationKey(base, `ref-${item.id}`);
}

export function parseCitationSourceMeta(raw: string | null | undefined): CitationSourceMeta {
  if (!raw || !raw.trim()) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const out: CitationSourceMeta = {};
    const year = Reflect.get(parsed, "year");
    const publisher = Reflect.get(parsed, "publisher");
    const locator = Reflect.get(parsed, "locator");
    const fpHoldingId = Reflect.get(parsed, "fp_holding_id");
    const bookId = Reflect.get(parsed, "book_id");
    if (typeof year === "string" && year.trim()) out.year = year.trim().slice(0, 16);
    if (typeof publisher === "string" && publisher.trim()) out.publisher = publisher.trim().slice(0, 200);
    if (typeof locator === "string" && locator.trim()) out.locator = locator.trim().slice(0, 200);
    if (typeof fpHoldingId === "string" && fpHoldingId.trim()) out.fp_holding_id = fpHoldingId.trim().slice(0, 200);
    if (typeof bookId === "number" && Number.isSafeInteger(bookId) && bookId > 0) out.book_id = bookId;
    return out;
  } catch {
    return {};
  }
}

function cleanText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value.replace(/[\r\n\t]+/g, " ").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
}

const BIBTEX_ESCAPE_MAP: ReadonlyMap<string, string> = new Map<string, string>([
  ["\\", "\\textbackslash{}"],
  ["{", "\\{"],
  ["}", "\\}"],
  ["%", "\\%"],
  ["$", "\\$"],
  ["#", "\\#"],
  ["&", "\\&"],
  ["_", "\\_"],
  ["~", "\\textasciitilde{}"],
  ["^", "\\textasciicircum{}"],
  ["@", "{@}"],
]);

/**
 * Single-pass BibTeX value escaper preventing `@string` / `\input` / `\write18` injection
 * and double-escaping (never replaces `\` sequentially after `{}`).
 */
export function escapeBibtexValue(raw: string | null | undefined): string {
  const collapsed = cleanText(raw);
  if (!collapsed) {
    return "";
  }
  return collapsed.replace(/[\\{}%$#&_~^@]/g, (ch) => BIBTEX_ESCAPE_MAP.get(ch) ?? ch);
}

export function formatReferenceLine(item: LyceumResearchItem, style: Exclude<CitationStyle, "bibtex">): string {
  const meta = parseCitationSourceMeta(item.source_meta);
  const author = cleanText(item.author);
  const title = cleanText(item.title) || "Untitled source";
  const year = cleanText(meta.year);
  const publisher = cleanText(meta.publisher);
  const locator = cleanText(meta.locator);
  const url = cleanText(item.url);

  if (style === "apa") {
    const parts: string[] = [];
    if (author) parts.push(`${author}.`);
    parts.push(year ? `(${year}).` : "(n.d.).");
    parts.push(`${title}.`);
    if (publisher) parts.push(`${publisher}.`);
    if (locator) parts.push(`${locator}.`);
    if (url) parts.push(url);
    return parts.join(" ");
  }

  if (style === "mla") {
    const parts: string[] = [];
    if (author) parts.push(`${author}.`);
    parts.push(`"${title}."`);
    if (publisher) parts.push(`${publisher},`);
    if (year) parts.push(`${year},`);
    if (locator) parts.push(`${locator}.`);
    if (url) parts.push(url);
    return parts.join(" ").replace(/,\s*$/, ".");
  }

  // chicago
  const parts: string[] = [];
  if (author) parts.push(`${author}.`);
  parts.push(`"${title}."`);
  if (publisher && year) parts.push(`${publisher}, ${year}.`);
  else if (publisher) parts.push(`${publisher}.`);
  else if (year) parts.push(`${year}.`);
  if (locator) parts.push(`${locator}.`);
  if (url) parts.push(`${url}.`);
  return parts.join(" ");
}

export function formatBibtexEntry(item: LyceumResearchItem, explicitKey?: string): string {
  const meta = parseCitationSourceMeta(item.source_meta);
  const key = sanitizeCitationKey(explicitKey ?? deriveCitationKey(item), `ref-${item.id}`);
  const entryType = item.url ? "online" : item.item_kind === "citation" ? "book" : "misc";
  const fields: Array<[string, string]> = [];
  const title = escapeBibtexValue(item.title || "Untitled source");
  fields.push(["title", title]);
  if (item.author.trim()) fields.push(["author", escapeBibtexValue(item.author)]);
  if (meta.year) fields.push(["year", escapeBibtexValue(meta.year)]);
  if (meta.publisher) fields.push(["publisher", escapeBibtexValue(meta.publisher)]);
  if (meta.locator) fields.push(["note", escapeBibtexValue(meta.locator)]);
  else if (item.note.trim()) fields.push(["note", escapeBibtexValue(item.note.slice(0, 240))]);
  if (item.url?.trim()) fields.push(["url", escapeBibtexValue(item.url)]);

  const body = fields.map(([name, value]) => `  ${name} = {${value}}`).join(",\n");
  return `@${entryType}{${key},\n${body}\n}`;
}

export function formatBibliography(
  items: readonly LyceumResearchItem[],
  style: CitationStyle,
): string {
  if (items.length === 0) {
    return "";
  }
  if (style === "bibtex") {
    const usedKeys = new Set<string>();
    return items
      .map((item) => {
        const base = deriveCitationKey(item);
        let candidate = base;
        let suffix = 2;
        while (usedKeys.has(candidate)) {
          candidate = sanitizeCitationKey(`${base}-${suffix}`, `ref-${item.id}-${suffix}`);
          suffix += 1;
        }
        usedKeys.add(candidate);
        return formatBibtexEntry(item, candidate);
      })
      .join("\n\n");
  }
  return items.map((item, idx) => `${idx + 1}. ${formatReferenceLine(item, style)}`).join("\n");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Inserts or updates a Markdown footnote definition `[^key]: <referenceLine>`
 * under a single `## References` section without creating duplicates.
 */
export function upsertMarkdownReference(
  markdown: string,
  rawKey: string,
  referenceLine: string,
): { markdown: string; key: string } {
  const key = sanitizeCitationKey(rawKey);
  const cleanRef = cleanText(referenceLine) || key;
  const defLine = `[^${key}]: ${cleanRef}`;
  const defPattern = new RegExp(`^\\[\\^${escapeRegExp(key)}\\]:.*$`, "m");

  if (defPattern.test(markdown)) {
    return {
      markdown: markdown.replace(defPattern, () => defLine),
      key,
    };
  }

  const refHeadingMatch = /^##\s+References\s*$/m.exec(markdown);
  if (refHeadingMatch && refHeadingMatch.index !== undefined) {
    const afterHeading = refHeadingMatch.index + refHeadingMatch[0].length;
    const remainder = markdown.slice(afterHeading);
    const nextHeadingMatch = /\n##\s+/.exec(remainder);
    if (nextHeadingMatch && nextHeadingMatch.index !== undefined) {
      const insertAt = afterHeading + nextHeadingMatch.index;
      const before = markdown.slice(0, insertAt).replace(/\s*$/, "");
      const after = markdown.slice(insertAt);
      return {
        markdown: `${before}\n${defLine}\n${after}`,
        key,
      };
    }
    const trimmed = markdown.replace(/\s*$/, "");
    return {
      markdown: `${trimmed}\n${defLine}\n`,
      key,
    };
  }

  const trimmed = markdown.replace(/\s*$/, "");
  const separator = trimmed.length > 0 ? "\n\n" : "";
  return {
    markdown: `${trimmed}${separator}## References\n\n${defLine}\n`,
    key,
  };
}
