# ban-nonsemantic-click-focus-removal

Attaching click handlers to raw `<div>`/`<span>`/`<img>` without native `<button>`/`<a>` or complete WAI-ARIA APG keyboard semantics, creating irreversible keyboard focus traps, or removing `:focus-visible` outlines (`outline: none` / `outline-0`) without a WCAG-compliant replacement indicator is quarantined because it locks keyboard and assistive-technology users out of the interface.

See `rules/a11y-dialog-modal-apg.md`, `rules/a11y-composite-roving-tabindex.md`, and `rules/a11y-focus-visible-unobscured.md`.
