---
name: idiomatic-motion
description: "Use when writing or reviewing UI animations and GPU visuals. Idiomatic floor, not a second catalog."
---

# Idiomatic Motion

Motion serves orientation and feel — never spectacle that slows the user down.

## When to Use

Any UI or `.ts`/`.js` edit, review, or refactor touching animations, transitions, scroll choreography, Canvas/WebGL shaders, or View Transitions.

## Floor

Animate only to communicate spatial continuity, state change, or tactile feedback; keep routine UI transitions under `300ms` with custom `ease-out` on enters/exits (never `ease-in`), `ease-in-out` only for on-screen repositioning, origin-aware `scale(0.95)` (never `scale(0)`) on popovers, and `0ms` entrance delay on high-frequency (`>50x/day`) keyboard UI.

Stay compositor-only (`transform`, `opacity`, verified `clip-path`), keep transitions interruptible, and portal `position: fixed` overlays outside `transform`/`filter`/`backdrop-filter` containing blocks.

Cap canvas DPR `<= 2`, pause off-screen (`IntersectionObserver`) and hidden tabs (`visibilitychange`), handle `webglcontextlost`, survive React StrictMode double-mount, gate Scroll-Driven Animations (`@supports`) and View Transitions cleanly, and assert motion deterministically in tests without `sleep()`.

## Procedure

Open only the matching files under `rules/` (`perf-`, `a11y-`, `life-`, `gpu-`, `craft-`, `api-`, `test-`). Do not list that directory. Do not open `restricted/` unless the user explicitly asks for that file. This floor wins over a rule file. The hard bans in SKILL.md win over this floor, over rules/, and over restricted/.
