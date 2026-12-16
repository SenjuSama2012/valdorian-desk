---
name: ui-ux-standards
description: Stack-agnostic UI/UX standards rubric for Touchpoint 1 UI Surface Contracts and single-pass code-review Standards checks. Splits hard failures (fix in one pass) from non-blocking visual polish (file as review-followup).
---

# UI/UX Standards Rubric

Stack-agnostic severity rubric for user-facing interfaces (web HTML/CSS/React/Vue/Svelte, Qt/QML, native UI). Apply during Touchpoint 1 (`grill-with-docs` / Pre-Goldfish Buildable Spec Check) when authoring a **UI Surface Contract** alongside `DESIGN.md` (`skills/creative-ui-design/SKILL.md`), and during `code-review`'s Standards axis whenever a diff modifies user-facing UI files. *(For Electron/Tauri/WebKit desktop-specific OS quirks, also load `skills/desktop-os-nuances/SKILL.md`.)*

## Hard Failures (Fix in Single Review Pass)

Any of the following is a **Hard Standard Violation** and must be fixed before merge:

- **Hard No-Go Pack Breaches:**
  - Any breach of the 9 Hard No-Go bans in `skills/ui-ux-best-practices/SKILL.md` (always active on UI diffs; includes deterministic `scripts/ui-slop-check.mjs` failures when the script exists).
  - Any breach of the 6 Hard No-Go bans in `skills/motion-best-practices/SKILL.md` (active whenever motion/GPU triggers match).
  *(Do not duplicate those ban lists here; `code-review` loads and pastes the active pack's Hard No-Go bans directly from its `SKILL.md`.)*

1. **Missing Interactive State Coverage**
   - Silent dead clicks or controls wired to no-op handlers.
   - Async views, tables, or lists missing explicit **loading**, **empty**, or **error** states.
   - Destructive or irreversible actions lacking clear visual distinction or confirmation.
   - **Drag-then-click suppression:** Pointer-draggable items must suppress the trailing `click` event once pointer movement crosses the drag threshold so dragging never toggles or activates the item.
   - **Deep-link / cross-link filter reveal:** Jumping via URL hash or cross-link to an item currently hidden by an active filter must relax or switch the filter so the target opens cleanly.
2. **Unreadable Contrast & Broken Theme Tokens**
   - Hardcoded light/dark colors that collide with the active theme and make text, icons, or borders illegible (below WCAG AA readability).
   - Unisolated styles leaking across embedded surfaces (e.g., global bare-tag CSS corrupting widgets or modals).
3. **Broken Keyboard & Focus Accessibility**
   - Interactive elements that cannot be focused or activated by keyboard (`Tab`, `Enter`/`Space`).
   - Modals or overlays missing `role="dialog"` / `aria-modal="true"`, missing initial focus on an explicit action on open, missing backdrop click + `Esc` cancel without mutating state, trapping focus irreversibly, or failing to return focus on close.
   - Keyboard shortcuts hijacking typing inside `<input>`, `<textarea>`, `<select>`, or Shadow DOM inputs.
4. **Severe Overflow, Clipping & Unverified Production Assets**
   - Primary controls clipped off-screen or unreachable on narrow viewports (`<= 640px`).
   - **Portal fixed modals:** Always portal fixed modals (`role="dialog"`) to `document.body` with `max-h-[85vh]` and an internal scrollable body so ancestor `overflow-hidden`, `transform`, or `backdrop-filter` never clips headers or actions.
   - Unintended horizontal page scroll caused by fixed-width containers without `overflow-x: auto` or wrapping.
   - **Production static-server asset/font check:** For frontend changes touching assets, fonts, or build config, missing commit evidence verifying the built `dist/` bundle served from a plain static HTTP server (confirming referenced assets/fonts exist in `dist/` and web fonts report `FontFace.status === "loaded"`).

## Non-Blocking Polish (File as `review-followup`)

Do **not** derail feature work or trigger a second review loop for these; file concise `review-followup` issues instead:

1. **Visual Drift Against `DESIGN.md` & Anti-Slop Craft** — subtle drift from locked `DESIGN.md` tokens/archetype character, nested cards-in-cards, `tabular-nums` alignment, concentric corner radii (`craft-typography-concentric-radii.md`), or `text-wrap: balance`.
2. **Visual Hierarchy & Spacing Refinements** — subtle density tuning, alignment tweaks, card rhythm, or typography scale polish.
3. **Micro-Copy & Labeling Polish** — clearer helper text, empty-state phrasing, or secondary button labels.
4. **Secondary Responsive Ergonomics** — nice-to-have tablet breakpoint layouts or animation/transition refinements.
