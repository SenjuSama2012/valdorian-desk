---
name: desktop-os-nuances
description: Public-safe, opt-in desktop OS hardening & runtime nuances for Electron, Tauri, WebKitGTK, Wayland, Windows WebView2, and OS file watchers. Load only when designing, building, or reviewing desktop applications.
---

# Desktop OS Nuances (Tauri / Electron / WebKitGTK / WebView2)

Load this skill alongside `skills/security-standards/SKILL.md` and `skills/ui-ux-standards/SKILL.md` whenever working on native-shell desktop applications (Tauri, Electron, Qt/WebEngine, WebKitGTK, or Windows WebView2). Skip it for pure web or CLI repositories.

## 1. Tauri v2 Capability Scoping
- Always scope capabilities strictly to `"webviews": ["main"]` — **never** `"windows": ["main"]`.
- Scoping to `"windows": ["main"]` over-grants native IPC capabilities to every docked child webview hosted inside the main window.
- Pair this with concrete CSPs (never `csp: null`), removed scaffold defaults (`opener:default`, example `greet` commands), and `permissions: []` as the starting point (see `skills/security-standards/SKILL.md`).

## 2. Cross-OS Custom URI Schemes
- Custom protocol handlers (e.g., `app-media://`) must accept **exact host equality** only:
  - `host === "localhost" || host === "<scheme>.localhost"` (Windows WebView2 rewrites `<scheme>://localhost/...` to `http://<scheme>.localhost/...`).
  - **Never** use suffix or wildcard matching (`*.localhost`).
- Authorize every custom-protocol request strictly on the requesting webview label (e.g., `ctx.webview_label() == "main"`).

## 3. Linux WebKitGTK, Wayland & NVIDIA Traps
- **AT-SPI focused-input crash:** Never unmount a focused `<input>` synchronously inside an `Enter` + `blur` handler on WebKitGTK (can crash WebKit's AT-SPI accessibility bridge). Defer unmount/view-switch via `requestAnimationFrame`.
- **Transient Wayland `0x0` resizes:** Filter transient `0x0` resize events emitted during Wayland surface reconfiguration before persisting window geometry or laying out child webviews.
- **Fractional scaling & docked child webviews:** Calibrate docked child-webview bounds against live container/window inner dimensions (`window.innerWidth` / `window.innerHeight` + `getBoundingClientRect()` vs live `main_win.inner_size()`), never stale `size_request()` values.
- **Web-process crash recovery:** Attach throttled `web-process-terminated` recovery handlers to both the main webview and every docked child webview or companion window.
- **NVIDIA DMA-BUF ultrawide performance trap:**
  - **NEVER** force `WEBKIT_DISABLE_DMABUF_RENDERER=1` unconditionally on NVIDIA. On high-resolution / high-refresh displays (e.g., 5120×1440 @ 240Hz), disabling DMA-BUF forces multi-GB/s CPU `wl_shm` frame copies and makes the entire UI lag.
  - Keep GPU DMA-BUF enabled by default (setting `__NV_DISABLE_EXPLICIT_SYNC=1` before GTK/WebKit initializes when needed on proprietary NVIDIA Wayland drivers).
  - Offer an **opt-in** Linux Compatibility Mode flag/toggle (respecting any explicit user env override), and surface a crash-loop hint if `web-process-terminated` fires `>= 3` times within 30 seconds.
- **Ubuntu 24.04 CI runners:** Install `libayatana-appindicator3-dev` instead of `libappindicator3-dev` to avoid apt package conflicts in Linux desktop CI builds.

## 4. Safe OS File Watching (`inotify` / `notify`)
- Perform an explicit **non-recursive, non-symlink** directory walk with a bounded watch count cap (never blindly attach recursive watchers over arbitrary user trees).
- Handle `ENOSPC` (`inotify` watch exhaustion) gracefully with a clear user-facing fallback instead of panicking or silently dropping all updates.
- Ignore read-only `Access` events to prevent feedback loops and unnecessary wakeups.
