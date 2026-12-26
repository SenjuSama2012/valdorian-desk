import { describe, expect, test } from "bun:test";
import { parseActiveTaskRef } from "./focusTimer";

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
});
