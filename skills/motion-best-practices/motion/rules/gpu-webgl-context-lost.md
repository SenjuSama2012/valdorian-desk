# Handle `webglcontextlost` and `webglcontextrestored` Gracefully

Every WebGL / WebGL2 canvas (raw WebGL, OGL, Three.js, or shader wrapper) must listen for `webglcontextlost` and `webglcontextrestored` and degrade cleanly to a CSS fallback when WebGL is unavailable or lost.

## Why

OS sleep/wake, GPU driver resets, Linux/Wayland compositor switches, or tab pressure can invalidate WebGL contexts at any time, leaving a blank black rectangle or uncaught `INVALID_OPERATION` flood if unhandled.

## Rule

- Attach `canvas.addEventListener("webglcontextlost", onLost)` calling `event.preventDefault()` and pausing the render loop.
- Attach `canvas.addEventListener("webglcontextrestored", onRestored)` to rebuild shaders/buffers/textures and resume rendering (or display the static CSS fallback surface cleanly).
- Always remove both listeners on unmount, and check for `null` context creation (`canvas.getContext("webgl2")`) to render a styled static CSS gradient/texture fallback with zero console errors.
