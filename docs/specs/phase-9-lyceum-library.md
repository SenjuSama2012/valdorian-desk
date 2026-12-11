# Phase 9 — Lyceum & Library Overhaul

## Fence

- **IS:**
  1. True in-app **Docked Browser** embedding (`Window::add_child`) on **Linux (WebKitGTK / Hyprland / Wayland), macOS, and Windows** for both **Lyceum Research Browser** and **Library Calibre-Web**, unifying Linux `"main"` window construction in `src-tauri/src/lib.rs`, fixing logical-coordinate sizing & alignment (`#145`), adding full Research Browser chrome (Back, Forward, Reload, Home, URL bar, user-editable Default Homepage defaulting to `https://grokipedia.com`, editable Quick-Bookmarks Strip, 1-click **Clip to Note**, **Pop Out / Re-dock**, and **Close**), and adding **Reload** + dedicated **Close** buttons on the Library Calibre-Web bar.
  2. **Lyceum Core Upgrades:** Draggable horizontal split-pane dividers + CodeMirror Live Preview task checkbox widgets + RW Daily Note dedupe + combined Desk + Vault search (`#128`), a debounced Rust OS **Vault Watcher** (`notify = "7"`, with `CC0-1.0` added to `deny.toml`) for the active mounted vault routing dirty-buffer external edits to `ProseCompareModal` (`#129`), and modular decomposition of `src/Writer.tsx` into focused sub-modules (`#127`).
  3. **Library Core Upgrades:** Polishing double-click book cards to open straight into `ReadingCarrel` (`#147`), automatic Book Cover Art extraction at import time (EPUB cover + PDF Page 1 thumbnail) plus hardened **Upload / Remove Cover** in the Book Dossier (`#146`), and the Library Phase 1 Polish Bundle (`#148`: 3-tier Pyramid Tier badge + 4Q dots on Active Stack cards, EPUB line-height & margin controls + per-chapter TOC mark counts + iframe selection clear, PDF Fit Width zoom preset, and idempotent X-Ray timer auto-log to Sitting Log).
- **IS NOT:**
  - Multi-tab native webview stacks inside the Research Browser (single active docked webview per slot with a Quick-Bookmarks Strip).
  - OPDS / Calibre-Web API 1-click download sync (`#149`), Full Syntopical Issue Matrix (`#150`), Knowledge Graph (`#132`), Marginalia Comment Cards (`#131`), or Librarian Hermes frontmatter pinning (`#130`) — all parked for Phase 9.2.
  - Syncing book cover images or raw `.epub`/`.pdf` files over E2EE `sync_outbox`.
  - Any SQLite schema migration or new `focus-core` `Store` verbs (zero `core/src/db/` schema bump required).

---

## 1. Track A — In-App Docked Browser (Linux / macOS / Windows) (`#145`)

### 1.1 Unified Main Window Setup (`src-tauri/src/lib.rs`)
1. Replace the Linux-only `WebviewWindowBuilder::new(app, "main", ...)` branch (`src-tauri/src/lib.rs:291-339`) so **all desktop platforms** (Linux, macOS, Windows) construct `"main"` with `tauri::window::WindowBuilder::new(app, "main")` and attach the primary `"main"` webview up front via `main_win.add_child(WebviewBuilder::new("main", WebviewUrl::default()).auto_resize(), LogicalPosition::new(0.0, 0.0), init_logical)?`, filtering `inner_size()` with `.filter(|s| s.width > 0.0 && s.height > 0.0)` before falling back to `LogicalSize::new(1440.0, 900.0)` (preventing `0x0` before Wayland initial configure).
   - Because `"main"` starts inside `GtkFixed` at startup (`wry 0.58.2`), opening a child webview later performs **zero runtime reparenting** of the main WebKitGTK widget.
2. Preserve the `#[cfg(target_os = "linux")]` `connect_web_process_terminated` crash-recovery handler by attaching it to the `"main"` `Webview` returned by `add_child` via `main_webview.with_webview(...)`.
3. Update `src-tauri/capabilities/default.json` to scope strictly to `"webviews": ["main"]` (omitting `"windows": ["main"]`) so docked child webviews (`"lyceum-research"`, `"library-calibre"`) never inherit the `default` capability from window `"main"`.
4. Fix the pre-existing `TypeId` mismatch in `src-tauri/src/calibre_browser.rs:84-95`: change `handle.try_state::<LibraryAdlerStore>()` to `handle.try_state::<Arc<LibraryAdlerStore>>()` (matching `app.manage(adler_store)` in `lib.rs:227`) so Calibre-Web live navigation validation and same-origin redirects work.
5. Update the stale comment above `lib.rs:291` to document the unified multi-webview startup.

