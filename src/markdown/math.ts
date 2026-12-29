export const MAX_MATH_EXPR_CHARS = 4096;

export const KATEX_RENDER_OPTIONS = {
  throwOnError: false,
  strict: "warn" as const,
  trust: false,
  maxSize: 15,
  maxExpand: 100,
  output: "htmlAndMathml" as const,
};

export function isValidMathExpr(expr: string): boolean {
  const trimmed = expr.trim();
  return trimmed.length > 0 && trimmed.length <= MAX_MATH_EXPR_CHARS;
}

export function hasMathSyntax(source: string): boolean {
  return source.includes("$");
}
