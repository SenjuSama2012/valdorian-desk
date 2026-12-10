# Stranger-Read Report: `docs/specs/phase-4-1-auth-2fa.md`

## Round 1

- **Spec:** `docs/specs/phase-4-1-auth-2fa.md`
- **Fence:**
  - **IS:** Track 4.1 — Self-hosted `valdorian-sync` auth server (owner bootstrap/invite registration, Argon2id login, optional TOTP 2FA + 8 backup codes + replay guard, rotating DB-backed Device Sessions, two-layer throttling), `core/src/db/auth.rs` local state + Local App Lock verifier, Tauri IPC + `keyring` v3 keychain with RAM-only fallback, Settings → Account & Security Two-Column UI + accessible `AppLockOverlay`, and root `deny.toml`.
  - **IS NOT:** Track 4.2 E2EE delta sync / Sync Recovery Key / Docker-LXC packaging, Track 4.3 First-Run Onboarding wizard, external OIDC/Authentik SSO, SQLCipher local DB encryption, or Android F-Droid app.
- **Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`, 7-Point Security Pass)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R1-01 | **Blocker** | Hostile, Naive, Skeptic | SSRF DNS-rebinding bypass on `server_url`, missing `allow_local_http` IPC flag, and duplicating 3 existing URL/IP validators (`system.rs`, `hermes.rs`, `research_browser.rs`) | **Fix** (shared validator + DNS-resolve IP guard + `allow_local_http: bool`) |
| R1-02 | **Blocker** | Hostile, Naive, Skeptic | Local App Lock missing backend IPC gating while locked, undefined startup state, `bool` unlock return type cannot drive cooldown UI, missing `local_lock_change_passphrase`, offline `local_lock_disable` param bug, and `AppLockOverlay` root mount above `McpApprovalHost` / `Esc` | **Fix** (startup locked, Rust IPC gate, `UnlockOutcomeDto`, `local_lock_change_passphrase`, passphrase-only disable, root mount in `App.tsx`) |
| R1-03 | **Blocker** | Hostile | `/v1/auth/totp/setup` allowed overwriting active 2FA without second factor; `/v1/auth/totp/disable` lacked `last_totp_step` replay guard; no pending enrollment TTL | **Fix** (`409` if enabled, replay guard on disable, 15m `totp_pending_expires_at`, AEAD AAD) |
| R1-04 | **Blocker** | Hostile | Unlimited `mfa_challenges` bypassed 5-attempt TOTP limit; failed TOTP attempts didn't increment account lockout | **Fix** (1 active challenge per account, increment account lockout on failed TOTP/disable) |
| R1-05 | **Blocker** | Hostile, Naive | Contradictory lockout status (`401` vs `429`) creating username enumeration oracle | **Fix** (always return `401 {"error":"Invalid credentials"}` + dummy Argon2id while locked; `429` for IP rate limit only) |
| R1-06 | **Blocker** | Hostile, Naive | SQLite WAL multi-threaded `spawn_blocking` TOCTOU races + missing client single-flight refresh mutex (self-revocation risk) + expired-access logout hole | **Fix** (single serialized DB writer + `BEGIN IMMEDIATE` + `rows_affected()==1` + unique owner index; client `Mutex` on refresh; logout accepts `refresh_token`) |
| R1-07 | **Blocker** | Hostile, Naive | Unspecified `valdorian-sync` default bind address (`127.0.0.1` fail-closed), data dir, env vars, and `bootstrap_token` printed to `stderr` | **Fix** (`VALDORIAN_BIND_ADDR=127.0.0.1:8742`, `VALDORIAN_DATA_DIR`, atomic `0o600` `bootstrap.token` file instead of `stderr`) |
| R1-08 | **Blocker** | Naive, Skeptic | Root `Cargo.toml` is not a workspace (`src-tauri/Cargo.toml` has its own `[workspace]`); `deny.toml` lacked advisories/bans/sources | **Fix** (standalone `sync-server/Cargo.toml` with `[workspace]` + per-manifest `cargo deny` with full `deny.toml`) |
| R1-09 | **Major** | Hostile, Naive, Skeptic | Backup code hashing ambiguous (`Argon2id` vs `HMAC-SHA256`) and 8× Argon2id DoS risk | **Fix** (10-char Crockford Base32 `XXXXX-XXXXX` + keyed `HMAC-SHA256` with `subtle::ConstantTimeEq`) |
| R1-10 | **Major** | Hostile | `VALDORIAN_TOTP_ENCRYPTION_KEY` keyfile lacked atomic `0o600` `create_new`, symlink rejection, and fail-closed missing-key startup | **Fix** (specified atomic `0o600`, symlink reject, fail-closed startup) |
| R1-11 | **Major** | Hostile, Naive | Missing `prev_refresh_token_hash` index, table pruning caps, `tower_governor` concrete limits, and `Origin` header rejection on `/v1/auth/*` | **Fix** (added index, pruning, concrete rate limits, `403` on browser `Origin`) |
| R1-12 | **Major** | Naive, Skeptic | Missing `DeskClient` adapter parity, `SettingsSectionId` wiring, non-existent `DataTable` component, text-only `ConfirmDialog` vs `Disable 2FA`, `useDismissLayer`, `bootstrap_token`/`invite_code` IPC split, and `diagnosticsFormat.ts` secret scrubbing | **Fix** (full `DeskClient` seam, `settingsModel`, plain responsive table, dedicated 2FA disable modal, `useDismissLayer`, split IPC params, scrubber update) |
| R1-13 | **Minor** | Naive, Skeptic, Hostile | `core/src/db/` conventions (`user_version = 31`, `id = 1`, ISO-8601 UTC `TEXT`, `Result<T, String>`), React one-time enrollment modal exception, `totp-rs` step check, idle timer wall-clock check | **Fix** (all aligned cleanly in spec) |

- **Round 1 Verdict:** **Proceed to Round 2** after applying all autonomous Fixes (`0 Hand back` items).

---

## Round 2 (Final Verification Pass)

- **Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`, 7-Point Security Pass)
- **Raw Counts:** Hostile: 0 Blockers, 3 Majors, 5 Minors · Naive: 0 Blockers, 6 Majors, 6 Minors · Skeptic: 1 Blocker, 2 Majors, 2 Minors

### Deduplicated Findings & Fixes Applied

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R2-01 | **Blocker** | Skeptic | `deny.toml` license allowlist omitted pre-existing `src-tauri/Cargo.lock` licenses (`MPL-2.0`, `CDLA-Permissive-2.0`, `Apache-2.0 WITH LLVM-exception`, `Unlicense`, and `ring` `[[licenses.clarify]]`) | **Fix** (updated `docs/specs/phase-4-1-auth-2fa.md` §1.5) |
| R2-02 | **Major** | Skeptic, Naive | §7.4 mandated Vitest tests while repo uses `bun:test` and `docs/TYPESCRIPT.md` forbids unlisted packages | **Fix** (switched §7.4 to `bun:test` model/scrubber tests) |
| R2-03 | **Major** | Skeptic, Naive | Mounting `AppLockOverlay` above `<Shell />` left `Shell` global shortcuts and `Home` boot IPCs firing while locked | **Fix** (updated §6.4 to gate `src/App.tsx` on `auth_get_status()` and unmount `<Shell />`/`<Routes>` while `is_locked == true`) |
| R2-04 | **Major** | Hostile | `/v1/auth/totp/setup` & `/totp/confirm` lacked `10 req/min` rate-limit tier and `locked_until`/`failed_attempts` lockout | **Fix** (moved all 3 TOTP routes to `10 req/min` tier + enforced lockout & 5-attempt pending clear in §3) |
| R2-05 | **Major** | Hostile, Naive | `VALDORIAN_TRUST_PROXY=true` lacked code-enforced `peer_ip` check and malformed-header fallback | **Fix** (specified `peer_ip` check + right-to-left non-loopback hop + `peer_ip` fallback in §2.1) |
| R2-06 | **Major** | Hostile | `local_lock_unlock` lacked `tokio::sync::Mutex<()>` serialization around `spawn_blocking` Argon2id | **Fix** (added mutex, cooldown short-circuit, and `!local_lock_enabled` guard in §4.3) |
| R2-07 | **Major** | Naive | `NoStorageAccess` restart state, `PendingMfaChallenge` 5-attempt cap, and pre-owner `bootstrap.token` restart idempotency | **Fix** (added `needs_reauth`, local 5-attempt cap, idempotent bootstrap reuse + 64-char hex fail-closed check in §2.1 & §4.2) |
| R2-08 | **Minor** | Hostile, Skeptic, Naive | `0o700` `VALDORIAN_DATA_DIR`, `.no_proxy()` on `net_guard.rs`, redact `auth_get_status()` while locked, broaden `sanitizeDiagnosticsText` keys, `library_adler.rs` in consolidation list, `AppLockState` managed state, `previewAdapter.ts` contract, raw 20-byte TOTP secret & HKDF `info` | **Fix** (all applied cleanly in `docs/specs/phase-4-1-auth-2fa.md`) |

- **Follow-Up Issues Filed:** None required (all Round 2 Blockers, Majors, and Minors were unambiguously fixed in the spec).
- **Spec Hygiene Gate:** Clean (zero process residue, zero open working-rules sections).

**Pass.**
