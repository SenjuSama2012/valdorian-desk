---
name: ui-ux-standards
description: Stack-agnostic UI/UX standards rubric for Touchpoint 1 UI Surface Contracts and single-pass code-review Standards checks. Splits hard failures (fix in one pass) from non-blocking visual polish (file as review-followup).
---

# UI/UX Standards Rubric

Stack-agnostic quality bar for user-facing interfaces (web HTML/CSS/React/Vue/Svelte, Qt/QML, native UI). Apply during Touchpoint 1 (`grill-with-docs` / Pre-Goldfish Buildable Spec Check) when authoring a **UI Surface Contract**, and during `code-review`'s Standards axis whenever a diff modifies user-facing UI files. *(For Electron/Tauri/WebKit desktop-specific OS quirks, also load `skills/desktop-os-nuances/SKILL.md`.)*

## Hard Failures (Fix in Single Review Pass)

Any of the following is a **Hard Standard Violation** and must be fixed before merge:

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
4. **Severe Overflow & Clipping**
   - Primary controls clipped off-screen or unreachable on narrow viewports (`<= 640px`).
   - **Portal fixed modals:** Always portal fixed modals (`role="dialog"`) to `document.body` with `max-h-[85vh]` and an internal scrollable body so ancestor `overflow-hidden`, `transform`, or `backdrop-filter` never clips headers or actions.
   - Unintended horizontal page scroll caused by fixed-width containers without `overflow-x: auto` or wrapping.

## Non-Blocking Polish (File as `review-followup`)

Do **not** derail feature work or trigger a second review loop for these; file concise `review-followup` issues instead:

1. **Visual Hierarchy & Spacing Refinements** — subtle density tuning, alignment tweaks, card rhythm, or typography scale polish.
2. **Micro-Copy & Labeling Polish** — clearer helper text, empty-state phrasing, or secondary button labels.
3. **Secondary Responsive Ergonomics** — nice-to-have tablet breakpoint layouts or animation/transition refinements.
