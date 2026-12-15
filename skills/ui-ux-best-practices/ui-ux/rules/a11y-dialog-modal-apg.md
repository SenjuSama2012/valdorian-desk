# Follow WAI-ARIA APG Dialog Semantics and Portal Fixed Modals

Use native `<dialog>` (with `.showModal()`) or a portaled modal container (`document.body`) with full WAI-ARIA APG semantics, accessible labeling, keyboard trapping, and non-mutating cancel paths.

## Why

Modals rendered inside ancestors with `overflow: hidden`, `transform`, `filter`, or `backdrop-filter` get clipped or mispositioned, and modals without `aria-modal` / `Esc` / focus containment trap or strand keyboard and screen-reader users.

## Rule

- Portal fixed modals to `document.body` (or use top-layer `<dialog>.showModal()`), constrained to `max-h-[85vh]` (or `85dvh`) with an internal scrollable body so headers and footer actions stay reachable.
- Set `role="dialog"`, `aria-modal="true"`, and `aria-labelledby` pointing to the visible dialog heading (plus `aria-describedby` for confirmation details).
- Move initial focus to an explicit interactive element inside the dialog on open (defaulting to **Cancel** on destructive confirmations), confine `Tab`/`Shift+Tab` inside the dialog while open, and close without mutating state on `Escape` or backdrop click.
