import { describe, expect, test } from "bun:test";
import {
  CURRENT_FIELD_MANUAL_VERSION,
  FIELD_MANUAL_ENTRIES,
  FIELD_MANUAL_SECTIONS,
  MAX_MANUAL_QUERY_LENGTH,
  filterManualEntries,
  getWhatsNewEntries,
  isEntryNewInVersion,
  isFieldManualSectionId,
  resolveActiveManualVersion,
  sanitizeManualQuery,
} from "./fieldManualData";

describe("Desk Field Manual data and helpers", () => {
  test("defines all required sections in order with What's New directly under Quick Start and Release History at the bottom", () => {
    const ids = FIELD_MANUAL_SECTIONS.map((s) => s.id);
    expect(ids).toEqual([
      "quick-start",
      "whats-new",
      "home",
      "focus",
      "boards",
      "calendar",
      "lyceum",
      "library",
      "chat-mcp",
      "sync-security",
      "dictation",
      "shortcuts",
      "release-history",
    ]);
    expect(isFieldManualSectionId("dictation")).toBe(true);
    expect(isFieldManualSectionId("unknown-room")).toBe(false);
    expect(isFieldManualSectionId(42)).toBe(false);
  });

  test("every content section has at least one guide entry with plain-language steps", () => {
    const contentSections = FIELD_MANUAL_SECTIONS.filter(
      (s) => s.id !== "whats-new" && s.id !== "release-history",
    );
    for (const section of contentSections) {
      const items = FIELD_MANUAL_ENTRIES.filter((entry) => entry.section === section.id);
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.title.trim().length).toBeGreaterThan(0);
        expect(item.summary.trim().length).toBeGreaterThan(0);
        expect(item.steps.length).toBeGreaterThan(0);
        expect(item.sinceVersion.trim().length).toBeGreaterThan(0);
      }
    }
  });

  test("getWhatsNewEntries rolls up only entries matching the active version (with or without v prefix)", () => {
    const v09 = getWhatsNewEntries(FIELD_MANUAL_ENTRIES, "0.9.0");
    const v09Prefixed = getWhatsNewEntries(FIELD_MANUAL_ENTRIES, "v0.9.0");
    expect(v09.length).toBeGreaterThan(0);
    expect(v09.map((e) => e.id)).toEqual(v09Prefixed.map((e) => e.id));
    expect(v09.every((e) => isEntryNewInVersion(e, "0.9.0"))).toBe(true);
    expect(getWhatsNewEntries(FIELD_MANUAL_ENTRIES, "9.9.9")).toEqual([]);
  });

  test("resolveActiveManualVersion falls back to current release for preview or empty versions", () => {
    expect(resolveActiveManualVersion("0.1.0-preview")).toBe(CURRENT_FIELD_MANUAL_VERSION);
    expect(resolveActiveManualVersion("")).toBe(CURRENT_FIELD_MANUAL_VERSION);
    expect(resolveActiveManualVersion(null)).toBe(CURRENT_FIELD_MANUAL_VERSION);
    expect(resolveActiveManualVersion("v0.9.0")).toBe("0.9.0");
  });

  test("filterManualEntries performs case-insensitive literal substring search without regex throws", () => {
    expect(filterManualEntries(FIELD_MANUAL_ENTRIES, "").length).toBe(FIELD_MANUAL_ENTRIES.length);
    expect(filterManualEntries(FIELD_MANUAL_ENTRIES, "   ").length).toBe(
      FIELD_MANUAL_ENTRIES.length,
    );

    const wikiMatches = filterManualEntries(FIELD_MANUAL_ENTRIES, "[[");
    expect(wikiMatches.some((e) => e.id === "lyceum-editor-vaults-and-autopair")).toBe(true);

    const plusMatches = filterManualEntries(FIELD_MANUAL_ENTRIES, "Ctrl+K");
    expect(plusMatches.length).toBeGreaterThan(0);

    // Regex metacharacters must be treated literally and never throw
    expect(() => filterManualEntries(FIELD_MANUAL_ENTRIES, "([a-z]+)*?\\")).not.toThrow();
    expect(filterManualEntries(FIELD_MANUAL_ENTRIES, "([a-z]+)*?\\")).toEqual([]);
  });

  test("filterManualEntries caps query length at 200 characters", () => {
    const longPrefix = "a".repeat(250);
    expect(sanitizeManualQuery(longPrefix).length).toBe(MAX_MANUAL_QUERY_LENGTH);
    const padded = `${" ".repeat(10)}${"z".repeat(250)}`;
    expect(sanitizeManualQuery(padded).length).toBeLessThanOrEqual(MAX_MANUAL_QUERY_LENGTH);
    expect(filterManualEntries(FIELD_MANUAL_ENTRIES, longPrefix)).toEqual([]);
  });
});
