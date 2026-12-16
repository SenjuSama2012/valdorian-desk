# Goldfish Stranger-Read Report — `docs/specs/desk-multi-wave-overhaul.md`

## Fence
- **IS:** 3-wave overhaul of Valdorian Desk: Wave 1 (compact 3–4 col Agent Card Grids in Gateways/MCP/Boards `#293`, Composer Model Dock beside Send + Hermes presets, Settings title > desc + larger sidebar room labels + tray double-click, Focus chime `#256`, PipeWire live volume `#255`, Graduate dropdown `#289`, Hermes Queue labels `#218`, board-group MCP verbs `#253`, Focus Plan Day modal `#254`, review-followups `#119`/`#120`); Wave 2 (6 new flagship 40K factions `#214`+`#74`+`#78` with 12 painterly WebP backdrops, Modern Minimalism expanded multi-stop gradients, Themes Room collection tabs + sticky Live Interactive Mini-Desk Preview Stage + opt-in motion toggle); Wave 3 (SQLite `v40` Offline Outbox `#64` + `board_cards.forgejo_ref` `#39`, `Ctrl+K` rooms-first `#257`, External MCP Tokens `#213`, Sync/Mesh Health Pill, Windows fixes: `windows_subsystem` + WebView2 `#220`/`#221` + Adler sample `#219` + Windows audio `#217`).
- **IS NOT:** Anime/One Piece theme packs (only extensible registry), syncing offline outbox or `mcp_trust.json` over `valdorian-sync`, or modifying Hermes server-side code.

---

## Round 1

**Readers:** Naive (`completed`), Skeptic (`completed`), Hostile (`completed`)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R1-B1 | Blocker | Hostile, Naive, Skeptic | `validate_probe_url` is Hermes-only (requires port `8642`, rewrites path to `/v1/models`, lacks DNS-resolved IP check). Cannot validate Forgejo `base_url`. | **Fix** (dedicated `validate_forgejo_base_url` on `net_guard.rs` + `GuardedResolver` + `is_valid_forgejo_segment`) |
| R1-B2 | Blocker | Hostile, Naive | `forgejo_ref` regex `[A-Za-z0-9_.-]` allows `.`/`..` path traversal, lacks fail-closed `apply_board_card_delta` check, and clickable pill `url` lacks `same_origin` + scheme check; missing Forgejo API/UI/`DeskHost` contracts. | **Fix** |
| R1-B3 | Blocker | Hostile, Naive | `token_path_or_key` allows arbitrary file read/exfiltration if treated as a path; missing config IPC & fail-closed loader contract. | **Fix** (store bounded secret directly in `forgejo_badge_config.json` `0600` `O_NOFOLLOW`, never return raw token) |
| R1-B4 | Blocker | Hostile | Incomplete IPC `require_unlocked()?` list (omitted outbox edit/status & Forgejo config commands) and `perform_lock_now` did not purge Forgejo TTL cache or halt Offline Outbox dispatch. | **Fix** |
| R1-B5 | Blocker | Hostile, Naive | `#254` "Plan Day with Agent" lacked delimiter-safe context fencing, bounded output parser, and `TurnRegistryProvider`/`active_runs` AppLock cancellation binding. | **Fix** |
| R1-B6 | Blocker | Naive, Skeptic, Hostile | `#213` External MCP Tokens lacked `McpCaller.external_label`, DTO shapes (`ExternalTokenView`, `CreatedExternalToken`), `mcp_audit` `actor` column, `fail_closed_disk_file` clear, and `copySecretWithAutoClear`. | **Fix** |
| R1-M1 | Major | Hostile, Naive | `#64` Offline Outbox lacked atomic CAS claim (`queued | sending | failed`), startup recovery (`sending -> failed`), `gateway_origin` check / delete cleanup, `scope_kind` allowlist, redacted `last_error`, and `update_offline_outbox_prompt`. | **Fix** |
| R1-M2 | Major | Skeptic, Naive | Sync & Mesh Health Pill overlapped existing `SyncWidget` and `HermesWidget` in `DeskStatusBar`. | **Fix** (enhance `SyncWidget` popover directly; no 3rd duplicate widget) |
| R1-M3 | Major | Skeptic, Naive, Hostile | `#253` `move_board_to_group` vs `Store::move_board`, `ToolClass::Write` + `BOARDS_CALENDAR_WRITE_ALLOWLIST` membership, and hardcoded `"85 tools"` UI strings. | **Fix** |
| R1-M4 | Major | Skeptic, Naive | Wave 2 `src/assets/factions/` does not exist (use `src/assets/themes/`), `--desk-ambient-gradient` duplicates `--desk-gradient`, Modern Minimalism palette count mismatch (7 vs 8), and unscoped hover preview mechanism. | **Fix** |
| R1-M5 | Major | Naive, Skeptic | Wave 1 concrete seams: `ChimeId` keeps `"silent"` as 5th option, `MediaStatusProvider` drag callback + 3-failure threshold, `AssigneePicker.tsx` (`#293`) endpoint grouping, `BoardTargetPicker` optional `groups` + `Ungrouped`, `#218` all `BoardsRoom` `"Diablo"` labels, `ConversationThread` `room`-density inline composer slot, scoped sidebar `0.9375rem` (not global `--type-ui`), `CommandPalette` 9 rooms vs 8 chords. | **Fix** |
| R1-M6 | Major | Hostile, Naive, Skeptic | Wave 3 Windows fixes: `docked_webview::set_bounds` must respect occlusion (`visible == true`), redacted `DiagnosticsLog` + validated external opener, remove Adler sample book seeding in `schema.rs`, definitive zero-crate `supported: false` on Windows `#217`, and `assert!(version >= 39)` in `core/src/db/mod.rs:2914`. | **Fix** |

