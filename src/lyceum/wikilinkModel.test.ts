import { describe, expect, test } from "bun:test";
import { findEnclosingWikiLink, parseWikiLinkRaw, sanitizeWikiSpawnPath } from "./wikilinkModel";

describe("parseWikiLinkRaw", () => {
  test("parses plain, aliased, heading, combined, and intra-note links", () => {
    expect(parseWikiLinkRaw("My Note")).toEqual({
      raw: "My Note",
      target: "My Note",
      heading: null,
      alias: null,
      displayText: "My Note",
    });
    expect(parseWikiLinkRaw("My Note|Display")).toEqual({
      raw: "My Note|Display",
      target: "My Note",
      heading: null,
      alias: "Display",
      displayText: "Display",
    });
    expect(parseWikiLinkRaw("My Note#Section Two")).toEqual({
      raw: "My Note#Section Two",
      target: "My Note",
      heading: "Section Two",
      alias: null,
      displayText: "My Note#Section Two",
    });
    expect(parseWikiLinkRaw("My Note#Intro|Start Here")).toEqual({
      raw: "My Note#Intro|Start Here",
      target: "My Note",
      heading: "Intro",
      alias: "Start Here",
      displayText: "Start Here",
    });
    expect(parseWikiLinkRaw("#Jump")).toEqual({
      raw: "#Jump",
      target: "",
      heading: "Jump",
      alias: null,
      displayText: "#Jump",
    });
  });
});

describe("sanitizeWikiSpawnPath", () => {
  test("creates relative paths inside baseFolder or explicit subfolder", () => {
    expect(sanitizeWikiSpawnPath("New Idea", "Research")).toEqual({
      ok: true,
      folder: "Research",
      title: "New Idea",
      relPath: "Research/New Idea.md",
    });
    expect(sanitizeWikiSpawnPath("Projects/New Idea#H1|Alias", "Inbox")).toEqual({
      ok: true,
      folder: "Projects",
      title: "New Idea",
      relPath: "Projects/New Idea.md",
    });
    expect(sanitizeWikiSpawnPath("Plain Note.md", "")).toEqual({
      ok: true,
      folder: "",
      title: "Plain Note",
      relPath: "Plain Note.md",
    });
  });

  test("rejects traversal, hidden dirs, node_modules, drive prefixes, and raw percent", () => {
    expect(sanitizeWikiSpawnPath("../escape", "Research").ok).toBe(false);
    expect(sanitizeWikiSpawnPath("/etc/passwd", "Research").ok).toBe(false);
    expect(sanitizeWikiSpawnPath(".obsidian/cfg", "").ok).toBe(false);
    expect(sanitizeWikiSpawnPath("node_modules/pkg", "").ok).toBe(false);
    expect(sanitizeWikiSpawnPath("C:/Windows/note", "").ok).toBe(false);
    expect(sanitizeWikiSpawnPath("bad%2e%2e/note", "").ok).toBe(false);
    expect(sanitizeWikiSpawnPath("bad\\slash", "").ok).toBe(false);
    expect(sanitizeWikiSpawnPath("note\0bad", "").ok).toBe(false);
    expect(sanitizeWikiSpawnPath("#HeadingOnly", "Inbox").ok).toBe(false);
  });
});

describe("findEnclosingWikiLink", () => {
  test("detects open and closed wikilinks and ignores inline code spans", () => {
    expect(findEnclosingWikiLink("See [[Alpha]] now", 8)).toEqual({
      openFrom: 4,
      closeTo: 13,
      innerText: "Alpha",
      hasClosingBrackets: true,
    });
    expect(findEnclosingWikiLink("See [[New Idea", 14)).toEqual({
      openFrom: 4,
      closeTo: 14,
      innerText: "New Idea",
      hasClosingBrackets: false,
    });
    expect(findEnclosingWikiLink("See `[[Code]]` now", 10)).toBeNull();
    expect(findEnclosingWikiLink("See [[Alpha]] and plain", 20)).toBeNull();
  });
});
