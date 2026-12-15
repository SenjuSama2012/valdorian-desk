# Animate Compositor-Only Properties

Animate only `transform`, `opacity`, and profiled `clip-path` (or FLIP transforms). Never animate layout properties (`top`, `right`, `bottom`, `left`, `width`, `height`, `margin`, `padding`, `border-width`, `font-size`).

## Why

Animating layout geometry triggers synchronous Layout + Paint on every frame (main-thread jank, dropped frames on 120Hz displays, and high battery drain).

## Rule

- Replace `left`/`top` movement with `transform: translate3d(x, y, 0)` (or `translate`).
- Replace `height`/`width` accordion reveals with FLIP transforms, `clip-path: inset(...)`, or discrete state reveals when measuring exact heights is unnecessary.
- Avoid animating `box-shadow` directly; fade `opacity` on a pseudo-element holding the elevated shadow instead.
