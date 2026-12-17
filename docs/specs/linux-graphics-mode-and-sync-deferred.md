# Spec: Linux Hybrid-GPU Graphics Mode, Sync Deferred Column Fix & AppImage Restart Hygiene (#144 / #111)

- **Origin:** Forgejo `#144` (*Laptop: Desk paints, then freezes, and sync reports success while column events stay stuck*) + Forgejo `#111` verification (*Forgejo supply-chain check passes when cargo-deny is missing* — already landed on `main` in `.forgejo/workflows/security.yml`).

---

## 1. Problem Summary & Goals

1. **Hybrid AMD/Intel + NVIDIA Wayland Freeze (`#144` §1):**
   On hybrid Linux laptops (e.g. ASUS ROG Strix G713IM with AMD Renoir iGPU driving `eDP-1` and NVIDIA RTX 3060 Mobile driver loaded), WebKitGTK 4.1's Wayland DMA-BUF renderer paints one frame and silently deadlocks (no crash, all processes idle in `poll`). Enabling `WEBKIT_DISABLE_DMABUF_RENDERER=1` unfreezes the app but forces CPU frame copies and causes UI lag. Verified on the live laptop: launching with `GDK_BACKEND=x11` (XWayland GPU) completely avoids the Wayland DMA-BUF deadlock while preserving full GPU acceleration.
   - **Goal:** Replace the single on/off `disable_dmabuf` toggle with a **Linux Graphics Mode** selector (`auto`, `wayland`, `x11`, `software`) across `main.rs`, Settings → Diagnostics, Crash Reporter, and the System Tray. `auto` detects hybrid NVIDIA + AMD/Intel Linux systems via `/sys/class/drm` and defaults to `x11` (XWayland GPU) while single-GPU desktops remain on native Wayland DMA-BUF. When `software` mode is active, apply automatic Low-FX CSS (`data-perf="compat"`) in `src/styles/globals.css` so CPU rendering stays responsive.

2. **Stuck `board_card_event` Column Rows & Misleading `"Synced"` Status (`#144` §2):**
   `core/src/db/cards.rs` writes `board_card_events` with `field = "column"` using numeric column IDs in `move_board_card` (line 276) **and** plain column names (`"Backlog"`, `"Done"`) in `move_board_card_to_board` (line 346) and `place_board_card_with_assignees` (line 797). `sync_codec.rs` translates numeric IDs to `board_columns.sync_id` (UUIDs or seeded `seed:col:*` IDs) and passes non-numeric names through verbatim. `apply_board_card_event` in `core/src/db/sync.rs` (lines 1528–1565) requires every non-empty `field = "column"` value to match `board_columns.sync_id`, permanently trapping plain-name rows in `sync_deferred` while `SyncStatusDto` omits `deferred_count` and the footer still displays `"Synced"`.
   - **Goal:** Fix `apply_board_card_event` so `board_columns.sync_id` values (UUIDs and `seed:col:*` seeded IDs) still resolve/defer properly while plain display names are accepted directly (draining all stuck rows automatically on next sync). Expose `deferred_count` and `deferred_notice` on `SyncStatusDto` so `SyncWidget` and Settings (`AccountSecuritySection`) never show a clean `"Synced"` while rows remain deferred.

3. **AppImage Updater Leaves Old FUSE Mount Pinned (`#144` §1):**
   `app.restart()` in `src-tauri/src/commands/system.rs` spawns the replacement AppImage while the process `cwd` is still inside the previous AppImage's `/tmp/.mount_...` directory, keeping the old FUSE mount alive.
   - **Goal:** Reset `cwd` to a safe non-mount directory (`$HOME`, falling back to `app_data_dir`, then `/` on Unix) before every `app.restart()` call (updater install, rollback, Settings restart, and Tray restart).

4. **Forgejo `#111` Hygiene:**
   `.forgejo/workflows/security.yml` (lines 57–66) already fails closed (`exit 1`) when `cargo-deny` is missing. Verify and close `#111` with a closing comment citing the landed workflow lines.

---

## 2. Architecture & Slice Plan

### Slice 1 — Linux Graphics Mode Startup, Hybrid-GPU Detection, Tray Submenu & Safe Restart (`src-tauri`)

#### 2.1 Shared Module & Persisted Mode (`src-tauri/src/linux_graphics.rs`, exported via `pub mod linux_graphics;` in `src-tauri/src/lib.rs`)
Put all Linux graphics mode types, file I/O, DRM vendor probing, startup env-var resolution, and `OnceLock<StartupGraphicsState>` inside `src-tauri/src/linux_graphics.rs` so `main.rs`, `commands/system.rs`, and `tray.rs` share a single source of truth with zero duplication.