**Round 1 Verdict:** 6 Blockers, 6 Majors — all resolved autonomously in `docs/specs/desk-multi-wave-overhaul.md`. Proceeding to **Round 2** with 3 fresh stateless readers.

---

## Round 2

**Readers:** Naive (`completed`), Skeptic (`completed`), Hostile (`completed`)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R2-B1 | Blocker | Hostile, Naive | Forgejo badge config lacked explicit `allow_local_http: bool` (default `false`) in JSON/IPC/validator and omitted `.no_proxy()` on Forgejo `reqwest::Client`. | **Fix** |
| R2-B2 | Blocker | Hostile | `fetch_forgejo_ref_status` lacked mandatory entry-point `validate_forgejo_ref` + `Url::path_segments_mut()`, pill URL userinfo rejection, and bounded TTL cache (`<= 256` entries). | **Fix** |
| R2-M1 | Major | Hostile, Naive | Offline Outbox needed server-authoritative `gateway_origin` derivation in `enqueue_offline_turn`, `status != 'sending'` TOCTOU guards on edit/delete, `recover_stale_sending_outbox_items` in `perform_lock_now`, `delete_room` cascade, exact `claim_next_offline_outbox_item(gateway_origin)` signature, and `'room'`/`'scoped'` replay + endpoint-mismatch handling. | **Fix** |
| R2-M2 | Major | Hostile, Skeptic, Naive | Wrong table name (`mcp_audit` vs actual `mcp_audit_log`), plus `external_tokens` validation in `load_disk_file` and constant-time full-list scan in `resolve_caller` + `actor` threading through `perform`/`Proposal`. | **Fix** |
| R2-M3 | Major | Skeptic | Removing Adler sample book in `seed_if_empty` also requires updating 2 book tests in `core/src/db/mod.rs` (`L1131-1137`, `L2220-2221`). | **Fix** |
| R2-M4 | Major | Skeptic, Naive | Scoped Live Preview Stage (`.theme-preview-scope`) needs `data-faction-skin`, Tailwind CSS variable re-aliasing (`--background: var(--desk-bg)`, etc.), and comma-paired `html[data-paint="..."]` selectors so `themeContrast.test.ts` stays green. | **Fix** |
| R2-m1..m6 | Minor | All | `desk://docked-webview-error` `!is_locked()` + `emit_to("main", ...)` + backend opener validation + Rust visibility map; case-insensitive closing-tag neutralization in `#254` + `open_scoped_thread("focus", "focus-plan", agentId)`; `reject_symlinks_along` + CRLF token check on `forgejo_badge_config.json`; `media_control` returns `Ok(media_status(None))`; reuse `hermes::auth::same_origin` + `pub(crate) GuardedResolver`; remove unused `BoardPane.tsx` ref; reuse `footerSlot` cleanly. | **Fix** |

### Applied Fixes
- `docs/specs/desk-multi-wave-overhaul.md`: Applied all Round 1 and Round 2 fixes cleanly in-place; zero process residue or open working rules remain.
- `GLOSSARY.md`: Added `Agent Card Grid`, `Composer Model Dock`, `Modern Minimalism`, `Sisters of Silence`, `Thousand Sons`, `Offline Outbox`, and `External MCP Token`.
- **Follow-Up Issues Filed:** None (all Round 2 findings were unambiguous codebase/security fixes applied directly to the spec).

**Pass.**  
`Spec SHA-256: b34eb77aa5c89161c6ff4e40c8c4375dbf05dfaecb14fcbfc89462426630b476`
