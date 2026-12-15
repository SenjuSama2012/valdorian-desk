# Never Use Color as the Sole Carrier of Meaning

Every error state, status badge, active selection, chart series, and inline prose link must pair color with a second non-color visual cue (WCAG `1.4.1`).

## Why

Roughly 8% of men and 0.5% of women have color-vision deficiency, and high-contrast / monochrome / sunlit screens flatten subtle hue differences.

## Rule

- **Form errors:** Pair error color with an icon and explicit inline error text linked via `aria-describedby` and `aria-invalid="true"`.
- **Status indicators:** Combine semantic color with distinct text labels and/or distinct icon shapes (check vs. triangle vs. circle-slash), never bare colored dots alone.
- **Inline links:** Keep `text-decoration: underline` (with legible `text-underline-offset`) on links inside body prose unless contrasted `>= 3:1` against surrounding body text *and* distinctly underlined on hover/focus.
