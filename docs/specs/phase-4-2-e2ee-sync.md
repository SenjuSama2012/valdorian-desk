# Spec: Phase 4.2 — Zero-Knowledge E2EE Multi-Device Sync & `valdorian-sync` Deployment

- **Wayfinder Map:** Forgejo `#1` (*Phase 4 Wayfinder Map: Auth & 2FA, E2EE Multi-Device Sync, and First-Run Onboarding*)
- **Decision Tickets:** Forgejo `#4` (*Track 4.2a: E2EE Sync Wire Protocol, Delta Log & Conflict Resolution*) & Forgejo `#5` (*Track 4.2b: Sync Server Hardening, Quotas & Deployment*)
- **Depends On:** `docs/specs/phase-4-1-auth-2fa.md` (Track 4.1 Auth, `valdorian-sync`, `net_guard.rs`, `keyring 3`, `AppLockState`)
- **Domain Terms (`GLOSSARY.md`):** **Sync Account**, **Sync Server**, **Sync Recovery Key**, **Device Session**, **Sync Delta**, **Conflict Copy**, **Desk Status Bar**

---

## 1. Purpose & Fence

### In Scope (Track 4.2)
1. **Client E2EE Crypto Module (`src-tauri/src/sync_crypto.rs`):**
   - 256-bit CSPRNG **Sync Recovery Key** formatted as Crockford Base32 groups (`VALD-XXXXX-...`) with appended 1-byte checksum, optional QR PNG (`qrcode` + `png` crates in `src-tauri/Cargo.toml`, MIT/Apache-2.0; reuses Track 4.1's `keyring = "3"` helper), and `HKDF-SHA256` subkey derivation (`sync-dek`, `key-verify`).
   - `XChaCha20Poly1305` (`chacha20poly1305 0.11`, 24-byte random nonces) with canonical NUL-delimited AAD binding `(version, account_id, delta_id, entity_type, entity_sync_id, op, hlc)`.
   - Zero-knowledge `key_check_blob` verification (`"valdorian-sync-key-check-v1"`) so a second device catches a wrong recovery key in <10ms before pulling deltas.
   - OS keychain custody (`keyring = "3"`, service `"valdorian-desk.sync-key"`, key `"recovery-key:<account_id>"`, 64-char hex = 64 bytes) with RAM-only `Zeroizing` fallback on `NoStorageAccess` (never plaintext on disk).
2. **Client Sync Engine & Additive SQLite Migration (`core/src/db/sync.rs`, `core/src/db/schema.rs` `user_version = 32`, `docs/store-verbs.md`, `src-tauri/src/sync_engine.rs`):**
   - Additive `sync_id TEXT`, `sync_hlc TEXT`, `deleted_at TEXT` columns on the **13 active synced workspace tables** (`board_groups`, `boards`, `board_columns`, `board_cards`, `board_card_events`, `card_diablo_lines`, `calendar_events`, `focus_sittings`, `focus_lines`, `drafts`, `books` metadata-only excluding `source_path`, `notes`, `highlights`).
   - Three sync bookkeeping tables (`sync_cursor_state`, `sync_outbox`, `sync_deferred`). Keep `focus-core` free of crypto crates (encryption/decryption happens in `src-tauri/src/sync_crypto.rs`; `uuid = { version = "1", features = ["v4"] }` added to `core/Cargo.toml` for `sync_id`/`delta_id`).
   - Hybrid deterministic conflict resolution: append-only union for `board_card_events` (ADR 0012); HLC Last-Write-Wins for structured entities and `highlights`; deterministic **Conflict Copy** (emitted by the winning device using `base_hlc` causality) for concurrent offline edits to `drafts` & `notes`; soft-delete tombstones (`deleted_at IS NULL` filtered across all `Store` reads/counts, cascading explicitly to children).
   - Debounced push (`2s` after local write) + background pull poll (`30s` + window focus + manual `Sync Now`) over Track 4.1's `net_guard.rs` HTTPS client and single-flight refresh mutex.
   - Zero-loss Local-to-Sync initial upgrade: atomic symlink-safe `0o600` pre-sync backup (`Store::backup_snapshot` → `focus.db.pre-sync.bak`), pull-first when joining an existing encrypted workspace (`GET /v1/sync/key-check` == `200`) so fresh-DB seeded rows never clobber Device 1, one-time `sync_id` backfill (deterministic IDs for `focus_sittings` and fresh-DB seeded defaults), and batched push (`<= 100` deltas AND `<= 3.5 MiB` serialized JSON per batch).
3. **Server Sync Endpoints & Online Backup CLI (`sync-server/`):**
   - `GET /v1/sync/key-check`, `PUT /v1/sync/key-check`, `POST /v1/sync/push`, `GET /v1/sync/pull`, `GET /v1/sync/status`.
   - Strict quotas & DoS caps: `256 KiB` max per delta ciphertext, `100` deltas / `4 MiB` max per push batch (scoped strictly to `/v1/sync/push`), `4 MiB` cumulative response budget on `/v1/sync/pull`, `250 MiB` default per-account storage quota (`VALDORIAN_MAX_ACCOUNT_BYTES`, counting ciphertext + nonce + 256B metadata overhead), returning `413` / `507`.
   - `valdorian-sync backup <dest>` subcommand (reads `VALDORIAN_DATA_DIR`, optional `--data-dir <dir>`) using SQLite's online backup API writing atomically to `0o600` (symlink-safe, blocking live-DB self-overwrite).
4. **Hardened Self-Host Deployment Kit (`sync-server/deploy/`):**
   - Multi-stage `Dockerfile`, `compose.yml`, Proxmox LXC `valdorian-sync.service` systemd unit, and `Caddyfile.example`.
5. **Desktop UI Sync Controls (`src/desk/*`, `src/settings/AccountSecuritySection.tsx`, `src/components/DeskStatusBar.tsx`):**
   - Add Sync & Encryption card to Settings → Account & Security + Sync widget registered in `StatusWidgetId` (`src/components/status-bar/statusBarModel.ts`) and rendered in `src/components/DeskStatusBar.tsx`.

### Out of Scope (Explicitly Parked)
- **First-Run Onboarding wizard & Recovery Key print ceremony UX:** Track 4.3 (`docs/specs/phase-4-3-onboarding.md`).
- **Large binary blob sync & Library sidecars:** Library PDFs/EPUBs, `books.source_path`, and `library-adler.json` are excluded from v1 sync.
- **Browser `localStorage` UI preferences & dead tables:** `desk_settings` (holds only machine-local `mcp_port`/`netbird_bind_ip`), `localStorage` theme/paint/skin/date preferences, and unused `research_entries` are excluded from v1 sync.
- **Chat transcripts:** `chat_threads`, `chat_messages`, `room_messages`, `scoped_threads`, `scoped_messages`, `agent_messages` are excluded from v1 sync.
- **Machine-local secrets:** `agents` (`env_path`, Hermes API keys), Desk MCP tokens/bind IPs, `mcp_audit_log`, `sync_account_state`, and `local_app_lock` are permanently excluded.
- **Post-setup Recovery Key reveal:** Track 4.2 displays the Sync Recovery Key **once** at generation (`sync_generate_recovery_key`); post-setup reveal is out of scope in v1.
- **Android F-Droid client app:** Wire protocol is mobile-ready; Android client is out of scope for Phase 4.

---

## 2. Cryptographic & Wire Envelope Contract

### 2.1 Sync Recovery Key Format & Subkey Derivation
- **Entropy:** 32 random bytes from `OsRng` (256-bit entropy).
- **Checksum:** `crc = SHA-256(key_bytes)[0]` appended as byte 32 (`raw = key_bytes || [crc]`, 33 bytes = 264 bits).
- **Display Encoding:** MSB-first RFC 4648 bit-packing into 53 Crockford Base32 characters (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`, 1 trailing zero bit), prefixed with `VALD-` and grouped in 5-character dashes (`VALD-XXXXX-XXXXX-...`).
- **Strict Decoder Order:**
  1. Trim whitespace, uppercase, and strip optional `VALD-` or `VALD ` prefix **first** (before character substitution so `L` in `VALD` is never mapped to `1`!).
  2. Strip remaining whitespace and `-`, map `I`/`L` → `1` and `O` → `0`, require exact length `53` chars from the Crockford alphabet.
  3. Unpack 265 bits MSB-first; **reject if the 1 trailing padding bit is non-zero** (prevents key-string malleability).
  4. Verify `SHA-256(raw[0..32])[0] == raw[32]` via `subtle::ConstantTimeEq`.
- **Subkey Derivation (`hkdf 0.13` + `sha2 0.11`):**
  - `sync_dek = HKDF-SHA256(salt = None, ikm = key_bytes, info = "valdorian-sync:v1:dek:" || account_id)` (32 bytes)
  - `key_verify = HKDF-SHA256(salt = None, ikm = key_bytes, info = "valdorian-sync:v1:key-verify:" || account_id)` (32 bytes)
  - All keys live in `Zeroizing<[u8; 32]>` wrapped in custom `Debug`/`Display` types printing `"[REDACTED]"`.
- **QR Code:** Encodes the raw `VALD-...` string; `qr_png_base64` is raw base64 PNG (no `data:` prefix), rendered solely via `<img src="data:image/png;base64,...">`.

### 2.2 AEAD Envelope (`XChaCha20Poly1305`)
Every **Sync Delta** plaintext is compact UTF-8 JSON (`serde_json::to_vec`, max `200 KiB` plaintext; if a local edit exceeds `200 KiB`, local save succeeds, sync skips enqueueing that oversized delta, and surfaces a non-blocking warning banner so outbox never head-of-line blocks):
```json
{
  "schema_v": 1,
  "delta_id": "550e8400-e29b-41d4-a716-446655440000",
  "entity_type": "board_card",
  "entity_sync_id": "660e8400-e29b-41d4-a716-446655440001",
  "op": "upsert",
  "hlc": "1765320000000:000001:device-uuid",
  "base_hlc": "1765319900000:000001:other-device-uuid",
  "device_name": "Main Rig",
  "payload": { "...": "entity fields with parent *_sync_id UUIDs; null when op == tombstone" }
}
```
- **Nonce:** Fresh 24-byte CSPRNG nonce per delta (`OsRng`), wire-encoded as standard RFC 4648 base64 (`nonce_b64`, `ciphertext_b64`).
- **Canonical AAD:** NUL-delimited UTF-8 bytes:
  `format!("v1\0{account_id}\0{delta_id}\0{entity_type}\0{entity_sync_id}\0{op}\0{hlc}")`
  *(Zero ambiguity even if any field contains `:`; binds `delta_id` and `hlc` against server-side replay or rollback!)*
- **Decrypt Verification & Fail-Closed Rule:** On pull, decrypt with the authenticated outer envelope's AAD, then verify decrypted JSON `delta_id`, `entity_type`, `entity_sync_id`, `op`, and `hlc` match the outer envelope verbatim. Consume **only** decrypted fields in `apply_remote_delta`. If AEAD decryption or metadata verification fails, **fail closed**: halt the pull immediately **without** advancing `last_pulled_seq` and surface an integrity error in `SyncStatusDto.last_error`.
- **Key-Check Blob:** Encrypt `b"valdorian-sync-key-check-v1"` with `key_verify`, fresh 24-byte nonce, and `AAD = format!("v1\0{account_id}\0key-check")`.

---

## 3. Synced Entity Registry, Schema & Conflict Resolution

### 3.1 Exact 13 `entity_type` Enum & Payload Rules (Static Rust `match` Dispatch)

All `apply_remote_delta` SQL uses static Rust `match` over `SyncEntityType` (zero dynamic table/column SQL interpolation per SQLi Controls #1–#2). When `op == "tombstone"`, `payload` is `null`.

| `entity_type` | Table | Foreign Keys Encoded as `*_sync_id` | Excluded / Special Fields |
| --- | --- | --- | --- |
| `board_group` | `board_groups` | — | Seeded `"General"` gets deterministic `sync_id = "seed:board-group:general"` |
| `board` | `boards` | `group_sync_id` | Seeded `"Board"` gets deterministic `sync_id = "seed:board:default"` |
| `board_column` | `board_columns` | `board_sync_id` | Seeded Today/Week/Routines **on `seed:board:default` only** get deterministic `sync_id = "seed:col:<slug>"` (columns on user-created boards get random UUIDs) |
| `board_card` | `board_cards` | `column_sync_id`, `board_sync_id` | Includes `title, description, position, card_date, at_time, card_type, priority, completed_at, archived_at, diablo_marked_at, cadence, assignee, lane, remind_minutes, reminded_at, created_at, updated_at`; excludes `diablo_synced_at` |
| `board_card_event` | `board_card_events` | `card_sync_id` | Append-only union; when `field == "column"`, translates `old_value`/`new_value` integer `column_id` to `column_sync_id` on push and back to local `column_id` on apply (falls back to raw string if deleted prior to sync) |
| `card_diablo_line` | `card_diablo_lines` | `card_sync_id` | — |
| `calendar_event` | `calendar_events` | — | Includes `day, kind, text, at_time, created_at, updated_at` |
| `focus_sitting` | `focus_sittings` | `pinned_card_sync_id` (optional) | Singleton `CHECK (id = 1)` uses deterministic `sync_id = "singleton:focus-sitting:1"` (upsert updates row `id = 1`; tombstones are ignored so row `id = 1` is never deleted) |
| `focus_line` | `focus_lines` | — | — |
| `draft` | `drafts` | — | Includes `title, body, tags_json, created_at, updated_at`; Conflict Copy creates sibling draft titled `"<Title> (Conflict from <LosingDevice>)"` |
| `book` | `books` | — | **Strictly excludes `source_path`** (defaults to `""` on remote insert; preserved unchanged on remote update). Validates `source_url` is `""` or `http(s)://` (rejects invalid scheme on apply with warning). Seeded `"How to Read a Book"` gets deterministic `sync_id = "seed:book:how-to-read"` |
| `note` | `notes` | `book_sync_id` | Seeded sample note on `"How to Read a Book"` gets deterministic `sync_id = "seed:note:how-to-read-1"`. Conflict Copy creates sibling note on same `book_id` with `content` prefixed `"[Conflict from <LosingDevice>]\n\n" + losing_content` (preserves `location`) |
| `highlight` | `highlights` | `book_sync_id`, `note_sync_id` (optional) | HLC Last-Write-Wins (supports `update_book_highlight` & `delete_book_highlight`) |

### 3.2 `sync-server/` SQLite WAL Schema (Additive to Track 4.1)

```sql
CREATE TABLE IF NOT EXISTS sync_key_checks (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    nonce      BLOB NOT NULL,                          -- exact 24 bytes
    ciphertext BLOB NOT NULL,                          -- 16..=256 bytes
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_deltas (
    seq            INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id     TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    device_id      TEXT NOT NULL,
    delta_id       TEXT NOT NULL,                      -- UUID v4 (36 ASCII chars)
    entity_type    TEXT NOT NULL,                      -- allowlisted 13-variant enum
    entity_sync_id TEXT NOT NULL,                      -- 1..=128 printable ASCII chars (no NUL)
    op             TEXT NOT NULL,                      -- "upsert" | "tombstone"
    hlc            TEXT NOT NULL,                      -- 1..=128 printable ASCII chars (no NUL)
    nonce          BLOB NOT NULL,                      -- exact 24 bytes
    ciphertext     BLOB NOT NULL,                      -- 16..=262144 bytes (256 KiB)
    byte_len       INTEGER NOT NULL,                   -- length(nonce) + length(ciphertext) + 256 (metadata overhead)
    created_at     INTEGER NOT NULL,
    UNIQUE(account_id, delta_id)
);
CREATE INDEX IF NOT EXISTS idx_sync_deltas_account_seq ON sync_deltas(account_id, seq);

CREATE TABLE IF NOT EXISTS sync_account_usage (
    account_id  TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    delta_count INTEGER NOT NULL DEFAULT 0,
    updated_at  INTEGER NOT NULL
);
```

### 3.3 Client Local SQLite Migration (`core/src/db/schema.rs` `user_version = 32` + `core/src/db/sync.rs`)

Add `sync_id TEXT`, `sync_hlc TEXT`, `deleted_at TEXT` (plus `UNIQUE INDEX` on `sync_id WHERE sync_id IS NOT NULL`) to all 13 synced tables.
- **Soft-Delete & Read Filtering:** All existing `Store` read/list/count queries across the 13 synced tables (including `mcp_guard`, `dated_board_cards`, `delete_column` occupancy count, and `list_books` note count) add `AND deleted_at IS NULL`. In Sync mode (`sync_account_state` present), `Store::delete_*` verbs set `deleted_at = now` on the target row and explicitly cascade `deleted_at` + tombstones to child rows (and `SET NULL` on `focus_sittings.pinned_card_id` / `highlights.note_id`) inside the same SQLite transaction/savepoint; in Local-Only mode (no `sync_account_state`), deletes preserve existing hard-delete behavior and do not write `sync_outbox`. Multi-row mutators (`create_board_in`, `move_board`, `rename_column`, `move_column`, `move_board_card`) wrap in a transaction/savepoint and enqueue deltas for all modified rows.
- **Outbox Capture Seam:** Every `Store` mutator on the 13 synced tables calls an internal helper `maybe_enqueue_sync_delta(&tx, ...)` inside its own SQLite transaction (so both Tauri IPC commands and `src-tauri/src/mcp.rs` direct Store writes are captured atomically!). `Store` reads `device_id` and `device_name` from `sync_account_state` (returning `None` in Local-Only mode).

Add three sync bookkeeping tables (`id INTEGER PRIMARY KEY CHECK (id = 1)`, ISO-8601 UTC `TEXT`, `Result<T, String>`):
```sql
CREATE TABLE IF NOT EXISTS sync_cursor_state (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    last_pulled_seq  INTEGER NOT NULL DEFAULT 0,
    last_synced_at   TEXT,
    initial_backfill INTEGER NOT NULL DEFAULT 0,
    last_hlc         TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sync_outbox (
    delta_id       TEXT PRIMARY KEY,
    topo_tier      INTEGER NOT NULL,                   -- 1=board_group/focus_line/draft/book/calendar_event, 2=board/note, 3=board_column/highlight, 4=board_card, 5=board_card_event/card_diablo_line/focus_sitting
    entity_type    TEXT NOT NULL,
    entity_sync_id TEXT NOT NULL,
    op             TEXT NOT NULL,
    hlc            TEXT NOT NULL,
    payload_json   TEXT,                               -- NULL when op == "tombstone"
    created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_order ON sync_outbox(topo_tier, created_at);

CREATE TABLE IF NOT EXISTS sync_deferred (
    delta_id       TEXT PRIMARY KEY,
    entity_type    TEXT NOT NULL,
    entity_sync_id TEXT NOT NULL,
    op             TEXT NOT NULL,
    hlc            TEXT NOT NULL,
    device_name    TEXT NOT NULL,
    payload_json   TEXT,
    deferred_at    TEXT NOT NULL
);
-- Bounded to max 500 rows; oldest row evicted if cap exceeded.
```

**Core Store Verbs (`core/src/db/sync.rs` + `docs/store-verbs.md`):**
- `backfill_sync_ids(&self, device_id: &str, enqueue_seeded: bool) -> Result<usize, String>` *(assigns `sync_id`s, enqueues rows into `sync_outbox` — skipping unmodified seeded defaults when `enqueue_seeded == false` on a joining second device — and sets `initial_backfill = 1`)*
- `backup_snapshot(&self, dest: &Path) -> Result<(), String>` *(symlink-safe atomic `0o600` `rusqlite::backup::Backup` with `PRAGMA journal_mode = OFF` — keeps `rusqlite` strictly inside `focus-core`)*
- `list_outbox_batch(&self, limit: usize) -> Result<Vec<OutboxDelta>, String>` *(orders upserts by `topo_tier ASC, created_at ASC`, tombstones by `topo_tier DESC, created_at ASC`)*
- `count_outbox(&self) -> Result<usize, String>`
- `ack_outbox_deltas(&self, delta_ids: &[String]) -> Result<(), String>`
- `get_sync_cursor(&self) -> Result<SyncCursorState, String>`
- `set_sync_cursor(&self, last_pulled_seq: i64, last_synced_at: &str, last_hlc: &str) -> Result<(), String>`
- `clear_sync_state(&self) -> Result<(), String>` *(clears `sync_cursor_state`, `sync_outbox`, `sync_deferred` on sign-out / account switch)*
- `apply_remote_delta(&self, delta: &DecryptedRemoteDelta) -> Result<ApplyOutcome, String>` *(also drains matching `sync_deferred` children once their parent arrives)*

### 3.4 HLC & Deterministic Conflict Resolution
- **HLC Format:** `format!("{wall_ms:013}:{counter:06}:{device_id}")` (6-digit counter supports up to 999,999 ops/ms for large initial backfills; persisted in `sync_cursor_state.last_hlc`).
- **Clock Skew Guard:** Clamp incoming remote deltas whose `wall_ms` is `> 5 minutes` (`300_000 ms`) ahead of local wall clock to `local_wall_ms + 300_000` before LWW comparison so a misconfigured clock on another device cannot permanently lock out future edits.
- **Deterministic Conflict Copy (`draft` & `note`):** Each `draft`/`note` outbox delta includes `base_hlc` (the row's prior `sync_hlc` before the local edit). When a device with a **higher** local `sync_hlc` (`remote.hlc < local.sync_hlc`) receives a remote delta whose `remote.base_hlc != local.sync_hlc` AND whose text differs from local text (true concurrent offline conflict), **only the winning device** (which holds `remote.delta_id`, validated `len >= 16`) creates a Conflict Copy with deterministic `sync_id = format!("conflict:{entity_sync_id}:{}", &remote.delta_id[..16])` (`INSERT OR IGNORE`) and enqueues it to `sync_outbox` so all devices converge to one Conflict Copy without duplicates or false conflicts on sequential edits. Sanitize `device_name` (strip control chars, cap 64 chars) before embedding in Conflict Copy titles/headers.

---

## 4. Server HTTP Sync API & Online Backup CLI (`valdorian-sync`)

All `/v1/sync/*` endpoints require a valid Track 4.1 Bearer access token, reject browser `Origin` headers (`403`), enforce `Cache-Control: no-store`, log zero-PII `audit_events` (`sync.key_check.set`, `sync.key_check.conflict`, `sync.quota.exceeded`), and run under `tower_governor` (`60 req/min`, burst `20`). The `4 MiB` `RequestBodyLimitLayer` is scoped **exclusively** to `POST /v1/sync/push`; `/v1/auth/*` retains Track 4.1's `64 KiB` cap and `PUT /v1/sync/key-check` uses a `4 KiB` cap.

| Method & Path | Body / Query | Success | Validation, Quotas & Errors |
| --- | --- | --- | --- |
| `GET /v1/sync/key-check` | — | `200 {"nonce_b64","ciphertext_b64"}` or `404` | Scoped strictly to authenticated `account_id`. |
| `PUT /v1/sync/key-check` | `{"nonce_b64","ciphertext_b64"}` (`<= 4 KiB`) | `201 {"ok":true}` | Validates `nonce.len() == 24`, `16 <= ciphertext.len() <= 256` (`400` otherwise). Rejects `409` if already set. |
| `POST /v1/sync/push` | `{"deltas":[{delta_id, entity_type, entity_sync_id, op, hlc, nonce_b64, ciphertext_b64}]}` | `200 {"accepted_ids":[...],"latest_seq":N,"account_bytes":B}` | Empty `deltas: []` → `200` no-op. Rejects `> 100` deltas (`400`), invalid UUID `delta_id` / `entity_type` / `op` / `entity_sync_id` (`1..=128` ASCII, no NUL) / `hlc` (`1..=128` ASCII, no NUL) / `nonce.len() != 24` / `ciphertext.len() < 16` (`400`), `ciphertext.len() > 262_144` (`413`), body `> 4 MiB` (`413`). Inside `BEGIN IMMEDIATE`: `INSERT OR IGNORE` by `(account_id, delta_id)`; sum `byte_len` **only** for newly inserted rows (`rows_affected() == 1`); if `total_bytes + added_bytes > VALDORIAN_MAX_ACCOUNT_BYTES` (default `250 MiB`), **ROLLBACK** and return `507 {"error":"Storage quota exceeded"}`. |
| `GET /v1/sync/pull` | `?cursor=<u64>&limit=<1..=200>&exclude_self=<bool>` (defaults `limit=200`, `exclude_self=false`) | `200 {"deltas":[{seq, device_id, delta_id, entity_type, entity_sync_id, op, hlc, nonce_b64, ciphertext_b64, created_at}],"next_cursor":N,"has_more":bool}` | Strict `WHERE account_id = ?1 AND seq > ?2 ORDER BY seq ASC LIMIT ?3`. Enforces a **`4 MiB` cumulative response byte budget** (always returning >= 1 delta if any match, setting `has_more = true` when stopped early). Under `exclude_self=true`, `next_cursor` advances to the highest scanned `seq` (even if all scanned rows were filtered as self) so polling never stalls. |
| `GET /v1/sync/status` | — | `200 {"latest_seq":N,"total_bytes":B,"quota_bytes":Q,"delta_count":C}` | Scoped strictly to authenticated `account_id`. |

### Online Backup CLI (`valdorian-sync backup <dest> [--data-dir <dir>]`)
- Resolves `<data_dir>` from `--data-dir` or `VALDORIAN_DATA_DIR` (default `./data`), normalizes empty `<dest>.parent()` (bare filename) to `"."`, canonicalizes `<data_dir>` and `<dest>.parent()`, rejects symlinks on `<dest>` (when present) and rejects `<dest>` if it is a directory or resolves inside `<data_dir>` (preventing live `sync.db` self-overwrite).
- Creates a random sibling temp file in `<dest>.parent()` via `OpenOptionsExt::mode(0o600)` + `create_new(true)`, opens it with `PRAGMA journal_mode = OFF` (no `0o644` journal sidecar leak), runs `rusqlite::backup::Backup`, explicitly closes the destination `Connection`, calls `File::sync_all()`, and atomically `rename`s to `<dest>`.

---

## 5. Client Lifecycle, IPC (`DeskClient`) & Hardened Deployment Kit

### 5.1 Pre-Sync Safety Backup & Sync Engine (`src-tauri/src/sync_engine.rs`)
- **Reuse Track 4.1 Transport:** `sync_engine.rs` MUST route all `/v1/sync/*` HTTP calls through Track 4.1's `net_guard.rs` `reqwest::Client` (`redirect::Policy::none()`, `.no_proxy()`, DNS-rebinding resolver, `allow_local_http`) and Track 4.1's single-flight access-token refresh helper.
- **Initial Sync Backup:** Before the very first `backfill_sync_ids` runs (`initial_backfill == 0`), call `Store::backup_snapshot(&app_data_dir.join("focus.db.pre-sync.bak"))` (keeps `rusqlite` inside `focus-core`).
- **Single-Flight Sync Mutex & Lock Respect:** Serialize all push/pull cycles behind a `tokio::sync::Mutex<()>`. Never run background sync while `AppLockState.is_locked == true`. Each push loop caps batches at BOTH `<= 100` deltas AND `<= 3.5 MiB` serialized JSON bytes (preventing `413` head-of-line blocks on large drafts). Emit Tauri event `desk://sync-updated` (empty payload) after remote delta apply OR status transitions so active rooms and Settings refresh cleanly.
- **Cadence:** Local writes (from both Tauri commands and `mcp.rs`) signal a `tokio::sync::Notify` debounced `2s` before pushing; pull every `30s` while focused/unlocked, on window focus (throttled min `5s`), and on `sync_now()`.
- **Logout / Account Switch / Self-Revoke Cleanup:** Track 4.1's `auth_logout`, `auth_revoke_device` (when revoking current device), and `401 Session revoked` handler delete `"recovery-key:<account_id>"` from OS keychain, drop RAM key (`Zeroizing`), and call `Store::clear_sync_state()`.
- **IPC Commands (`src-tauri/src/commands/sync.rs`, ALL enforce `require_unlocked(&lock_state)?`, wired through `DeskClient` + `previewAdapter.ts` where `sync_get_status` returns disabled local-only DTO and mutating methods throw desktop-only error):**
  - `sync_generate_recovery_key() -> RecoveryKeyDto` *(`formatted_key: String`, `qr_png_base64: String` — **uploads `PUT /v1/sync/key-check` FIRST** and saves raw 32 bytes to OS keychain/RAM **only on `201`** so a `409` or network error never poisons the local keychain!)*
  - `sync_import_recovery_key(formatted_key: String) -> SyncStatusDto` *(strict Crockford decode + checksum verify — never echoing raw input on error — → `GET /v1/sync/key-check` local decrypt verify → save to keychain/RAM → pull cursor `0` first then backfill/push non-seeded rows)*
  - `sync_get_status() -> SyncStatusDto` *(`enabled`, `key_loaded`, `server_key_check_initialized: Option<bool>`, `syncing`, `last_synced_at: Option<String>`, `pending_outbox_count`, `last_error: Option<String>`, `account_bytes: Option<u64>`, `quota_bytes: Option<u64>`)*
  - `sync_now() -> SyncStatusDto`

### 5.2 Hardened Deployment Kit (`sync-server/deploy/`)
- **`sync-server/deploy/Dockerfile`:** Multi-stage Rust builder → minimal distroless/Alpine runtime pinned by digest, pre-creates `/data` owned `65532:65532` (`0700`), `USER 65532:65532`, `EXPOSE 8742`, `VOLUME ["/data"]`, `ENV VALDORIAN_DATA_DIR=/data`, zero baked secrets.
- **`sync-server/deploy/compose.yml`:** Sets `VALDORIAN_BIND_ADDR=0.0.0.0:8742` inside container while publishing host loopback `127.0.0.1:8742:8742` by default; `cap_drop: [ALL]`, `security_opt: ["no-new-privileges:true"]`, `read_only: true`, `tmpfs: ["/tmp:size=16m,noexec,nosuid,nodev"]`, `pids_limit: 128`, `mem_limit: 256m`, named `/data` volume.
- **`sync-server/deploy/valdorian-sync.service`:** Hardened Proxmox LXC / systemd unit using `DynamicUser=yes`, `StateDirectory=valdorian-sync`, `StateDirectoryMode=0700`, `UMask=0077`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `PrivateDevices=yes`, `CapabilityBoundingSet=`.
- **`sync-server/deploy/Caddyfile.example`:** TLS reverse-proxy template using RFC 2606 `sync.example.invalid`, `request_body { max_size 5MB }`, and `VALDORIAN_TRUST_PROXY=true` proxy notes.

---

## 6. Trust & Privacy Boundary & UI Surface Contract

- **Trust & Privacy Boundary (`skills/security-standards/SKILL.md`):**
  - Server sees zero plaintext workspace data; AEAD NUL-delimited AAD binds `delta_id` & `hlc`; client fails closed on AEAD auth error without advancing cursor.
  - Machine-local secrets & paths (`agents`, Hermes API keys, Desk MCP tokens, `books.source_path`, `desk_settings`) are strictly excluded from outbox and remote apply.
  - Extend `sanitizeDiagnosticsText` (`src/diagnosticsFormat.ts`) with `/\bVALD(?:-[0-9A-Z]{5}){10}-[0-9A-Z]{3}\b/gi` (and space-separated `VALD ` variant) and add plain string redaction in `src-tauri/src/diagnostics.rs` (zero new `regex` crate needed); wrap `SyncRecoveryKey` / `RecoveryKeyDto` in redacting `Debug` impls.
- **UI Surface Contract (`skills/ui-ux-standards/SKILL.md`):**
  - Settings → **Account & Security** (`src/settings/AccountSecuritySection.tsx`) adds a **Sync & Encryption** card showing live status (`Synced`, `Syncing...`, `Offline — N changes queued`, `Recovery Key Required`), storage quota bar (`X MB / 250 MB`), `Sync Now` button, `Initialize E2EE Sync` (when `key-check` is `404`), and `Enter Sync Recovery Key` modal (`useDismissLayer`, `role="dialog"`, `aria-modal="true"`, scrubs state on unmount, QR via `<img>` only).
  - Register `"sync"` widget in `StatusWidgetId` (`src/components/status-bar/statusBarModel.ts`, updating `DEFAULT_ORDER` and `statusBarModel.test.ts`) and add an explicit `"sync"` branch alongside `"reminders"` in `src/components/DeskStatusBar.tsx` with `WidgetPopover` showing last synced time + `Sync Now` button.

---

## 7. Testing Surface

1. **`sync-server` Rust integration tests:**
   - `PUT /v1/sync/key-check` (`201`, then `409`), `POST /v1/sync/push` + `GET /v1/sync/pull` pagination (`4 MiB` cumulative response cap, `exclude_self=true` cursor advance), idempotent `delta_id` retry near 250 MiB quota does not falsely `507`.
   - Quota & bounds: `> 100` deltas (`400`), `> 256 KiB` delta (`413`), `> 4 MiB` batch (`413`), exceeding `VALDORIAN_MAX_ACCOUNT_BYTES` (`507`), invalid `entity_type`/`nonce`/`hlc` (`400`), cross-account isolation, `/v1/auth/*` still rejects `> 64 KiB` (`413`).
   - `valdorian-sync backup <dest>` creates valid `0o600` snapshot with WAL open, rejects symlink `<dest>` and `<dest>` inside `<data_dir>`.
2. **`src-tauri` & `core` Rust unit tests:**
   - Crockford Base32 Sync Recovery Key encode/decode roundtrip (including `VALD-` prefix before `L->1`), non-zero trailing bit rejection, checksum typo rejection, `key_check_blob` verify, `XChaCha20Poly1305` NUL-AAD tamper/rollback rejection, `sync_generate_recovery_key` does not write keychain on `409`.
   - `core/src/db/sync.rs` migration `v32`, `backfill_sync_ids` (deterministic `focus_sittings` + seeded defaults), `deleted_at IS NULL` read filtering, append-only `board_card_events` union + `column_sync_id` translation, HLC LWW + skew clamp, deterministic Conflict Copy for `drafts` and `notes`, `books.source_path` exclusion, and `sync_deferred` parent-child replay.
   - `focus.db.pre-sync.bak` atomic `0o600` creation + `require_unlocked` on all 4 `sync_*` IPC commands.
3. **Frontend `bun:test` tests (`src/settings/syncModel.test.ts`):**
   - Sync status formatting, quota percentage calculation, `VALD-...` pre-check & case-insensitive/space-tolerant `sanitizeDiagnosticsText` scrubbing.
