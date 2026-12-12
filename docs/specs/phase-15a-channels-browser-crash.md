Status: ready-for-agent

# Phase 15A (Wave 1): Update Channels, Warm-Pooled In-App Browser & Crash Reporter

## 1. Goal & Scope

Deliver three foundational platform & stability upgrades plus one targeted parser fix:
1. **Stable vs. Nightly Update Channels**:
   - Machine-local `<app_data_dir>/update_channel.json` (`0o600`, `O_NOFOLLOW`, symlink-safe, atomic temp+rename) storing `{ "channel": "stable" | "nightly" }` (default `"stable"`).
   - Runtime Tauri v2 `tauri_plugin_updater` endpoint selection (`stable` → `latest.json`, `nightly` → `nightly.json`) + prerelease-parity cross-channel `version_comparator` (capturing `is_downgrade` via `Arc<AtomicBool>` inside the comparator without adding a `semver` Cargo dependency) across both `offer_update` and `download_update`.
   - Hardened Forgejo private-repo API resolution for `/releases/download/<tag>/<asset>` (`tags/<tag>`) alongside `/releases/latest/download/<asset>` with strict segment allowlist (`^[A-Za-z0-9._-]{1,128}$`), 15s timeout, `<= 256 KiB` bounded body read, and fail-closed token handling.
   - Onboarding Step 4 compact channel selector + Settings → Updates & Rollback live channel switcher (with Health Strip live sync), Nightly badge, custom-URL override notice, and channel-aware downgrade confirmation warning (preserving `.AppImage.prev` backup).
   - Hardened `.forgejo/workflows/nightly.yml` and `.github/workflows/nightly.yml` (daily `04:00 UTC` schedule skipping if `main` unchanged + `workflow_dispatch` manual trigger, SemVer `<major>.<minor>.<patch+1>-nightly.<YYYYMMDD>.<run_number>`, rolling `nightly` tag force-updated to `$GITHUB_SHA`, `prerelease: true`, never `--latest`, stale installer pruning, supply-chain pinned).
