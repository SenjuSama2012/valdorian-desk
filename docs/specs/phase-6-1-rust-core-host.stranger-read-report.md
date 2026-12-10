# Stranger-Read Report — `docs/specs/phase-6-1-rust-core-host.md`

## Fence
- **IS:** Structural deepening, live bug fixes, and AppSec hardening in `core/src/db/`, `src-tauri/src/`, `sync-server/src/`, and `docs/store-verbs.md` (`SyncCodec`, Rust `TurnEngine` + `HermesGateway`, `HostState` + Desk MCP + `Store::board_card`, `SyncAccountClient` + `AuthStore`).
- **IS NOT:** Frontend React/TypeScript changes (Waves 2 & 3), new SQLite tables or breaking schema migrations, new MCP tools, new `Sync Server` wire routes, or new product features.

---

## Round 1 — 2026-12-10

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Triage |
| --- | --- | --- | --- | --- |
| W1-R1-01 | Blocker | Naive, Skeptic, Hostile | `Store::board_card` already exists privately with 28 callers (`Result<BoardCard, String>`) and `JOIN boards`; needs `pub fn` + static `concat!` SQL + `AND b.deleted_at IS NULL`. | **Fix** (updated §3) |
| W1-R1-02 | Blocker | Naive, Skeptic, Hostile | `SyncPayload` must lock paired `(EntityType, SyncPayload)` (no `#[serde(tag)]`), specify all 13 entity schemas verbatim (`NOT NULL` timestamps, `tags_json`, `folder`, `assignee`/`cadence`/`priority` `1..=99` + exact legacy map, `board_card_event` `column_id↔column_sync_id`, `focus_sitting` normalization). | **Fix** (updated §1) |
| W1-R1-03 | Blocker | Hostile | MCP `Host` header missing (DNS rebinding) and `/mcp/pair` returns `423 Locked` before pairing-code validation (contradicting spec). | **Fix** (updated §3 & Trust Boundary) |
| W1-R1-04 | Blocker | Hostile | `auth_revoke_device` URL path injection (`device_id`), `auth_logout` ignoring keychain refresh token, and cross-account contamination on account switch. | **Fix** (updated §4 & Trust Boundary) |
| W1-R1-05 | Blocker | Hostile | `HermesGateway` legacy methods bypass `validate_agent_endpoint` and leak MainRig bearer token (`send_message`), IPv6 ULA / `localhost.` gaps, unbounded/TOCTOU `read_env_value`, symlink `discover_local_profiles`. | **Fix** (updated §2 & Trust Boundary) |
| W1-R1-06 | Blocker | Hostile | SQL `format!` in `sync.rs`/`cards.rs`, weak `books.source_url` prefix check, and `sync_deferred` `LIMIT 100` single-pass starvation DoS. | **Fix** (updated §1 & Trust Boundary) |
| W1-R1-07 | Blocker | Hostile | `set_sync_cursor` prematurely hardcodes `initial_backfill = 1` before `backfill_sync_ids` runs. | **Fix** (updated §1) |
| W1-R1-08 | Blocker | Naive, Hostile | Decoupling `HermesGateway::stream_turn` from `ActiveRunRegistry` breaks 90s SSE idle-timeout suspension during approvals + async `dyn` trait / `reqwest::blocking` panic hazard. | **Fix** (updated §2) |
| W1-R1-09 | Blocker | Naive, Skeptic, Hostile | `HostState` ownership (`Arc<HostStateInner>`), `ProposalEngine` single-lock `recheck`+delete+audit (no TOCTOU/deadlock), SQLite-first + logged best-effort Adler prune, and existing `DeskEvents` reuse. | **Fix** (updated §3) |
| W1-R1-10 | Major | Hostile | Legacy `"delete"` → `"tombstone"` normalization must align with AEAD `delta_aad` and pull integrity checks. | **Fix** (updated §1) |
| W1-R1-11 | Major | Naive, Skeptic, Hostile | `SyncAuthPort` missing `refresh_session`, `clear_local_session` missing `auth` arg & `session_epoch` anti-race guard, `SyncServerPort` `GET`/`PUT` key-check split & `exclude_self` device identity. | **Fix** (updated §1 & §4) |
| W1-R1-12 | Major | Naive, Skeptic, Hostile | `GatewayEvent` missing `Tool`/`Status`/approval IDs; `HermesGateway` missing 3 `HermesPort` methods (`chat_with_agent`, `dry_run_capabilities`, `discover_missing_models`); `room_say` & `coordinator.rs` boundaries. | **Fix** (updated §2) |
| W1-R1-13 | Major | Naive, Hostile | `AuthStore` must keep `argon2_sem` async outside `db.exec` and map `NotFound`/`InvalidPassword`/`Locked` to uniform `401 "Invalid credentials"`. | **Fix** (updated §4) |
| W1-R1-14 | Major | Naive, Skeptic, Hostile | `Local App Lock` allowlist (`auth_get_status`, `local_lock_unlock`, `*_browser_close`), webview close on `local_lock_lock_now`, and re-checking lock before background sync event emission. | **Fix** (updated §1 & §4) |
| W1-R1-15 | Minor/Nit | All | `ProposalQueue` cap (64 pending / 256 retained), oversized delta diagnostic warning, crate boundary split for two-`Store` tests, `auth/mod.rs` re-exports, sanitized outbox error log. | **Fix** (updated §1, §3, §4, Verification) |