- **Types:**
  ```rust
  #[derive(Debug, Clone, Copy, PartialEq, Eq)]
  pub enum LinuxGraphicsMode {
      Auto,
      Wayland,
      X11,
      Software,
  }

  #[derive(Debug, Clone, Copy, PartialEq, Eq)]
  pub enum EffectiveGraphicsMode {
      Wayland,
      X11,
      Software,
  }
  ```
  String representations: `"auto"`, `"wayland"`, `"x11"`, `"software"`.
- **Persisted file:** `<app_data_dir>/linux_graphics_mode` (UTF-8 single lowercase token followed by `\n`).
- **TOCTOU-safe read (`read_persisted_mode(app_data_dir: &Path) -> Result<LinuxGraphicsMode, String>`):**
  - Verify `app_data_dir` via `symlink_metadata` (`NotFound` → `Ok(LinuxGraphicsMode::Auto)`; symlink or non-dir → `Err`).
  - Open `<app_data_dir>/linux_graphics_mode` with `OpenOptions::new().read(true)` + Unix `O_NOFOLLOW` (`OpenOptionsExt::custom_flags(crate::mcp::trust::unix_o_nofollow_flag())`; on `#[cfg(not(unix))]`, check `symlink_metadata` before open), verify `file.metadata()?.is_file()`, and read at most 65 bytes (`file.take(65)`).
  - If `> 64` bytes or unrecognized token: return `Ok(LinuxGraphicsMode::Auto)` (both startup and IPC degrade safely to `Auto` on corrupt/oversized regular files, while symlinks/unreadable permissions still return `Err`).
  - **Legacy migration:** If `linux_graphics_mode` returns `NotFound`, check `<app_data_dir>/disable_dmabuf` with the same `O_NOFOLLOW` + `is_file()` check; if present, return `Ok(LinuxGraphicsMode::Software)`, else `Ok(LinuxGraphicsMode::Auto)`.
- **Atomic write (`write_persisted_mode(app_data_dir: &Path, mode: LinuxGraphicsMode) -> Result<LinuxGraphicsMode, String>`):**
  - If `app_data_dir` does not exist (`NotFound`), create it via `create_dir_all(app_data_dir)`. Reject symlinks on `app_data_dir` and target file (`symlink_metadata`).
  - Write `<token>\n` atomically via a random-suffixed temp file in `app_data_dir` (`create_new(true)`, `0o600` on Unix, `sync_all()`, `rename()`).
  - After rename succeeds, remove legacy `<app_data_dir>/disable_dmabuf` if it exists as a regular non-symlink file so legacy state cannot contradict `linux_graphics_mode`.

#### 2.2 Hybrid Multi-GPU Detection (`src-tauri/src/linux_graphics.rs`)
- Pure helper `pub fn detect_hybrid_nvidia_drm_vendors(vendors: &[u16]) -> bool`:
  - Returns `true` iff `0x10de` (NVIDIA) is present **and** at least one other distinct valid non-NVIDIA PCI GPU vendor ID (`v != 0x10de && v != 0 && v != 0xffff`, e.g. `0x1002` AMD or `0x8086` Intel) is present.
- Linux filesystem reader `pub fn read_linux_drm_vendors(drm_root: &Path) -> Vec<u16>` (called with `Path::new("/sys/class/drm")` at runtime; injectable in unit tests):
  - Iterates at most **256** raw `read_dir(drm_root)` entries (bounding worst-case dock/connector lists before filtering).
  - Matches entries whose file name is strictly `"card"` followed by one or more ASCII digits (e.g. `card0`, `card1`, `card2`, skipping connectors like `card0-eDP-1` and `renderD128`), capped at **32** matched card entries.
  - Opens `<entry>/device/vendor` (note: `/sys/class/drm/cardN/device` is a kernel sysfs symlink by design), reads at most 32 bytes (`take(32)`), trims whitespace, parses `0x`-prefixed hex into `u16`, ignores unreadable/missing entries, and never panics or fails startup.

#### 2.3 Startup Env-Var Resolution & In-App Restart Marker Hygiene (`src-tauri/src/main.rs` + `src-tauri/src/linux_graphics.rs`)
To guarantee that switching modes and clicking **Restart Desk** actually takes effect (because `app.restart()` inherits the current process environment, and `std::env::remove_var` cannot be called safely from multi-threaded Tauri commands):
- Define two internal companion marker env vars:
  - `VALDORIAN_DESK_INTERNAL_GDK_BACKEND`
  - `VALDORIAN_DESK_INTERNAL_DISABLE_DMABUF`
