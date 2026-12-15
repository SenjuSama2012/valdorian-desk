# Design for `320px` Reflow, `200%` Text Zoom, and `min-w-0` Truncation

Layouts must reflow cleanly down to `320px` CSS width (WCAG `1.4.10`) and `200%` text zoom (WCAG `1.4.4`) without clipping controls or causing unintended horizontal page scroll.

## Why

Flex and grid children default to `min-width: auto`, so long filenames, URLs, or translated labels push sibling action buttons off-screen and break mobile viewports.

## Rule

- Put `min-width: 0` (`min-w-0`) on flex/grid children that contain truncating (`truncate`) or wrapping (`break-words` / `overflow-wrap: anywhere`) text.
- Use relative typography units (`rem`/`em`) and avoid fixed pixel heights (`height: 40px`) on text-bearing buttons or cards so `200%` font scaling expands naturally (`min-height` instead of `height`).
- Wrap wide data tables or code blocks inside a dedicated `overflow-x: auto` container (with `tabIndex={0}` and accessible label) rather than letting the whole page scroll horizontally.
