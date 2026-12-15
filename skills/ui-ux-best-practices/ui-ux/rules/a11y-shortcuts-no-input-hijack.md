# Never Hijack Typing with Single-Key Keyboard Shortcuts

Global keyboard shortcuts must never fire while the user is typing in an input, textarea, select, `contentEditable` element, or an input nested inside a Shadow DOM.

## Why

Pressing `j`, `k`, `/`, `Backspace`, or `Space` while typing a form answer or comment triggers destructive or jarring navigation if the listener checks only `event.target` without inspecting `composedPath()`.

## Rule

```ts
function isEditableTarget(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
  return path.some((node) => {
    if (!(node instanceof HTMLElement)) return false;
    const tag = node.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || node.isContentEditable;
  });
}
```

- Always guard single-character shortcuts with `if (isEditableTarget(event)) return;` (and check `event.isComposing` for IME users).
- Follow WCAG `2.1.4`: single-character shortcuts must be disableable, remappable, or active only when a specific widget has focus.
