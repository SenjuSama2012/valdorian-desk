# ban-viewport-zoom-lock

Setting `user-scalable=no`, `user-scalable=0`, or `maximum-scale=1` (or `< 1`) inside `<meta name="viewport">` is quarantined because it prevents low-vision users from pinch-zooming text and controls (WCAG `1.4.4`).

Keep `<meta name="viewport" content="width=device-width, initial-scale=1">` unlocked and design layouts to reflow at `320px` and `200%` zoom. See `rules/layout-viewport-dvh-safe-area.md` and `rules/layout-flex-truncation-reflow.md`.