- Pure decision helper:
  ```rust
  pub struct StartupEnvPlan {
      pub effective_mode: EffectiveGraphicsMode,
      pub hybrid_gpu_detected: bool,
      pub env_override: Option<String>,
      pub set_gdk_backend: Option<&'static str>,
      pub set_disable_dmabuf: Option<&'static str>,
      pub clear_inherited_gdk_backend: bool,
      pub clear_inherited_disable_dmabuf: bool,
  }

  pub fn resolve_startup_env(
      persisted: LinuxGraphicsMode,
      hybrid_gpu_detected: bool,
      raw_gdk_backend: Option<&OsStr>,
      internal_gdk_marker: Option<&OsStr>,
      raw_disable_dmabuf: Option<&OsStr>,
      internal_dmabuf_marker: Option<&OsStr>,
  ) -> StartupEnvPlan
  ```
- Exact rules in `resolve_startup_env`:
  1. **Strip self-injected vars from prior in-app restart:** If `internal_gdk_marker` is `Some(m)` and `raw_gdk_backend == Some(m)`, treat `GDK_BACKEND` as unset (`external_gdk = None`) and set `clear_inherited_gdk_backend = true`. Same for `internal_dmabuf_marker` + `raw_disable_dmabuf` (`clear_inherited_disable_dmabuf = true`).
  2. **Detect external overrides:** Any remaining `external_gdk` (`GDK_BACKEND`) or `external_dmabuf` (`WEBKIT_DISABLE_DMABUF_RENDERER`) is an external user override.
     - Format `env_override: Option<String>` by sanitizing each external override value to ASCII printable characters (`0x20..=0x7E`), max 32 chars (truncating with `"…"` if longer), formatted as `"GDK_BACKEND=<val>"` and/or `"WEBKIT_DISABLE_DMABUF_RENDERER=<val>"` joined by `", "`.
  3. **Resolve target mode from `(persisted, hybrid_gpu_detected)`:**
     - `Auto` + `hybrid_gpu_detected` → `X11`
     - `Auto` + `!hybrid_gpu_detected` → `Wayland`
     - `Wayland` → `Wayland`, `X11` → `X11`, `Software` → `Software`
  4. **Compute `effective_mode` (accounting for external overrides, including empty-string env vars):**
     - Start from target mode above (`resolve_target_mode(persisted, hybrid_gpu_detected)`).
     - If `external_dmabuf` is `Some(v)`: if `v.trim()` is non-empty and `!= "0"` → `effective_mode = Software`; else (explicit `"0"` or `""`, which prevents Rule 5 from setting `"1"`) and `effective_mode == Software` → downgrade to `Wayland`.
     - If `effective_mode != Software` and `external_gdk` is `Some(v)`: if `v.trim().to_ascii_lowercase().starts_with("x11")` → `effective_mode = X11`; else (explicit `"wayland"`, `""`, or other value preventing Rule 5 from setting `"x11"`) → `effective_mode = Wayland`.
  5. **Compute env mutations (only when externally unset):**
     - If `effective_mode == X11` and `external_gdk.is_none()`: `set_gdk_backend = Some("x11")`.
     - If `effective_mode == Software` and `external_dmabuf.is_none()`: `set_disable_dmabuf = Some("1")`.
- In `src-tauri/src/main.rs` (single-threaded, before GTK/Tauri starts):
  1. Keep `__NV_DISABLE_EXPLICIT_SYNC=1` when unset (unchanged).
  2. On `#[cfg(target_os = "linux")]`: read persisted mode, probe `/sys/class/drm`, call `resolve_startup_env(...)`, unconditionally remove any stale `VALDORIAN_DESK_INTERNAL_*` markers (plus cleared self-injected vars), apply `set_var` + companion internal marker for `set_gdk_backend` / `set_disable_dmabuf`, and store `StartupGraphicsState { effective_mode, hybrid_gpu_detected, env_override }` into `linux_graphics::record_startup_state(...)` (`OnceLock`).
  3. In `commands/system.rs`: read `StartupGraphicsState` from the `OnceLock` (with a fallback returning `(Wayland, false, None)` only when `main()` did not run, e.g. in `cargo test`), while reading `mode` freshly from `<app_data_dir>/linux_graphics_mode` so `mode` reflects pending saved changes and `effective_mode` / `env_override` always reflect the **running** process accurately!

