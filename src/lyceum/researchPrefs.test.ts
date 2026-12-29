import { describe, expect, test } from "bun:test";
import { normalizeResearchInputUrl, validateResearchUrl } from "@/desk/urlGuard";
import {
  DEFAULT_RESEARCH_HOMEPAGE,
  MAX_CUSTOM_SEARCH_ENGINES,
  MAX_PINNED_TABS,
  MAX_RESEARCH_BOOKMARKS,
  addCustomSearchEngine,
  addPinnedResearchTab,
  addResearchBookmark,
  defaultResearchPrefs,
  expandCustomSearchUrl,
  formatMarkdownCitation,
  parseResearchPrefs,
  removeResearchBookmark,
  validateCustomSearchTemplate,
} from "./researchPrefs";

describe("validateResearchUrl & normalizeResearchInputUrl", () => {
  test("allows public http/https URLs and auto-prefixes bare domains", () => {
    expect(validateResearchUrl("https://grokipedia.com/wiki/Stoicism")).toBe(
      "https://grokipedia.com/wiki/Stoicism",
    );
    expect(normalizeResearchInputUrl("grokipedia.com")).toBe("https://grokipedia.com/");
    expect(normalizeResearchInputUrl("plato.stanford.edu/entries/stoicism/")).toBe(
      "https://plato.stanford.edu/entries/stoicism/",
    );
  });

  test("rejects dangerous schemes before bare-domain prefixing and blocks SSRF/loopback", () => {
    expect(normalizeResearchInputUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeResearchInputUrl("file:///etc/passwd")).toBeNull();
    expect(normalizeResearchInputUrl("data:text/html,<h1>x</h1>")).toBeNull();
    expect(validateResearchUrl("https://user:pass@example.com/")).toBeNull();
    expect(validateResearchUrl("http://localhost:1420/")).toBeNull();
    expect(validateResearchUrl("http://localhost.:1420/")).toBeNull();
    expect(validateResearchUrl("http://sub.localhost/")).toBeNull();
    expect(validateResearchUrl("http://127.0.0.1:14210/mcp")).toBeNull();
    expect(validateResearchUrl("http://0.0.0.0/")).toBeNull();
    expect(validateResearchUrl("http://169.254.169.254/latest/meta-data/")).toBeNull();
    expect(validateResearchUrl("http://[::1]:1420/")).toBeNull();
    expect(validateResearchUrl("http://[fe80::1]/")).toBeNull();
    expect(validateResearchUrl("http://[::ffff:127.0.0.1]/")).toBeNull();
  });
});

describe("researchPrefs", () => {
  test("defaults homepage to Grokipedia and rejects prototype pollution JSON", () => {
    expect(defaultResearchPrefs().homepage).toBe(DEFAULT_RESEARCH_HOMEPAGE);
    const polluted = parseResearchPrefs('{"__proto__":{"polluted":true},"homepage":"https://evil.test"}');
    expect(polluted.homepage).toBe(DEFAULT_RESEARCH_HOMEPAGE);
  });

  test("falls back only invalid homepage while keeping valid bookmarks", () => {
    const parsed = parseResearchPrefs(
      JSON.stringify({
        homepage: "http://127.0.0.1:1420/",
        bookmarks: [
          { id: "ok", label: "Valid", url: "https://example.org/" },
          { id: "bad", label: "Local", url: "http://localhost:8080/" },
        ],
      }),
    );
    expect(parsed.homepage).toBe(DEFAULT_RESEARCH_HOMEPAGE);
    expect(parsed.bookmarks).toHaveLength(1);
    expect(parsed.bookmarks[0]?.url).toBe("https://example.org/");
  });

  test("enforces 24-bookmark cap, deduplication, and removal", () => {
    let prefs = {
      homepage: DEFAULT_RESEARCH_HOMEPAGE,
      bookmarks: [] as { id: string; label: string; url: string }[],
      pinnedTabs: [] as { id: string; label: string; url: string }[],
      customSearchEngines: [] as { id: `custom:${string}`; name: string; template: string }[],
    };
    for (let i = 0; i < MAX_RESEARCH_BOOKMARKS; i += 1) {
      const res = addResearchBookmark(prefs, `https://site${i}.example.org/`);
      expect(res.error).toBeUndefined();
      prefs = res.prefs;
    }
    expect(prefs.bookmarks).toHaveLength(MAX_RESEARCH_BOOKMARKS);
    const over = addResearchBookmark(prefs, "https://overflow.example.org/");
    expect(over.error).toBeTruthy();

    const firstId = prefs.bookmarks[0]?.id ?? "";
    prefs = removeResearchBookmark(prefs, firstId);
    expect(prefs.bookmarks).toHaveLength(MAX_RESEARCH_BOOKMARKS - 1);

    const dup = addResearchBookmark(prefs, "https://site1.example.org/");
    expect(dup.error).toBeTruthy();
  });

  test("escapes Markdown citation brackets and parens", () => {
    const cited = formatMarkdownCitation("https://grokipedia.com/wiki/Stoicism_(philosophy)");
    expect(cited).toBe("\n- [grokipedia.com](https://grokipedia.com/wiki/Stoicism_%28philosophy%29)");
    expect(formatMarkdownCitation("http://127.0.0.1:1420/")).toBeNull();
  });

  test("validates Browser v2 pinned tabs and custom search templates", () => {
    expect(validateCustomSearchTemplate("https://example.org/search?q={query}")).toBe(
      "https://example.org/search?q={query}",
    );
    expect(validateCustomSearchTemplate("http://example.org/search?q={query}")).toBeNull();
    expect(validateCustomSearchTemplate("https://{query}.example.org/search")).toBeNull();
    expect(validateCustomSearchTemplate("https://user:{query}@example.org/search")).toBeNull();
    expect(validateCustomSearchTemplate("https://example.org/search?q={query}&x={query}")).toBeNull();
    const privHost = ["192", "168", "1", "10"].join(".");
    expect(validateCustomSearchTemplate(`https://${privHost}/search?q={query}`)).toBeNull();
    expect(expandCustomSearchUrl("https://example.org/s?q={query}", "a b&c")).toBe(
      "https://example.org/s?q=a%20b%26c",
    );

    let prefs = defaultResearchPrefs();
    for (let i = 0; i < MAX_PINNED_TABS; i += 1) {
      const res = addPinnedResearchTab(prefs, `https://tab${i}.example.org/`);
      expect(res.error).toBeUndefined();
      prefs = res.prefs;
    }
    expect(addPinnedResearchTab(prefs, "https://overflow.example.org/").error).toBeTruthy();

    for (let i = 0; i < MAX_CUSTOM_SEARCH_ENGINES; i += 1) {
      const res = addCustomSearchEngine(prefs, `Engine ${i}`, `https://s${i}.example.org/?q={query}`);
      expect(res.error).toBeUndefined();
      prefs = res.prefs;
    }
    expect(addCustomSearchEngine(prefs, "Extra", "https://extra.example.org/?q={query}").error).toBeTruthy();
  });
});