2. **Warm-Pooled In-App Browser Architecture + Search Engine Bar (`#204`)**:
   - Eliminate NVIDIA/Wayland `SkiaGPUWorker` TLS-dtor teardown crashes on room switch by parking docked child webviews via `hide()` on room switch and navigating `about:blank` + `hide()` on explicit `× Close` (closing companion windows when `clear_page == true`) — while preserving hard `close()` on `local_lock_lock_now` (AppLock Invariant #1) and `"main"` `WindowEvent::CloseRequested` (app exit).
   - Explicitly allow exact `target.as_str() == "about:blank"` in `docked_webview::open`'s `on_navigation` callback **without** emitting `url_event`, gate `url_event` on `!app_lock.is_locked()`, and skip redundant `existing.navigate(parsed)` via `existing.url().is_ok_and(|u| u.as_str() == parsed.as_str())`.
   - Add configurable URL-bar **Search Engine** selector (`duckduckgo` default, `brave`, `google`, `startpage`, `kagi`, `grokipedia`) persisted in `roomUiState.ts` + `resolveResearchInput(raw, engine)` in `src/desk/urlGuard.ts` (allowing benign colon search queries like `site:wikipedia.org stoicism` and `std::vec` while blocking dangerous schemes).
   - Bring **Calibre-Web** (`src/library/ReadingCarrel.tsx`) to full parity with Lyceum: wire `"calibre-url": { url?: string }` through `DeskHost`/`eventBus`/`tauriAdapter`/`EmbeddedWebviewDock`, preserve last navigated Calibre-Web URL in `sessionStorage` per endpoint (cleared on explicit Close & AppLock), add Back/Forward/Home buttons, URL readout, loading placeholder, and pass `layoutEpoch` when the Adler Study Rail (`scholarly`) toggles.
3. **Crash Reporter & Session Recovery Modal (`#205`)**:
   - Write an atomic, redacted, `<= 16 KiB` crash breadcrumb (`<app_data_dir>/last_crash.json`, `0o600`, `O_NOFOLLOW`, panic-free, zero `DiagnosticsLog` mutex locks in panic hook) from both the Rust panic hook (`src-tauri/src/lib.rs`, capturing `app.package_info().version.to_string()` before `set_hook`) and `connect_web_process_terminated` (`src-tauri/src/docked_webview.rs`), emitting `"desk://crash-captured"` to `"main"` when unlocked.
   - Strengthen `diagnostics::redact_secrets()` to scrub private/CGNAT/link-local IPs (`10.x`, `172.16-31.x`, `192.168.x`, `169.254.x`, `100.64-127.x`, `fe80::`, `fc00::/fd00::`) and double-escaped `C:\\Users\\` paths.
   - Add AppLock-gated IPC commands `get_pending_crash_report` and `dismiss_crash_report(id?)` wired through `DeskHost`/`tauriAdapter`/`previewAdapter` (added to `UNLOGGED_DIAGNOSTICS_COMMANDS`).
   - Build portaled `src/components/CrashReporterModal.tsx` (`document.body`, `max-h-[85vh]`, `useDismissLayer(..., { occludesWebview: true })`) superseding `Shell.tsx`'s `"webview-crash-loop"` toast, popping automatically on Rust panic (next launch), `"main"` webview crash, or child webview crash loop (`>= 3` in 30s) — with 1-click **Copy Redacted Issue Report**, **Open Diagnostics** (also dismissing the stored report), **Enable Linux Compatibility Mode** (Linux WebKit crashes), and **Dismiss**.
4. **Two-Token `"6 PM"` Time Parser Fix**:
   - Fix `src/desk/quickCapture.ts` (`parseTimeToken` + checking two-token `am`/`pm` lookahead **before** single-token `parseTimeToken` in `parseQuickCaptureDetailed`) so `"Dentist tomorrow 6 PM"` and `"Dentist next wednesday at 6:30 pm"` parse `18:00` / `18:30` cleanly while `"6 items"` stays in the title.

### Explicit Out of Scope (Fence)
- No SQLite schema migrations, no `core/src/db.rs` verbs, no `sync-server` changes, no new Cargo or npm dependencies.
- Wave 2 (Necrons painterly backdrop overhaul, prominent Home decree banner, and next wave of 40K Faction Skins) is explicitly deferred to Phase 15B.

---

## 2. Locked Design Decisions (Round 1: Q1–Q5 = A)

- **Q1 = A**: Daily `04:00 UTC` schedule (skip on scheduled runs if `main` HEAD SHA matches existing `nightly` tag/release) + `workflow_dispatch` manual trigger publishing to the exact same `nightly` / `nightly.json` feed (no 3rd tier).
- **Q2 = A**: Park warm (`hide()`) on room switch; navigate `about:blank` + `hide()` (and close companion window if popped out) on explicit `× Close`; hard-close (`close()`) only on AppLock (`local_lock_lock_now` / `lockDeskNow`) and app exit (`WindowEvent::CloseRequested` on `"main"`).
- **Q3 = A**: 6 Search Engines (`duckduckgo`, `brave`, `google`, `startpage`, `kagi`, `grokipedia`) in Research Browser URL bar + full Calibre-Web parity (Back/Forward/Home, URL readout, `desk://calibre-url`, session-preserved last URL, loading placeholder, `layoutEpoch` on Adler Rail toggle).
- **Q4 = A**: Pop Crash Reporter Modal on Rust panic (next launch), `"main"` webview crash, or child WebKit crash loop (`>= 3` in 30s); single child webview auto-restarts still log to `desk.log` without interrupting flow.
- **Q5 = A**: Stable vs. Nightly selector on Onboarding Step 4 AND in Settings → Updates & Rollback (with downgrade confirmation + `.AppImage.prev` backup), plus two-token `"6 PM"` / `"6:30 pm"` parser fix.

---

## 3. Stable vs. Nightly Update Channels

### 3.1 Rust Sidecar & Updater Runtime (`src-tauri/src/commands/system.rs`, `src-tauri/src/lib.rs`)
- Add `#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)] #[serde(rename_all = "lowercase")] pub enum UpdateChannel { Stable, Nightly }`.
- Store preference in `<app_data_dir>/update_channel.json` (`{"channel":"stable"|"nightly"}`, `MAX_UPDATE_CHANNEL_BYTES = 1024`):
  - **Read:** Check `app_data_dir` is not a symlink; open `update_channel.json` with `O_NOFOLLOW` on Unix (and `fs::symlink_metadata` rejecting symlinks/non-files on `#[cfg(not(unix))]`), verify `file.metadata().is_file()`, read with `file.take(1025)` (rejecting `> 1024` bytes), defaulting to `UpdateChannel::Stable` only on `NotFound` or invalid JSON (fail-closed error on symlink).
  - **Write:** Atomic `create_new(true)` `0o600` temp file + `sync_all()` + `fs::rename()` (mirroring `write_linux_compat_mode`).
- Constants:
  - `GITHUB_STABLE_URL = "https://github.com/SenjuSama2012/valdorian-desk/releases/latest/download/latest.json"` (keep `FORGEJO_LATEST_URL` as a legacy alias for `GITHUB_STABLE_URL` so existing tests in `src-tauri/src/lib.rs:773-791` remain compatible, updating `lib.rs` tests for any signature change).
  - `GITHUB_NIGHTLY_URL = "https://github.com/SenjuSama2012/valdorian-desk/releases/download/nightly/nightly.json"`
  - Effective default URL for a channel: if `VALDORIAN_UPDATE_URL` env is set, use it; else if `channel == Nightly`, return `GITHUB_NIGHTLY_URL`, else `GITHUB_STABLE_URL`.
- **Hardened Forgejo `/releases/download/<tag>/<asset>` resolution** in `resolve_update_endpoint`:
  - **Gate the Forgejo `/api/v1/repos/...` resolution block strictly on `is_private_updater_host(&parsed) || token.is_some()`** so public GitHub URLs (`github.com`) pass straight through to `tauri_plugin_updater` without ever sending a 404 Forgejo API request.
  - Validate `owner`, `repo`, `tag`, and `asset` against strict positive allowlist `^[A-Za-z0-9._-]{1,128}$` (rejecting `.`, `..`, `%`, `/`, `\`, `?`, `#`, whitespace) for both `/releases/latest/download/<asset>` and `/releases/download/<tag>/<asset>`.
  - Use a 15-second HTTP client timeout and stream-cap the Forgejo API JSON response to `<= 256 KiB` before parsing.
  - When `token.is_some()` on **either** `/releases/latest/download/<asset>` or `/releases/download/<tag>/<asset>`, if the Forgejo API call fails or returns an invalid/missing asset, **fail closed** (return an error — never fall through with `Authorization: token ...` attached to `tauri_plugin_updater`).
- **Prerelease-Parity Cross-Channel `version_comparator` in `updater_at(app, url, channel: UpdateChannel)`**:
  - Return `(Updater, Url, Arc<AtomicBool>)` where the `Arc<AtomicBool>` records `is_downgrade` computed inside `builder.version_comparator(move |current, release| { ... })` (no `semver` Cargo dependency needed!):
    - `UpdateChannel::Stable`: require `release.version.pre.is_empty()` AND (`!current.pre.is_empty()` ? `release.version != current` : `release.version > current`). Set `is_downgrade_flag.store(release.version < current, Ordering::Relaxed)`.
    - `UpdateChannel::Nightly`: require `!release.version.pre.is_empty()` AND (`current.pre.is_empty()` ? `release.version != current` : `release.version > current`). Set `is_downgrade_flag.store(release.version < current, Ordering::Relaxed)`.
  - Both `offer_update` (`check_for_update`) AND `download_update` (`install_update`) read `update_channel.json` and pass `channel` to `updater_at`, ensuring cross-channel checks and installs use identical comparator semantics.
- Extend `UpdateStatusInfo` with `channel: UpdateChannel`, `stable_url: String`, `nightly_url: String`, `is_prerelease: bool`, `env_url_override: bool`.
- Extend `UpdateOffer` with `channel: UpdateChannel`, `is_downgrade: bool`.
- Add AppLock-gated IPC command `set_update_channel(app, app_lock, channel: UpdateChannel) -> Result<UpdateStatusInfo, String>` registered in `src-tauri/src/lib.rs`.
- Wire `setUpdateChannel(channel: UpdateChannel): Promise<UpdateStatusInfo>` through `src/desk/{types,client,tauriAdapter,previewAdapter}.ts`.

### 3.2 UI (`src/settings/UpdateSection.tsx`, `src/SettingsRoom.tsx`, `src/onboarding/OnboardingWizard.tsx`)
- **`UpdateSection.tsx`**:
  - Render a segmented **Release Channel** control (`Stable (Recommended)` / `Nightly (Early Access)`) above the manifest URL field.
  - Switching channel calls `desk.setUpdateChannel(next)`, notifies `onUpdateInfoChange?.(updated)` so `SettingsRoom.tsx`'s Health Strip updates immediately, clears stale `status`/`offer`, and swaps the displayed default URL unless the user saved a custom override in `desk-update-url` (when a custom URL or `env_url_override` is active, show a clear inline note that the custom URL overrides the channel's default manifest).
  - Show a subtle amber `Nightly` badge next to `v{info.version}` when `info.channel === "nightly" || info.is_prerelease` (and in `SettingsRoom.tsx` Health Strip).
  - In the Update Offer modal, when `offer.is_downgrade` is true, render a channel-aware downgrade badge (`"Switch to Stable (Downgrade)"` when `offer.channel === "stable"`, `"Switch to Nightly (Older Build)"` when `offer.channel === "nightly"`) & plain-language note explaining `.AppImage.prev` is backed up before switching.
- **`OnboardingWizard.tsx` (Step 4)**:
  - Add a compact, optional **Release Channel** 2-button card (`Stable` default vs. `Nightly`) right above "Open Valdorian Desk", calling `desk.setUpdateChannel(selectedChannel)` during `handleFinish` (non-fatal if preview/offline).

### 3.3 CI Workflows (`.forgejo/workflows/nightly.yml`, `.github/workflows/nightly.yml`)
- **Supply-Chain & Security Controls (mandatory in both files):**
  - Top-level `permissions: {}` with minimal per-job grants (`contents: write` only on publish/finalize jobs).
  - Pin all third-party GitHub/Forgejo Actions to full 40-char commit SHAs and set `persist-credentials: false` on `actions/checkout`.
  - Pass tokens strictly via `0600` `mktemp` curl config files under `$RUNNER_TEMP` (never in `argv`).
  - Fail-fast check that `TAURI_SIGNING_PRIVATE_KEY` is non-empty before building.
- **Triggers & Concurrency:** `schedule: [{ cron: "0 4 * * *" }]` + `workflow_dispatch`, `concurrency: { group: nightly-release, cancel-in-progress: false }` (queues concurrent runs cleanly so a manual trigger never aborts an in-flight publish mid-prune/mid-upload).
- **Skip-if-unchanged (scheduled runs only):** Compare `$GITHUB_SHA` against the commit SHA pointed to by the existing `nightly` git tag; exit 0 cleanly if identical on `schedule` (always build on `workflow_dispatch`).
- **SemVer Stamping (CI workspace only, never committed):** Parse `<major>.<minor>.<patch>` from `src-tauri/tauri.conf.json`, stamp `<major>.<minor>.<patch+1>-nightly.<YYYYMMDD>.<run_number>` into `src-tauri/tauri.conf.json` before `tauri build`. Generate release notes with `node scripts/release-notes.mjs HEAD` (not `nightly`).
- **Rolling `nightly` Tag & Asset Hygiene:**
  - Force-update the `nightly` tag to exact `$GITHUB_SHA` (`target_commitish: "$GITHUB_SHA"`), set `prerelease: true`, `draft: false`, **never `--latest`**.
  - Prune stale versioned installers from the `nightly` release before/after upload, rename `latest.json` → `nightly.json`, delete `latest.json` from the `nightly` release **before** hashing, and generate `SHA256SUMS.txt` using explicit installer/manifest globs (never `sha256sum *`).

---

## 4. Warm-Pooled In-App Browser & Search Engine Bar (`#204`)

### 4.1 Warm-Pooled Lifecycle (`src-tauri/src/docked_webview.rs`, `src-tauri/src/commands/{lyceum,library}.rs`, `src-tauri/src/lib.rs`, `src/components/EmbeddedWebviewDock.tsx`, `src/desk/*`)
- Add `docked_webview::park(app: &tauri::AppHandle, child_label: &str, window_label: &str, display_name: &str, clear_page: bool) -> Result<(), String>`:
  - If `clear_page == true`: close any popped-out companion window (`app.get_webview_window(window_label)`), and if `app.get_webview(child_label)` exists, navigate it to `about:blank` (halting media/audio and clearing authenticated pages) then call `webview.hide()`.
  - If `clear_page == false`: hide docked `child_label` via `webview.hide()` (leaving any independent popped-out companion window alone).
  - If `child_label` is not currently mounted, return `Ok(())` cleanly (no error).
- Register AppLock-gated IPC commands in `src-tauri/src/commands/lyceum.rs`, `src-tauri/src/commands/library.rs`, and `src-tauri/src/lib.rs`:
  - `research_browser_park(app, app_lock, clear_page: bool) -> Result<(), String>`
  - `calibre_browser_park(app, app_lock, clear_page: bool) -> Result<(), String>`
  - Enforce `app_lock.require_unlocked()?` when `clear_page == true` or when a child webview is still alive; if the app is already locked AND `app.get_webview(child_label).is_none()` (i.e. post-lock React unmount cleanup after `local_lock_lock_now` already closed everything), return `Ok(())` silently so AppLock teardown never logs spurious `[ERROR] [ipc]` entries.
  - Wire `researchBrowserPark(clearPage: boolean)` and `calibreBrowserPark(clearPage: boolean)` through `src/desk/{client,tauriAdapter,previewAdapter}.ts`.
- In `docked_webview::open`:
  - In `.on_navigation`: allow exact `target.as_str() == "about:blank"` (never `about:srcdoc` or other `about:` URLs) returning `true` **without** emitting `spec.url_event`.
  - Gate **all three** `spec.url_event` emit sites in `docked_webview::open` (top-level initial emit, docked `WebviewBuilder::on_navigation`, and popped-out `WebviewWindowBuilder::on_navigation`) on `!app_lock.is_locked()` via a shared helper.
  - When `force_window == true` and `existing_child` exists, call `existing_child.hide()` instead of `existing_child.close()`.
  - When reusing `existing` docked child webview (`app.get_webview(spec.child_label)`), check `if !existing.url().is_ok_and(|u| u.as_str() == parsed.as_str()) { existing.navigate(parsed)?; }` so returning to a room preserves scroll, form state, and Calibre-Web auth.
- In `src/components/EmbeddedWebviewDock.tsx`:
  - On unmount (`dispose()`), in-flight abort, or `active = false`, call `parkSlot(false)` (`researchBrowserPark(false)` / `calibreBrowserPark(false)`) instead of `closeSlot()` — never destroying `WebKitWebProcess` on room switch!
  - Expose `parkNow(clearPage: boolean)` from `useEmbeddedWebview` and wire explicit `× Close` buttons in both `src/lyceum/useResearchBrowser.ts` and `src/library/ReadingCarrel.tsx` to call `parkNow(true)` before toggling off.
  - Defer calling `open()` while `occlusionCount > 0` (including `occluded` in the declarative open effect dependencies so deferred opens trigger automatically as soon as the modal closes, preventing any 1-frame paint over `CrashReporterModal`).
- **Hard-close preserved on AppLock & App Exit:**
  - `local_lock_lock_now` (`src-tauri/src/commands/auth.rs`) and `lockDeskNow` (`src/App.tsx`) continue calling `close()` (AppLock Invariant #1).
  - In `src-tauri/src/lib.rs` `on_window_event`, when `window.label() == "main"` receives `WindowEvent::CloseRequested`, call `research_browser::close_research_browser(window.app_handle())` and `calibre_browser::close_calibre_browser(window.app_handle())`.

### 4.2 URL-Bar Search Engine Selector (`src/desk/roomUiState.ts`, `src/desk/urlGuard.ts`, `src/lyceum/ResearchBrowserPane.tsx`)
- `src/desk/roomUiState.ts`: Add `ResearchSearchEngineId = "duckduckgo" | "brave" | "google" | "startpage" | "kagi" | "grokipedia"` (default `"duckduckgo"`), prototype-safe sanitization in `sanitizeRoomUiState()`, and `setResearchSearchEngine(engine)`.
- `src/desk/urlGuard.ts`: Keep `normalizeResearchInputUrl` strict for Homepage/Bookmarks. Add `resolveResearchInput(raw: string, engine: ResearchSearchEngineId): string | null`:
  - Reject empty strings, control chars, or strings `> 2048` chars.
  - Route strictly through `validateResearchUrl(trimmed)` when input: (a) contains `://`, (b) matches case-insensitive dangerous/non-search scheme `/^(?:javascript|data|file|vbscript|blob|about|tauri|mailto|ftp|http|https):/i`, or (c) has no whitespace and matches `EXPLICIT_SCHEME_RE`. (Benign search queries with colons like `site:wikipedia.org stoicism`, `filetype:pdf stoicism`, or `std::vec` fall through to search encoding!)
  - If input has no whitespace and looks like a hostname (contains `.` with non-empty labels, no leading/trailing dot), validate via `validateResearchUrl(\`https://${trimmed}\`)` (blocking loopback, unspecified, link-local/metadata, multicast, broadcast, and credentials per live `validateResearchUrl` policy).
  - Otherwise encode via `encodeURIComponent(trimmed)` into the selected engine's HTTPS search URL template (`duckduckgo`: `https://duckduckgo.com/?q=`, `brave`: `https://search.brave.com/search?q=`, `google`: `https://www.google.com/search?q=`, `startpage`: `https://www.startpage.com/do/search?q=`, `kagi`: `https://kagi.com/search?q=`, `grokipedia`: `https://grokipedia.com/search?q=`) and pass through `validateResearchUrl`.
- `src/lyceum/ResearchBrowserPane.tsx`: Add compact Search Engine `<select aria-label="Search engine">` in the address `<form>`, placeholder `"Search or enter URL…"`, and route submit through `resolveResearchInput(inputUrl, searchEngine)`.

### 4.3 Calibre-Web Full Parity (`src/library/ReadingCarrel.tsx`, `src/desk/*`, `src/components/EmbeddedWebviewDock.tsx`)
- Wire `"calibre-url": { url?: string }` across `src/desk/types.ts`, `src/desk/eventBus.ts` (reusing `parseResearchUrlPayload`), `src/desk/tauriAdapter.ts` (`listen("desk://calibre-url", ...)`), and `EmbeddedWebviewDock.tsx` (updating `lastOpenedUrl` for `slot === "calibre"`).
- Persist the last navigated Calibre-Web URL in `sessionStorage` keyed by `activeCalibreUrl` (cleared on explicit `× Close` and inside `lockDeskNow` in `src/App.tsx`) so returning to Library seeds `url` from the last page and hits the warm-pool same-URL reuse path.
- Upgrade `src/library/ReadingCarrel.tsx` Calibre-Web toolbar with **Back**, **Forward**, **Home** (calls `calibreBrowserNav("back" | "forward" | "reload")` / navigates to configured endpoint), a read-only URL display pill, a clean loading placeholder inside the dock frame, and pass `layoutEpoch` incremented whenever `scholarly` (Adler Study Rail) toggles so docked bounds re-calibrate immediately.

---

## 5. Crash Reporter & Session Recovery Modal (`#205`)

### 5.1 Rust Crash Breadcrumb & IPC (`src-tauri/src/diagnostics.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/docked_webview.rs`, `src-tauri/src/commands/system.rs`)
- Strengthen `diagnostics::redact_secrets()` to also scrub private/CGNAT/link-local IPs (`10.x`, `172.16-31.x`, `192.168.x`, `169.254.x`, `100.64-127.x`, `fe80::`, `fc00::/fd00::`) and double-escaped Windows paths (`C:\\Users\\<user>\\...`).
- Define in `src-tauri/src/diagnostics.rs`:
  - `MAX_CRASH_REPORT_BYTES = 16 * 1024`.
  - `#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)] #[serde(rename_all = "snake_case")] pub enum CrashKind { RustPanic, WebkitProcessTerminated, WebkitCrashLoop }`.
  - `#[derive(Debug, Clone, Serialize, Deserialize)] #[serde(rename_all = "camelCase")] pub struct CrashReportDto { pub id: String, pub kind: CrashKind, pub occurred_at: String, pub app_version: String, pub os: String, pub slot: Option<String>, pub reason: Option<String>, pub detail: String, pub is_webkit_crash: bool, pub prompt_recovery: bool }`.
  - `write_crash_report(app_data_dir: &Path, report: &CrashReportDto) -> Result<(), String>`: **panic-free** (zero `unwrap`/`expect`, zero `DiagnosticsLog` mutex locks), sanitizes `reason`/`detail` via `redact_secrets()`, validates `slot` against all 5 live labels (`"main"`, `"lyceum-research"`, `"lyceum-research-win"`, `"library-calibre"`, `"library-calibre-window"`), caps `reason` to `<= 256` chars and shrinks `detail` on UTF-8 char boundaries until the serialized JSON byte length is `<= 16_384` bytes, checks `app_data_dir` and target for symlinks, writes atomically via `create_new(true)` `0o600` temp file + `sync_all()` + `fs::rename()`.
  - `read_pending_crash_report(app_data_dir: &Path) -> Result<Option<CrashReportDto>, String>`: checks `app_data_dir` is not a symlink, opens `last_crash.json` with `O_NOFOLLOW` on Unix (and `fs::symlink_metadata` rejecting symlinks/non-files on `#[cfg(not(unix))]`), verifies `file.metadata().is_file()`, reads with `file.take(16_385)` (rejecting `> 16_384` bytes), returns `Ok(None)` on `NotFound` or corrupt JSON (removing corrupt/oversized regular non-symlink files best-effort).
  - `dismiss_crash_report_file(app_data_dir: &Path, expected_id: Option<&str>) -> Result<(), String>`: checks `app_data_dir` is not a symlink, verifies `last_crash.json` is a regular non-symlink file, and removes it iff `expected_id` is `None` or matches the stored `id`.
- **Write hooks:**
  1. **Rust panic hook (`src-tauri/src/lib.rs`)**: Capture `let app_version = app.package_info().version.to_string();` before `std::panic::set_hook(...)`; inside the hook, synchronously call `write_crash_report(&panic_dir, ...)` (`id: uuid::Uuid::new_v4().to_string()`, `kind: CrashKind::RustPanic`, `os: std::env::consts::OS.to_string()`, `prompt_recovery: true`).
  2. **WebKit termination (`src-tauri/src/docked_webview.rs`)**: On `connect_web_process_terminated`:
     - Set `prompt_recovery = (label == "main") || should_emit_crash_loop`.
     - Always record to `DiagnosticsLog`. When `prompt_recovery` is true, write `last_crash.json` (`kind = if should_emit_crash_loop { WebkitCrashLoop } else { WebkitProcessTerminated }`, `is_webkit_crash = true`, `app_version = diag_handle.package_info().version.to_string()`) and emit `"desk://crash-captured"` to `"main"` ONLY when `AppLockState` is unlocked (`!l.is_locked()`). (For `label == "main"`, `last_crash.json` + startup `getPendingCrashReport()` delivers recovery cleanly after reload.)
- **AppLock-gated IPC (`src-tauri/src/commands/system.rs` + `lib.rs`):**
  - `get_pending_crash_report(app, app_lock) -> Result<Option<CrashReportDto>, String>`
  - `dismiss_crash_report(app, app_lock, id: Option<String>) -> Result<(), String>`
  - Add both to `UNLOGGED_DIAGNOSTICS_COMMANDS` in `src/desk/tauriAdapter.ts`.

### 5.2 Portaled Crash Reporter Modal (`src/components/CrashReporterModal.tsx`, `src/Shell.tsx`)
- Wire `getPendingCrashReport`, `dismissCrashReport`, and `"crash-captured"` (validated via `parseCrashReportPayload` in `eventBus.ts`) across `src/desk/{types,client,eventBus,tauriAdapter,previewAdapter}.ts`.
- Mount `CrashReporterModal` inside `ShellFrame` (`src/Shell.tsx`, gated on `boot.kind === "ready"` / unlocked):
  - Fetches `host.getPendingCrashReport()` once on mount and subscribes to `"crash-captured"`.
  - **Replace** `Shell.tsx`'s existing `"webview-crash-loop"` toast subscription with `CrashReporterModal` so crash loops never trigger a duplicate toast + modal simultaneously.
  - Portaled to `document.body` (`typeof document !== "undefined"` guard), `max-h-[85vh] overflow-y-auto`, styled with `.faction-framed` + `<FactionCorners paint={paint} />` when a flagship skin is active, registered with `useDismissLayer("crash-reporter-modal", DISMISS_PRIORITY.blockingModal, open, onDismiss, { occludesWebview: true })`.
  - Actions:
    1. **Copy Redacted Issue Report** (`formatIssueReportMarkdown` + `desk.readDeskLogs(80)` + `desk.deskLogPath()` + clipboard copy + toast).
    2. **Open Diagnostics** (calls `desk.dismissCrashReport(report.id)` best-effort, clears modal state, and navigates to `/settings?section=diagnostics&severity=ERROR`).
    3. **Enable Linux Compatibility Mode** (shown only when `report.isWebkitCrash && report.os === "linux"`; calls `desk.setLinuxCompatMode(true)` and shows relaunch notice).
    4. **Dismiss** (calls `desk.dismissCrashReport(report.id)` and clears local state even on IPC error).

---

## 6. Two-Token `"6 PM"` Time Parser Fix (`src/desk/quickCapture.ts`)

- Update `parseTimeToken` regex to `/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i`.
- In `parseQuickCaptureDetailed`'s token loop, when `time === null`, check the **two-token `am`/`pm` lookahead FIRST** (`i + 1 < tokens.length && /^(?:am|pm)$/i.test(tokens[i + 1] ?? "")` → `parseTimeToken(\`${token} ${tokens[i + 1]}\`)`, advancing `i += 1` when matched) **before** single-token `parseTimeToken(token)` — so `"6:30 pm"` parses as `18:30` (not `06:30` + `"pm"`), `"Dentist next wednesday at 6 PM"` parses `18:00` + title `"Dentist"`, and `"6 items"` stays untouched.

---

## 7. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **AppLock Invariant #1**: `set_update_channel`, `get_pending_crash_report`, `dismiss_crash_report`, `research_browser_park`, and `calibre_browser_park` enforce `app_lock.require_unlocked()?` (with clean no-op `Ok(())` on `park(..., false)` when already locked and webview is already closed); `desk://crash-captured` and `url_event` check `!l.is_locked()` before emitting; `local_lock_lock_now` hard-closes (`close()`) all docked child webviews and companion windows and clears Calibre-Web `sessionStorage`.
- **Symlink, TOCTOU & Size-Cap Safety**: Both `update_channel.json` (`<= 1 KiB`) and `last_crash.json` (`<= 16 KiB`) enforce `O_NOFOLLOW`, `metadata().is_file()`, `File::take(MAX + 1)`, `0o600` atomic `create_new` + `rename`, and fail-closed symlink rejection; `redact_secrets()` scrubs private/CGNAT/link-local IPs, `C:\\Users\\` paths, tokens, and credentials.
- **URL Guard & Updater Integrity**: `resolveResearchInput` validates every explicit scheme and generated URL through `validateResearchUrl` (blocking dangerous schemes, loopback, unspecified, link-local/metadata, multicast, broadcast, credentials); `resolve_update_endpoint` validates Forgejo path segments against `^[A-Za-z0-9._-]{1,128}$`, caps API responses at `256 KiB` with 15s timeout, and fails closed without leaking `Authorization` headers; `version_comparator` enforces strict prerelease parity per channel.

---

## 8. Verification & Acceptance Criteria

1. **Rust Tests (`cargo test --manifest-path src-tauri/Cargo.toml`)**:
   - `update_channel.json` read/write/corrupt/symlink tests, `resolve_update_endpoint` `/releases/download/<tag>/<asset>` allowlist & rejection tests, prerelease-parity `version_comparator` & `is_downgrade` tests.
   - `write_crash_report` / `read_pending_crash_report` / `dismiss_crash_report_file` tests (IP & path redaction, 16 KiB truncation/rejection, symlink rejection, mismatched-id preservation).
   - `docked_webview` warm-pool `park` / `about:blank` allow-without-event / same-URL skip tests.
2. **Frontend Tests (`bun test`)**:
   - `urlGuard.test.ts`: `resolveResearchInput` across all 6 search engines, domains, benign colon queries (`site:wikipedia.org stoicism`, `std::vec`), dangerous schemes (`javascript:`, `file:`), and blocked loopback/link-local/metadata IPs.
   - `roomUiState.test.ts`: `researchSearchEngine` persistence + prototype-safe fallback.
   - `quickCapture.test.ts`: `"Dentist tomorrow 6 PM"`, `"Dentist next wednesday at 6:30 pm"`, `"Standup 12 am"`, and `"6 items"` non-match.
   - `previewAdapter` / `eventBus` (`parseCrashReportPayload`) parity tests.
3. **Build, Typecheck, Code Review & Leak Gate**:
   - `cargo test --manifest-path src-tauri/Cargo.toml`, `./node_modules/typescript/bin/tsc --noEmit`, `bun test`, `bun run build`, single-pass two-axis `code-review` (Standards + Spec Drift), and `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` (`0 findings`).
