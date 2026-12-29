export type MarginaliaAnchor = {
  quote_text: string;
  prefix_context: string;
  suffix_context: string;
};

export const MAX_MARGINALIA_QUOTE_CHARS = 1024;
export const MAX_MARGINALIA_CONTEXT_CHARS = 128;

/**
 * Extracts a clean quote + surrounding prefix/suffix context (`<= 128` chars each)
 * from a document selection range without injecting HTML comments into Markdown prose.
 */
export function buildMarginaliaAnchor(
  docText: string,
  from: number,
  to: number,
): MarginaliaAnchor | null {
  const start = Math.max(0, Math.min(from, to));
  const end = Math.min(docText.length, Math.max(from, to));
  if (end <= start) return null;
  const rawQuote = docText.slice(start, end);
  if (!rawQuote.trim()) return null;
  const quote_text = rawQuote.slice(0, MAX_MARGINALIA_QUOTE_CHARS);
  const prefix_context = docText.slice(Math.max(0, start - MAX_MARGINALIA_CONTEXT_CHARS), start);
  const suffix_context = docText.slice(end, Math.min(docText.length, end + MAX_MARGINALIA_CONTEXT_CHARS));
  return { quote_text, prefix_context, suffix_context };
}

/**
 * Locates a Marginalia anchor inside `docText`, scoring exact prefix/suffix matches first
 * when the quoted phrase appears more than once. Returns `null` when edited away (Unanchored).
 */
export function findMarginaliaAnchorRange(
  docText: string,
  anchor: MarginaliaAnchor,
): { from: number; to: number } | null {
  const q = anchor.quote_text;
  if (!q) return null;
  let searchFrom = 0;
  let bestScore = -1;
  let bestFrom = -1;

  while (searchFrom <= docText.length - q.length) {
    const idx = docText.indexOf(q, searchFrom);
    if (idx < 0) break;
    let score = 0;
    const preLen = anchor.prefix_context.length;
    if (preLen > 0) {
      const actualPre = docText.slice(Math.max(0, idx - preLen), idx);
      for (let i = 1; i <= Math.min(preLen, actualPre.length); i += 1) {
        if (actualPre[actualPre.length - i] === anchor.prefix_context[preLen - i]) {
          score += 1;
        } else {
          break;
        }
      }
    }
    const sufLen = anchor.suffix_context.length;
    if (sufLen > 0) {
      const actualSuf = docText.slice(idx + q.length, idx + q.length + sufLen);
      for (let i = 0; i < Math.min(sufLen, actualSuf.length); i += 1) {
        if (actualSuf[i] === anchor.suffix_context[i]) {
          score += 1;
        } else {
          break;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestFrom = idx;
    }
    searchFrom = idx + Math.max(1, q.length);
  }

  if (bestFrom < 0) return null;
  return { from: bestFrom, to: bestFrom + q.length };
}
