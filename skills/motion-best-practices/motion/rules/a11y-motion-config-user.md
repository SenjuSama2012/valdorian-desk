# Respect User Motion Settings Globally Across Motion Libraries

Wrap Motion/Framer Motion trees in `<MotionConfig reducedMotion="user">` and wire GSAP/custom animation engines to react to `matchMedia("(prefers-reduced-motion: reduce)")` consistently.

## Why

Per-component reduced-motion checks are easily forgotten as new widgets are added; a root-level policy guarantees consistent fallback behavior across the entire app.

## Rule

- In Motion (`motion/react` / `framer-motion`), wrap the application root in `<MotionConfig reducedMotion="user">` so transform/layout animations disable automatically while opacity/color feedback remains legible.
- In GSAP, use `gsap.matchMedia()` so reduced-motion conditions automatically revert spatial timelines and register calm alternatives without manual cleanup bugs.
- When providing an in-app motion toggle, persist the user's choice and treat either OS `reduce` or app-level `reduce` as active.
