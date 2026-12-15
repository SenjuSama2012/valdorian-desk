# Replace Vestibular Motion Under `prefers-reduced-motion: reduce`

Every spatial animation, parallax scroll, zoom, marquee, shader drift, and View Transition must honor `prefers-reduced-motion: reduce` (WCAG `2.3.3`) by replacing movement with calm static or brief opacity transitions.

## Why

Vestibular-triggering travel, parallax, and zooming cause nausea, vertigo, and migraines. Stripping animations blindly without preserving final opacity/transform states can also freeze elements at `opacity: 0`.

## Rule

- Guard CSS animations with `@media (prefers-reduced-motion: reduce)` (or opt-in `@media (prefers-reduced-motion: no-preference)` for decorative movement), ensuring elements always land cleanly at their visible resting state.
- In JS/Canvas/WebGL/GSAP/Motion, query `window.matchMedia("(prefers-reduced-motion: reduce)")` (and listen for live `change` events) to pause ambient loops, render a single crisp static frame, or swap spatial travel for instant/opacity transitions.
