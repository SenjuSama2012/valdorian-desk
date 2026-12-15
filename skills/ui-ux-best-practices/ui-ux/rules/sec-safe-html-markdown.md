# Render Text as Text and Sanitize Rich HTML/Markdown with a Real DOM Parser

Render untrusted or user-supplied strings via text nodes (`textContent`, JSX text interpolation, framework auto-escaping). Never pass raw HTML or rendered Markdown into `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, or `dangerouslySetInnerHTML`.

## Why

Hand-rolled regex sanitizers miss parser quirks, mutation XSS (mXSS), entity encoding, and attribute-context breakouts. Only a real DOM-based sanitizer strips executable markup reliably.

## Rule

- Prefer structured Markdown AST rendering (e.g., `react-markdown` without raw HTML passthrough) over HTML strings.
- When rich HTML is strictly required, sanitize with a maintained DOM parser sanitizer (`DOMPurify.sanitize(html)` with an explicit allowlist of tags/attributes) inside one isolated, audited wrapper component (e.g., `SafeHtml.tsx`) allowlisted in `.senju-ui-check.json`.
- Core server-side XSS, CSP headers, and Trusted Types policies are governed by `skills/security-standards/SKILL.md`.