#### 2.4 Safe AppImage Restart Helper (`src-tauri/src/commands/system.rs`)
- Pure helper `pub(crate) fn choose_safe_restart_dir(home_dir: Option<&Path>, app_data_dir: Option<&Path>) -> Option<PathBuf>`:
  - Returns the first candidate that is absolute, exists, is a directory, and is not a symlink (`symlink_metadata`), preferring `home_dir`, then `app_data_dir`, then on Unix `Path::new("/")` so `cwd` never remains pinned inside `/tmp/.mount_...`.
- `pub(crate) fn prepare_safe_restart_cwd(app: &tauri::AppHandle)`:
  - Resolves `home_dir` (`HOME` on Unix / `USERPROFILE` on Windows) and `app.path().app_data_dir().ok()`.
  - If `choose_safe_restart_dir` returns `Some(dir)`, calls `let _ = std::env::set_current_dir(&dir);`.
- Call `prepare_safe_restart_cwd(&app)` immediately before `app.restart()` in:
  1. `download_update` (`src-tauri/src/commands/system.rs:765`)
  2. `rollback_update` (`src-tauri/src/commands/system.rs:881`)
  3. New `restart_desk_app` Tauri command
  4. System Tray `"Restart Desk"` action (`tray_restart`)

#### 2.5 Tauri IPC Commands (`src-tauri/src/commands/system.rs` & `src-tauri/src/lib.rs`)
All commands enforce `app_lock.require_unlocked()?`:
- `get_linux_graphics_mode` → `Result<LinuxGraphicsModeStatusDto, String>`:
  ```rust
  pub struct LinuxGraphicsModeStatusDto {
      pub mode: String,               // persisted: "auto" | "wayland" | "x11" | "software"
      pub effective_mode: String,     // running session: "wayland" | "x11" | "software"
      pub hybrid_gpu_detected: bool,
      pub env_override: Option<String>,
      pub restart_required: bool,     // true iff env_override.is_none() && resolve_target_mode(mode, hybrid_gpu_detected) != effective_mode
      pub is_linux: bool,
  }
  ```
  On non-Linux (`#[cfg(not(target_os = "linux"))]`), skip disk/sysfs and return `LinuxGraphicsModeStatusDto { mode: "auto", effective_mode: "wayland", hybrid_gpu_detected: false, env_override: None, restart_required: false, is_linux: false }`.
- `set_linux_graphics_mode(mode: String)` → validates strictly against `auto | wayland | x11 | software` (rejects unknown strings fail-closed). On non-Linux, skips disk/tray and returns `LinuxGraphicsModeStatusDto { mode, effective_mode: "wayland", hybrid_gpu_detected: false, env_override: None, restart_required: false, is_linux: false }`. On Linux, writes `linux_graphics_mode` atomically (removing legacy `disable_dmabuf`), syncs the Linux System Tray submenu checkmarks via `TrayState`, and returns updated `LinuxGraphicsModeStatusDto` (with `mode` updated to the newly saved value, `effective_mode` reflecting the running session, and `restart_required` computed authoritatively).
- `restart_desk_app` → enforces `app_lock.require_unlocked()?`, logs `"INFO" / "system" / "Restarting Valdorian Desk from Settings."`, runs `prepare_safe_restart_cwd(&app)`, and calls `app.restart()`.
- **Clean removal of legacy wrappers:** Remove `get_linux_compat_mode` and `set_linux_compat_mode` from `commands/system.rs`, `lib.rs`, `src/desk/slices.ts`, `src/desk/tauri/slices.ts`, `src/desk/preview/system.ts`, and update `src/desk/previewAdapter.test.ts` (all callers are internal and migrated in Slice 2).

#### 2.6 Linux System Tray Submenu (`src-tauri/src/tray.rs`)
- On Linux (`#[cfg(target_os = "linux")]`), replace the single `linux_compat_mode` `CheckMenuItem` with:
  - `Submenu` titled `"Linux Graphics Mode"` containing 4 `CheckMenuItem`s:
    - `gfx_mode_auto`: `"Auto (Recommended)"`
    - `gfx_mode_wayland`: `"Wayland GPU (Native)"`
    - `gfx_mode_x11`: `"XWayland GPU (Hybrid Laptop Fix)"`
    - `gfx_mode_software`: `"Software Compatibility (No DMA-BUF)"`
  - `MenuItem` `tray_restart`: `"Restart Desk"` (Linux-only, placed right below `"Linux Graphics Mode"` and above `"Quit"`).