### 1.2 Rust Docked Webview Seam (`src-tauri/src/docked_webview.rs`)
1. **Enable Linux `add_child`:** Remove both `#[cfg(not(target_os = "linux"))]` gates in `src-tauri/src/docked_webview.rs` (`use tauri::WebviewBuilder;` and the `add_child` block).
2. **Deterministic Mode Precedence (`open`):**
   - **When `force_window == true` (Pop Out):** Close any existing child webview (`spec.child_label`), then reuse or create the companion window (`spec.window_label`), returning `Ok("window")`.
   - **When `force_window == false` (Docked):**
     1. First check if `spec.child_label` already exists; if so, update bounds (via `normalize_bounds`), show, navigate, close any stale `spec.window_label`, and return `Ok("embedded")`.
     2. Otherwise, if `valid_bounds(bounds)` and `app.get_window("main")` exists, attempt `main_win.add_child(...)` with `normalize_bounds(bounds)`. On `Ok(_)`, close any stale `spec.window_label` (so docked and companion windows never coexist) and return `Ok("embedded")`.
     3. Only if `add_child` returns `Err(_)` (or bounds are invalid), fall back to reusing/creating `spec.window_label` and return `Ok("window")`.
3. **Bounds Validation & Logical-Coordinate Clamping (`#145`):**
   - Run `valid_bounds(bounds)` **first** (finite numbers and `width > 10.0 && height > 10.0`).
   - Then `normalize_bounds(bounds)` clamps `x = bounds.x.max(0.0).round()`, `y = bounds.y.max(0.0).round()`, `width = bounds.width.floor().max(11.0)`, `height = bounds.height.floor().max(11.0)` and passes `LogicalPosition` / `LogicalSize` to both `add_child` and `set_bounds` (including the existing-child branch in `open`).
4. **History & Reload Navigation (`navigate_action`):**
   - Add `pub(crate) fn navigate_action(app: &AppHandle, child_label: &str, window_label: &str, action: &str) -> Result<(), String>` accepting strictly `"back"`, `"forward"`, or `"reload"` (any other value returns `Err("Unsupported browser navigation action.".to_string())`).
   - Target resolution: check `app.get_webview(child_label)` first, then `app.get_webview_window(window_label)` (for popped-out windows). If neither exists, return `Ok(())` (no-op).
   - `"reload"` calls `target.reload()`.
   - `"back"` / `"forward"` on `#[cfg(target_os = "linux")]` calls `target.with_webview(|wv| { use webkit2gtk::WebViewExt; ... })` (`go_back()` / `go_forward()`); on non-Linux targets calls `target.eval("window.history.back()")` / `target.eval("window.history.forward()")`.
   - Return fixed generic error strings on WRY failure (never format raw internal errors or paths).
5. **IPC & `DeskHost` Wiring:**
   - Update `research_browser::open_research_browser` and `commands::lyceum::research_browser_open` to accept `force_window: Option<bool>`.
   - Add `research_browser::navigate_research_browser` + `commands::lyceum::research_browser_nav(app, action, app_lock)` and `calibre_browser::navigate_calibre_browser` + `commands::library::calibre_browser_nav(app, action, app_lock)`, both guarded by `app_lock.require_unlocked()?` and registered in `src-tauri/src/lib.rs`.
   - Update `DeskHost` (`src/desk/{client,tauriAdapter,previewAdapter}.ts`):
     - `researchBrowserOpen(url, x, y, width, height, forceWindow?: boolean): Promise<ResearchBrowserMode>`
     - `researchBrowserNav(action: "back" | "forward" | "reload"): Promise<void>`
     - `calibreBrowserNav(action: "back" | "forward" | "reload"): Promise<void>`

### 1.3 Glass Dock Controller (`src/components/EmbeddedWebviewDock.tsx`)
1. Pass `forceWindow` through `createWebviewController.open()` for both `"research"` and `"calibre"` slots.
2. **Prevent Pop-Out Auto-Redock Loop:** Call `syncExternalUrl(url)` when `research-url` events arrive (updating `lastOpenedUrl` so the `useEffect` `ctrl.getLastOpenedUrl() === safeUrl` guard suppresses echo). When `url` changes externally via toolbar controls (`Proxy`/`LAN` toggle, Home, Bookmark, URL bar) while `ctrl.getMode() === "window"`, call `ctrl.open(safeUrl, ctrl.getMode() === "window")` (and `openResearchUrl` passes `researchMode === "window"`) so companion-window navigation stays in companion mode until the user explicitly clicks **Re-dock** (`openNow(url, false)`) or **Close**.
3. **Pixel-Locked Bounds Sync:**
   - Observe `dockRef.current` with `ResizeObserver`, listen to `window.resize` and capturing `window.scroll` (throttled via `requestAnimationFrame`), AND accept an optional `layoutEpoch?: number` prop on `useEmbeddedWebview` (bumped by the parent when sidebars collapse, banners toggle, or split dividers move) so pure `(x, y)` shifts without width/height changes immediately sync bounds.
   - Automatically hide the child webview whenever `useWebviewOcclusionCount() > 0`.

