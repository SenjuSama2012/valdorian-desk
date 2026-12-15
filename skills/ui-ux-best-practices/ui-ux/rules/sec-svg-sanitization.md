# Sanitize or Isolate Untrusted SVG

Never inject untrusted or user-uploaded `<svg>` markup directly into the page DOM.

## Why

Inline `<svg>` executes `<script>`, inline `on*` event handlers, `<foreignObject>` HTML payloads, `<use href="data:...">` references, and `<animate>` attribute mutations in the host origin's security context.

## Rule

- For untrusted SVGs that only need visual display, render via `<img src="...">` (or a sandboxed origin/CSP `img-src`) where browsers block SVG scripts and external subresources.
- When inline SVG is required for styling, sanitize with `DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: false } })` and reject `<foreignObject>`, `<script>`, `on*` handlers, and external `<use>`/`xlink:href` targets.
- Keep static icon SVGs compiled into trusted source modules (e.g., Phosphor/Tabler components) rather than runtime HTML strings.
