# perf-layout-property-animation

Animating layout-triggering CSS properties (`top`, `right`, `bottom`, `left`, `width`, `height`, `margin`, `padding`, `border-width`, `font-size`) in `@keyframes`, `transition`, WAAPI, GSAP, or Motion is quarantined because it forces full Layout and Paint recalculations every frame, causing main-thread jank and battery drain.

Use compositor-only `transform`, `opacity`, profiled `clip-path`, or FLIP transforms instead. See `rules/perf-compositor-only.md` and `rules/craft-flip-layout-distortion.md`.