### 1.4 Research Browser Chrome, Homepage & Quick-Bookmarks (`src/lyceum/ResearchBrowserPane.tsx`)
1. **Shared Research URL Validator (`src/desk/urlGuard.ts`):**
   - Add `validateResearchUrl(raw: string): string | null` mirroring Rust `src-tauri/src/research_browser.rs:12-64`: rejects control chars, non-`http:`/`https:` schemes (checked *before* any bare-domain `https://` prefixing), embedded credentials (`@`/userinfo), `localhost`/`*.localhost`/trailing-dot `localhost.`, IPv4 loopback/unspecified/link-local/multicast/broadcast, and IPv6 loopback/unspecified/link-local/multicast/IPv4-mapped equivalents. Keep `isBlockedIpv4` / `isBlockedIpv6` untouched for `validateHermesGatewayUrl` (which intentionally permits local Hermes loopback); add dedicated `isBlockedResearchIpv4` / `isBlockedResearchIpv6` helpers.
   - Add `normalizeResearchInputUrl(raw: string): string | null`: if `raw.trim()` contains `://` or starts with a scheme (`^[a-zA-Z][a-zA-Z0-9+.-]*:`), validate directly via `validateResearchUrl`; otherwise prepend `https://` and validate via `validateResearchUrl`.
2. **Preferences & Bookmarks (`localStorage` key `valdorian.lyceum.researchPrefs.v1`):**
   - Strict parser rejecting `__proto__`/`constructor`/`prototype`, capping `label` (`<= 64` chars), `url` (`<= 2048` chars), and `bookmarks` (`<= 24` unique normalized URLs with deduplicated IDs). Invalid `homepage` falls back individually to `"https://grokipedia.com"`; invalid individual bookmarks are dropped rather than wiping valid entries.
   - Default `homepage`: `"https://grokipedia.com"`.
   - Starter `bookmarks`: `Grokipedia` (`https://grokipedia.com`), `Stanford Enc. Philosophy` (`https://plato.stanford.edu`), `Google Scholar` (`https://scholar.google.com`).
3. **Toolbar Controls:**
   - **Back**, **Forward**, **Reload**, **Home** (navigates to `prefs.homepage`).
   - **URL Bar** (`Enter` validates via `normalizeResearchInputUrl` and navigates; shows inline/toast error on blocked URL).
   - **Clip to Note** (reuses existing `editorRefs.current.get(activePane.id)?.insertAtCursor(...)` seam from `Writer.tsx:1710-1726`): escapes `[` and `]` in the label, percent-encodes `(`, `)`, and whitespace in the URL, inserts `\n- [hostname](escapedUrl)` into the active editable pane, and shows a toast. Disabled with tooltip when no writable note is open, active vault is read-only, or active pane is in `"read"` mode.
   - **Settings Popover** (`role="dialog"`, `aria-modal="true"`, registered with `useDismissLayer("lyceum-research-prefs", DISMISS_PRIORITY.contextMenu, open, onClose, { occludesWebview: true })`): edit & save `homepage`, **Reset Homepage** (resets `homepage` only to `https://grokipedia.com`), and add/remove bookmarks.
   - **Pop Out / Re-dock Toggle:** Shows **Pop Out** when `mode === "embedded"` (`openNow(url, true)`) and **Re-dock** when `mode === "window"` (`openNow(url, false)`).
   - **Close** button (`closeNow()` + `setResearchOpen(false)`).
4. **Quick-Bookmarks Strip:** Single-row `overflow-x-auto` bar below the URL bar with clickable bookmark pills, per-pill remove `×`, and `+ Pin Current` (derives label from `hostname.replace(/^www\./, "")`, deduplicates by normalized URL, disabled with tooltip at 24 bookmarks).

---

## 2. Track B — Lyceum Core Upgrades (`#127`, `#128`, `#129`)

