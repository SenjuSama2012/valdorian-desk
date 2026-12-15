# Prevent Aspect-Ratio and Border-Radius Distortion in FLIP Layout Animations

When animating layout changes with FLIP (First-Last-Invert-Play) or Motion `layout` props, keep text/avatars unstretched and counter-scale border-radius and children cleanly.

## Why

Applying non-uniform `scaleX`/`scaleY` transforms across a container with different start/end aspect ratios squashes text, distorts circular avatars into ovals, and warps rounded corners mid-flight.

## Rule

- Prefer `layout="position"` on text blocks, labels, and icons inside expanding cards so they translate smoothly without stretching.
- Measure `getBoundingClientRect()` in one batched read pass before writing inverse transforms (avoid interleaved read/write layout thrashing).
- When `prefers-reduced-motion: reduce` is active, disable FLIP spatial travel and snap layout positions directly.