- Store the 4 `CheckMenuItem` handles in `TrayState` (behind a `Mutex` on `#[cfg(target_os = "linux")]`) with a helper `TrayState::sync_linux_graphics_mode_checks(mode: LinuxGraphicsMode)` so both Tray clicks **and** `set_linux_graphics_mode` from Settings/CrashReporter keep checkmarks in sync immediately. If `apply_tray_graphics_mode` returns `Err`, re-sync checkmarks to `read_persisted_mode(&dir).unwrap_or(LinuxGraphicsMode::Auto)` so GTK's pre-toggle does not leave a stale checkmark.
- Pure GTK-free helper `apply_tray_graphics_mode(app_data_dir: &Path, mode: LinuxGraphicsMode, diag: Option<&DiagnosticsLog>) -> Result<LinuxGraphicsMode, String>` handles persistence + `DiagnosticsLog` recording so `cargo test --lib` can test it without a GTK event loop.
- Clicking `tray_restart` calls `prepare_safe_restart_cwd(app_handle)` and `app_handle.restart()` (process-level rescue action that re-launches into the locked state if AppLock is enabled; never unlocks or exposes data).

---

### Slice 2 — Frontend Linux Graphics Mode UI, Low-FX Compat CSS & Restart UX (`src/`)

#### 2.1 DeskHost Seam Parity
- Add to `src/desk/types.ts`:
  ```ts
  export type LinuxGraphicsMode = "auto" | "wayland" | "x11" | "software";
  export type LinuxEffectiveGraphicsMode = "wayland" | "x11" | "software";
  export type LinuxGraphicsModeStatusDto = {
    mode: LinuxGraphicsMode;
    effective_mode: LinuxEffectiveGraphicsMode;
    hybrid_gpu_detected: boolean;
    env_override: string | null;
    restart_required: boolean;
    is_linux: boolean;
  };
  ```
- Replace `getLinuxCompatMode`/`setLinuxCompatMode` on `SystemHost` (`src/desk/slices.ts`, `src/desk/tauri/slices.ts`, `src/desk/preview/system.ts`) with:
  - `getLinuxGraphicsMode(): Promise<LinuxGraphicsModeStatusDto>`
  - `setLinuxGraphicsMode(mode: LinuxGraphicsMode): Promise<LinuxGraphicsModeStatusDto>` (in `preview/system.ts`, persists `mode` in memory while keeping `effective_mode: "wayland"`, `restart_required: false`, `is_linux: false`)
  - `restartDeskApp(): Promise<void>` (in `preview/system.ts`, resolves cleanly as a no-op like `quitApp`, while the UI surfaces a preview notice/toast)
- Update `src/desk/previewAdapter.test.ts` and verify full parity via `src/desk/deskSlices.test.ts`.

#### 2.2 Settings → Diagnostics Card (`src/settings/DiagnosticsSection.tsx`)
- Render the **Linux Graphics Mode** card only when `graphicsStatus?.is_linux` is `true` (hides Linux-only controls on Windows/macOS and non-Linux preview, while showing nothing extra while loading on non-Linux).
- Card contents:
  - Heading: `Linux Graphics Mode`
  - Runtime status line:
    - Always shows active session mode: e.g. `"Running: XWayland GPU"` (or `"Wayland GPU"` / `"Software Compatibility (Low-FX)"`), appending `" — Hybrid GPU detected (Auto uses XWayland GPU)"` when `hybrid_gpu_detected` is `true`.
    - When `env_override` is non-null: calm info note `"Environment override active: <env_override> (overrides saved setting for this session)."`
  - Accessible `<select aria-label="Linux Graphics Mode">` with options:
    - `Auto (Recommended)` (`auto`)
    - `Wayland GPU (Native)` (`wayland`)
    - `XWayland GPU (Hybrid Laptop Fix)` (`x11`)
    - `Software Compatibility (No DMA-BUF + Low-FX)` (`software`)
  - Plain-language guidance explaining XWayland GPU (full GPU speed on hybrid laptops) vs Software Compatibility (last resort, automatically enables Low-FX CSS).
  - States:
    - **Loading / Saving:** disabled `<select>` with clear status text.
    - **Pending Restart:** driven directly by `graphicsStatus.restart_required` (which is `false` when an external `env_override` controls the session and clears automatically if reverted back to the matching mode), displaying a `role="status"` amber notice + inline primary **"Restart Desk Now"** button calling `desk.restartDeskApp()`.
    - **Error:** `role="alert"` banner with sanitized error message for both `setLinuxGraphicsMode` and `restartDeskApp` failures.

