# Goldfish Stranger-Read Report — `docs/specs/hermes-onboarding-and-settings-ux.md`

## Fence
- **IS:** Polishing Hermes gateway/agent onboarding (key handoff + paste normalization + multi-agent `env_path` propagation, Profile Key Gap root-200/profile-401 diagnosis, tolerant multi-slug import + inline chip queue + zero-popup batch add, strict duplicate agent refusal, collapsible Gateway Accordions + inline edit + `↑`/`↓` reorder + collapsible MCP), Hermes Model & Reasoning Effort selection (SQLite `v39`, shared pinned models, `reasoning_effort` payload), portaled/themed `ConfirmDialog`, root `rem` Text Size scaling, and Close to System Tray with AppLock safety.
- **IS NOT:** Auto-writing profile `.env` files on remote/local boxes, syncing `agents`/`HomelabHost`/tray settings over `valdorian-sync`, pointer drag-and-drop reordering, or new Warhammer/anime theme packs.

---

## Round 1

**Readers:** Naive (`completed`), Skeptic (`completed`), Hostile (`completed`)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R1-B1 | Blocker | Skeptic, Naive | `desk://auth-updated` is unbridged (`return null`) in `src/desk/tauriAdapter.ts`, and Slice 2 omits `DeskHost` wiring (`types.ts`, `eventBus.ts`, `tauriAdapter.ts`, `previewAdapter.ts`, `client.ts`) for tray/auth/navigation events and commands; `loadBootState` omits `purgeCalibreUrlsFromSessionStorage()`. | **Fix** |
| R1-B2 | Blocker | Hostile | Zombie-window lockout if tray icon degrades on headless/minimal desktops while `close_to_tray` defaults `true`. | **Fix** (`tray_available: AtomicBool`) |
| R1-B3 | Blocker | Hostile, Skeptic, Naive | AppLock screen-exposure flash on tray restore (`window.show()` before async JS idle check); `tray_lock` cannot invoke `#[tauri::command] local_lock_lock_now` directly or handle already-locked state; missing Rust→Frontend navigation seam for unconfigured lock. | **Fix** (`perform_lock_now(&AppHandle)`, Rust pre-show `hidden_at_ms` idle check, `desk://navigate`) |
| R1-B4 | Blocker | Naive, Skeptic, Hostile | `Ctrl+Q` in `useGlobalShortcuts` is unmounted while locked/onboarding and blocked by `hasBlockingModal`; `DeskToastProvider` lives in `Shell.tsx` (below `App.tsx`); scratchpad text in `§4.5`. | **Fix** (mount `Ctrl+Q` in `App.tsx`, toast in `Shell.tsx`, remove scratchpad text) |
| R1-B5 | Blocker | Skeptic, Naive | Verification commands (`cargo test --workspace`, `bun run test`, Vitest) contradict repo (`core/Cargo.toml` not in workspace, `bun test` / `bun:test`, `phase13_migrate_v38` `version == 38` assertion). | **Fix** |
| R1-M1 | Major | Hostile, Naive | `update_gateway_agents_env_path` lacks `origin` / `env_path` validation (confused-deputy credential leak if `.env` assigned to remote host). | **Fix** (validate `origin` + confine `env_path` to `""` or `peers/<slug>.env`) |
| R1-M2 | Major | Hostile, Naive | Duplicate agent guard loopholes (`"default"` alias, `/p/<slug>/v1` profile derivation, `update_agent` bypass, `.env` written before duplicate check / outside store lock). | **Fix** |
| R1-M3 | Major | Skeptic, Hostile, Naive | `Store::insert_agent` leaves `position = 0` (new agents jump to top); partial `reorder_agents` subset interleaves gateways. | **Fix** (`COALESCE(MAX(position), 0) + 1` + full-set `reorder_agents`) |
| R1-M4 | Major | Skeptic, Hostile, Naive | `add_agent`/`update_agent` vs `reasoning_effort` signature mismatch + silent wipe on `update_agent`; `set_agent_model_and_effort` semantics; `send_message_async` lookup of `(desk_agents, profile)`. | **Fix** |
| R1-M5 | Major | Skeptic, Hostile, Naive | Unlayered `:root { font: 16px/1.45 ... }` in `src/App.css:17`, existing `html[data-text]` overrides in `src/shell.css:33-39` (double-scaling `--type-ui`), and `Shell.tsx:351-354` preview `appZoom` override. | **Fix** |
| R1-M6 | Major | Hostile | `probe_profile` unauthenticated root-`200` false positive when `token.is_none()`; sequential 24-slug batch lacks cancellation/re-entry guard. | **Fix** |
| R1-M7 | Major | Naive, Skeptic, Hostile | Missing concrete UI contracts (`ConfirmDialog` `destructive?: boolean = true`, `ModelSwitcher` click/pin/persist rules, 1-slug auto-add, `"Copy Stamp Handoff"` safe template, `"Retry"` auto-add, `Local Gateway` non-removable, custom gateway removal leaves agents in `"Other / Unmatched Gateways"`). | **Fix** |
| R1-m1..m7 | Minor | All | Reuse `system.rs` `O_NOFOLLOW` atomic file helper; `isForbiddenRecordKey` + `256` cap on `collapsedGateways`; place `normalize_api_key` in `save_peer_env_file_in` with Unicode char check; `parseProfileSlugs` wraps `parseProfileSlugsDetailed`; replace `OnboardingWizard` helper with `<GatewayKeyHelper />`; regex parse `DUPLICATE_AGENT`; idempotent `v39` `ALTER TABLE` guards; note `AgentSummary` literal updates. | **Fix** |

