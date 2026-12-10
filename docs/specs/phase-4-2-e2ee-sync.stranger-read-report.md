# Stranger-Read Report: `docs/specs/phase-4-2-e2ee-sync.md`

## Round 1

- **Spec:** `docs/specs/phase-4-2-e2ee-sync.md`
- **Fence:**
  - **IS:** Track 4.2 — Client E2EE crypto (`src-tauri/src/sync_crypto.rs`), additive `user_version = 32` migration + `core/src/db/sync.rs` outbox/cursor/deferred/conflict rules across synced workspace tables, `src-tauri/src/sync_engine.rs` + `commands/sync.rs`, `sync-server/` `/v1/sync/*` endpoints + quotas + `valdorian-sync backup` CLI, `sync-server/deploy/` hardened Docker/LXC/Caddy kit, and Settings/DeskStatusBar Sync UI controls.
  - **IS NOT:** Track 4.1 Auth/2FA, Track 4.3 First-Run Onboarding wizard, large binary Library PDF/EPUB sync, `library-adler.json` sidecar sync, Chat transcript sync, browser `localStorage` UI preferences, machine-local secrets sync, or Android F-Droid client app.
- **Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`, 7-Point Security Pass)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R1-01 | **Blocker** | Hostile, Skeptic, Naive | Wrong excluded column name (`books.file_path` vs real `books.source_path`) risking local path exfiltration & arbitrary local file read | **Fix** (exclude `books.source_path` in both outbox and `apply_remote_delta`) |
| R1-02 | **Blocker** | Hostile | AEAD AAD omitted `delta_id`/`hlc`, used ambiguous `:` delimiter, omitted inner-vs-outer check & fail-closed AEAD halt | **Fix** (NUL-delimited AAD with `delta_id` & `hlc`, verify decrypted fields match outer envelope, halt without advancing cursor on auth failure) |
| R1-03 | **Blocker** | Hostile, Skeptic, Naive | Missing `require_unlocked(&lock_state)?` on `sync_*` IPC commands & unguarded post-setup "Reveal" modal | **Fix** (mandate `require_unlocked` on all 4 `sync_*` commands; one-time display at generation only in v1) |
| R1-04 | **Blocker** | Hostile, Naive | `sync_engine.rs` did not mandate reusing Track 4.1 `net_guard.rs` + single-flight refresh mutex | **Fix** (mandated reuse of `net_guard.rs` client & single-flight refresh + `desk://sync-updated` UI event) |
| R1-05 | **Blocker** | Hostile, Naive | `GET /v1/sync/pull` OOM DoS (`limit=200` × 256 KiB), `POST /v1/sync/push` metadata quota bypass, unscoped `4 MiB` body limit, and missing pull DTO / `exclude_self` cursor semantics | **Fix** (`4 MiB` cumulative pull byte budget, server-side field/blob length validation + 256B metadata overhead, route-scoped `4 MiB` limit, exact pull DTO, idempotent retry quota check) |
| R1-06 | **Blocker** | Hostile, Naive | `valdorian-sync backup <dest>` & `focus.db.pre-sync.bak` symlink/ancestor TOCTOU, live-DB self-overwrite, and journal permission leak (`focus.db` vs `desk.db`) | **Fix** (canonicalize parent, reject `<dest>` inside `<data_dir>`, `PRAGMA journal_mode = OFF`, close before `sync_all` + `rename`, fixed filename `focus.db.pre-sync.bak`) |
| R1-07 | **Blocker** | Naive, Skeptic, Hostile | `desk_settings` has only `mcp_port`/`netbird_bind_ip` (UI prefs live in `localStorage`); dead `research_entries` table; missing exact `entity_type` enum & per-entity payload schemas; `notes` has `content`/`location` (no `title`); `focus_sittings` singleton `CHECK (id = 1)` & seeded row `sync_id` collisions; missing `deleted_at IS NULL` read filter & outbox capture seam | **Fix** (trimmed to 13 active tables; cut `desk_preference` & `research_entries` YAGNI; enumerated all 13 `entity_type` strings & payload rules; deterministic `sync_id` for `focus_sittings` & seeded defaults; explicit soft-delete `deleted_at IS NULL` filter + Rust Store outbox capture + `notes` Conflict Copy in `content` header) |
| R1-08 | **Major** | Naive, Skeptic, Hostile | Crockford Base32 decoder order (`VALD-` before `L->1`), checksum byte position + non-zero trailing bit rejection, `PUT /v1/sync/key-check` before local keychain write, `sync_deferred` SQLite persistence, HLC 6-digit counter & drift rule, deterministic Conflict Copy `sync_id` | **Fix** (all specified unambiguously in §2, §3, §5) |
| R1-09 | **Major** | Hostile, Naive, Skeptic | Docker `compose.yml` container bind `VALDORIAN_BIND_ADDR=0.0.0.0:8742`, `/data` `0700` chown, `tmpfs` `noexec,nosuid,nodev`, systemd `StateDirectory=valdorian-sync` + `UMask=0077`, `DeskStatusBar.tsx` path fix, case-insensitive `VALD` scrubber & `Debug` redaction | **Fix** (all updated in §5.2 & §6) |
| R1-10 | **Minor** | Skeptic, Naive, Hostile | `library-adler.json` out of scope, `previewAdapter.ts` contract, `audit_events` for `/v1/sync/*`, oversized delta handling, shared Crockford/QR/keyring helpers with Track 4.1 | **Fix** (all added cleanly) |