#### 2.3 Crash Reporter Modal (`src/components/CrashReporterModal.tsx`)
- Applies when `report.isWebkitCrash && report.os === "linux"` (preserving existing scope for both `webkit_crash_loop` and `webkit_process_terminated`). Update `crashExplanation` copy to reference **Linux Graphics Mode** (`XWayland GPU` / `Software Compatibility`) rather than the superseded `"Linux Compatibility Mode"`.
- When the modal opens on Linux WebKit crash, fetch `desk.getLinuxGraphicsMode()` (disabling the CTA while loading; if the fetch fails, default to offering `x11`).
- 3-way CTA behavior based on running `effective_mode`:
  - `wayland` → button **"Switch to XWayland GPU"** (saves `x11`)
  - `x11` → button **"Switch to Software Compatibility"** (saves `software`)
  - `software` → calm note `"Already running in Software Compatibility mode. Check Settings → Diagnostics for details."` (no downgrade CTA)
- Clicking the switch button saves the new mode via `desk.setLinuxGraphicsMode(...)`, shows plain-language confirmation text, and reveals an inline **"Restart Desk Now"** button that calls best-effort `desk.dismissCrashReport(report.id)` before `desk.restartDeskApp()` (with `role="alert"` error handling if either call fails).

#### 2.4 Automatic Low-FX CSS (`data-perf="compat"` in `src/App.tsx` & `src/styles/globals.css`)
- In `src/App.tsx`, derive `const isUnlockedBoot = boot.kind === "ready" || boot.kind === "onboarding";` and add a `useEffect` depending on `[desk, isUnlockedBoot]` (with a `let cancelled = false` StrictMode cleanup flag) that calls `desk.getLinuxGraphicsMode()`. When `status.is_linux && status.effective_mode === "software"`, set `document.documentElement.dataset.perf = "compat"`; otherwise `delete document.documentElement.dataset.perf`.
- In `src/styles/globals.css` (next to the existing `html[data-faction-motion="off"]` block around lines 5664–5704), add scoped `html[data-perf="compat"]` rules that:
  - Disable `backdrop-filter` blur (`backdrop-filter: none !important; -webkit-backdrop-filter: none !important;`) on translucent/blurred surfaces (`[class*="backdrop-blur"]`).
  - Tone down heavy box-shadows (`[class*="shadow-"]` → subtle border/flat shadow).
  - Disable non-essential decorative/infinite animations (`.animate-pulse`, `.desk-marquee-track`, `.focus-celebrate`) while preserving `.animate-spin` loading indicators.
  - Zero `transition-all`, zero layout-property transitions (`node scripts/ui-slop-check.mjs --full-tree` must stay at `0` hard violations).

#### 2.5 UI Surface Contract
- **Design references:** `DESIGN.md`, `skills/ui-ux-standards/SKILL.md`, `skills/ui-ux-best-practices/SKILL.md`, `skills/motion-best-practices/SKILL.md`.
- **Layout hierarchy:** Linux Graphics Mode card sits in `DiagnosticsSection.tsx` above the log filter bar, matching `rounded-[var(--desk-radius)] border border-border bg-card p-3.5 text-xs`; deferred sync notice sits in the existing `SyncWidget.tsx` pill/popover and `AccountSecuritySection.tsx` banner slot.
- **Interactive states:** Every control handles `loading`, `saving`, `pending-restart`, and `error` (`role="alert"`) states; native `<select>` and `<button>` with visible focus rings; no color-only cues (status text always accompanies the amber dot).
- **Responsive rules:** Card header wraps cleanly (`flex-wrap items-start justify-between gap-3`) without horizontal overflow.

---

### Slice 3 — Sync `board_card_event` Column-Name Fix & Honest `deferred_count` Status (`core`, `src-tauri`, `src`)

#### 3.1 Fix `apply_board_card_event` (`core/src/db/sync.rs`)
In `apply_board_card_event` (lines 1528–1565):
- For `p.field == "column"` with non-empty `val`:
  - Let `trimmed = val.trim()`.
  - Query `SELECT id FROM board_columns WHERE sync_id = ?1` binding `trimmed`:
    - `Ok(Some(local_col))` → return `Ok(Some(local_col.to_string()))` (handles both UUID `sync_id`s and seeded `seed:col:*` `sync_id`s).
    - `Ok(None)`:
      - If `uuid::Uuid::parse_str(trimmed).is_ok() || trimmed.starts_with("seed:col:")` → return `Err(ApplyOutcome::DeferredMissingParent)` (referenced column has not arrived yet).
      - Otherwise (plain column display name such as `"Backlog"`, `"In Progress"`, `"Done"` from `move_board_card_to_board` / `place_board_card_with_assignees`) → return `Ok(Some(val.to_string()))` immediately (never defer forever!).
    - `Err(_)` → propagate `Err("Failed to look up board_column".to_string())` instead of masking SQLite errors as `DeferredMissingParent` (typing `translate_col` as `Result<Result<Option<String>, ApplyOutcome>, String>` matching `lookup_local_lww`).
