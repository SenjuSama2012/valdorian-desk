import { describe, expect, test } from "bun:test";
import {
  buildEntityLinkRoute,
  formatEntityLink,
  parseEntityLinkTarget,
  resolveEntityLinkRoute,
} from "./entityLinks";

describe("entityLinks classifier & route builder", () => {
  test("parses and builds routes for card, book, and note links", () => {
    expect(parseEntityLinkTarget("card:#42")).toEqual({ kind: "card", id: 42 });
    expect(resolveEntityLinkRoute("card:#42")).toBe("/boards?card=42");
    expect(formatEntityLink({ kind: "card", id: 42 })).toBe("[[card:#42]]");

    expect(parseEntityLinkTarget("book:7")).toEqual({ kind: "book", id: 7 });
    expect(resolveEntityLinkRoute("book:7")).toBe("/library?book=7");
    expect(formatEntityLink({ kind: "book", id: 7 })).toBe("[[book:7]]");

    expect(parseEntityLinkTarget("note:Essays/First Principles.md")).toEqual({
      kind: "note",
      relPath: "Essays/First Principles.md",
    });
    expect(resolveEntityLinkRoute("note:Essays/First Principles.md")).toBe(
      "/lyceum?note=Essays%2FFirst%20Principles.md",
    );

    expect(parseEntityLinkTarget("note:vault_1:Daily/2026-12-11.md")).toEqual({
      kind: "note",
      vaultId: "vault_1",
      relPath: "Daily/2026-12-11.md",
    });
    expect(
      buildEntityLinkRoute({ kind: "note", vaultId: "vault_1", relPath: "Daily/2026-12-11.md" }),
    ).toBe("/lyceum?note=Daily%2F2026-12-11.md&vault=vault_1");
  });

  test("rejects traversal, backslashes, leading slashes, control chars, and percent-encoded attacks", () => {
    expect(parseEntityLinkTarget("note:../secret.md")).toBeNull();
    expect(parseEntityLinkTarget("note:a/../b.md")).toBeNull();
    expect(parseEntityLinkTarget("note:/etc/passwd")).toBeNull();
    expect(parseEntityLinkTarget("note:foo\\bar.md")).toBeNull();
    expect(parseEntityLinkTarget("note:foo\x00bar.md")).toBeNull();
    expect(parseEntityLinkTarget("note:%2e%2e/secret.md")).toBeNull();
    expect(parseEntityLinkTarget("note:foo%2fbar.md")).toBeNull();
    expect(parseEntityLinkTarget("note:foo%5cbar.md")).toBeNull();
    expect(parseEntityLinkTarget("card:#0")).toBeNull();
    expect(parseEntityLinkTarget("card:42")).toBeNull();
    expect(parseEntityLinkTarget("book:abc")).toBeNull();
    expect(parseEntityLinkTarget("Plain Wiki Note")).toBeNull();
  });
});
