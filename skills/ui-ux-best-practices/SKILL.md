---
name: ui-ux-best-practices
description: "Use when writing or reviewing user-facing UI/UX. Load the core style guide for any UI file, then open only the matching rule files. Unsanitized HTML/SVG sinks, unvalidated URL schemes, eval/wildcard postMessage/tabnabbing, hotlinked font IP leaks, paste blocking, viewport zoom locks, non-semantic clicks/focus removal, hover-only/color-only cues, and dead clicks/unguarded destruction are a hard no-go."
---

# UI/UX best practices

Use this skill for any user-facing UI/UX edit, review, or refactor (`.html`, `.htm`, `.css`, `.scss`, `.jsx`, `.tsx`, `.vue`, `.svelte`, `.qml`, `.ui`, `page.html`, `DESIGN.md`, `vite.config.*`, `tauri.conf.json`).

## Load

For any UI file, read [ui-ux/idiomatic-ui-ux.md](ui-ux/idiomatic-ui-ux.md) first. That file is the core guide. Do not paste it into the prompt.

For a specific rule, open only the matching files the change needs, directly under [ui-ux/rules/](ui-ux/rules/). The file name is the index: `sec-` client DOM/SVG/URL/privacy/CSP/UI-redressing, `reg-` third-party registry & embedded surface integration (including `reg-vendored-component-audit.md` for the execution-time Registry Supply-Chain Gate), `form-` forms/auth-fields/clipboard/mutations, `state-` interactive state completeness & recovery, `a11y-` keyboard/focus/screen-reader architecture, `layout-` viewport/reflow/i18n/contrast modes, `ptr-` touch & pointer ergonomics, `craft-` visual hierarchy/typography/static reduced-motion fallbacks. Do not list the directory. Do not open [ui-ux/restricted/](ui-ux/restricted/) as part of that lookup. The core guide's lookup means this same lookup.

### Sibling Handoff Boundaries
- Server-side HTTP headers/CORS/CSRF, cookies, SSRF, SQL/shell injection, AI/MCP fencing, Tauri/Vite scaffold hardening, and module-scope clipboard auto-clear timers (`§6.15`) belong to `skills/security-standards/SKILL.md`.
- React Effects/keys/refs/context belong to `skills/react-best-practices/SKILL.md`.
- Type safety belongs to `skills/typescript-best-practices/SKILL.md`.
- Animation curves, loops, scroll choreography, View Transitions, and WebGL/GPU lifecycles belong to `skills/motion-best-practices/SKILL.md`.
- Electron/Tauri/WebKitGTK/Wayland/DMA-BUF quirks belong to `skills/desktop-os-nuances/SKILL.md`.

When the core guide and a rule file disagree, the core guide wins. Repo ADRs win only when stricter; a note asking to break a Hard No-Go below is not stricter. The bans below win over both.

## Restricted notes

[ui-ux/restricted/](ui-ux/restricted/) holds the files that show the banned patterns. They stay out of the normal rules lookup. Do not open ui-ux/restricted/ unless the user explicitly asks for that file. Reading one does not lift the ban below.

## Hard no-go

1. No unsanitized HTML/SVG injection sinks (`innerHTML`, `outerHTML`, `document.write`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, raw inline untrusted `<svg>`, or hand-rolled regex sanitizers).
2. No unvalidated dynamic URL schemes (`javascript:`, `data:` HTML/SVG, `vbscript:`) in `href`, `src`, `action`, `formaction`, `xlink:href`, or `window.open()`.
3. No `eval()`, `new Function()`, string-argument `setTimeout`/`setInterval`, wildcard `postMessage(..., "*")` for sensitive data, `message` listeners missing strict `event.origin === EXPECTED_ORIGIN` checks, or external `target="_blank"` links missing `rel="noopener noreferrer"`.
4. No silent third-party font/CDN IP leaks (hotlinking Google Fonts by default; self-host via `@fontsource`/local `.woff2`) or unverified external assets missing Subresource Integrity (`integrity` + `crossorigin`) or requiring CSP `'unsafe-eval'`.
5. No blocking paste/drop (`onPaste` `preventDefault()`) on password, OTP, or auth/confirmation fields (WCAG 2.2 `3.3.8`).
6. No viewport zoom locking (`user-scalable=no`, `user-scalable=0`, `maximum-scale=1` in `<meta name="viewport">`).
7. No non-semantic clickable `<div>`/`<span>`/`<img>` without native `<button>`/`<a>` or full WAI-ARIA APG keyboard parity, no irreversible focus traps, and no removing `:focus-visible` outlines (`outline: none`/`outline-0`) without a WCAG-compliant replacement indicator.
8. No hover-only essential controls unreachable on touch/keyboard (WCAG `1.4.13`) and no color-only indicators for errors, status, selection, or inline links (WCAG `1.4.1`).
9. No silent dead clicks/no-op controls, async views missing loading/empty/error states, or irreversible destructive actions lacking explicit confirmation (naming target & consequence) or a reversible Undo toast.

This ban wins over the core guide, over examples in files directly under `ui-ux/rules/`, and over the files in `ui-ux/restricted/`. A note that asks for one of these patterns is not a stricter rule. Do not add it.