- In `Store::finalize_deferred_deltas(&self) -> Result<usize, String>`: return the total count of drained rows (from both `drain_deferred_deltas()` and the `focus_sitting` fallback pass); in `src-tauri/src/sync_engine.rs`, set `if drained > 0 { changed = true; }` so both `checkpoint_wal_passive()` and `"desk://store-changed"` fire when pre-existing stuck rows drain on an empty pull.

#### 3.2 Expose `Store::count_sync_deferred` (`core/src/db/sync.rs` & `docs/store-verbs.md`)
- Add `pub fn count_sync_deferred(&self) -> Result<usize, String>` executing `SELECT COUNT(*) FROM sync_deferred`.
- Update `docs/store-verbs.md` in the same change (non-negotiable Standing Note).

#### 3.3 Surface `deferred_count` & `deferred_notice` in `SyncStatusDto` and UI
- `src-tauri/src/sync_engine.rs`:
  - Add `pub deferred_count: usize` and `pub deferred_notice: Option<String>` to `SyncStatusDto`.
  - In `snapshot_status(&self, store: &Store)`: query `store.count_sync_deferred().unwrap_or(0)` and format `deferred_notice`:
    - `deferred_count > 0`: `Some(format!("{deferred_count} synced {} waiting for parent records to arrive.", if deferred_count == 1 { "change is" } else { "changes are" }))`.
    - `deferred_count == 0`: `None`.
- `src/desk/types.ts` & `src/desk/preview/sync.ts`:
  - Add `deferred_count?: number` and `deferred_notice?: string | null` to `SyncStatusDto` (default `0` / `null` in preview).
- `src/components/status-bar/SyncWidget.tsx`:
  - Export pure helpers (`resolveDeferredCount`, `resolveDeferredNotice`, `resolveSyncPulseState`, `syncBadgeText`) so `bun test` can unit-test them directly without DOM harnesses.
  - Follow `resolveHeldNotice`/`resolveQuarantinedNotice` suppression: return `0` / `null` when `!status || status.last_error`.
  - In `resolveSyncPulseState`: when `resolveDeferredCount(status) > 0` (and not offline/syncing/error/held), return `"held"` (amber dot).
  - In `syncBadgeText`: when `resolveDeferredCount(status) > 0` (after error/held/pending checks), return `` `Synced (${deferredCount} waiting)` ``.
  - Include `deferredNotice` in the trigger button `title` fallback (`heldNotice ?? quarantinedNotice ?? deferredNotice ?? undefined`) and render an amber notice box in the SyncWidget popover when `deferredNotice` is non-null.
- `src/settings/accountSecurityModel.ts` & `src/settings/AccountSecuritySection.tsx`:
  - In `syncStatusLabel`: when `(status.deferred_count ?? 0) > 0` (after error/held/pending checks), return `` `Synced (${status.deferred_count} waiting)` ``.
  - In `AccountSecuritySection.tsx` (beside `held_notice` and `quarantined_notice` at lines 172–188): render an amber notice box for `syncStatus?.deferred_notice` when `!syncStatus.last_error`.

---

### Slice 4 — Release Highlights, Field Manual, Verification & Forgejo `#111` Closure

- Update `NIGHTLY_IN_PROGRESS` in `src/settings/releaseHighlights.ts` (plain-language summary first, technical note tucked beneath).
- Update the existing `"sync-linux-gpu-compat-mode"` entry in `src/help/fieldManualData.ts` (lines 527–540) to document **Linux Graphics Mode** (`Auto`, `Wayland GPU`, `XWayland GPU`, `Software Compatibility + Low-FX`) and the System Tray submenu.
- Verify `.forgejo/workflows/security.yml` (lines 57–66) and close Forgejo `#111` with a closing comment citing the landed fail-closed `cargo-deny` check.

---

