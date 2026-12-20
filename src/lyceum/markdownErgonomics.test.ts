import { describe, expect, test } from "bun:test";
import {
  planListIndentChanges,
  planMarkdownAutoPair,
  planSmartEnter,
  shouldBackspaceDeletePair,
} from "./markdownErgonomics";

describe("planMarkdownAutoPair", () => {
  test("expands empty symmetric pairs for bold, italic, and fenced backticks", () => {
    expect(planMarkdownAutoPair("hello ", 6, "*", false, false)).toEqual({
      insert: "**",
      cursorOffset: 1,
    });
    expect(planMarkdownAutoPair("hello **", 7, "*", false, false)).toEqual({
      insert: "**",
      cursorOffset: 1,
    });
    expect(planMarkdownAutoPair("__", 1, "_", false, false)).toEqual({
      insert: "__",
      cursorOffset: 1,
    });
    expect(planMarkdownAutoPair("``", 1, "`", false, false)).toEqual({
      insert: "``",
      cursorOffset: 1,
    });
    expect(planMarkdownAutoPair("````", 2, "`", false, false)).toEqual({
      insert: "``",
      cursorOffset: 1,
    });
  });

  test("skips over closing delimiters after non-empty content", () => {
    expect(planMarkdownAutoPair("*bold*", 5, "*", false, false)).toEqual({
      insert: "",
      cursorOffset: 1,
      skipOnly: true,
    });
    expect(planMarkdownAutoPair("`code`", 5, "`", false, true)).toEqual({
      insert: "",
      cursorOffset: 1,
      skipOnly: true,
    });
    expect(planMarkdownAutoPair("(hi)", 3, ")", false, false)).toEqual({
      insert: "",
      cursorOffset: 1,
      skipOnly: true,
    });
    expect(planMarkdownAutoPair("[hi]", 3, "]", false, false)).toEqual({
      insert: "",
      cursorOffset: 1,
      skipOnly: true,
    });
  });

  test("respects word boundaries, fenced code blocks, and quotes", () => {
    expect(planMarkdownAutoPair("foo", 3, "_", false, false)).toBeNull();
    expect(planMarkdownAutoPair("2", 1, "*", false, false)).toBeNull();
    expect(planMarkdownAutoPair("code", 2, "[", true, false)).toBeNull();
    expect(planMarkdownAutoPair("[[", 2, "[", false, false)).toBeNull();
    expect(planMarkdownAutoPair('say ', 4, '"', false, false)).toEqual({
      insert: '""',
      cursorOffset: 1,
    });
    expect(planMarkdownAutoPair("don", 3, '"', false, false)).toBeNull();
  });
});

describe("shouldBackspaceDeletePair", () => {
  test("matches single-char delimiter pairs", () => {
    expect(shouldBackspaceDeletePair("[", "]")).toBe(true);
    expect(shouldBackspaceDeletePair("(", ")")).toBe(true);
    expect(shouldBackspaceDeletePair("*", "*")).toBe(true);
    expect(shouldBackspaceDeletePair("_", "_")).toBe(true);
    expect(shouldBackspaceDeletePair("`", "`")).toBe(true);
    expect(shouldBackspaceDeletePair('"', '"')).toBe(true);
    expect(shouldBackspaceDeletePair("a", "]")).toBe(false);
  });
});

describe("planSmartEnter", () => {
  test("checks task list before unordered list and handles continuation/exit", () => {
    expect(planSmartEnter(0, "- [x] Done", 10, false)).toEqual({
      kind: "continue",
      from: 10,
      to: 10,
      insert: "\n- [ ] ",
    });
    expect(planSmartEnter(0, "- [ ]   ", 8, false)).toEqual({
      kind: "exit",
      from: 0,
      to: 8,
      insert: "",
    });
    expect(planSmartEnter(0, "  * item one", 12, false)).toEqual({
      kind: "continue",
      from: 12,
      to: 12,
      insert: "\n  * ",
    });
    expect(planSmartEnter(0, "- ", 2, false)).toEqual({
      kind: "exit",
      from: 0,
      to: 2,
      insert: "",
    });
  });

  test("increments ordered lists and continues blockquotes", () => {
    expect(planSmartEnter(0, "1. First", 8, false)).toEqual({
      kind: "continue",
      from: 8,
      to: 8,
      insert: "\n2. ",
    });
    expect(planSmartEnter(0, "3) Third", 8, false)).toEqual({
      kind: "continue",
      from: 8,
      to: 8,
      insert: "\n4) ",
    });
    expect(planSmartEnter(0, "> Quote line", 12, false)).toEqual({
      kind: "continue",
      from: 12,
      to: 12,
      insert: "\n> ",
    });
    expect(planSmartEnter(0, "> ", 2, false)).toEqual({
      kind: "exit",
      from: 0,
      to: 2,
      insert: "",
    });
    expect(planSmartEnter(0, "- inside fence", 14, true)).toBeNull();
  });
});

describe("planListIndentChanges", () => {
  test("indents/outdents only list lines in mixed selections and returns null when none match", () => {
    expect(planListIndentChanges([{ from: 0, text: "plain line" }], "indent")).toBeNull();
    expect(
      planListIndentChanges(
        [
          { from: 0, text: "- item" },
          { from: 7, text: "plain" },
          { from: 13, text: "1) ordered" },
        ],
        "indent",
      ),
    ).toEqual([
      { from: 0, to: 0, insert: "  " },
      { from: 13, to: 13, insert: "  " },
    ]);
    expect(
      planListIndentChanges(
        [
          { from: 0, text: "  - nested" },
          { from: 11, text: " - one" },
          { from: 18, text: "- root" },
        ],
        "outdent",
      ),
    ).toEqual([
      { from: 0, to: 2, insert: "" },
      { from: 11, to: 12, insert: "" },
    ]);
  });
});
