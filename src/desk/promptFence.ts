/**
 * Generalized fixed-point prompt data-fence sanitizer (Phase 11).
 * Strips arbitrary `<tagName ...>` / `</tagName>` (including whitespace & attributes)
 * and triple-backtick runs iteratively to fixed point, with a 24 KiB payload cap.
 */

const VALID_TAG_RE = /^[a-z][a-z0-9_-]{0,31}$/;
export const MAX_FENCED_PAYLOAD_BYTES = 24 * 1024;

function truncateUtf8(input: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  const encoded = encoder.encode(input);
  if (encoded.byteLength <= maxBytes) return input;
  const decoder = new TextDecoder("utf-8", { fatal: false });
  return decoder.decode(encoded.subarray(0, maxBytes)).replace(/\uFFFD+$/u, "");
}

export function sanitizeFencedBlock(
  text: string,
  tagName: string,
  maxBytes: number = MAX_FENCED_PAYLOAD_BYTES,
): string {
  const normalizedTag = tagName.trim().toLowerCase();
  if (!VALID_TAG_RE.test(normalizedTag)) {
    throw new Error(`Invalid fence tag name: ${tagName}`);
  }
  const tagRe = new RegExp(`<\\/?\\s*${normalizedTag}(?:[\\s/>][^>]*)?>`, "gi");
  const backtickRe = /`{3,}/g;

  let current = truncateUtf8(text.replace(/\0/g, ""), maxBytes);
  const maxPasses = Math.max(16, Math.min(current.length + 1, 256));
  for (let i = 0; i < maxPasses; i += 1) {
    const next = current.replace(tagRe, "").replace(backtickRe, "''");
    if (next === current) break;
    current = next;
  }
  return current.trim();
}

export function wrapFencedBlock(
  text: string,
  tagName: string,
  maxBytes: number = MAX_FENCED_PAYLOAD_BYTES,
): string {
  const normalizedTag = tagName.trim().toLowerCase();
  const safe = sanitizeFencedBlock(text, normalizedTag, maxBytes);
  return `<${normalizedTag}>\n${safe}\n</${normalizedTag}>`;
}