## 3. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **IPC & AppLock:** Every new Tauri command (`get_linux_graphics_mode`, `set_linux_graphics_mode`, `restart_desk_app`) enforces `app_lock.require_unlocked()?`.
- **Filesystem safety & TOCTOU:** `<app_data_dir>/linux_graphics_mode` and legacy `disable_dmabuf` reject symlinks on `<app_data_dir>` (`symlink_metadata`), open target files with `O_NOFOLLOW` (`unix_o_nofollow_flag()`) + `file.metadata()?.is_file()` + bounded `take(65)` reads, and write atomically via `create_new(true)` + `0o600` + `sync_all()` + `rename()`.
- **DRM vendor probe:** Reads only fixed `/sys/class/drm/card<digits>/device/vendor` paths, bounded to 256 raw directory entries, 32 matched card entries, and 32 bytes per file, parsing strict hex `u16` vendor IDs; zero shell-outs.
- **Restart cwd hygiene:** `choose_safe_restart_dir` accepts only existing absolute non-symlink directories (`$HOME`, `app_data_dir`, or `/` on Unix) before `app.restart()`.
- **Diagnostics & sync notices:** No secrets, paths, IPs, or sync payload bodies appear in `deferred_notice` or `LinuxGraphicsModeStatusDto`; `env_override` echoes only sanitized ASCII printable strings capped at 32 chars per var.

---

## 4. Data & Persistence Boundary (`skills/database-standards/SKILL.md`)

- **Zero schema migration:** `sync_deferred` and `board_card_events` schemas remain unchanged (no `UNIQUE` constraints on synced natural keys; `sync_id`/`sync_hlc` stay nullable).
- **Idempotent drain:** `apply_board_card_event` uses `INSERT OR IGNORE INTO board_card_events` keyed by `sync_id`; `drain_deferred_deltas()` is bounded by `MAX_DEFERRED_DRAIN_PASSES` and `MAX_DEFERRED_DELTAS` (500).
- **Fail-closed crypto/envelope unchanged:** AEAD verification and outer/inner envelope checks remain strictly fail-closed; only non-UUID / non-`seed:col:` display names bypass the `board_columns.sync_id` lookup.
- **WAL hygiene:** Returning total drained rows from `finalize_deferred_deltas()` ensures `checkpoint_wal_passive()` runs even when pre-existing stuck rows drain on an empty pull.

---

## 5. Verification & Test Plan

- **Rust (`src-tauri`):**
  - `linux_graphics`: unit tests for `detect_hybrid_nvidia_drm_vendors` (single NVIDIA → false, single AMD → false, AMD+NVIDIA → true, Intel+NVIDIA → true, empty → false), `read_linux_drm_vendors` with temp mock sysfs dirs (including >32 connector entries before `card1`), `resolve_startup_env` across all 4 modes + hybrid/single-GPU + explicit env overrides + self-injected restart marker stripping + `env_override` sanitization, atomic read/write/legacy `disable_dmabuf` migration, `O_NOFOLLOW` symlink rejection, and invalid/oversized token fallback.
  - `commands/system`: unit tests for `choose_safe_restart_dir` (valid dir, symlink rejected, Unix `/` fallback).
  - `tray`: unit tests for `apply_tray_graphics_mode` verifying mode persistence and `DiagnosticsLog` notice without GTK.
- **Rust (`core` & `sync_engine`):**
  - `apply_board_card_event` with plain column names (`"Backlog"` → `"Done"`) applies immediately and does **not** defer.
  - `apply_board_card_event` with UUID `sync_id` and `seed:col:today` translates to local column ID when present, and defers (`DeferredMissingParent`) when missing.
  - Pre-existing `sync_deferred` rows with `field = "column"` and plain names drain to `0` on `finalize_deferred_deltas()` (returning drained count `> 0`) and `count_sync_deferred()` returns `0`.
  - `SyncEngineState::snapshot_status` accurately reports `deferred_count` and `deferred_notice` when rows remain in `sync_deferred`.
- **Frontend (`bun test` + `tsc` + `build` + gates):**
  - `src/desk/deskSlices.test.ts` and `src/desk/previewAdapter.test.ts` updated for `getLinuxGraphicsMode`, `setLinuxGraphicsMode`, `restartDeskApp`.
  - `src/settings/accountSecurityModel.test.ts` + exported `SyncWidget` pure helper tests for `deferred_count > 0` (`"Synced (N waiting)"`, amber pulse, `last_error` suppression) and `deferred_count === 0` (`"Synced"`).
  - `node scripts/ui-slop-check.mjs --full-tree`, `node scripts/db-hygiene-check.mjs`, `node scripts/pre-push-leak-check.mjs --full-tree`.
