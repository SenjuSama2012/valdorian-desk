import { extractHeadings, findNextNonDescendantHeadingIndex } from "@/lyceum/lyceumModel";
import { parseWikiLinkRaw } from "@/lyceum/wikilinkModel";

export const MAX_TRANSCLUSION_DEPTH = 2;
export const MAX_TRANSCLUSIONS_PER_DOC = 12;
export const MAX_TRANSCLUSION_BYTES = 4096;

export type TransclusionResolution =
  | { status: "ok"; key: string; title: string; heading: string | null; body: string; truncated: boolean }
  | { status: "cycle"; message: string }
  | { status: "depth"; message: string }
  | { status: "limit"; message: string }
  | { status: "missing"; message: string };

export type TransclusionLookup = (rawTarget: string) => {
  key: string;
  title: string;
  body: string;
} | null;

const encoder = new TextEncoder();

export function truncateUtf8Bytes(text: string, maxBytes: number): { text: string; truncated: boolean } {
  if (encoder.encode(text).length <= maxBytes) {
    return { text, truncated: false };
  }
  // Binary search or char-step slice safely without splitting surrogate pairs
  let out = "";
  let used = 0;
  for (const ch of text) {
    const chBytes = encoder.encode(ch).length;
    if (used + chBytes > maxBytes) {
      return { text: out, truncated: true };
    }
    out += ch;
    used += chBytes;
  }
  return { text: out, truncated: false };
}

/**
 * Slices a Markdown body to the section matching `headingQuery` (case-insensitive text or slug),
 * stopping at the next non-descendant heading using `extractHeadings` and
 * `findNextNonDescendantHeadingIndex`.
 */
export function sliceSectionByHeading(body: string, headingQuery: string): string | null {
  const q = headingQuery.trim().toLowerCase();
  if (!q) return body;
  const headings = extractHeadings(body);
  const idx = headings.findIndex(
    (h) => h.text.trim().toLowerCase() === q || h.slug.toLowerCase() === q,
  );
  if (idx < 0) return null;
  const target = headings[idx];
  if (!target) return null;
  const nextIdx = findNextNonDescendantHeadingIndex(headings, idx);
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const startLine = Math.max(0, target.line - 1);
  const endLine = nextIdx >= 0 ? Math.max(startLine, (headings[nextIdx]?.line ?? lines.length + 1) - 1) : lines.length;
  return lines.slice(startLine, endLine).join("\n").trim();
}

export function resolveTransclusion(
  rawInner: string,
  lookup: TransclusionLookup | undefined,
  context: {
    depth: number;
    visitedKeys: ReadonlySet<string>;
    remainingRef: { count: number };
  },
): TransclusionResolution {
  if (context.depth > MAX_TRANSCLUSION_DEPTH) {
    return { status: "depth", message: "Embed depth limit reached (max 2)." };
  }
  if (context.remainingRef.count <= 0) {
    return { status: "limit", message: "Embed limit reached (12 per document)." };
  }
  if (!lookup) {
    return { status: "missing", message: "Open note to preview embed." };
  }
  const parsed = parseWikiLinkRaw(rawInner);
  const found = lookup(parsed.target || rawInner);
  if (!found) {
    return { status: "missing", message: "Open note to preview embed." };
  }
  const visitKey = parsed.heading ? `${found.key}#${parsed.heading.toLowerCase()}` : found.key;
  if (context.visitedKeys.has(visitKey) || context.visitedKeys.has(found.key)) {
    return { status: "cycle", message: "Circular embed blocked." };
  }
  context.remainingRef.count -= 1;

  let section = found.body;
  if (parsed.heading) {
    const sliced = sliceSectionByHeading(found.body, parsed.heading);
    if (sliced === null) {
      return { status: "missing", message: `Heading "#${parsed.heading}" not found in "${found.title}".` };
    }
    section = sliced;
  }

  const capped = truncateUtf8Bytes(section, MAX_TRANSCLUSION_BYTES);
  return {
    status: "ok",
    key: found.key,
    title: found.title,
    heading: parsed.heading,
    body: capped.text,
    truncated: capped.truncated,
  };
}
