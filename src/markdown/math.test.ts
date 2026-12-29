import { describe, expect, test } from "bun:test";
import { hasMathSyntax, isValidMathExpr, KATEX_RENDER_OPTIONS, MAX_MATH_EXPR_CHARS } from "./math";

describe("KaTeX math helpers", () => {
  test("validates expression length and keeps strict untrusted KaTeX options", () => {
    expect(isValidMathExpr("E = mc^2")).toBe(true);
    expect(isValidMathExpr("   ")).toBe(false);
    expect(isValidMathExpr("a".repeat(MAX_MATH_EXPR_CHARS))).toBe(true);
    expect(isValidMathExpr("a".repeat(MAX_MATH_EXPR_CHARS + 1))).toBe(false);
    expect(KATEX_RENDER_OPTIONS.trust).toBe(false);
    expect(KATEX_RENDER_OPTIONS.maxSize).toBe(15);
    expect(KATEX_RENDER_OPTIONS.maxExpand).toBe(100);
    expect(hasMathSyntax("plain text")).toBe(false);
    expect(hasMathSyntax("area is $r^2$")).toBe(true);
  });
});
