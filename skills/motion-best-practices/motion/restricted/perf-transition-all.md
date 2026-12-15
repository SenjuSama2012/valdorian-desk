# perf-transition-all

Writing `transition: all ...`, `transition-property: all`, or Tailwind `transition-all` is quarantined because it accidentally animates layout shifts, resize reflows, focus rings, and theme switches, creating sluggish lag and visual artifacts.

Enumerate exact transitioned properties (`transform`, `opacity`, `color`, `background-color`). See `rules/perf-explicit-transition-props.md`.
