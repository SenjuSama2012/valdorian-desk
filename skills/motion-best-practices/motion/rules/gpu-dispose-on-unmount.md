# Dispose GPU Geometries, Materials, Textures, Render Targets, and Contexts on Unmount

Every WebGL / Three.js / OGL / `@paper-design/shaders-react` surface must explicitly dispose all allocated GPU resources on unmount.

## Why

JavaScript garbage collection does **not** promptly free GPU buffers, textures, or shader programs, and Chromium enforces a hard ~16 active WebGL contexts per page — leaking contexts across navigation or StrictMode remounts breaks all subsequent canvases.

## Rule

- On unmount: cancel `rAF`, disconnect observers, `.dispose()` all geometries, materials, textures, framebuffers/render targets, and call `renderer.dispose()` (or delete GL buffers/programs/textures explicitly in raw WebGL/OGL).
- Keep active WebGL canvases sparse (prefer 1–2 per viewport; never mount an individual WebGL context inside every card of a list).
- Verify context cleanup across repeated route mount/unmount cycles with zero `WARNING: Too many active WebGL contexts` console messages.
