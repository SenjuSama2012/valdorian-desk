# ban-unsanitized-html-svg

Assigning untrusted or dynamic strings to `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `dangerouslySetInnerHTML`, or raw inline `<svg>` — or cleaning HTML with regexes — is quarantined because it creates direct DOM XSS and mXSS vulnerabilities.

Render text via text nodes or structured ASTs; when rich HTML/SVG is strictly unavoidable, sanitize with a real DOM parser (`DOMPurify`) inside a single isolated wrapper. See `rules/sec-safe-html-markdown.md` and `rules/sec-svg-sanitization.md`.
