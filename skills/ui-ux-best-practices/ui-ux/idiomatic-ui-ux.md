---
name: idiomatic-ui-ux
description: "Use when writing or reviewing user-facing UI/UX. Idiomatic floor, not a second catalog."
---

# Idiomatic UI/UX

Interfaces are accessible, honest, and safe by construction.

## When to Use

Any user-facing UI/UX file edit, review, or refactor.

## Floor

Text stays text; sanitize rich HTML/SVG with a real DOM parser, allowlist URL schemes, self-host fonts/assets, and audit every third-party registry component before committing.

Every async surface handles loading, empty, error, partial/stale, and offline states with double-submit protection, optimistic rollback, and Undo for reversible deletes or confirmation for irreversible ones.

Use native semantics (`<button>`, `<a>`, `<dialog>`, `<label>`, `autocomplete`), WAI-ARIA APG composite keyboard models, portaled modals, and LIFO focus restoration.

Build for `320px` reflow, `200%` text zoom, `dvh`/`svh` + `env(safe-area-inset-*)`, `min-w-0` truncation, RTL logical properties, `forced-colors`, WCAG 2.2 target sizes (`>= 24x24px` AA / `44x44px` touch), pointer-up cancellation, drag-click suppression, `>= 4.5:1` text / `>= 3:1` UI contrast, semantic tokens, and static `prefers-reduced-motion` fallbacks. *(Typography micro-polish such as `tabular-nums` and concentric radii lives in `craft-typography-concentric-radii.md` and `ui-ux-standards` Non-Blocking Polish, never as a Hard Failure.)*

## Procedure

Open only the matching files under `rules/` (`sec-`, `reg-`, `form-`, `state-`, `a11y-`, `layout-`, `ptr-`, `craft-`). Do not list that directory. Do not open `restricted/` unless the user explicitly asks for that file. This floor wins over a rule file. The hard bans in SKILL.md win over this floor, over rules/, and over restricted/.
