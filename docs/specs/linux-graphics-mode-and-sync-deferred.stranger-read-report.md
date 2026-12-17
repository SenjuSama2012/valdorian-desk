# Stranger-Read Report: `docs/specs/linux-graphics-mode-and-sync-deferred.md`

## Fence
- **IS:** Replacing Linux `disable_dmabuf` with a 4-mode `Linux Graphics Mode` (`auto` with hybrid NVIDIA+AMD/Intel `/sys/class/drm` detection defaulting to XWayland GPU `GDK_BACKEND=x11`, `wayland`, `x11`, `software` with Low-FX CSS), Settings → Diagnostics + System Tray submenu + safe `cwd` AppImage restart, fixing `apply_board_card_event` so non-UUID `field = "column"` names apply instead of deferring forever, surfacing `sync_deferred` count in `SyncStatusDto` / `SyncWidget` / `AccountSecuritySection` / `accountSecurityModel`, and closing already-fixed Forgejo `#111`.
- **IS NOT:** Changing Windows/macOS graphics backends, changing E2EE crypto or sync server envelope validation, adding SQLite schema migrations, or building a universal context menu / new Boards features.

---

## Round 1

- **Readers:** Naive (completed), Skeptic (completed), Hostile (completed)
- **Result:** Blockers and Majors found — all unambiguous technical/codebase defects resolved autonomously; advancing to Round 2 verification.

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R1-1 | Blocker | Hostile | In-app `app.restart()` inherits `main.rs`-injected `GDK_BACKEND` / `WEBKIT_DISABLE_DMABUF_RENDERER`, preventing mode switches from taking effect after restart. | Fix | Added companion internal marker env vars (`VALDORIAN_DESK_INTERNAL_GDK_BACKEND`, `VALDORIAN_DESK_INTERNAL_DISABLE_DMABUF`) stripped at the single-threaded start of `main()` via `resolve_startup_env`. |
| R1-2 | Blocker | Naive, Skeptic | UUID-only check in `apply_board_card_event` breaks `seed:col:*` seeded column `sync_id` translation. | Fix | Updated §3.1 to query `board_columns WHERE sync_id = ?1` with `val.trim()` first, deferring on `Ok(None)` when `Uuid::parse_str` OR `starts_with("seed:col:")`, accepting plain display names directly, and propagating SQLite `Err(_)`. |
| R1-3 | Blocker | Naive, Skeptic | `src/index.css` does not exist; root stylesheet is `src/styles/globals.css`. | Fix | Updated §2.4 to target `src/styles/globals.css` with explicit `html[data-perf="compat"]` selectors (blur, shadows, decorative animations while keeping `.animate-spin`). |
| R1-4 | Blocker | Skeptic, Naive, Hostile | Re-deriving startup state in `commands/system.rs` breaks `env_override` and pre-restart `effective_mode`; external env override precedence & non-Linux behavior underspecified. | Fix | Mandated `OnceLock<StartupGraphicsState>` captured before `set_var` in `main.rs`, defined external override → `effective_mode` precedence + ASCII 32-char sanitization, and specified non-Linux defaults + hiding card when `!is_linux`. |
| R1-5 | Major | Hostile, Skeptic, Naive | Missing `O_NOFOLLOW` on `linux_graphics_mode` read (TOCTOU) and `/sys/class/drm` `.take(32)` applied before filtering connectors. | Fix | Added `unix_o_nofollow_flag()` + `file.metadata()?.is_file()` + `take(65)` in §2.1, and capped raw `read_dir` at 256 / matched `card<digits>` at 32 in §2.2. |
| R1-6 | Major | Skeptic | Legacy `get_linux_compat_mode` / `set_linux_compat_mode` wrappers are YAGNI dead code (all callers internal). | Fix | Removed legacy IPC and `SystemHost` wrappers cleanly in §2.5 / §2.1, updating `previewAdapter.test.ts`. |
| R1-7 | Major | Naive, Skeptic | `data-perf="compat"` boot effect misses `AppLock` unlock transition and Onboarding if placed in `Shell.tsx` or mount-only. | Fix | Pinned effect to `src/App.tsx` gated on `boot.kind === "ready" || boot.kind === "onboarding"` with StrictMode `cancelled` guard. |
| R1-8 | Major | Naive, Hostile | `CrashReporterModal` CTA ambiguous for `software` mode, restart timing, and crash-kind scope. | Fix | Specified `report.isWebkitCrash && report.os === "linux"`, 3-way behavior (`wayland` → `x11`, `x11` → `software`, `software` → info note), and save + inline `"Restart Desk Now"` button. |
| R1-9 | Major | Naive, Hostile, Skeptic | System Tray `tray_restart` placement/OS scope, Settings→Tray checkmark sync, and GTK-free test seam unspecified. | Fix | Specified Linux-only `tray_restart` below submenu, `TrayState::sync_linux_graphics_mode_checks`, and pure `apply_tray_graphics_mode` test seam. |
| R1-10 | Major | Naive, Skeptic | `AccountSecuritySection.tsx` omitted `deferred_notice`; `SyncWidget.tsx:215` `title`, `last_error` suppression, and `bun test` export seam unspecified. | Fix | Added `AccountSecuritySection.tsx` amber banner, `SyncWidget.tsx` tooltip + `last_error` suppression + exported pure helpers. |
| R1-11 | Minor | Naive, Hostile, Skeptic | Citation mismatches (`place_board_card_with_assignees`, `rollback_update`), Unix `/` fallback in `choose_safe_restart_dir`, `finalize_deferred_deltas` total drained count, `GLOSSARY.md` legacy entry, and `NIGHTLY_IN_PROGRESS` / `fieldManualData.ts` targets. | Fix | Fixed all citations, added `/` fallback, specified total drained count for `checkpoint_wal_passive()`, superseded legacy `GLOSSARY.md` entry, and named exact doc targets. |