### 2.1 Modular Decomposition of `src/Writer.tsx` (`#127`)
Decompose `src/Writer.tsx` (~2,214 lines) into focused sub-modules under `src/lyceum/` while keeping `createLyceumWorkspace` (`src/lyceum/lyceumWorkspace.ts`) and all keyboard shortcuts intact:
- `src/lyceum/ResearchBrowserPane.tsx` — Research Browser chrome, homepage/bookmarks prefs, and docked viewport.
- `src/lyceum/LyceumSidebar.tsx` — Vault selector, folder tree, Desk Drafts list, Daily Note button, and the **Sidebar Combined Search** tab (`Ctrl+Shift+F`).
- `src/lyceum/LyceumToolbar.tsx` — Global Studio Bar (Sidebar toggle, Split toggle, Research Browser toggle, Outline toggle, Vault mount button).
- `src/lyceum/LyceumEditorPanes.tsx` — Multi-pane (`1`–`3` panes) workspace container, per-pane header (`Live` / `Read` / `Source` modes, inline Push-to-Board bar, Export), and draggable vertical split dividers.
- `src/lyceum/LyceumInspectorRail.tsx` — Right Outline / Backlinks / Properties rail.
- `src/lyceum/LyceumModals.tsx` — Quick Switcher (`Ctrl+O`) and Mount Vault modal with consistent theme/Custodes modal framing (all registering `useDismissLayer` with `{ occludesWebview: true }`).
- `src/Writer.tsx` becomes a clean room coordinator (`< 650` lines) wiring `createLyceumWorkspace` (`useSyncExternalStore`), split ratios, `useEmbeddedWebview`, Vault Watcher events, and the 6 extracted sub-modules.

### 2.2 Split-Pane Resize, Live Preview Checkboxes & Combined Search (`#128`)
1. **Draggable Vertical Split Dividers:**
   - **Editor Panes (`2` or `3` open):** Pointer-capture vertical resize handle (`role="separator"`, `aria-orientation="vertical"`, `tabIndex={0}`, `ArrowLeft`/`ArrowRight` in 2% steps) between adjacent editor panes, storing normalized per-pane weights (`number[]` summing to `100`, min `25%` per pane; for 2 panes default `45 / 55` on Wiki/Co-Author split or `50 / 50` on regular Split; for 3 panes default `33.3 / 33.3 / 33.4`), persisted in `localStorage` (`valdorian.lyceum.splitRatios.v1`).
   - **Research Browser Pane (independent):** Pointer-capture vertical resize handle on the left edge of `ResearchBrowserPane`, clamping width between `300px` and `65%` of workspace width (default `460px`), persisted in `localStorage` (`valdorian.lyceum.researchWidthPx.v1`), bumping `layoutEpoch` via `requestAnimationFrame` while dragging so the docked child webview tracks smoothly.
2. **CodeMirror Live Preview Task Checkboxes (`src/lyceum/CodeMirrorEditor.tsx`):**
   - In Live Preview (`"live"`) mode, replace the `[ ]` / `[x]` / `[X]` token of task list items (matching `^\s*[-*+]\s+\[([ xX])\]\s+`, skipping lines inside fenced code blocks checked via `syntaxTree(view.state)` from `@codemirror/lang-markdown` so fences opened above `visibleRanges` are respected, and skipping the active cursor line) with a `WidgetType` rendering `<input type="checkbox">`.
   - Implement `ignoreEvent()` / `mousedown` `event.preventDefault()` on the checkbox widget so clicking does **not** move the cursor onto that line and destroy the widget before toggling.
   - Toggling dispatches a single atomic CodeMirror transaction replacing `[ ]` ↔ `[x]`. When `readOnly` is `true`, render the checkbox `disabled` and ignore clicks.
3. **RW Vault Daily Note Dedupe & Combined Desk + Vault Search:**
   - **Daily Note Dedupe:** Ensure `vaultFiles[activeVaultId]` is loaded before creating; check case-insensitive `Daily/YYYY-MM-DD.md` first, then `YYYY-MM-DD.md` at vault root. If found, open the existing file. If not found, create inside `Daily/YYYY-MM-DD.md` when a `Daily` folder exists in the vault, otherwise `YYYY-MM-DD.md` at root.
   - **Combined Search (`Ctrl+Shift+F` → Sidebar Search tab):** Queries both Desk Drafts (matching in-memory open dirty buffers + `listDrafts(query)`) and mounted vault(s) (`vaultSearchFiles(activeVaultId, query)` when a vault is active, or across all mounted vaults when `activeVaultId === "desk"`), displaying grouped results with `Desk Draft` vs `Vault` badges and click-to-open.

