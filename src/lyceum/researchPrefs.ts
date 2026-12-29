import {
  normalizeResearchInputUrl,
  validatePublicResearchUrl,
  validateResearchUrl,
} from "@/desk/urlGuard";
import { CUSTOM_SEARCH_ENGINE_ID_RE } from "@/desk/roomUiState";

export const RESEARCH_PREFS_STORAGE_KEY = "valdorian.lyceum.researchPrefs.v1";
export const DEFAULT_RESEARCH_HOMEPAGE = "https://grokipedia.com";
export const MAX_RESEARCH_BOOKMARKS = 24;
export const MAX_PINNED_TABS = 8;
export const MAX_CUSTOM_SEARCH_ENGINES = 12;
export const MAX_CUSTOM_ENGINE_NAME_LEN = 40;
export const MAX_CUSTOM_ENGINE_TEMPLATE_LEN = 512;
export const MAX_BOOKMARK_LABEL_LEN = 64;
export const MAX_BOOKMARK_URL_LEN = 2048;

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export type ResearchBookmark = {
  id: string;
  label: string;
  url: string;
};

export type CustomSearchEngine = {
  id: `custom:${string}`;
  name: string;
  template: string;
};

export type ResearchBrowserPrefs = {
  homepage: string;
  bookmarks: ResearchBookmark[];
  pinnedTabs: ResearchBookmark[];
  customSearchEngines: CustomSearchEngine[];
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
    pinnedTabs: [],
    customSearchEngines: [],
  };
}

function makeSlug(raw: string, fallback: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || fallback;
}

/**
 * Validates a Browser v2 custom search template:
 * - Must start with `https://`
 * - Must be `<= 512` chars with zero control chars
 * - Must contain `{query}` **exactly once** in the path or query component
 *   (never in scheme, userinfo, or host)
 * - Expanded sample URL must pass `validatePublicResearchUrl`.
 */
