# Spec: Phase 4.1 — Sync Account Auth, TOTP 2FA, Device Sessions & Optional Local App Lock

- **Wayfinder Map:** Forgejo `#1` (*Phase 4 Wayfinder Map: Auth & 2FA, E2EE Multi-Device Sync, and First-Run Onboarding*)
- **Decision Ticket:** Forgejo `#3` (*Track 4.1: Sync Account Auth, TOTP 2FA, Device Sessions & Optional Local App Lock*)
- **Research Reference:** Forgejo `#2` (*Verify vetted Rust crypto, TOTP, and OS keychain crates for Auth & E2EE Sync*)
- **Domain Terms (`GLOSSARY.md`):** **Sync Account**, **Sync Server**, **Device Session**, **Local App Lock**

---

## 1. Purpose & Fence

### In Scope (Track 4.1)
1. **Standalone Rust crate `sync-server/` (`valdorian-sync` binary):** Own manifest (`sync-server/Cargo.toml` with `[workspace]` and `sync-server/Cargo.lock`, matching how `core/` and `src-tauri/` are independent manifests). Self-hosted HTTP auth server backed by SQLite WAL (`rusqlite 0.43` `bundled`) providing:
   - First-user owner bootstrap + invite-only registration by default (`VALDORIAN_ALLOW_OPEN_SIGNUP=true` opt-in).
   - Username + password authentication (`argon2 0.6`, Argon2id `m=19456 KiB, t=2, p=1` via `spawn_blocking`).
   - Optional RFC 6238 TOTP 2FA (`totp-rs 6.0`, SHA-1 / 6 digits / 30s / `skew=1`) with SQLite `last_totp_step` replay protection and 8 single-use backup codes.
   - Short-lived opaque access tokens (15 min) + rotating DB-backed opaque refresh tokens (30 days) bound to named **Device Sessions**, with stolen-token reuse detection and remote device revocation.
   - Two-layer throttling (`tower_governor 0.8` IP rate limit + per-account SQLite exponential lockout) and zero-PII structured audit logs.
2. **Client Core (`core/src/db/auth.rs`, `core/src/db/schema.rs` `user_version = 31`, `docs/store-verbs.md`):**
   - Persist non-secret Sync Account state (`server_url`, `account_id`, `username`, `device_id`, `device_name`, `is_owner`, `totp_enabled`, `using_local_http`, `signed_in_at`).
   - Persist **Local App Lock** state (`passphrase_hash`, `idle_timeout_secs`, `updated_at`). Keep Argon2id hashing/verification in `src-tauri` so `focus-core` adds zero crypto dependencies.
3. **Tauri Desktop Host (`src-tauri/src/net_guard.rs`, `src-tauri/src/auth.rs`, `src-tauri/src/commands/auth.rs`):**
   - Extract a shared URL/host/IP + DNS-resolution SSRF guard (`src-tauri/src/net_guard.rs`) reused by `auth.rs` (and callable from `commands/system.rs`, `hermes.rs`, `research_browser.rs`).
   - OS keychain storage (`keyring = "3"`, platform-gated `apple-native` / `windows-native` / `sync-secret-service` + `crypto-rust`) for compact 64-char hex refresh tokens, with safe RAM-only `Zeroizing` fallback on `NoStorageAccess`.
   - Backend-authoritative **Local App Lock** IPC guard + single-flight refresh mutex + typed IPC commands.
4. **Desktop UI (`src/desk/*`, `src/settings/AccountSecuritySection.tsx`, `src/components/AppLockOverlay.tsx`):**
   - Wire all auth & local-lock methods through `DeskClient` (`src/desk/client.ts`, `tauriAdapter.ts`, `previewAdapter.ts`, `types.ts`) and add `"account"` to `src/settings/settingsModel.ts` + `src/SettingsRoom.tsx`.
   - Settings → **Account & Security** (Two-Column Split layout using plain responsive lists/tables — zero unlisted npm packages).
   - Root-mounted **Local App Lock** overlay in `src/App.tsx` above `<McpApprovalHost />` and `<Shell />`.
   - Tighten `sanitizeDiagnosticsText` in `src/diagnosticsFormat.ts` for new auth secret env/JSON keys.
5. **Supply-Chain Hygiene:** Root `deny.toml` covering `[advisories]`, `[bans]`, `[licenses]` (`MIT`, `Apache-2.0`, `Apache-2.0 WITH LLVM-exception`, `BSD-3-Clause`, `ISC`, `MPL-2.0`, `CDLA-Permissive-2.0`, `Unicode-3.0`, `Unlicense`, `Zlib`, plus `[[licenses.clarify]]` for `ring`), and `[sources]` (`unknown-registry = "deny"`, `unknown-git = "deny"`), checked per manifest (`core/Cargo.toml`, `src-tauri/Cargo.toml`, `sync-server/Cargo.toml`) in `.github/workflows/security.yml` (any third-party CI Action pinned to a full 40-char SHA).

### Out of Scope (Explicitly Parked)
- **E2EE delta sync engine, Sync Recovery Key derivation, and `valdorian-sync` Docker/LXC packaging:** Track 4.2 (`docs/specs/phase-4-2-e2ee-sync.md`).
- **First-Run Onboarding wizard:** Track 4.3 (`docs/specs/phase-4-3-onboarding.md`).
- **External OIDC / Authentik SSO:** Parked in Wayfinder Fog of War.
- **Full local SQLite encryption (SQLCipher):** Local at-rest disk encryption remains the OS layer's job (LUKS / FileVault / BitLocker).
- **Android F-Droid client app:** Wire API is mobile-ready; Android client is out of scope for Phase 4.

