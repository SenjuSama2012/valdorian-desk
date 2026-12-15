# Keep UI Code and Shaders CSP-Clean

Write client UI components, templates, and WebGL/shader integrations without requiring `'unsafe-eval'` or inline script execution.

## Why

Libraries or helpers that call `eval()`, `new Function()`, or string-argument `setTimeout`/`setInterval` force weakening the application's Content Security Policy, turning minor injection bugs into full script execution.

## Rule

- Never call `eval()`, `new Function()`, or pass strings to `setTimeout()` / `setInterval()`.
- Compile static GLSL shader strings directly via `gl.shaderSource` / `gl.compileShader` (no JS code generation) and avoid UI templating libraries that compile expressions with `new Function()`.
- Avoid inline `onclick="..."` / `javascript:` attributes in HTML; bind handlers in bundled module scripts.
- Server-side CSP directives and desktop webview CSP configs are governed by `skills/security-standards/SKILL.md`.
