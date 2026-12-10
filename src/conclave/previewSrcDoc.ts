export const MAX_PREVIEW_SRCDOC_BYTES = 256 * 1024;

export const PREVIEW_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const BLOCKED_PAIRED_TAG_RE =
  /<\s*(script|iframe|object|embed)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const BLOCKED_SINGLE_TAG_RE = /<\s*\/?\s*(script|iframe|object|embed|base)\b[^>]*\/?>/gi;
const META_REFRESH_RE =
  /<\s*meta\b[^>]*\bhttp-equiv\s*=\s*(?:"\s*refresh\s*"|'\s*refresh\s*'|refresh\b)[^>]*\/?>/gi;
const INLINE_EVENT_HANDLER_RE =
  /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi;

function truncateUtf8Bytes(raw: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(raw).byteLength <= maxBytes) {
    return raw;
  }
  let lo = 0;
  let hi = raw.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (encoder.encode(raw.slice(0, mid)).byteLength <= maxBytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return raw.slice(0, lo);
}

/**
 * Builds a deterministic, CSP-hardened HTML document string for a sandboxed (`sandbox=""`)
 * preview `<iframe>`. Caps input at 256 KiB, strips active/navigation tags (`script`, `iframe`,
 * `object`, `embed`, `base`, and `meta http-equiv="refresh"`), and wraps inside a strict CSP head.
 */
export function buildSandboxedPreviewSrcDoc(raw: string): string {
  const capped = truncateUtf8Bytes(raw, MAX_PREVIEW_SRCDOC_BYTES);
  const stripped = capped
    .replace(BLOCKED_PAIRED_TAG_RE, "")
    .replace(BLOCKED_SINGLE_TAG_RE, "")
    .replace(META_REFRESH_RE, "")
    .replace(INLINE_EVENT_HANDLER_RE, "");

  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">` +
    `</head><body>${stripped}</body></html>`
  );
}