### 2.3 Live OS Vault Watcher & Conflict Resolver (`#129`)
1. **Supply Chain & Dependency (`src-tauri/Cargo.toml`, `deny.toml`):**
   - Add `notify = "7"` to `src-tauri/Cargo.toml` and add `"CC0-1.0"` to the `[licenses] allow` list in `deny.toml` (public-domain permissive, alongside `"Unlicense"`).
2. **Rust Watcher (`src-tauri/src/vault_watcher.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/commands/{lyceum,auth}.rs`):**
   - Manage `VaultWatcherState` via `app.manage(VaultWatcherState::new())` in `src-tauri/src/lib.rs`.
   - `vault_watch_start(app, registry, watcher, app_lock, vault_id)` — guarded by `app_lock.require_unlocked()?`, resolves `vault_id` strictly through `VaultRegistry::get(&vault_id)` (never accepts raw OS paths), and re-verifies `vault.root_path` via `symlink_metadata` (must be a non-symlink directory) at watch-start time.
   - **Safe Directory Walk & Event Filtering (reusing `pub(crate)` `is_skipped_segment` & `is_markdown_path` from `src-tauri/src/vaults.rs`):**
     - Track active watched directories in a `HashSet<PathBuf>` capped at `2,000` entries across both initial walk and dynamically created subdirectories (removing/unwatching entries on directory removal). Register `RecursiveMode::NonRecursive` watches on `canonical_root` and each non-hidden, non-symlink descendant directory (skipping `.`-prefixed dirs and `node_modules`; on `ENOSPC` / watcher init error, log a redacted warning and return a fixed generic error `"Could not watch vault folder for external changes."` — never format raw `notify::Error` paths).
     - Ignore `EventKind::Access` and non-content metadata events; handle only `Create`, `Modify(Data|Name|Any)`, and `Remove`.
     - For every event path: strip `canonical_root` prefix, reject any path containing `..`, hidden segments, or `node_modules`, verify every **existing ancestor component AND the leaf itself** (when `symlink_metadata` succeeds; `ErrorKind::NotFound` is allowed only for deleted/renamed entries) is not a symlink, and accept `.md` files (or directory create/remove events, which set `overflow = true` and bounded-walk newly created safe non-symlink subdirectories within the 2,000-watch cap).
     - Debounce events over `250ms` in a bounded pending set (`MAX_PENDING_PATHS = 256`; if exceeded, set `overflow = true`).
     - Immediately before emitting `desk://vault-changed` `{ vaultId, changedRelPaths, overflow }` (with `changedRelPaths` capped at 64 entries and `overflow: true` whenever >64 or a directory changed), re-check **both** the watcher's cancellation flag AND `!app_lock.is_locked()`.
   - `vault_watch_stop(watcher)` — stops the active watcher **without** requiring `app_lock.require_unlocked()` (matching `research_browser_close`).
   - Inject `watcher: tauri::State<'_, VaultWatcherState>` into `vault_unmount` (stops if `vault_id` matches) and `local_lock_lock_now` (stops unconditionally).
3. **Glass Integration (`src/desk/{types,eventBus,client,tauriAdapter,previewAdapter}.ts`, `src/lyceum/lyceumWorkspace.ts`):**
   - Add `vaultWatchStart(vaultId: string)` and `vaultWatchStop()` to `DeskHost`, and `"vault-changed": { vaultId: string; changedRelPaths: string[]; overflow: boolean }` to `DeskHostEvents` + `eventBus.ts`.
   - `Writer.tsx` starts watching the active mounted vault on mount/vault-switch/unlock (`auth-updated`) and calls `vaultWatchStop()` on unmount or switch to `"desk"`.
   - On `vault-changed` for `activeVaultId`:
     - Refresh the vault file tree (`vaultListFiles`).
     - Inspect all open `vault:${vaultId}:*` buffers in `state.buffers` whose `relPath` is in `changedRelPaths` (or all open buffers for that vault when `overflow === true`).
     - Skip any buffer currently in `inFlightSaves` (prevents self-save echo race before `buf.mtimeMs` updates).
     - Re-read via `vaultReadNote`, then **after `await` resolves**, re-fetch `latestBuf = state.buffers[key]` and re-check that the buffer is still open for the active vault and not in `inFlightSaves`:
       - If `vaultReadNote` fails (file deleted/renamed externally): if `latestBuf.dirty`, keep the user's unsaved buffer and show a warning toast (`"This note was moved or removed on disk; your unsaved edits are still open."`); if `!latestBuf.dirty`, set `detached: true` (new optional flag on `DocBuffer`) with an info toast.
       - If `disk.mtimeMs === latestBuf.mtimeMs`, ignore (self-save echo).
       - If `!latestBuf.dirty`, parse via `parseFrontmatter(disk.body)` and update `body`, `rawFrontmatter`, `properties`, `mtimeMs`, and `detached: false` in place (zero duplicated YAML frontmatter) with a subtle info toast (`"Updated from disk"`).
       - If `latestBuf.dirty`, preserve the local buffer and open `ProseCompareModal` (`useDismissLayer(..., { occludesWebview: true })`) comparing local edits vs external disk version.

