# Guard View Transitions with Feature Detection, Reduced Motion, and Unique Names

Always feature-detect `document.startViewTransition`, bypass or soften transitions under `prefers-reduced-motion: reduce`, handle rejected `.ready`/`.finished` promises, and never leave duplicate `view-transition-name` values on screen simultaneously.

## Why

Calling `document.startViewTransition()` without feature detection crashes unsupported browsers; duplicate `view-transition-name` identifiers abort the entire transition silently; rapid route clicks throw `AbortError` if `.finished` is unhandled.

## Rule

```ts
export function transitionView(update: () => void | Promise<void>) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || typeof document.startViewTransition !== "function") {
    return Promise.resolve(update());
  }
  const vt = document.startViewTransition(update);
  return vt.finished.catch(() => {}); // ignore skipped/aborted rapid transitions
}
```

- Assign `view-transition-name` dynamically only to the actively transitioning element (or ensure globally unique IDs) and remove it afterward.
- Keep `::view-transition-old/new(*)` durations under `250ms` with `ease-out`.
