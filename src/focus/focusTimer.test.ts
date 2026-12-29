import { describe, expect, test } from "bun:test";
import { formatSprintSittingLine, parseActiveTaskRef } from "./focusTimer";

describe("parseActiveTaskRef", () => {
  test("accepts valid focus_line reference and strips control characters", () => {
    expect(
      parseActiveTaskRef({ kind: "focus_line", id: 42, title: "Write\tspec\nnow" }),
    ).toEqual({
      kind: "focus_line",
      id: 42,
      title: "Write spec now",
    });
  });

  test("rejects malformed or invalid references", () => {
    expect(parseActiveTaskRef(null)).toBeNull();
    expect(parseActiveTaskRef([])).toBeNull();
    expect(parseActiveTaskRef({ kind: "card", id: 1, title: "Nope" })).toBeNull();
    expect(parseActiveTaskRef({ kind: "focus_line", id: 0, title: "Nope" })).toBeNull();
    expect(parseActiveTaskRef({ kind: "focus_line", id: -4, title: "Nope" })).toBeNull();
    expect(parseActiveTaskRef({ kind: "focus_line", id: 1.5, title: "Nope" })).toBeNull();
    expect(parseActiveTaskRef({ kind: "focus_line", id: 1, title: "   " })).toBeNull();
  });

  test("caps title length to 200 characters", () => {
    const longTitle = "x".repeat(260);
    const parsed = parseActiveTaskRef({ kind: "focus_line", id: 7, title: longTitle });
    expect(parsed?.title.length).toBe(200);
  });

  test("parses writing_sprint and reading_sprint variants fail-closed and formats sitting line", () => {
    const writing = parseActiveTaskRef({
      kind: "writing_sprint",
      docKind: "draft",
      docRef: "42",
      title: "Deep Essay",
      startWords: 120,
    });
    expect(writing).toEqual({
      kind: "writing_sprint",
      docKind: "draft",
      docRef: "42",
      title: "Deep Essay",
      startWords: 120,
    });
    if (writing && writing.kind === "writing_sprint") {
      expect(formatSprintSittingLine(writing, 25, 420)).toBe(
        "Writing sprint (25m) (+300 words): Deep Essay [[draft:42]]",
      );
    }

    const reading = parseActiveTaskRef({
      kind: "reading_sprint",
      bookId: 9,
      title: "Meditations",
      startPage: 10,
    });
    expect(reading).toEqual({
      kind: "reading_sprint",
      bookId: 9,
      title: "Meditations",
      startPage: 10,
    });
    if (reading && reading.kind === "reading_sprint") {
      expect(formatSprintSittingLine(reading, 25, 34)).toBe(
        "Reading sprint (25m) (+24 pp): Meditations [[book:9]]",
      );
    }

    expect(
      parseActiveTaskRef({
        kind: "writing_sprint",
        docKind: "invalid",
        docRef: "1",
        title: "Bad",
        startWords: 0,
      }),
    ).toBeNull();
    expect(
      parseActiveTaskRef({
        kind: "reading_sprint",
        bookId: 0,
        title: "Bad",
        startPage: 1,
      }),
    ).toBeNull();
  });
});
