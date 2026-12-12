export const MAX_OUTLINE_DEPTH = 16;
export const MAX_OUTLINE_ITEMS = 500;
export const MAX_OUTLINE_TITLE_CHARS = 200;

const MAX_OUTLINE_VISITED_NODES = MAX_OUTLINE_ITEMS * 4;

// Strips C0/DEL/C1 control chars plus Unicode bidi override/isolate/mark characters
const CONTROL_AND_BIDI_RE =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export type PdfOutlineEntry = {
  id: string;
  title: string;
  pageNumber: number;
  depth: number;
};

/**
 * Strips control & bidi spoofing characters from an untrusted PDF outline title,
 * collapses whitespace, and truncates to `<= 200` characters.
 */
export function sanitizeOutlineTitle(raw: string): string {
  const cleaned = raw
    .replace(CONTROL_AND_BIDI_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= MAX_OUTLINE_TITLE_CHARS) {
    return cleaned;
  }
  return cleaned.slice(0, MAX_OUTLINE_TITLE_CHARS).trimEnd();
}

function getOwnProperty(obj: object, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? Reflect.get(obj, key) : undefined;
}

/**
 * Traverses an untrusted PDF outline tree with hard depth (`MAX_OUTLINE_DEPTH = 16`)
 * and item (`MAX_OUTLINE_ITEMS = 500`) caps. Explicitly ignores `url` and `unsafeUrl`
 * properties and resolves only valid integer page destinations in `0 <= pageIndex < numPages`
 * to 1-based `pageNumber = pageIndex + 1`.
 */
export async function flattenPdfOutline(
  rawOutline: readonly unknown[] | null | undefined,
  resolveDestPageIndex: (dest: unknown) => Promise<number | null>,
  numPages: number,
): Promise<PdfOutlineEntry[]> {
  if (!Array.isArray(rawOutline) || !Number.isInteger(numPages) || numPages <= 0) {
    return [];
  }

  const entries: PdfOutlineEntry[] = [];
  let visited = 0;

  async function walk(nodes: readonly unknown[], depth: number): Promise<void> {
    if (depth >= MAX_OUTLINE_DEPTH || entries.length >= MAX_OUTLINE_ITEMS) {
      return;
    }

    for (const node of nodes) {
      if (entries.length >= MAX_OUTLINE_ITEMS || visited >= MAX_OUTLINE_VISITED_NODES) {
        return;
      }
      if (typeof node !== "object" || node === null || Array.isArray(node)) {
        continue;
      }
      visited += 1;

      // Intentionally ignore `url` and `unsafeUrl` — never navigate to external or javascript: URLs.
      const rawDest = getOwnProperty(node, "dest");
      if (rawDest !== null && rawDest !== undefined) {
        let pageIndex: number | null = null;
        try {
          pageIndex = await resolveDestPageIndex(rawDest);
        } catch {
          pageIndex = null;
        }
        if (
          typeof pageIndex === "number" &&
          Number.isInteger(pageIndex) &&
          pageIndex >= 0 &&
          pageIndex < numPages
        ) {
          const rawTitle = getOwnProperty(node, "title");
          const sanitized = typeof rawTitle === "string" ? sanitizeOutlineTitle(rawTitle) : "";
          const pageNumber = pageIndex + 1;
          entries.push({
            id: `outline-${entries.length}-${pageNumber}`,
            title: sanitized.length > 0 ? sanitized : `Page ${pageNumber}`,
            pageNumber,
            depth,
          });
        }
      }

      if (entries.length >= MAX_OUTLINE_ITEMS || visited >= MAX_OUTLINE_VISITED_NODES) {
        return;
      }

      const children = getOwnProperty(node, "items");
      if (Array.isArray(children) && children.length > 0 && depth + 1 < MAX_OUTLINE_DEPTH) {
        await walk(children, depth + 1);
      }
    }
  }

  await walk(rawOutline, 0);
  return entries;
}