- **Round 1 Verdict:** **Proceed to Round 2** after applying all autonomous Fixes (`0 Hand back` items).

---

## Round 2 (Final Verification Pass)

- **Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`, 7-Point Security Pass)
- **Raw Counts:** Hostile: **0 Blockers, 0 Majors**, 2 Minors, 1 Nit (all 7 OWASP 2025 surfaces PASS!) · Naive: 2 Blockers, 6 Majors, 2 Minors, 3 Nits · Skeptic: 2 Blockers, 5 Majors, 4 Minors

### Deduplicated Findings & Fixes Applied

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R2-01 | **Blocker** | Naive, Skeptic | `board_cards` payload field names mismatched live `schema.rs` (`description`, `card_date`, `at_time`, `card_type`, `priority`, `diablo_marked_at`, `remind_minutes`, `reminded_at`) and `calendar_events` has no `card_id` | **Fix** (aligned §3.1 exactly to `core/src/db/schema.rs`) |
| R2-02 | **Blocker** | Naive, Skeptic | Conflict Copy lacked `base_hlc` causality & `losing_delta_id` when local lost | **Fix** (added `base_hlc` to delta envelope; only winning device emits deterministic Conflict Copy using `remote.delta_id`) |
| R2-03 | **Major** | Naive, Skeptic | `highlights` has update/delete verbs (HLC LWW, not append-only); soft-delete cascade & Local-Only hard-delete clarity; `focus_sittings` ignores tombstones | **Fix** (updated §3.1 & §3.3) |
| R2-04 | **Major** | Naive, Skeptic | Pull-first when joining existing workspace (`key-check` == `200`), scope `seed:col:<slug>` to `seed:board:default`, deterministic `seed:note:how-to-read-1` | **Fix** (updated §1, §3.1, §3.3, §5.1) |
| R2-05 | **Major** | Skeptic, Naive | Move `focus.db.pre-sync.bak` into `Store::backup_snapshot` (`focus-core`); add `qrcode`+`png` crates in `src-tauri/Cargo.toml`; cap client push batches at `<= 3.5 MiB` JSON; add `server_key_check_initialized` to `SyncStatusDto` | **Fix** (updated §1, §3.3, §5.1) |
| R2-06 | **Minor** | Hostile, Skeptic, Naive | Clean up Clock Skew Guard wording, JS `/gi` regex for `sanitizeDiagnosticsText`, normalize empty `<dest>.parent()` to `"."`, `auth_revoke_device` sync cleanup, explicit `"sync"`/`"reminders"` branches in `DeskStatusBar.tsx` | **Fix** (all applied cleanly) |

- **Follow-Up Issues Filed:** None required (all Round 2 findings were unambiguously fixed in the spec).
- **Spec Hygiene Gate:** Clean (zero process residue, zero open working-rules sections).

**Pass.**
