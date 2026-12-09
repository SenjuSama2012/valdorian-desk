import { describe, expect, test } from "bun:test";
import {
  coalesceNotes,
  coalesceNotesByDomain,
  readStoreNote,
  shouldRefreshForDomains,
  storeChangeEffect,
  type StoreNote,
} from "./storeChanged";

const note = (ids: string[], at: number, domain = "boards"): StoreNote => ({
  domain,
  action: "update",
  ids,
  at,
});

describe("store changed", () => {
  test("reads a desk store-changed payload", () => {
    expect(readStoreNote({ domain: "boards", action: "update", ids: [12] }, 10)).toEqual({
      domain: "boards",
      action: "update",
      ids: ["12"],
      at: 10,
    });
    expect(readStoreNote(null, 0)).toBeNull();
  });

  test("two notes inside 150ms become one refresh", () => {
    const folded = coalesceNotes([note(["4"], 0), note(["4", "9"], 140)], 150);
    expect(folded?.ids).toEqual(["4", "9"]);
    expect(folded?.at).toBe(140);
  });

  test("cross-domain notes in one burst stay separate instead of dropping", () => {
    const folded = coalesceNotesByDomain(
      [note(["4"], 0, "boards"), note(["7"], 40, "calendar"), note(["9"], 80, "boards")],
      150,
    );
    expect(folded).toHaveLength(2);
    expect(folded[0]?.domain).toBe("boards");
    expect(folded[0]?.ids).toEqual(["4", "9"]);
    expect(folded[1]?.domain).toBe("calendar");
    expect(folded[1]?.ids).toEqual(["7"]);
  });

  test("a note after the window stays separate", () => {
    const folded = coalesceNotes([note(["4"], 0), note(["8"], 200)], 150);
    expect(folded?.ids).toEqual(["4"]);
  });

  test("a dirty open item conflicts, a clean or global matching scope refreshes, and unrelated domains ignore", () => {
    expect(storeChangeEffect("card", "12", true, note(["12"], 0, "boards"))).toBe("conflict");
    expect(storeChangeEffect("card", "12", false, note(["12"], 0, "boards"))).toBe("refresh");
    expect(storeChangeEffect("card", "12", false, note(["12"], 0, "calendar"))).toBe("ignore");
    expect(storeChangeEffect("board", "global", false, note(["12"], 0, "boards"))).toBe("refresh");
    expect(storeChangeEffect("calendar", "global", false, note(["12"], 0, "calendar"))).toBe("refresh");
    expect(storeChangeEffect("calendar", "global", false, note(["12"], 0, "library"))).toBe("ignore");
    expect(storeChangeEffect("card", "12", false, note(["9"], 0, "boards"))).toBe("ignore");
  });

  test("shouldRefreshForDomains fires only for matching domains or global reload", () => {
    expect(shouldRefreshForDomains({ focus: 1 }, { focus: 2 }, 0, 0, ["focus"])).toBe(true);
    expect(shouldRefreshForDomains({ focus: 1 }, { focus: 1, boards: 1 }, 0, 0, ["focus"])).toBe(
      false,
    );
    expect(shouldRefreshForDomains({ focus: 1 }, { focus: 1 }, 0, 1, ["focus"])).toBe(true);
    expect(shouldRefreshForDomains({}, { agents: 1 }, 0, 0, ["agents"])).toBe(true);
    expect(shouldRefreshForDomains({}, { boards: 1 }, 0, 0, [])).toBe(false);
    expect(shouldRefreshForDomains({}, {}, 0, 1, [])).toBe(true);
  });
});
