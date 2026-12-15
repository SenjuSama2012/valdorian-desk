# Cover Loading, Empty, and Error States on Every Async Surface

Every view, list, table, detail pane, or modal that loads data asynchronously must render explicit **loading**, **empty**, and **error** states.

## Why

Blank white panels, frozen spinners, or unhandled promise rejections leave users guessing whether the app crashed, has no data, or is still loading.

## Rule

- **Loading:** Show a layout-matched skeleton or concise status indicator (avoid flashing spinners on `< 150ms` local responses where practical; reserve vertical height to minimize layout shift).
- **Empty:** Distinguish *no items exist yet* (clear explanation + primary creation CTA) from *no items match the current search/filter* (clear "Reset filters" CTA).
- **Error:** Explain what failed in plain language (never raw stack traces or secret paths) and provide an actionable **Retry** button.
