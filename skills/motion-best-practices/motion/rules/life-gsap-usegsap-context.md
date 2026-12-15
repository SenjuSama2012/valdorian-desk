# Scope and Revert GSAP Tweens and `ScrollTrigger` via `useGSAP()` or `gsap.context()`

Every GSAP tween, timeline, or `ScrollTrigger` created inside a UI component must run inside `useGSAP(..., { scope })` (in React) or an explicit `gsap.context(() => { ... }, container)` reverted on cleanup (`ctx.revert()`).

## Why

Unreverted GSAP tweens and `ScrollTrigger` pin spacers survive component unmounts and React StrictMode double-mounts, duplicating pins, fighting DOM nodes, and leaking listeners across route transitions.

## Rule

```tsx
useEffect(() => {
  const ctx = gsap.context(() => {
    gsap.from(".item", { y: 16, opacity: 0, duration: 0.24, ease: "power2.out" });
  }, containerRef);
  return () => ctx.revert();
}, []);
```

- In React projects using `@gsap/react`, prefer `useGSAP(() => { ... }, { scope: containerRef })` which manages context creation and `.revert()` automatically.
- Always pass a scoping container ref so selectors never bleed across sibling instances.