---

## 3. Track C — Library Core Upgrades (`#146`, `#147`, `#148`)

### 3.1 Double-Click Book Cards to Open Directly in Reading Carrel (`#147`)
- `src/library/AthenaeumHall.tsx` already wires `onDoubleClick={() => onOpenCarrel(book.id)}` on On-the-Desk (`L433`) and Shelf Grid (`L558`).
- Complete `#147` by adding clear hover tooltips (`title="Double-click to open in Reading Carrel"`), calling `event.stopPropagation()` in `onDoubleClick` on inner card action buttons (e.g., Pin/Unpin, Resume in Carrel) so rapid clicks never trigger accidental Carrel opens, and ensuring keyboard `Enter` on the card's primary Open button opens `ReadingCarrel`.

### 3.2 Book Cover Art Auto-Extraction & Hardened Custom Cover Upload (`#146`)
1. **Unified Safe Cover Module (`src/library/coverUtils.ts`):**
   - Consolidate all cover validation and extraction inside the existing `src/library/coverUtils.ts` (shared by `Reader.tsx`, `AthenaeumHall.tsx`, and `LocalBookViewer.tsx` — zero duplicate module).
   - **Image Guardrails:** Add `validateCoverImageBytes(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null` checking `bytes.byteLength > 0 && bytes.byteLength <= 5 * 1024 * 1024` AND exact leading magic bytes (`PNG: 89 50 4E 47`, `JPEG: FF D8 FF`, `WebP: RIFF....WEBP`). Reject SVG/HTML/oversized payloads, construct a MIME-safe `new Blob([bytes], { type: detectedMime })`, and enforce decoded dimensions `<= 4096 × 4096` inside `resizeImageSourceToCoverDataUrl` so both EPUB extraction and custom cover upload share identical decompression-bomb protection.
   - **EPUB Extraction (`extractBookCoverDataUrl`):** Opens bytes with `epubjs`, resolves cover URL strictly if it is a `blob:` URL (never fetches external `http:`/`https:` URLs from untrusted OPFs), reads `blob:` bytes, validates via `validateCoverImageBytes`, resizes via `resizeImageSourceToCoverDataUrl` (`<= 200 KiB` JPEG), and calls `book.destroy()` in `finally` and on a 10s timeout.
   - **PDF Page 1 Extraction (`extractBookCoverDataUrl`):** Opens bytes with `pdfjs-dist`, computes dynamic render scale `Math.min(0.6, 1024 / Math.max(vp1.width, vp1.height))` so canvas width/height never exceed `1024px` (preventing MediaBox OOM), encodes via `resizeCanvasToCoverDataUrl` (`<= 200 KiB` JPEG), and cancels `renderTask` + calls `pdfDoc.destroy()` in `finally` and on a 10s timeout.
2. **Import-Time Auto-Extraction (`src/Reader.tsx`):**
   - Right after `addBookWithSource` succeeds in `handleImportLocalBook` for `.epub` or `.pdf`, asynchronously fetch bytes via `desk.readBookFile(created.id)`, run `extractBookCoverDataUrl(bytes, created.sourceKind)`, and if a non-empty `dataUrl` is produced, re-verify the book still exists in `booksRef.current` AND its current `latestAdlerRef.current[created.id]?.coverDataUrl` is still empty, then persist via `updateBookAdler(created.id, (prev) => prev.coverDataUrl ? prev : { ...prev, coverDataUrl })` (zero lost-update or zombie-sidecar races).
3. **Hardened Custom Cover Upload (`src/library/AthenaeumHall.tsx`):**
   - Harden the existing Cover upload handler (`AthenaeumHall.tsx:688-737`) with `validateCoverImageBytes` (`<= 5 MiB` + PNG/JPEG/WebP magic bytes) before calling `resizeImageSourceToCoverDataUrl`, show clear `"Upload Cover"` / `"Remove Cover"` labels, and require an inline confirmation step before removing an existing cover.

