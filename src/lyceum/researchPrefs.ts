import { normalizeResearchInputUrl, validateResearchUrl } from "@/desk/urlGuard";

export const RESEARCH_PREFS_STORAGE_KEY = "valdorian.lyceum.researchPrefs.v1";
export const DEFAULT_RESEARCH_HOMEPAGE = "https://grokipedia.com";
export const MAX_RESEARCH_BOOKMARKS = 24;
export const MAX_BOOKMARK_LABEL_LEN = 64;
export const MAX_BOOKMARK_URL_LEN = 2048;

export type ResearchBookmark = {
  id: string;
  label: string;
  url: string;
};

export type ResearchBrowserPrefs = {
  homepage: string;
  bookmarks: ResearchBookmark[];
};

export const STARTER_RESEARCH_BOOKMARKS: readonly ResearchBookmark[] = [
  { id: "grokipedia", label: "Grokipedia", url: "https://grokipedia.com/" },
  { id: "sep", label: "Stanford Enc. Philosophy", url: "https://plato.stanford.edu/" },
  { id: "scholar", label: "Google Scholar", url: "https://scholar.google.com/" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasForbiddenKeys(raw: string): boolean {
  return /"(?:__proto__|constructor|prototype)"\s*:/.test(raw);
}

export function defaultResearchPrefs(): ResearchBrowserPrefs {
  return {
    homepage: DEFAULT_RESEARCH_HOMEPAGE,
    bookmarks: STARTER_RESEARCH_BOOKMARKS.map((b) => ({ ...b })),
  };
}

export function deriveBookmarkLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "");
    return host.slice(0, MAX_BOOKMARK_LABEL_LEN) || "Bookmark";
  } catch {
    return "Bookmark";
  }
}

export function parseResearchPrefs(raw: string | null): ResearchBrowserPrefs {
  if (!raw || raw.trim().length === 0 || hasForbiddenKeys(raw)) {
    return defaultResearchPrefs();
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return defaultResearchPrefs();
    }
    const rawHome = typeof parsed.homepage === "string" ? parsed.homepage : "";
    const validHome =
      rawHome.length <= MAX_BOOKMARK_URL_LEN ? validateResearchUrl(rawHome) : null;
    const homepage = validHome ?? DEFAULT_RESEARCH_HOMEPAGE;

    let bookmarks: ResearchBookmark[];
    if (Array.isArray(parsed.bookmarks)) {
      const seenUrls = new Set<string>();
      const seenIds = new Set<string>();
      bookmarks = [];
      for (const item of parsed.bookmarks) {
        if (bookmarks.length >= MAX_RESEARCH_BOOKMARKS) {
          break;
        }
        if (!isRecord(item)) {
          continue;
        }
        const rawUrl = typeof item.url === "string" ? item.url : "";
        if (rawUrl.length > MAX_BOOKMARK_URL_LEN) {
          continue;
        }
        const safeUrl = validateResearchUrl(rawUrl);
        if (!safeUrl || seenUrls.has(safeUrl)) {
          continue;
        }
        const rawLabel =
          typeof item.label === "string" ? item.label.trim().slice(0, MAX_BOOKMARK_LABEL_LEN) : "";
        const label = rawLabel || deriveBookmarkLabel(safeUrl);
        let id =
          typeof item.id === "string" && item.id.trim().length > 0
            ? item.id.trim().slice(0, 64)
            : `bm-${bookmarks.length + 1}`;
        if (seenIds.has(id)) {
          id = `${id}-${bookmarks.length + 1}`;
        }
        seenUrls.add(safeUrl);
        seenIds.add(id);
        bookmarks.push({ id, label, url: safeUrl });
      }
    } else {
      bookmarks = STARTER_RESEARCH_BOOKMARKS.map((b) => ({ ...b }));
    }

    return { homepage, bookmarks };
  } catch {
    return defaultResearchPrefs();
  }
}

export function loadResearchPrefs(): ResearchBrowserPrefs {
  if (typeof window === "undefined") {
    return defaultResearchPrefs();
  }
  try {
    return parseResearchPrefs(window.localStorage.getItem(RESEARCH_PREFS_STORAGE_KEY));
  } catch {
    return defaultResearchPrefs();
  }
}

export function saveResearchPrefs(prefs: ResearchBrowserPrefs): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(RESEARCH_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function addResearchBookmark(
  prefs: ResearchBrowserPrefs,
  rawUrl: string,
  rawLabel?: string,
): { prefs: ResearchBrowserPrefs; error?: string } {
  if (prefs.bookmarks.length >= MAX_RESEARCH_BOOKMARKS) {
    return { prefs, error: `Maximum of ${MAX_RESEARCH_BOOKMARKS} bookmarks reached.` };
  }
  if (rawUrl.trim().length > MAX_BOOKMARK_URL_LEN) {
    return { prefs, error: "Bookmark URL is too long." };
  }
  const safeUrl = normalizeResearchInputUrl(rawUrl);
  if (!safeUrl) {
    return {
      prefs,
      error: "Only public http:// or https:// URLs without credentials can be bookmarked.",
    };
  }
  if (prefs.bookmarks.some((b) => b.url === safeUrl)) {
    return { prefs, error: "This URL is already bookmarked." };
  }
  const label = (rawLabel ?? "").trim().slice(0, MAX_BOOKMARK_LABEL_LEN) || deriveBookmarkLabel(safeUrl);
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `bm-${Date.now()}-${prefs.bookmarks.length}`;
  return {
    prefs: {
      ...prefs,
      bookmarks: [...prefs.bookmarks, { id, label, url: safeUrl }],
    },
  };
}

export function removeResearchBookmark(
  prefs: ResearchBrowserPrefs,
  id: string,
): ResearchBrowserPrefs {
  return {
    ...prefs,
    bookmarks: prefs.bookmarks.filter((b) => b.id !== id),
  };
}

/**
 * Formats a safe Markdown citation bullet for `Clip to Note`:
 * escapes `[` and `]` in the label and percent-encodes `(`, `)`, and whitespace in the URL.
 */
export function formatMarkdownCitation(rawUrl: string): string | null {
  const safeUrl = validateResearchUrl(rawUrl);
  if (!safeUrl) {
    return null;
  }
  const label = deriveBookmarkLabel(safeUrl).replace(/\[/g, "\\[").replace(/\]/g, "\\]");
  const escapedUrl = safeUrl
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/\s+/g, "%20");
  return `\n- [${label}](${escapedUrl})`;
}
