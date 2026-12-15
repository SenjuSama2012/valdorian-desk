# Enumerate Explicit Transition Properties (Never `transition: all`)

Always declare exact properties in CSS `transition` / `transition-property` (e.g., `transition: transform 180ms ease-out, opacity 180ms ease-out`) and never use `transition: all` or Tailwind `transition-all`.

## Why

`transition: all` unintentionally animates layout properties (`width`, `height`, `padding`), theme switches (`background-color`, `border-color`), and focus outlines on resize or mode change, causing sluggish lag and broken visual flashes.

## Rule

- Specify only the exact properties you intend to animate (`transition-property: transform, opacity;`, or Tailwind `transition-transform`, `transition-opacity`, `transition-colors`).
- On high-frequency theme switches or window resizes, explicit property lists guarantee unrelated layout geometry snaps immediately.