### 3.3 Library Phase 1 Polish Bundle (`#148`)
1. **Active Stack Cards (`src/library/AthenaeumHall.tsx`):** Display each book's **3-tier Pyramid Tier badge** (`Skim` / `One-Read` / `Inexhaustible`, matching `PyramidTier` in `src/desk/types.ts:429`) and **4Q progress dots** (4 positional dots for `q1`–`q4`, filled when non-empty, with accessible `aria-label="X of 4 Adler questions answered"`).
2. **Calibre-Web Toolbar (`src/library/ReadingCarrel.tsx`):** Add **Reload** (calls `host.calibreBrowserNav("reload")`), **Pop Out / Re-dock** toggle, and a dedicated **Close** button (switches `sourceMode` back to `"local"`, cleanly closing the docked Calibre-Web webview via `useEmbeddedWebview` without leaving the room).
3. **EPUB & PDF Reader Ergonomics (`src/library/LocalBookViewer.tsx`):**
   - **EPUB Typography Controls** (persisted under `valdorian.library.epubTypography.v1`): Line Height (`compact: 1.45`, `normal: 1.7`, `relaxed: 2.0`) and Page Margins (`narrow: "16px"`, `medium: "36px"`, `wide: "64px"`), applied live to the `epubjs` rendition theme.
   - **Per-Chapter TOC Mark Counts:** Resolve each `highlightLocations` `epubcfi(...)` to its spine `href` (stripping `#fragment` and matching against `TocEntry.href`) using `epubjs` spine lookup, rendering a count pill next to each TOC chapter with `>= 1` mark.
   - **EPUB Selection Clear:** Clear the EPUB iframe window selection (`iframeWin?.getSelection()?.removeAllRanges()`) whenever the user clicks **Clear**, **Save Quote**, **Mark Term**, **Ask Raphael**, or **Ask Luminous** on `FloatingSelectionBar`.
   - **PDF `Fit Width` Preset:** Add a sticky **Fit Width** toggle button alongside `-` / `+` zoom controls that computes `scale = clamp((containerWidth - 32) / pageViewport1.width, 0.5, 3.0)` and recomputes on container resize (clicking `-` or `+` exits `Fit Width` back to manual zoom).
4. **X-Ray Timer Auto-Log (`src/library/AdlerStudyRail.tsx`):**
   - Bind the 15-minute X-Ray timer to `book.id` (resetting timer state if `book.id` changes) and guard logging with a one-shot `loggedRunRef` so auto-finish and manual **Finish & Log** (enabled once elapsed `>= 1` minute) can never double-log.
   - Check `adler.sittings.length >= 200` (`MAX_SITTINGS`) *before* calling `onUpdateAdler` (never calling `pushToast` inside a state updater; show a clean toast if full), then persist via `onUpdateAdler` (never raw `libraryAdlerSaveBook`) **prepending** newest-first (`[newSitting, ...cur.sittings]`, matching existing `AdlerStudyRail.tsx:1201-1210`) `{ id: crypto.randomUUID(), date: isoDate(new Date()), minutes: Math.max(1, Math.round(elapsedSeconds / 60)), recall: "X-Ray inspectional sitting", adlerLevel: "inspectional" }` (reusing `isoDate` from `src/calendar/calendarModel.ts`), resetting the timer to `15:00`, and showing a confirmation toast.

---

## 4. UI Surface Contract (per `skills/ui-ux-standards/SKILL.md`)

- **Layout Hierarchy:**
  - **Lyceum (`Writer.tsx`):** Left collapsible `LyceumSidebar` (Vaults, Tree, Drafts, Combined Search) + center `LyceumEditorPanes` (1–3 panes with draggable vertical split dividers) + optional docked `ResearchBrowserPane` (resizable width, 2-row chrome: Nav/URL/Actions + Quick-Bookmarks Strip + native webview dock) + optional `LyceumInspectorRail`.
  - **Library (`AthenaeumHall.tsx` / `ReadingCarrel.tsx`):** Athenaeum Hall displays cover thumbnails, 3-tier Pyramid badges, 4Q positional dots, single-click Dossier preview (Upload/Remove Cover), and double-click to open `ReadingCarrel`. `ReadingCarrel` hosts `LocalBookViewer` (EPUB/PDF/MD with typography/Fit Width/TOC counts) or the docked Calibre-Web bar (Proxy/LAN, Reload, Pop Out/Re-dock, Close) alongside `AdlerStudyRail`.
