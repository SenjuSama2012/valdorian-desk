# Allowlist Dynamic URL Schemes

Validate every dynamic URL before binding it to `href`, `src`, `action`, `formaction`, `xlink:href`, or passing it to `window.open()`.

## Why

Binding an unvalidated string to `href` or `window.open()` allows `javascript:`, `data:text/html`, `data:image/svg+xml`, or `vbscript:` payloads to execute arbitrary script when clicked or loaded.

## Rule

```ts
const SAFE_SCHEMES = new Set(["https:", "http:", "mailto:"]);

export function toSafeUrl(raw: string, base = window.location.origin): string | null {
  try {
    const parsed = new URL(raw.trim(), base);
    return SAFE_SCHEMES.has(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}
```

- Reject `null` results by omitting the link or rendering plain text.
- Never allow `javascript:`, `vbscript:`, or HTML/SVG `data:` URIs. Core SSRF and server-side redirect rules belong to `skills/security-standards/SKILL.md`.
