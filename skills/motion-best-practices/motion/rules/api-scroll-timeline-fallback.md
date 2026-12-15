# Feature-Detect CSS Scroll-Driven Animations with Safe Resting Fallbacks

Gate CSS `animation-timeline: view()` / `scroll()` behind `@supports (animation-timeline: view())` and `@media (prefers-reduced-motion: no-preference)` so unsupported browsers and reduced-motion users see fully visible content immediately.

## Why

Elements initialized at `opacity: 0` waiting for a CSS scroll timeline stay permanently invisible on browsers without Scroll-Driven Animations support or when reduced motion disables animations.

## Rule

```css
@media (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) {
    .reveal {
      animation: fade-rise linear both;
      animation-timeline: view();
      animation-range: entry 0% cover 25%;
    }
  }
}
```

- Always style the un-gated base element in its readable resting state (`opacity: 1; transform: none;`).
- Prefer CSS Scroll-Driven Animations over JS scroll listeners when compositor-driven progress suffices.
