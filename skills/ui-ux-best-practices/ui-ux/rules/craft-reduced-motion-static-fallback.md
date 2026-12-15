# Provide Static `prefers-reduced-motion` Visual Fallbacks

Even on interfaces with minimal CSS transitions or hover micro-interactions, respect `@media (prefers-reduced-motion: reduce)` with clean static or instant state transitions.

## Why

Users with vestibular disorders enable OS-level Reduce Motion globally; abrupt disables that remove opacity/visibility updates entirely can accidentally hide UI state changes if fallback styling is not intentional.

## Rule

- When `prefers-reduced-motion: reduce` is active, replace spatial travel (`translate`, `scale` zooms, parallax, smooth scroll) with immediate state changes or brief subtle opacity/color transitions while preserving clear visual feedback (focus rings, borders, active tints).
- Avoid auto-scrolling `scroll-behavior: smooth` when `prefers-reduced-motion: reduce` is enabled.
- All animation curves, springs, `requestAnimationFrame` loops, scroll choreography, View Transitions, and WebGL/GPU shader lifecycles are governed by `skills/motion-best-practices/SKILL.md`.
