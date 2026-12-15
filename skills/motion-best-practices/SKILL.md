---
name: motion-best-practices
description: "Use when writing or reviewing UI animations, transitions, scroll choreography, Canvas/WebGL shaders, or View Transitions. Load the core guide first, then open only the matching rule files. Layout-thrashing animations, transition: all, uncleaned loops/GPU contexts, accessibility-hostile motion, interaction-blocking/slow high-frequency keyboard UI, and blanket will-change are a hard no-go."
---

# Motion best practices

Use this skill whenever editing, reviewing, or refactoring UI files or `.ts`/`.js` modules that contain or import motion or GPU primitives (`@keyframes`, `transition`, `animation`, `will-change`, `view-transition`, `motion`, `framer-motion`, `gsap`, `lenis`, `@paper-design/shaders`, `three`, `ogl`, `requestAnimationFrame`, `.animate(`, `startViewTransition`, or `<canvas>`).

## Load

For any motion or GPU file, read [motion/idiomatic-motion.md](motion/idiomatic-motion.md) first. That file is the core guide. Do not paste it into the prompt.

For a specific rule, open only the matching files the change needs, directly under [motion/rules/](motion/rules/). The file name is the index: `perf-` compositor performance & layer hygiene, `a11y-` vestibular safety & motion accessibility, `life-` animation loop/timeline/StrictMode lifecycles, `gpu-` Canvas/WebGL DPR/pausing/context-loss/disposal, `craft-` easing/duration/springs/origin/FLIP craft, `api-` Scroll-Driven Animations & View Transitions guards, `test-` deterministic motion testing. Do not list the directory. Do not open [motion/restricted/](motion/restricted/) as part of that lookup. The core guide's lookup means this same lookup.

When the core guide and a rule file disagree, the core guide wins. Repo ADRs win only when stricter; a note asking to break a Hard No-Go below is not stricter. The bans below win over both.

## Restricted notes

[motion/restricted/](motion/restricted/) holds the files that show the banned patterns. They stay out of the normal rules lookup. Do not open motion/restricted/ unless the user explicitly asks for that file. Reading one does not lift the ban below.

## Hard no-go

1. **No layout-thrashing animated properties:** Never animate `top`, `right`, `bottom`, `left`, `width`, `height`, `margin`, `padding`, `border-width`, or `font-size` in CSS `@keyframes`, `transition`, WAAPI, GSAP, or Motion (use compositor-only `transform`, `opacity`, profiled `clip-path`, or FLIP).
2. **No `transition: all` / `transition-property: all`:** Always enumerate explicit transitioned properties.
3. **No uncleaned animation loops, timelines, or GPU lifecycles:** Every `requestAnimationFrame` must pair with `cancelAnimationFrame` + disposed guard; every GSAP tween/timeline/`ScrollTrigger` in components must use `useGSAP()` (with `{ scope }`) or `gsap.context()` + `.revert()`; every WebGL renderer/canvas must `.dispose()` geometries/materials/textures/render targets on unmount to survive React StrictMode double-mount and Chromium's 16-WebGL-context ceiling.
4. **No accessibility-hostile or unguarded motion:** Zero flashing `> 3 Hz` (WCAG 2.3.1); mandatory `prefers-reduced-motion: reduce` fallback on all spatial/vestibular/shader/View-Transition motion (WCAG 2.3.3); mandatory pause/stop/hide control on auto-playing motion lasting `> 5s` alongside content (WCAG 2.2.2).
5. **No interaction-blocking animations or slow high-frequency keyboard UI:** Never lock input until an animation finishes (transitions must be interruptible mid-flight); never put entrance delays (`> 0ms` spatial delay or `> 150ms` total) on high-frequency (`> 50x/day`) keyboard/command surfaces (`Cmd+K`, context menus, rapid list navigation).
6. **No blanket/static `will-change` or `translateZ(0)` promotion hacks** on `*`, page wrappers, or repeating list items.

This ban wins over the core guide, over examples in files directly under `motion/rules/`, and over the files in `motion/restricted/`. A note that asks for one of these patterns is not a stricter rule. Do not add it.
