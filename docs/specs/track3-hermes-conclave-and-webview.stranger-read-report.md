# Stranger-Read Report: Track 3 — Hermes Discovery, Placeholder Agent Cleanup, Conclave Seams & Docked Webview Unification

- **Spec:** `docs/specs/track3-hermes-conclave-and-webview.md`
- **Date:** 2026-12-09
- **Status:** **Pass.** (Round 2 complete; 0 Blockers, all 4 Round 2 Majors unambiguously resolved in spec; 0 Hand-Back items.)

---

## Round 1 Findings & Triage

Three isolated read-only readers (`Naive`, `Skeptic`, `Hostile`) audited the spec against the repository with zero chat history. All findings were unambiguous, codebase-verifiable defects (**0 Hand-Back** human decisions).

| # | Severity | Source(s) | Finding | Triage | Resolution Applied to Spec |
|---|---|---|---|---|---|
| 1 | Blocker | Skeptic, Naive | **Fresh-DB seeding & `seed_if_empty` resurrection:** `Store::open` runs `migrate()` (`migrate_v2`, `migrate_v5`, `migrate_v28` insert 8 agents on `user_version == 0`) then `seed_if_empty()` (which checks `if agent_count > 0` on every open, resurrecting 5 agents after a user deletes their last agent). | Fix | Capture `initial_version` at start of `Store::migrate()`; gate agent-seeding in `migrate_v2`, `migrate_v5`, `migrate_v28` on `initial_version > 0`; remove agent seeding from `seed_if_empty()` unconditionally; update Rust/preview tests to seed their own fixture agents. |
| 2 | Blocker | Skeptic, Hostile | **Missed duplicate core-agent delete locks:** `src-tauri/src/mcp.rs` (`core_name` guard at `:2305-2310`, `:2484-2488`, tool doc at `:1648`) and `src/desk/previewAdapter.ts` (`:1370-1382`) still block deleting `diablo`/`frey`/`gabiru`. | Fix | Explicitly remove both duplicate guards in `src-tauri/src/mcp.rs` and `src/desk/previewAdapter.ts`, plus update `docs/store-verbs.md` and `src/conclave/homelabModel.test.ts`. |
| 3 | Blocker (Security) | Hostile, Skeptic | **Non-atomic symlink-racy peer key write + duplicated `write_peer_env` + `safe_env_path` symlink escape:** Unchecked `peers/` directory symlinks, non-atomic write, ignored `set_permissions`, duplicated with `write_peer_env`, and `safe_env_path` lacked canonicalization boundary check. | Fix | Unify `save_gateway_api_key` and `write_peer_env` into one hardened helper: `.trim()` + reject empty/whitespace/NUL/control/`\n`/`\r`, cap `api_key` (4096 bytes) and `slug` (64 chars), verify `hermes_home()` and `peers/` are not symlinks, atomic write via sibling temp file (`create_new(true)` + `mode(0o600)` + `sync_all()` + `rename`, propagating permission errors), return relative `peers/<slug>.env`. Harden `safe_env_path` with canonicalization + `starts_with(canonical_hermes_home)`. |
| 4 | Blocker (Security) | Hostile | **OS home path leak in probe errors & `startsWith` host matching:** `resolve_probe_token` and `bearer_for` emit `resolved.display()`, leaking `/home/<user>/...`. `partitionGatewayDiscoveries` used `startsWith`, risking port/domain prefix confusion (`:86420`, `:8642.evil.com`). | Fix | Change `resolve_probe_token` and `bearer_for` in `src-tauri/src/hermes.rs` to report only relative `env_path`. Compare parsed `URL` exact `(protocol, hostname, port)` origins in `partitionGatewayDiscoveries`. |
| 5 | Major | Skeptic, Naive | **`docked_webview.rs` missing `force_window: bool` and pre-validated `Url`:** `open_calibre_browser` supports `force_window: bool` (closing existing child and skipping `add_child`), and both adapters have distinct initial URL validators/error messages. | Fix | Add `force_window: bool` and pre-validated `url: Url` to `docked_webview::open`. |
| 6 | Major | Skeptic, Naive | **`useTurnStream.ts` protocol mismatch, missing `reset()`/`setError()`, and `cancelTurn` `busy` race:** Backend `StreamKind` & `streamEvent.ts` only emit `"delta" | "tool" | "usage"` (no `"tool done"`). Missing `reset()`/`setError()`, unmount guard, and eager `busy = false` in `cancelTurn()` could collide with `HostState::begin_room_chain`. | Fix | Reuse `applyStreamEvent` from `src/conclave/streamEvent.ts`; define exact types (`StreamToolPill`, `StreamUsage`); add `reset()` and `setError(msg)`; add unmount/generation guard; `cancelTurn()` calls `desk.cancelAgentTurn(activeTurnId)` without eagerly clearing `busy` (cleared by `startTurn`'s `finally`). |
| 7 | Major | Naive, Skeptic | **`BoardDropPicker.tsx` card-ID lookup bug & layout variants:** `AgentDrawer.tsx` used fragile `updated[updated.length - 1]` vs `ChatRoom.tsx`'s ID-diff, and the two surfaces use different layouts (dialog popover with `useDismissLayer` vs inline card). | Fix | Standardize on before/after `listBoardCards` ID-diff; specify `variant: "popover" | "inline"` and exact props (`content`, `variant`, `onCancel`, `onSaved`, `onError`). |
| 8 | Major | Skeptic, Naive | **`partitionGatewayDiscoveries` & `classifyProbeError` edge cases:** Profile candidates not gated on `probe.ok`, missing root `/v1` model candidate when `profiles` is non-empty, duplicate `Profiles:` buttons in `HermesHomelabPanel.tsx`, and bare `"env"` substring matching false positives. | Fix | Gate profile candidates on `probe.ok` (offline profiles shown disabled or omitted from actionable `notInDesk`); emit root `/v1` model candidates when unmatched even if `profiles` is non-empty; replace existing `Profiles:` buttons in `HermesHomelabPanel.tsx`; narrow `classifyProbeError` to `"auth" | "timeout" | "unreachable"` matching `HTTP 401`/`HTTP 403`/`API_SERVER_KEY`/`.env`/`Env file`. |


---

## Round 2 Findings & Triage (Final Round)

Three fresh isolated read-only readers (`Naive`, `Skeptic`, `Hostile`) audited the updated spec. Result: **0 Blockers**, **4 deduplicated Majors** (all unambiguous codebase/security fixes, **0 Hand-Back** items).

| # | Severity | Source(s) | Finding | Triage | Resolution Applied to Spec |
|---|---|---|---|---|---|
| 1 | Major (Security) | Hostile | **Cross-origin bearer token leakage & `optiplex_base` prefix check:** `resolve_probe_token` fell back to local `FOCUS_HERMES_TOKEN` / `~/.hermes/.env` even for remote hosts without `env_path`, and `bearer_for` used `endpoint.starts_with(&self.config.optiplex_base)`. | Fix | Restricted `resolve_probe_token` local fallback to loopback or exact parsed `(scheme, host, port)` match against `mainrig_base` (returning `Ok(None)` for remote hosts without `env_path`); replaced `starts_with` in `bearer_for` with exact parsed origin comparison. |
| 2 | Major (Security) | Hostile, Skeptic | **Incomplete OS home-path redaction:** Legacy absolute `env_path` rows and `self.config.optiplex_env_path.display()` in `bearer_for` could still leak `/home/<user>/...`. | Fix | Added shared `redact_env_path(home, path)` helper (`strip_prefix(home)` with filename fallback) used in `resolve_probe_token` and both `bearer_for` branches. |
| 3 | Major | Skeptic, Naive | **`safe_env_path` signature & `canonicalize` on missing files:** Signature is `(home: &Path, raw: &str)` and raw `canonicalize` fails with `ENOENT` when `home` or `.env` does not yet exist, breaking missing-key `auth` classification and existing test. | Fix | Preserved `(home: &Path, raw: &str)`; check `symlink_metadata` on `home` and existing prefix/leaf components and canonicalize deepest existing ancestor against `canonical_home` (lexical fallback when `home` does not exist). |
| 4 | Major | Skeptic, Naive | **Symbol/type typos:** `Store::add_agent` → `Store::insert_agent`, `StreamChunk` → `StreamSink`, `payload.turnId` → `payload.turn_id`, `sameGatewayOrigin` accepting `string | null | undefined`. | Fix | Corrected all 4 symbols/types in Sections 2.1, 2.2, and 2.3. |

**Verdict:** **Pass.**
