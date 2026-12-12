# Goldfish Stranger-Read Report — Phase 15A (Wave 1): Update Channels, Warm-Pooled Browser & Crash Reporter

- **Spec:** `docs/specs/phase-15a-channels-browser-crash.md`
- **Status:** `Pass` (Round 2 verified; 0 Blockers, all unambiguous Majors fixed in-spec)
- **Spec SHA-256:** `b17a8f105df888f87918a5b6e23926fac265003dab461321a1168c74007659eb`
- **Date:** 2026-12-12
- **Rounds Run:** 2 / 2 (hard cap respected)
- **Hand-Backs:** 0
- **Follow-Up Issues Filed:** 0

---

## Round 1 Summary (3 Isolated Readers)

| Reader | Blockers | Majors | Minors | Nits | Key Findings Fixed |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Naive** | 2 | 3 | 4 | 1 | Allowed exact `about:blank` without emitting `url_event` in `on_navigation`; locked `docked_webview::park(...)` + AppLock-gated `research_browser_park` / `calibre_browser_park` + `parkNow(clearPage)` contract; fixed colon search queries (`site:wikipedia.org stoicism`, `std::vec`); wired both `offer_update` and `download_update`; added Calibre-Web `sessionStorage` URL persistence & `SettingsRoom` live sync; superseded `Shell.tsx`'s `"webview-crash-loop"` toast. |
| **Skeptic** | 4 | 5 | 2 | 0 | **B1:** Checked two-token `am`/`pm` lookahead **before** single-token `parseTimeToken` so `"6:30 pm"` parses `18:30`. **B2:** Fixed E0515 borrow via `existing.url().is_ok_and(...)`. **B3:** Allowed `about:blank` in `on_navigation`. **B4:** Captured `is_downgrade` via `Arc<AtomicBool>` inside `version_comparator` without adding `semver`. Aligned Research Browser IP policy, AppLock unmount no-op on `park(false)`, rolling `nightly` tag update + asset pruning, and `CrashKind` `snake_case`. |
| **Hostile** | 3 | 4 | 3 | 0 | Enforced `^[A-Za-z0-9._-]{1,128}$` + 15s timeout + `256 KiB` cap + fail-closed token handling on Forgejo API resolution; enforced prerelease parity in `version_comparator`; mandated `O_NOFOLLOW` + `metadata().is_file()` + `File::take` on `update_channel.json` & `last_crash.json`; added private/CGNAT/link-local IP & `C:\\Users\\` redaction to Rust `redact_secrets()`; mandated CI supply-chain pinning (`permissions: {}`, SHA-pinned actions, `$RUNNER_TEMP` `0600` curl configs, `target_commitish: "$GITHUB_SHA"`). |

---

## Round 2 Summary (3 Fresh Isolated Readers)

| Reader | Blockers | Majors | Minors | Nits | Resolution |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Naive** | 0 | 1 | 2 | 1 | Expanded static `slot` allowlist to include companion windows (`"lyceum-research-win"`, `"library-calibre-window"`); clarified `FORGEJO_LATEST_URL` legacy alias; locked `EmbeddedWebviewDock` deferred open when `occlusionCount > 0`; gated all 3 `url_event` emit sites on `!is_locked()`. |
| **Skeptic** | 0 | 2 | 3 | 1 | Gated Forgejo `/api/v1/repos/...` resolution strictly on `is_private_updater_host(&parsed) || token.is_some()` so `github.com` URLs pass straight through; expanded `slot` allowlist; aligned `slot === "calibre"` & `activeCalibreUrl`-keyed `sessionStorage`; noted `lib.rs:773-791` test update. |
| **Hostile** | 0 | 1 | 3 | 2 | Extended fail-closed Forgejo token error to `/releases/latest/download/` as well; set `cancel-in-progress: false` on nightly CI concurrency; enforced `reason <= 256` chars + serialized byte-length shrink loop `<= 16_384` bytes in `write_crash_report`; made dangerous scheme check case-insensitive; added `#[cfg(not(unix))]` `symlink_metadata` parity. |

---

## Gate Result
**PASS** — Pre-approved by user to proceed directly into the Autonomous Build Engine on branch `feat/phase-15a-channels-browser-crash` (stopping cleanly before `git push` / PR).