---

## 2. Runtime Configuration & Data Schema

### 2.1 `valdorian-sync` Runtime Configuration (Fail Closed)

| Env Var | Default | Rules |
| --- | --- | --- |
| `VALDORIAN_BIND_ADDR` | `127.0.0.1:8742` | Fails closed to loopback. Operator must explicitly set a mesh/LAN/proxy bind IP to expose outside loopback. |
| `VALDORIAN_DATA_DIR` | `./data` | Directory created/enforced with `0o700` on Unix (protecting `sync.db-wal`/`-shm` sidecars), holding `sync.db` (`0o600`), `totp.key` (`0o600`), and one-time `bootstrap.token` (`0o600`). Reject symlinks via `symlink_metadata` on all files in this directory. |
| `VALDORIAN_TOTP_ENCRYPTION_KEY` | *(auto-generated file)* | Exact 64-char hex (32-byte key; fail closed on startup if malformed). If unset, read `<data_dir>/totp.key`; if absent AND no account has `totp_secret_enc IS NOT NULL`, atomically create `<data_dir>/totp.key` (`OpenOptionsExt::mode(0o600)` + `create_new(true)` + `sync_all`). **Fail closed on startup** if any account has `totp_secret_enc IS NOT NULL` and the key is missing or invalid. |
| `VALDORIAN_BOOTSTRAP_TOKEN` | *(auto-generated file)* | Exact 64-char hex (32-byte CSPRNG; fail closed on startup if malformed). When 0 accounts exist: if `bootstrap_token_hash` already exists in `server_meta` (pre-owner restart), reuse it idempotently (unless env var overrides it); otherwise atomically write `<data_dir>/bootstrap.token` (`0o600`, `create_new(true)`) and store only `SHA-256(token)` in `server_meta`. Never print the raw token to `stderr`/logs. Delete `<data_dir>/bootstrap.token` and `bootstrap_token_hash` immediately upon owner registration; ignore `VALDORIAN_BOOTSTRAP_TOKEN` once >=1 account exists. |
| `VALDORIAN_ALLOW_OPEN_SIGNUP` | `false` | Invite-only by default after owner bootstrap. |
| `VALDORIAN_TRUST_PROXY` | `false` | Default `tower_governor` uses `PeerIpKeyExtractor`. When `true`, enforce in code that `X-Forwarded-For` is only inspected when TCP `peer_ip` is loopback (`127.0.0.0/8`, `::1`), RFC 1918, or RFC 6598 CGNAT; parse right-to-left taking the rightmost IP that is not loopback; fall back to `peer_ip` if the header is missing or malformed. |
| `VALDORIAN_TOTP_ISSUER` | `Valdorian Desk` | Issuer label in `otpauth://` URI. |

### 2.2 `sync-server/` SQLite WAL Schema