export function validateCustomSearchTemplate(raw: string): string | null {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_CUSTOM_ENGINE_TEMPLATE_LEN ||
    CONTROL_CHARS_RE.test(trimmed)
  ) {
    return null;
  }
  if (!trimmed.startsWith("https://")) {
    return null;
  }
  const occurrences = trimmed.split("{query}").length - 1;
  if (occurrences !== 1) {
    return null;
  }
  const rest = trimmed.slice("https://".length);
  const pathStart = rest.search(/[/?#]/);
  if (pathStart < 0) {
    return null;
  }
  const authority = rest.slice(0, pathStart);
  if (authority.includes("@") || authority.includes("{query}")) {
    return null;
  }
  const afterAuthority = rest.slice(pathStart);
  const hashIdx = afterAuthority.indexOf("#");
  const pathAndQuery = hashIdx >= 0 ? afterAuthority.slice(0, hashIdx) : afterAuthority;
  if (!pathAndQuery.includes("{query}")) {
    return null;
  }
  const sample = trimmed.replace("{query}", encodeURIComponent("test"));
  if (!validatePublicResearchUrl(sample)) {
    return null;
  }
  return trimmed;
}

export function expandCustomSearchUrl(template: string, query: string): string | null {
  const safeTemplate = validateCustomSearchTemplate(template);
  if (!safeTemplate) {
    return null;
  }
  const trimmedQuery = query.trim();
  if (!trimmedQuery || CONTROL_CHARS_RE.test(trimmedQuery)) {
    return null;
  }
  const expanded = safeTemplate.replace("{query}", encodeURIComponent(trimmedQuery));
  return validatePublicResearchUrl(expanded);
}

function isCustomEngineId(value: string): value is `custom:${string}` {
  return CUSTOM_SEARCH_ENGINE_ID_RE.test(value);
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

    let pinnedTabs: ResearchBookmark[] = [];
    if (Array.isArray(parsed.pinnedTabs)) {
      const seenPinnedUrls = new Set<string>();
      const seenPinnedIds = new Set<string>();
      pinnedTabs = [];
      for (const item of parsed.pinnedTabs) {
        if (pinnedTabs.length >= MAX_PINNED_TABS) {
          break;
        }
        if (!isRecord(item)) {
          continue;
        }
        const rawUrl = typeof item.url === "string" ? item.url : "";
        if (rawUrl.length > MAX_BOOKMARK_URL_LEN) {
          continue;
        }
        const safeUrl = validatePublicResearchUrl(rawUrl);
        if (!safeUrl || seenPinnedUrls.has(safeUrl)) {
          continue;
        }
        const rawLabel =
          typeof item.label === "string" ? item.label.trim().slice(0, MAX_BOOKMARK_LABEL_LEN) : "";
        const label = rawLabel || deriveBookmarkLabel(safeUrl);
        let id =
          typeof item.id === "string" && item.id.trim().length > 0
            ? item.id.trim().slice(0, 64)
            : `pin-${pinnedTabs.length + 1}`;
        if (seenPinnedIds.has(id)) {
          id = `${id}-${pinnedTabs.length + 1}`;
        }
        seenPinnedUrls.add(safeUrl);
        seenPinnedIds.add(id);
        pinnedTabs.push({ id, label, url: safeUrl });
      }
    }

    let customSearchEngines: CustomSearchEngine[] = [];
    if (Array.isArray(parsed.customSearchEngines)) {
      const seenIds = new Set<string>();
      customSearchEngines = [];
      for (const item of parsed.customSearchEngines) {
        if (customSearchEngines.length >= MAX_CUSTOM_SEARCH_ENGINES) {
          break;
        }
        if (!isRecord(item)) {
          continue;
        }
        const rawId = typeof item.id === "string" ? item.id.trim() : "";
        const rawName =
          typeof item.name === "string"
            ? item.name.replace(CONTROL_CHARS_RE, " ").trim().slice(0, MAX_CUSTOM_ENGINE_NAME_LEN)
            : "";
        const rawTemplate = typeof item.template === "string" ? item.template : "";
        const safeTemplate = validateCustomSearchTemplate(rawTemplate);
        if (!rawName || !safeTemplate || !isCustomEngineId(rawId) || seenIds.has(rawId)) {
          continue;
        }
        seenIds.add(rawId);
        customSearchEngines.push({
          id: rawId,
          name: rawName,
          template: safeTemplate,
        });
      }
    }

    return { homepage, bookmarks, pinnedTabs, customSearchEngines };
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

export function addPinnedResearchTab(
  prefs: ResearchBrowserPrefs,
  rawUrl: string,
  rawLabel?: string,
): { prefs: ResearchBrowserPrefs; error?: string } {
  if (prefs.pinnedTabs.length >= MAX_PINNED_TABS) {
    return { prefs, error: `Maximum of ${MAX_PINNED_TABS} pinned tabs reached.` };
  }
  if (rawUrl.trim().length > MAX_BOOKMARK_URL_LEN) {
    return { prefs, error: "URL is too long." };
  }
  const safeUrl = validatePublicResearchUrl(rawUrl.trim().includes("://") ? rawUrl.trim() : `https://${rawUrl.trim()}`);
  if (!safeUrl) {
    return {
      prefs,
      error: "Pinned tabs require a public http:// or https:// URL without credentials or local addresses.",
    };
  }
  if (prefs.pinnedTabs.some((t) => t.url === safeUrl)) {
    return { prefs, error: "This page is already pinned." };
  }
  const label = (rawLabel ?? "").trim().slice(0, MAX_BOOKMARK_LABEL_LEN) || deriveBookmarkLabel(safeUrl);
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `pin-${Date.now()}-${prefs.pinnedTabs.length}`;
  return {
    prefs: {
      ...prefs,
      pinnedTabs: [...prefs.pinnedTabs, { id, label, url: safeUrl }],
    },
  };
}

export function removePinnedResearchTab(
  prefs: ResearchBrowserPrefs,
  id: string,
): ResearchBrowserPrefs {
  return {
    ...prefs,
    pinnedTabs: prefs.pinnedTabs.filter((t) => t.id !== id),
  };
}

export function addCustomSearchEngine(
  prefs: ResearchBrowserPrefs,
  rawName: string,
  rawTemplate: string,
): { prefs: ResearchBrowserPrefs; engine?: CustomSearchEngine; error?: string } {
  if (prefs.customSearchEngines.length >= MAX_CUSTOM_SEARCH_ENGINES) {
    return { prefs, error: `Maximum of ${MAX_CUSTOM_SEARCH_ENGINES} custom search engines reached.` };
  }
  const name = rawName.replace(CONTROL_CHARS_RE, " ").trim().slice(0, MAX_CUSTOM_ENGINE_NAME_LEN);
  if (!name) {
    return { prefs, error: "Enter a name for the search engine." };
  }
  const template = validateCustomSearchTemplate(rawTemplate);
  if (!template) {
    return {
      prefs,
      error: "Template must be a public https:// URL containing {query} exactly once in the path or query.",
    };
  }
  const baseSlug = makeSlug(name, `engine-${prefs.customSearchEngines.length + 1}`);
  const initialId = `custom:${baseSlug}`;
  let candidate: `custom:${string}` = isCustomEngineId(initialId)
    ? initialId
    : `custom:engine-${prefs.customSearchEngines.length + 1}`;
  let suffix = 2;
  while (prefs.customSearchEngines.some((e) => e.id === candidate)) {
    const trimmedBase = baseSlug.slice(0, Math.max(1, 32 - String(suffix).length - 1));
    const nextId = `custom:${trimmedBase}-${suffix}`;
    if (isCustomEngineId(nextId)) {
      candidate = nextId;
    } else {
      candidate = `custom:e-${suffix}`;
    }
    suffix += 1;
  }
  const engine: CustomSearchEngine = { id: candidate, name, template };
  return {
    prefs: {
      ...prefs,
      customSearchEngines: [...prefs.customSearchEngines, engine],
    },
    engine,
  };
}

export function removeCustomSearchEngine(
  prefs: ResearchBrowserPrefs,
  id: string,
): ResearchBrowserPrefs {
  return {
    ...prefs,
    customSearchEngines: prefs.customSearchEngines.filter((e) => e.id !== id),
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