**Round 1 Verdict:** Needs Round 2 verification (all Blockers/Majors fixed autonomously; 0 Hand-Backs).

---

## Round 2 (Final) — 2026-12-10

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed).

### Real Fixes Applied to `docs/specs/phase-6-1-rust-core-host.md`
1. **Corrected all 7 `SyncPayload` entity schemas to match `core/src/db/schema.rs` verbatim** (`board_card` `lane`/`at_time`/`card_type`/`diablo_marked_at`/`remind_minutes`/`reminded_at` + `column.board_id == board_id` check; `calendar_event` `day`/`kind`/`text`/`at_time`; `focus_sitting` `body`; `focus_line` no `bucket`; `book` `source_kind` + `url = "2"` in `core/Cargo.toml` + complete SSRF blocklist fail-closed on non-empty `source_url`; `note` `content`/`location`; `highlight` `text`/`location`; bounded `Conflict Copy` `entity_sync_id` `<= 58` bytes; `OutboxDelta`/`DecryptedRemoteDelta` raw `op: String` during AEAD check).
2. **Closed Round 2 AppSec Blockers & Majors:** blocked IPv6 ULA (`fc00::/7`) inside `HermesDnsResolver` (`src-tauri/src/net_guard.rs`), raw path-traversal check before `Url::parse` in `validate_agent_endpoint_strict`/`validate_probe_url`, `list_agents`/`dry_run_capabilities` endpoint validation, `profile_token` via `safe_env_path`, `O_NOFOLLOW` + `fstat` regular-file + 64 KiB cap in `read_env_value`; strict single-`Host` + exact `(scheme, host, port)` `Origin` + `/mcp/pair` lock check *after* code match and *before* slot consumption + `O_NOFOLLOW`/parent-dir/256B cap in `load_mcp_token`; `macro_rules! card_sql` across all 6 `cards.rs` sites; `session_epoch` checked *inside* `with_store` and `ram.lock()` critical sections; `delete_agent`/`delete_room` runs `before_delete`+SQLite delete *before* cancelling active turns; `local_lock_lock_now` sets `locked = true` *before* closing webviews; fail-closed 64-pending `ProposalQueue` cap; bounded HTTP JSON response reads (4 MiB / 64 KiB); `allow_local_http` on `SyncServerPort`; `Uuid::parse_str` on `sync-server` `revoke_device`.

### Filed `goldfish-followup` Issues
- `#29` — `[goldfish] phase-6-1: enforce brute-force cooldown on local_lock_change_passphrase and local_lock_disable`
- `#30` — `[goldfish] phase-6-1: audit and sanitize raw rusqlite error strings across untouched core/src/db/cards.rs queries`

**Spec Hygiene Gate:** Clean (zero process residue, zero open working rules).
**Pass.**