**Round 1 Verdict:** 5 Blockers, 7 Majors — all resolved autonomously in `docs/specs/hermes-onboarding-and-settings-ux.md`. Proceeding to **Round 2** with 3 fresh stateless readers.

---

## Round 2

**Readers:** Naive (`completed`), Skeptic (`completed`), Hostile (`completed`)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R2-B1 | Blocker | Naive, Skeptic, Hostile | Pre-show idle-lock referenced nonexistent `idle_lock_minutes * 60_000` (60× bypass vs `LocalAppLockRow.idle_timeout_secs`) and omitted `hidden_at_ms > 0` guard (would lock visible window on tray click). | **Fix** |
| R2-B2 | Blocker | Naive, Hostile | `src/desk/tauriAdapter.ts:342` `subscribe()` ALSO short-circuits `"auth-updated"` (in addition to `attachTauriBridge` and `subscribeReady`). | **Fix** |
| R2-M1 | Major | Skeptic, Hostile | `normalize_agent_identity` split across crates (`focus-core` vs `src-tauri`) and prioritized `profile` over `/p/<slug>/v1` URL slug. | **Fix** (single canonical helper in `core/src/db/agents.rs` with `/p/<slug>/v1` precedence) |
| R2-M2 | Major | Skeptic, Hostile | `tray.rs` must use `app.get_window("main")` (not `get_webview_window`), `perform_lock_now` must verify `get_local_app_lock().is_some()` + emit `{ locked: true }` for synchronous lock paint, and `tray_quit` + `quit_app` must share `perform_quit(&app)`. | **Fix** |
| R2-M3 | Major | Hostile | Top-level `Ctrl+Q` / `Cmd+Q` listener omitted `!event.altKey && !event.shiftKey` (breaks European `AltGr+Q` `@`). | **Fix** |
| R2-M4 | Major | Skeptic, Hostile | `desk://navigate` should reuse `isSafeVoxRoute` (`src/desk/voxBell.tsx`) instead of `path.startsWith("/")`, and `tray_lock` step 3 must reset `hidden_at_ms = 0`. | **Fix** |
| R2-M5 | Major | Naive, Skeptic | Clarified inline placement for `+ Add Gateway`, `+ Add Default Agent`, `+ Add <profile>`, `+ Manual Add Agent`, within-accordion `↑`/`↓` swap semantics, `configureRemoteHermesGateway` non-empty `envPath` guard, `previewAdapter.ts` `normalizeApiKey` parity, and `AgentSummary` test literals (`mcpSettings.test.ts`, `homelabModel.test.ts`). | **Fix** |
| R2-m1..m6 | Minor | All | Scoped all tray emissions to `emit_to("main", ...)`; stripped newlines in `DUPLICATE_AGENT` & matched `[\s\S]*`; updated `profile_key_unset` copy (`no matching API_SERVER_KEY`); noted `McpSection.tsx` already has `showAdvancedSetup`; auto-expand collapsed accordion on `initialEditAgentId`/`Edit existing` + `DISMISS_PRIORITY.boardOverlay`; fenced-block extraction in `parseProfileSlugsDetailed`; `valdorian:text-size-changed` event for preview zoom; `toggleCollapsedKey` reuse; removed redundant local `bus.emit("auth-updated")` in `tauriAdapter.ts:1062`. | **Fix** |

### Applied Fixes
- `docs/specs/hermes-onboarding-and-settings-ux.md`: Applied all Round 1 and Round 2 fixes cleanly in-place; zero process residue or open working rules remain.
- `GLOSSARY.md`: Added `Gateway Accordion`, `Profile Key Gap`, and `System Tray Mode`.
- **Follow-Up Issues Filed:** None (all Round 2 findings were unambiguous codebase/security fixes applied directly to the spec).

**Pass.**  
`Spec SHA-256: 60dd735b02f4b8db126ce1100db95215e145fb6b41a31d025d584867bdacdc14`
