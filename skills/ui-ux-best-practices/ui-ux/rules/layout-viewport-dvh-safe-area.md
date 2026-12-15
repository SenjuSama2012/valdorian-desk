# Use `dvh`/`svh` and Safe-Area Insets Instead of Raw `100vh`

Use dynamic/small viewport units (`100dvh`, `100svh`) and `env(safe-area-inset-*)` padding for full-height layouts, drawers, and sticky bottom bars.

## Why

On mobile browsers, `100vh` equals the largest viewport height with browser toolbars retracted, causing bottom toolbars and primary submit buttons to clip underneath the browser chrome or device home indicator.

## Rule

- Prefer `min-height: 100dvh` (or `min-height: 100svh` when you want zero height jumps as mobile browser bars collapse) over `100vh` / `h-screen`.
- Pad sticky headers, bottom navigation bars, and full-screen modals with `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` / `env(safe-area-inset-left)` / `env(safe-area-inset-right)`.
- Never lock viewport zoom (`user-scalable=no`, `user-scalable=0`, `maximum-scale=1`).