- **Interactive States:** Explicit loading, empty, and redacted error states across Research Browser, Combined Search, Vault Watcher, Cover Upload, and X-Ray Timer. Destructive actions (Remove Cover, overwriting external conflict in `ProseCompareModal`) require explicit confirmation.
- **Keyboard, Focus & Occlusion Compliance:** Every modal and popover (`ResearchBrowserPane` settings, `LyceumModals`, `ProseCompareModal`) uses `role="dialog"`, `aria-modal="true"`, `Esc` dismissal, and `useDismissLayer(..., { occludesWebview: true })`. Split dividers support `ArrowLeft`/`ArrowRight` with visible focus rings. All colors use semantic Tailwind tokens; narrow viewports (`<= 640px`) wrap toolbars (`flex-wrap`) and scroll bookmarks (`overflow-x-auto`) without page horizontal overflow.

---

## 5. Trust & Privacy Boundary (per `skills/security-standards/SKILL.md`)

1. **Docked Child Webviews:** Zero Tauri IPC capabilities on external webviews; live `on_navigation` SSRF validation (`http://`/`https://` only, blocking userinfo/loopback/link-local/unspecified/multicast/broadcast/IPv4-mapped IPv6 in Research Browser; strict configured origin allowlist in Calibre-Web); `NewWindowResponse::Deny` (with same-origin in-place redirect only for Calibre-Web); `strip_userinfo` on all URL events; `sanitizeWebviewError` on all UI errors; `app_lock.require_unlocked()?` on open/nav/bounds/visible commands; immediate close on app lock.
2. **OS Vault Watcher:** Opaque `vault_id` resolved only via `VaultRegistry`; `RecursiveMode::NonRecursive` directory walk skipping hidden/system/symlinked directories; ancestor-component symlink verification on delete/rename events; `EventKind::Access` excluded; bounded debounce set (`256`); `!app_lock.is_locked()` re-checked before every `desk://vault-changed` emit; only repo-relative paths emitted; fixed generic error strings (never raw `notify::Error` OS paths).
3. **Cover Art Extraction & Upload:** `book_id`-keyed reads via `library_files::read_validated_book_bytes`; `blob:`-only EPUB cover bytes; `<= 5 MiB` + PNG/JPEG/WebP magic-byte verification + `<= 4096px` EPUB / `<= 1024px` PDF canvas caps; `book.destroy()` / `pdfDoc.destroy()` cleanup on timeout/finally; server-side `LibraryAdlerStore` `200 KiB` MIME re-validation.
4. **Supply Chain:** `notify = "7"` (`CC0-1.0` explicitly added to `deny.toml`) verified via `cargo deny check advisories bans licenses sources` and `node scripts/pre-push-leak-check.mjs --full-tree --check-identity`.

---

## 6. Verification & Acceptance Criteria

- [ ] **Rust (`src-tauri`):**
  - Unit tests in `docked_webview.rs` verifying `valid_bounds`, `normalize_bounds`, `strip_userinfo`, and `navigate_action` allowlist rejection.
  - Unit tests in `vault_watcher.rs` verifying `EventKind::Access` exclusion, hidden/system/symlinked directory skipping, ancestor symlink check on deleted `.md` files, 250ms debounce + overflow flag, and lock-state emission suppression.
  - `cargo test --manifest-path src-tauri/Cargo.toml --lib -- --skip dry_run_local_capabilities` passes with 0 failures and 0 warnings; `cargo test --manifest-path core/Cargo.toml` passes with 0 failures.
- [ ] **Glass (`src/`):**
  - Unit tests for `EmbeddedWebviewDock` (`forceWindow` passthrough, no auto-redock when `mode === "window"`, `layoutEpoch` bounds sync, occlusion hiding).
  - Unit tests for `validateResearchUrl` / `normalizeResearchInputUrl` (SSRF blocklist + scheme-before-prefix check) and `ResearchBrowserPane` prefs (default `https://grokipedia.com`, cap-24, prototype-pollution guard).
  - Unit tests for `coverExtractor` (`validateCoverImageBytes` magic bytes + 5 MiB cap + dynamic PDF scale cap).
  - Unit tests for `lyceumWorkspace` external `vault-changed` handling (clean reload with `parseFrontmatter`, `inFlightSaves` echo suppression, dirty `ProseCompareModal` trigger, external delete warning, `overflow: true` fan-out).
  - `bun test` passes with 0 failures; `bun run build` (`tsc && vite build`) passes with 0 errors.
- [ ] **Security & Supply Chain:**
  - `cargo deny check advisories bans licenses sources --manifest-path src-tauri/Cargo.toml` passes cleanly.
  - `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` passes with `0 findings`.