All SQLite writes run through a **single dedicated writer thread** (bounded `mpsc` channel into one `rusqlite::Connection` using `BEGIN IMMEDIATE` transactions) so concurrent HTTP requests cannot race on TOTP replay, backup codes, invites, owner bootstrap, or refresh rotation. Read-only queries use a bounded read connection or the same serialized executor. Every connection opens with:
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
```

```sql
CREATE TABLE IF NOT EXISTS accounts (
    id                      TEXT PRIMARY KEY,          -- UUID v4
    username                TEXT NOT NULL UNIQUE,      -- normalized lowercase ASCII [a-z0-9._-]{3,32}
    password_hash           TEXT NOT NULL,             -- Argon2id PHC string
    is_owner                INTEGER NOT NULL DEFAULT 0,
    totp_enabled            INTEGER NOT NULL DEFAULT 0,
    totp_secret_enc         BLOB,                      -- XChaCha20Poly1305(secret, AAD="totp-active:"||id)
    totp_nonce              BLOB,                      -- 24-byte CSPRNG nonce
    totp_pending_enc        BLOB,                      -- XChaCha20Poly1305(secret, AAD="totp-pending:"||id)
    totp_pending_nonce      BLOB,
    totp_pending_expires_at INTEGER,                   -- Unix epoch seconds (now + 900s = 15m)
    last_totp_step          INTEGER NOT NULL DEFAULT 0,-- RFC 6238 matched time-step counter (replay guard)
    failed_attempts         INTEGER NOT NULL DEFAULT 0,
    locked_until            INTEGER,                   -- Unix epoch seconds, NULL when unlocked
    created_at              INTEGER NOT NULL,
    updated_at              INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_single_owner ON accounts(is_owner) WHERE is_owner = 1;

CREATE TABLE IF NOT EXISTS totp_backup_codes (
    id         TEXT PRIMARY KEY,                       -- UUID v4
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    code_hmac  TEXT NOT NULL,                          -- hex HMAC-SHA256(key=HKDF(totp_key,"backup-codes"), msg=account_id||":"||normalized_code)
    used_at    INTEGER                                 -- NULL until consumed once
);
CREATE INDEX IF NOT EXISTS idx_backup_codes_account ON totp_backup_codes(account_id);

CREATE TABLE IF NOT EXISTS device_sessions (
    id                      TEXT PRIMARY KEY,          -- UUID v4 (device_id)
    account_id              TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    device_name             TEXT NOT NULL,             -- 1..=64 printable UTF-8 chars (no C0/C1 control or BiDi override chars)
    platform                TEXT NOT NULL,             -- "linux" | "windows" | "macos" | "android" | "other"
    access_token_hash       TEXT NOT NULL,             -- SHA-256 hex of 32-byte (64-char hex) access token
    access_expires_at       INTEGER NOT NULL,          -- Unix epoch seconds (now + 900s = 15m)
    refresh_token_hash      TEXT NOT NULL UNIQUE,      -- SHA-256 hex of 32-byte (64-char hex) refresh token
    prev_refresh_token_hash TEXT,                      -- SHA-256 hex of immediately prior refresh token (reuse detector)
    refresh_expires_at      INTEGER NOT NULL,          -- Unix epoch seconds (now + 30 days)
    created_at              INTEGER NOT NULL,
    last_seen_at            INTEGER NOT NULL,
    revoked_at              INTEGER                    -- NULL while active
);
CREATE INDEX IF NOT EXISTS idx_device_sessions_account ON device_sessions(account_id);
CREATE INDEX IF NOT EXISTS idx_device_sessions_access ON device_sessions(access_token_hash);
CREATE INDEX IF NOT EXISTS idx_device_sessions_prev_refresh ON device_sessions(prev_refresh_token_hash);

CREATE TABLE IF NOT EXISTS mfa_challenges (
    id          TEXT PRIMARY KEY,                      -- SHA-256 hex of 32-byte (64-char hex) challenge token
    account_id  TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE, -- max 1 active challenge per account
    device_name TEXT NOT NULL,
    platform    TEXT NOT NULL,
    expires_at  INTEGER NOT NULL,                      -- Unix epoch seconds (now + 300s = 5m)
    attempts    INTEGER NOT NULL DEFAULT 0             -- max 5 attempts before challenge is deleted
);

CREATE TABLE IF NOT EXISTS invite_codes (
    code_hash  TEXT PRIMARY KEY,                       -- SHA-256 hex of 32-byte (64-char hex) invite token
    created_by TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    used_by    TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS server_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ts          INTEGER NOT NULL,
    event_type  TEXT NOT NULL,                         -- fixed enum: auth.register.ok/fail, auth.login.ok/fail/mfa_challenge, auth.totp.ok/fail/enabled/disabled, auth.session.refreshed/reuse_detected/logout, auth.device.revoked, auth.invite.created
    account_id  TEXT,                                  -- opaque UUID only (zero username/IP/PII)
    device_id   TEXT,
    status_code INTEGER NOT NULL
);
```

**Retention / Pruning (DoS Cap):** Opportunistically on auth writes (and once per hour on a background timer), delete expired `mfa_challenges`, expired unused `invite_codes` older than 7 days, `device_sessions` revoked/expired > 90 days ago, and cap `audit_events` to the most recent `50,000` rows.

### 2.3 Client Local SQLite Schema (`core/src/db/auth.rs`, `user_version = 31`)

Matches existing `core/src/db/schema.rs` conventions (`id INTEGER PRIMARY KEY CHECK (id = 1)`, UTC ISO-8601 `TEXT` timestamps, `Result<T, String>` return types). Document every new `Store` verb in `docs/store-verbs.md` in the same change.

```sql
CREATE TABLE IF NOT EXISTS sync_account_state (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    server_url       TEXT NOT NULL,
    account_id       TEXT NOT NULL,
    username         TEXT NOT NULL,
    device_id        TEXT NOT NULL,
    device_name      TEXT NOT NULL,
    is_owner         INTEGER NOT NULL DEFAULT 0,
    totp_enabled     INTEGER NOT NULL DEFAULT 0,
    using_local_http INTEGER NOT NULL DEFAULT 0,
    signed_in_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_app_lock (
    id                INTEGER PRIMARY KEY CHECK (id = 1),
    passphrase_hash   TEXT NOT NULL,                   -- Argon2id PHC string (row presence == enabled; deleting row == disabled)
    idle_timeout_secs INTEGER NOT NULL DEFAULT 900,    -- allowlisted: 0 (Never), 300 (5m), 900 (15m), 1800 (30m)
    updated_at        TEXT NOT NULL
);
```

**Core Store Verbs (`core/src/db/auth.rs` + `docs/store-verbs.md`):**
- `get_sync_account_state(&self) -> Result<Option<SyncAccountState>, String>`
- `set_sync_account_state(&self, state: &SyncAccountState) -> Result<(), String>`
- `clear_sync_account_state(&self) -> Result<(), String>`
- `get_local_app_lock(&self) -> Result<Option<LocalAppLockRow>, String>` *(internal `Debug` redacts `passphrase_hash`)*
- `set_local_app_lock(&self, passphrase_hash: &str, idle_timeout_secs: u64) -> Result<(), String>`
- `update_local_app_lock_timeout(&self, idle_timeout_secs: u64) -> Result<(), String>`
- `clear_local_app_lock(&self) -> Result<(), String>`

---

## 3. HTTP API Contract (`valdorian-sync`)

All endpoints enforce:
- `Content-Type: application/json` (for requests with bodies), `64 KiB` body limit (`RequestBodyLimitLayer` → `413`), `15s` timeout (`TimeoutLayer` → `504`), and `Cache-Control: no-store` on all `/v1/auth/*` responses.
- **Browser Origin rejection (CSRF / DNS-rebinding defense):** Any request to `/v1/auth/*` containing an `Origin` header is rejected with `403 {"error":"Cross-origin requests are not allowed"}` (native desktop/mobile clients do not send `Origin`).
- **Rate Limits (`tower_governor 0.8`):** `10 req/min` (burst `5`) on `/v1/auth/register`, `/v1/auth/login`, `/v1/auth/login/totp`, `/v1/auth/refresh`, `/v1/auth/totp/setup`, `/v1/auth/totp/confirm`, and `/v1/auth/totp/disable`; `60 req/min` (burst `15`) on remaining authenticated `/v1/auth/*` routes → `429 {"error":"Too many requests"}` with `Retry-After`.
- **Canonical DTOs:**
  - `AccountSummary`: `{"account_id","username","is_owner","totp_enabled"}`
  - **Username normalization:** Trim and lowercase incoming `username` before validating `^[a-z0-9._-]{3,32}$` (reject invalid with `400`).
  - **Password bounds:** `12..=128` UTF-8 bytes (reject with `400`).
  - **Token encoding:** All opaque tokens (`access_token`, `refresh_token`, `challenge_token`, `bootstrap_token`, `invite_code`) are 32 CSPRNG bytes encoded as **64-character lowercase hex**.
  - **Backup code format:** 8 codes of **10-character Crockford Base32** formatted `XXXXX-XXXXX` (50 bits entropy each, excluding `I,L,O,U`), normalized by stripping `-`/spaces and uppercasing before keyed `HMAC-SHA256` comparison (`subtle::ConstantTimeEq`).
  - **TOTP verification (`totp-rs 6.0`):** SHA-1, 6 digits, 30s step, `skew = 1`. Check steps `current - 1..=current + 1` via `totp.generate(step * 30)` + `subtle::ConstantTimeEq` to extract `matched_step: u64`, then atomically enforce `WHERE id = ?1 AND last_totp_step < ?2` (`rows_affected() == 1`).
  - **`last_seen_at`:** Updated on `/v1/auth/refresh`, `/v1/auth/me`, `/v1/auth/devices`, and TOTP/invite endpoints.

| Method & Path | Auth | Request Body | Success Response | Error & Concurrency Rules |
| --- | --- | --- | --- | --- |
| `GET /health` | None | — | `200 {"status":"ok","version":"..."}` | Never leaks DB/account counts or bootstrap state. |
| `POST /v1/auth/register` | None (gated) | `{"username","password","device_name","platform","bootstrap_token"?,"invite_code"?}` | `201 {"account":AccountSummary,"device_id","access_token","refresh_token","expires_in":900}` | Runs inside `BEGIN IMMEDIATE`. If 0 accounts exist: requires constant-time match against `bootstrap_token_hash` (`403` otherwise), inserts `is_owner = 1`, deletes `bootstrap_token_hash` & `<data_dir>/bootstrap.token`. If >=1 account exists: unless `VALDORIAN_ALLOW_OPEN_SIGNUP=true`, atomically consumes invite (`UPDATE invite_codes SET used_by=?1, used_at=?2 WHERE code_hash=?3 AND used_at IS NULL AND expires_at > ?2`, `rows_affected()==1`; `403` otherwise). Duplicate username → `409 {"error":"Username unavailable"}`. |
| `POST /v1/auth/login` | None | `{"username","password","device_name","platform"}` | 2FA off: `200 {"status":"authenticated","account":AccountSummary,"device_id","access_token","refresh_token","expires_in":900}`.<br>2FA on: `200 {"status":"mfa_required","challenge_token","expires_in":300}` | **Zero username enumeration:** Unknown username OR locked account (`locked_until > now`) BOTH execute a dummy Argon2id verify and return generic `401 {"error":"Invalid credentials"}`. On wrong password: atomically increment `failed_attempts`; at `5..9` set `locked_until = now + 300`, at `>=10` set `locked_until = now + 1800`. On right password with 2FA off: reset `failed_attempts = 0, locked_until = NULL`, create `device_sessions` row. On right password with 2FA on: `INSERT OR REPLACE` into `mfa_challenges` (max 1 active challenge per account). |
| `POST /v1/auth/login/totp` | None | `{"challenge_token","code"}` | `200 {"status":"authenticated","account":AccountSummary,"device_id","access_token","refresh_token","expires_in":900}` | Inside `BEGIN IMMEDIATE`: verify unexpired challenge (`401` if missing/expired) and `accounts.locked_until` (`401` if locked). Disambiguate input: 6 ASCII digits → TOTP check + atomic `last_totp_step` guard; otherwise → normalize & check `totp_backup_codes` (`LIMIT 16`, `used_at IS NULL`, constant-time `HMAC-SHA256`, atomic `UPDATE ... WHERE id=?1 AND used_at IS NULL`). On failure: increment both `mfa_challenges.attempts` (delete challenge at 5) AND `accounts.failed_attempts` / lockout schedule, return `401 {"error":"Invalid credentials"}`. On success: delete challenge, reset `failed_attempts = 0, locked_until = NULL`, create `device_sessions` row. |
| `POST /v1/auth/refresh` | None | `{"refresh_token"}` | `200 {"access_token","refresh_token","expires_in":900}` | Inside `BEGIN IMMEDIATE`: look up `SHA-256(refresh_token)`. Active & unexpired → rotate both tokens atomically (`prev_refresh_token_hash = old_hash`, `last_seen_at = now`). Matches `prev_refresh_token_hash` → immediately set `revoked_at = now`, log `auth.session.reuse_detected`, return `401 {"error":"Session revoked"}`. |
| `POST /v1/auth/logout` | Bearer access token **OR** `{"refresh_token"}` | `{}` or `{"refresh_token"}` | `204 No Content` | Accepts either valid Bearer access token OR valid `refresh_token` body (so signing out after >15m access expiry still revokes the 30-day refresh session!). Sets `revoked_at = now`. |
| `GET /v1/auth/me` | Bearer access token | — | `200 {"account":AccountSummary,"device_id"}` | Rejects expired or revoked sessions (`401`). |
| `POST /v1/auth/totp/setup` | Bearer access token | `{"current_password"}` | `200 {"otpauth_uri","secret_base32","qr_png_base64"}` | **Rejects with `409 {"error":"2FA is already enabled"}` if `totp_enabled == 1`.** Enforces `locked_until` (`401` if locked) and re-verifies `current_password` (increments `failed_attempts`/lockout on fail → `401`); generates raw 20-byte (160-bit) CSPRNG secret, encrypts raw bytes with `XChaCha20Poly1305` (`AAD="totp-pending:"||account_id`), stores in `totp_pending_enc` with `totp_pending_expires_at = now + 900`. `qr_png_base64` is raw base64 PNG (no `data:` prefix). |
| `POST /v1/auth/totp/confirm` | Bearer access token | `{"code"}` | `200 {"totp_enabled":true,"backup_codes":["XXXXX-XXXXX", ...]}` | Rejects `409` if already enabled, `400` if no unexpired pending secret, `401` if `locked_until > now`. Verifies 6-digit code against `totp_pending_enc` (on failure increments `failed_attempts`/lockout and clears `totp_pending_enc` after 5 failures); on success atomically moves raw 20-byte secret to `totp_secret_enc` (`AAD="totp-active:"||account_id`), sets `totp_enabled = 1`, `last_totp_step = matched_step`, clears pending, deletes old backup codes, inserts 8 new HMAC-SHA256 backup codes (`HKDF-SHA256(salt=None, ikm=totp_key, info="backup-codes")`). |
| `POST /v1/auth/totp/disable` | Bearer access token | `{"current_password","code"}` | `200 {"totp_enabled":false}` | Requires `totp_enabled == 1` (`400` otherwise). Verifies `current_password` AND valid TOTP (enforcing `last_totp_step` replay guard!) or unused backup code (consumed atomically); failed attempts increment `failed_attempts` / lockout. Atomically clears `totp_secret_enc`, `totp_nonce`, sets `totp_enabled = 0`, deletes backup codes. |
| `GET /v1/auth/devices` | Bearer access token | — | `200 {"devices":[{"id","device_name","platform","created_at","last_seen_at","is_current"}]}` | Active sessions only (`revoked_at IS NULL`), `ORDER BY last_seen_at DESC LIMIT 100`. |
| `DELETE /v1/auth/devices/{device_id}` | Bearer access token | — | `204 No Content` | Enforces `WHERE id = ?1 AND account_id = ?2 AND revoked_at IS NULL` (`404` if not found or owned by another account). If revoking the current device, client clears local state + keychain. |
| `POST /v1/auth/invites` | Bearer access token (owner only) | `{"ttl_hours"?}` (`1..=168`, default `24`) | `201 {"invite_code","expires_at"}` | Requires `is_owner = 1` (`403` otherwise); stores only `SHA-256(invite_code)`. |

---

## 4. Tauri Client, Shared Network Guard & Keychain Contract

### 4.1 Shared URL/SSRF Guard (`src-tauri/src/net_guard.rs`)
Consolidate URL/IP validation in `src-tauri/src/net_guard.rs` (avoiding a 5th duplicate across `system.rs`/`hermes.rs`/`research_browser.rs`/`library_adler.rs`):
- Parse with `url::Url::parse`; require `http` or `https`; reject userinfo (`user:pass@`), query strings, fragments, and trailing-dot `localhost.`; strip trailing `/` from base URL.
- **DNS-rebinding defense:** Implement a custom `reqwest::dns::Resolve` that resolves the host, unwraps IPv4-mapped IPv6 (`::ffff:0:0/96`), and validates **every resolved `IpAddr`** before connecting:
  - Always reject unspecified (`0.0.0.0/8`, `::`), link-local/metadata (`169.254.0.0/16`, `fe80::/10`), multicast, and broadcast.
  - Require `https://` for any public IP/domain (and reject `https://` DNS resolutions that land on loopback/private IPs unless `allow_local_http` is set, protecting local Desk MCP / Hermes listeners from DNS rebinding!).
  - Allow `http://` **only** when `allow_local_http == true` AND every resolved IP is loopback (`127.0.0.0/8`, `::1`), RFC 6598 CGNAT (`100.64.0.0/10` — Tailscale & NetBird), or RFC 1918 LAN (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) (reject IPv6 ULA `fc00::/7` unless explicitly loopback).
- Construct `reqwest::Client` with `redirect::Policy::none()` and `.no_proxy()` (preventing ambient `HTTP_PROXY`/`HTTPS_PROXY` env vars from bypassing `net_guard.rs` or diverting `Authorization` headers).

### 4.2 Token Custody, Keychain & Single-Flight Refresh (`src-tauri/src/auth.rs`)
- **Zero persistent tokens in React / DOM / `localStorage`:** Access tokens, refresh tokens, passwords, and MFA challenge tokens live exclusively in Rust (`Zeroizing<String>`) or OS keychain. *(Explicit one-time UI exception: `TotpSetupDto` QR/Base32 secret and `TotpConfirmDto` 8 backup codes are passed to the TOTP Enrollment Modal, rendered strictly via `<img src="data:image/png;base64,...">` — never `dangerouslySetInnerHTML`, never clickable `otpauth://` `href` — and scrubbed from React state on modal close/unmount.)*
- **OS Keychain (`keyring = "3"`):**
  - Service `"valdorian-desk.sync-auth"`, key `"refresh-token:<account_id>:<device_id>"`, storing only the 64-char hex refresh token (well under Windows Credential Manager's 2,560-byte cap).
  - Linux features: `["sync-secret-service", "crypto-rust"]` (pure Rust, zero OpenSSL).
  - **`NoStorageAccess` Fallback & Restart Behavior:** Never write plaintext tokens to disk. Hold access + refresh tokens strictly in RAM (`Zeroizing`) for the current app session and set `keychain_available: false` in `AuthStatusDto` so the UI displays a clear non-blocking notice. On subsequent app restarts, if `sync_account_state` exists in SQLite but neither RAM nor OS keychain holds a refresh token (`NoStorageAccess`/`NoEntry`), `auth_get_status()` sets `signed_in: false, needs_reauth: true` (keeping `server_url` and `username` pre-filled so the user can re-authenticate cleanly).
- **Single-Flight Refresh & Startup Lifecycle:**
  - Hydrate refresh token lazily on the first authenticated IPC call (and once in background after app unlock if signed in).
  - Serialize all `POST /v1/auth/refresh` calls through a single `tokio::sync::Mutex<()>` (double-checking whether access token was already refreshed by the winning caller before sending a second request) so concurrent IPC calls never trigger false-positive refresh-token reuse revocation.
  - Refresh proactively when `< 60s` remain on `access_expires_at`, or retry once on `401`.
  - **Offline vs Revoked:** Network/timeout errors preserve `sync_account_state` + keychain (local-first offline mode). `401 Session revoked` clears RAM tokens, deletes the keychain entry, clears `sync_account_state`, and surfaces `"Session revoked — please sign in again"` without touching any local workspace data.
- **MFA Challenge Slot:** Store at most 1 active `PendingMfaChallenge { challenge_id, challenge_token: Zeroizing<String>, server_url, allow_local_http, expires_at, failed_attempts: u8 }` in Rust RAM, dropped on success, cancel, expiry, or after 5 failed `auth_verify_totp` attempts.

### 4.3 Backend-Authoritative Local App Lock Guard
- Manage a dedicated `AppLockState` via `app.manage(...)` on boot (`src-tauri/src/lib.rs` setup), reading `Store::get_local_app_lock()`. If present, initialize `is_locked = true`.
- When `is_locked == true`, **every Tauri IPC command** except `auth_get_status` and `local_lock_unlock` MUST return `Err("App is locked")` (enforced via a shared `require_unlocked(&lock_state)?` guard; any non-`Result` commands in `commands/system.rs` are updated to `Result<_, String>`). While `is_locked == true`, `auth_get_status()` redacts account metadata (`server_url`, `account_id`, `username`, `device_name` omitted/empty) and returns minimal lock status only.
- `local_lock_lock_now()` returns `Err("Local App Lock is not enabled")` if no `local_app_lock` row exists.
- Passphrase bounds: `8..=128` UTF-8 bytes, hashed with Argon2id (`19 MiB, t=2, p=1`) in `spawn_blocking`.
- **Serialized Unlock & Cooldown:** Serialize `local_lock_unlock` behind a `tokio::sync::Mutex<()>` so concurrent calls cannot race past the attempt limit. During an active 30s cooldown, return `UnlockOutcomeDto { unlocked: false, attempts_remaining: 0, cooldown_secs_remaining }` immediately without running Argon2id. After 5 consecutive failures, start a `30s` cooldown (`std::time::Instant`); after cooldown elapses, reset to 5 attempts; on successful unlock, reset failures to `0` and set `is_locked = false`.
- **Idle timeout:** Track last user activity wall-clock timestamp (`Date.now()`) in the frontend (skipped when `idle_timeout_secs == 0`, `!local_lock_enabled`, or `is_locked == true`; reset on unlock/enable/timeout update), checking on a 15s interval AND on `window` `focus`/`visibilitychange`, calling `local_lock_lock_now()` when `Date.now() - lastActivity >= idle_timeout_secs * 1000`.

### 4.4 Tauri IPC & `DeskClient` Contract (`src-tauri/src/commands/auth.rs` + `src/desk/*`)
All 17 commands are wired through `DeskClient` (`src/desk/client.ts`, `tauriAdapter.ts`, `previewAdapter.ts`, `types.ts`). In `previewAdapter.ts` (browser-only `bun run dev`), `auth_get_status()` returns a Local-Only `AuthStatusDto` (`signed_in: false, is_locked: false`) and mutating auth/lock methods throw a desktop-only error (matching `UPDATES_PREVIEW_ERROR`):
- `auth_get_status() -> AuthStatusDto` *(`signed_in`, `needs_reauth`, `server_url`, `account_id`, `username`, `is_owner`, `totp_enabled`, `device_id`, `device_name`, `using_local_http`, `keychain_available`, `local_lock_enabled`, `local_lock_timeout_secs`, `is_locked`)*
- `auth_register(server_url, allow_local_http, username, password, device_name, bootstrap_token?, invite_code?) -> AuthStatusDto`
- `auth_login(server_url, allow_local_http, username, password, device_name) -> LoginOutcomeDto` *(`Authenticated(AuthStatusDto)` | `MfaRequired { challenge_id }`)*
- `auth_verify_totp(challenge_id, code) -> AuthStatusDto`
- `auth_logout() -> ()` *(sends `POST /v1/auth/logout` with Bearer token or `{"refresh_token"}` best-effort, deletes keychain entry, clears RAM & `sync_account_state`)*
- `auth_totp_begin(current_password) -> TotpSetupDto`
- `auth_totp_confirm(code) -> TotpConfirmDto`
- `auth_totp_disable(current_password, code) -> AuthStatusDto`
- `auth_list_devices() -> Vec<DeviceSessionDto>`
- `auth_revoke_device(device_id) -> AuthStatusDto` *(if `device_id` is current device, clears local session & keychain)*
- `auth_create_invite(ttl_hours?) -> InviteDto`
- `local_lock_enable(passphrase, idle_timeout_secs) -> AuthStatusDto`
- `local_lock_change_passphrase(current_passphrase, new_passphrase) -> AuthStatusDto`
- `local_lock_update_timeout(idle_timeout_secs) -> AuthStatusDto`
- `local_lock_disable(current_passphrase) -> AuthStatusDto` *(verifies Local App Lock passphrase only; works 100% offline)*
- `local_lock_lock_now() -> ()`
- `local_lock_unlock(passphrase) -> UnlockOutcomeDto` *(`unlocked: bool`, `attempts_remaining: u8`, `cooldown_secs_remaining: u64`)*

---

## 5. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **Injection (OWASP A05 + 12-Point SQLi Checklist):** 100% parameterized `rusqlite` queries (`params![]`), explicit enum/range allowlists (`platform`, `idle_timeout_secs`, `ttl_hours`), bounded queries (`LIMIT 100` on devices, `LIMIT 16` on backup codes), `busy_timeout = 5000`, generic HTTP/UI error messages, and CI banned-call check.
2. **Access Control, Auth & Listeners (OWASP A01/A07):** Server resolves `account_id`/`device_id` exclusively from hashed bearer tokens; `DELETE /v1/auth/devices/{id}` enforces `account_id` ownership; owner-only invites; `valdorian-sync` defaults to `127.0.0.1:8742` and rejects browser `Origin` headers with `403`; Argon2id gated by `tokio::sync::Semaphore` (max 4 permits) inside `spawn_blocking`; Local App Lock enforced in Rust IPC.
3. **SSRF & Webview (OWASP A01/A05/A08):** DNS-resolving `net_guard.rs` blocks loopback/metadata/private DNS rebinding, `redirect::Policy::none()`, QR rendered solely via `<img>` (zero `dangerouslySetInnerHTML`).
4. **Filesystem & TOCTOU (OWASP A01/A08):** Atomic `0o600` (`create_new(true)` + `OpenOptionsExt::mode(0o600)` on Unix) for `totp.key`, `bootstrap.token`, and `sync.db`; reject symlinks via `symlink_metadata`; fail-closed startup if `totp.key` is missing when encrypted TOTP secrets exist.
5. **Cryptography & Bounds (OWASP A04/A06/A10):** Vetted crates (`argon2 0.6`, `totp-rs 6.0`, `chacha20poly1305 0.11`, `hkdf 0.13`, `hmac 0.13` / `sha2 0.11`, `zeroize 1.9`, `subtle 2.6`, `keyring 3`, `tower_governor 0.8`), AEAD AAD binding on TOTP secrets, `64 KiB` body limit, table pruning caps.
6. **Secrets & Diagnostics Hygiene (`security-standards` §4):** Zero hardcoded personal IPs/domains (placeholder `https://sync.example.invalid`), zero secrets in `audit_events` or logs, extend `sanitizeDiagnosticsText` in `src/diagnosticsFormat.ts` to scrub `VALDORIAN_TOTP_ENCRYPTION_KEY`, `VALDORIAN_BOOTSTRAP_TOKEN`, and JSON `"access_token"`, `"refresh_token"`, `"challenge_token"`, `"secret_base32"`, `"otpauth_uri"`, `"backup_codes"`, `"invite_code"`, `"bootstrap_token"`, `"current_password"`, and `"passphrase"` fields.

---

## 6. UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

1. **Settings Navigation (`src/settings/settingsModel.ts`, `src/SettingsRoom.tsx`):**
   - Add `"account"` (`"Account & Security"`) to `SettingsSectionId` and `SETTINGS_NAV_GROUPS` (first item under `"General"` or dedicated `"Account"` group).
2. **Settings → Account & Security (`src/settings/AccountSecuritySection.tsx`):**
   - **Layout:** Two-Column Split (`max-w-6xl`, `grid-cols-1 lg:grid-cols-2`), stacking cleanly to 1 column `<= 640px` with zero horizontal overflow.
     - **Left column:** (1) **Sync Account & 2FA** card: when signed out, clean Sign In / Create Account toggle (with Sync Server URL input defaulting to `""` / placeholder `https://sync.example.invalid`, explicit checkbox to confirm local/mesh `http://` when applicable, optional Bootstrap Token / Invite Code selector on Create Account, and inline MFA challenge step when `MfaRequired`); when signed in, status badges (`Signed In`, `2FA Active`, optional `Local HTTP` badge, non-blocking keychain fallback notice if `!keychain_available`), `Manage 2FA`, `Create Invite` (owner only, opens one-time copyable invite modal), and `Sign Out` (guarded by `ConfirmDialog`). (2) **Local App Lock** card: enable/disable toggle, idle timeout selector (`Never / 5m / 15m / 30m`), `Lock Now`, `Change Passphrase`.
     - **Right column:** **Connected Devices** card: plain responsive list/table (`overflow-x-auto`) with Device Name, Platform, Last Seen, `Current` badge, and destructive `Revoke` button guarded by `ConfirmDialog`.
   - **Required Interactive States:** Explicit loading spinners/disabled submit buttons, Local-Only empty state (*"Local-Only Mode — your desk works 100% offline. Connect a Sync Server anytime to sync across devices."*), empty other-devices state, and scrubbed inline error banners with retry.
3. **Modals (`useDismissLayer`):**
   - **TOTP Enrollment Modal** & **Disable 2FA Modal** (dedicated form modal collecting `current_password` + `code`, since `ConfirmDialog` is text-only) & **Invite Code Modal** all set `role="dialog"`, `aria-modal="true"`, register with `useDismissLayer(..., DISMISS_PRIORITY.blockingModal, ...)`, support `Esc` + close button, return focus on close, and clear sensitive state on unmount.
4. **Root Local App Lock Overlay (`src/components/AppLockOverlay.tsx`):**
   - `src/App.tsx` gates initial render on `auth_get_status()`. While `is_locked == true`, `src/App.tsx` renders **only** `<AppLockOverlay />` — unmounting `<Shell />` and `<Routes>` (preventing background boot IPC errors and global shortcut leakage) while suppressing `<McpApprovalHost />` modal display until unlock.
   - Full-window opaque overlay (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`), auto-focuses passphrase input, **not** dismissible by `Esc`, blocks all background interaction and global shortcuts while locked without hijacking typing inside `<input>`.
   - Displays remaining attempts and live countdown during 30s cooldown from `UnlockOutcomeDto`.
   - Sidebar footer (`src/Shell.tsx`) shows a `Lock Desk` button **only** when `local_lock_enabled` is true.
   - Uses existing theme tokens (`bg-background`, `text-foreground`, `border-border`) for WCAG AA contrast across Light/Dark and all skins.

---

## 7. Testing Surface

1. **`sync-server` Rust integration tests (temp SQLite WAL + `tower::ServiceExt::oneshot`):**
   - Bootstrap token file (`0o600`) required for first user → owner created & token file deleted → second signup rejected (`403`) → owner mints invite → second user registers → invite reuse rejected (`403`).
   - Password bounds (`<12`, `>128` → `400`), generic `401` on unknown user, wrong password, AND 5-failure lockout (zero username enumeration).
   - TOTP setup (`409` if already enabled) → confirm → login returns `mfa_required` → valid TOTP succeeds → replaying same 30s code fails (`401`) → failed TOTP increments account lockout → backup code succeeds once → second use fails → disable enforces password + TOTP replay guard.
   - Refresh rotation succeeds → reusing `prev_refresh_token_hash` immediately revokes device session (`401`).
   - Logout succeeds with expired access token when `{"refresh_token"}` is supplied.
   - Device IDOR (`DELETE` another user's device → `404`), owner-only invite (`403`), `Origin` header rejected (`403`), body `> 64 KiB` (`413`), fail-closed startup when `totp.key` missing with encrypted TOTP rows.
2. **`core` Rust unit tests (`core/src/db/auth.rs`):**
   - `sync_account_state` set/get/clear roundtrip (migration `v31`).
   - `local_app_lock` set/update_timeout/clear roundtrip + `Debug` redaction of `passphrase_hash`.
3. **`src-tauri` Rust unit tests (`net_guard.rs`, `auth.rs`):**
   - URL + DNS-resolved IP guard rejects `file://`, `user:pass@`, `localhost.`, `169.254.169.254`, `[::ffff:127.0.0.1]`, public `http://`, and `http://127.0.0.1` when `allow_local_http == false`; accepts `https://example.invalid` and loopback/RFC 6598/RFC 1918 `http://` when `allow_local_http == true`.
   - Single-flight refresh mutex prevents duplicate refresh POSTs under concurrent calls; `NoStorageAccess` stays RAM-only; `require_unlocked` rejects IPC while locked.
4. **Frontend `bun:test` tests (`src/settings/accountSecurityModel.test.ts`, `src/components/appLockModel.test.ts`, runnable via `bun test` — zero unlisted npm packages):**
   - Local-Only empty state & `needs_reauth` state transitions, Sign-In → MFA challenge flow, TOTP enrollment & backup-code scrub rules, idle-timeout wall-clock calculation, and `sanitizeDiagnosticsText` scrubbing of all new auth/TOTP JSON keys.