---

## Round 2

- **Readers:** Naive (completed — 0 Blockers, 0 Majors, 5 Minors), Skeptic (completed — 0 Blockers, 1 Major, 4 Minors), Hostile (completed — 0 Blockers, 2 Majors, 3 Minors, 2 Nits)
- **7-Point Hostile Security Pass:** All applicable domains Pass (no Blockers).
- **Database & Persistence Audit:** Pass (zero schema migration, bounded queries, fail-closed AEAD/SQLite error propagation).
- **Spec Hygiene Gate:** Clean (zero process residue, zero open working-rules sections).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R2-1 | Major | Skeptic, Hostile, Naive | Duplicated target-mode check and unresolvable Pending Restart loop when an external `env_override` is active. | Fix | Added authoritative `restart_required: bool` to `LinuxGraphicsModeStatusDto` (`env_override.is_none() && resolve_target_mode(mode, hybrid_gpu_detected) != effective_mode`). |
| R2-2 | Major | Hostile, Naive | Empty-string external env vars (`GDK_BACKEND=""` / `WEBKIT_DISABLE_DMABUF_RENDERER=""`) could misreport `effective_mode`. | Fix | Clarified Rule 4 in `resolve_startup_env` so explicit `""` downgrades `Software` → `Wayland` / `X11` → `Wayland` when Rule 5 declines to overwrite it. |
| R2-3 | Minor | Naive, Skeptic, Hostile | Non-Linux `set_linux_graphics_mode` behavior, `#[cfg(not(unix))]` symlink check + `create_dir_all` in `write_persisted_mode`, `CrashReporterModal` stale copy + loading state + best-effort `dismissCrashReport` before restart, tray error checkmark re-sync, `App.tsx` `isUnlockedBoot` dep, `translate_col` return type, `drained > 0` setting `changed = true`, PCI `0xffff` exclusion, and unconditional stale internal marker cleanup. | Fix | Applied all 9 precision clarifications directly to `docs/specs/linux-graphics-mode-and-sync-deferred.md`. |

### Final Verdict

**Pass.**

- **Spec SHA-256:** `a12648318ea6ed0847396f530d22935aefe4c16a4af10ef891d2040bd70f4096`
- **Follow-Up Issues Filed:** None (0 leftover Majors or non-trivial Minors).
- **Real Fixes Applied:**
  - `docs/specs/linux-graphics-mode-and-sync-deferred.md` (Round 1 + Round 2 fixes above)
  - `GLOSSARY.md` (added `Linux Graphics Mode` and `Deferred Sync Row`, marked legacy `Linux Compatibility Mode` superseded)
