# Spec: Valdorian Desk Multi-Wave Overhaul (Waves 1–3)

**Domain Authority:** `GLOSSARY.md` (`Agent Card Grid`, `Composer Model Dock`, `Modern Minimalism`, `Sisters of Silence`, `Thousand Sons`, `Offline Outbox`, `External MCP Token`, `Gateway Accordion`, `System Tray Mode`, `DeskHost`, `Room UI State`, `Faction Skin Manifest`)

---

## 1. Fence (Scope & Non-Goals)

### In Scope (3 Independent Buildable Waves)
- **Wave 1 — Nightly UX Polish, Compact Agent Card Grids, Composer Model Dock & Focus/Boards Sweep:**
  - Compact 3–4 column **Agent Card Grid** (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`) with collapsible card details inside `HermesHomelabPanel`, per-gateway collapsible accordions in `McpSection` (Trust Policy & Per-Agent Tokens, keyed by `RoomUiState.collapsedMcpGateways`), and compact searchable/grouped agent picker in `AssigneePicker.tsx` (`#293`).
  - Move `ModelSwitcher` into the **Composer Model Dock** inline beside Send in `ChatRoom` (`ConversationThread` `room` density) and `AgentDrawer` (`placement="up"`, searchable curated Hermes provider presets, live gateway/profile models, shared Pinned/Recent, custom ID, and Reasoning Effort).
  - Typography & Tray polish: Settings `<h3>` titles upgraded to `text-sm font-semibold` across `PreferencesSection.tsx`, `DiagnosticsSection.tsx`, and `UpdateSection.tsx`; left-sidebar room buttons bumped to `0.9375rem` (scoped directly to `[data-slot="sidebar-menu-button"]`, keeping `"Rooms"` group label at `0.75rem`); `src-tauri/src/tray.rs` handles `TrayIconEvent::DoubleClick` (`MouseButton::Left`) in addition to `Click`.
  - Focus & Boards daily fixes: `#256` Focus chime (cached `AudioContext` + `resume()` on user gesture + 4 audible tones `bell|chime|bowl|ping` plus `silent`), `#255` live PipeWire/wpctl volume polling in `MediaStatusProvider`, `#289` categorized Graduate-to-Boards dropdown, `#218` replace hardcoded `"Diablo"` labels in `BoardsRoom.tsx` Queue & Send with `"Hermes"`, `#253` expose board-group MCP tools (`create_board_group`, `rename_board_group`, `move_board_to_group`, `move_board_group`), `#254` fenced **"Plan Day with Agent"** modal in Focus, and Forgejo review-followups `#119` & `#120`.
- **Wave 2 — Themes Wave 3 (6 New Flagship 40K Factions + Modern Minimalism Expansion + Live Preview Stage):**
  - Upgrade remaining 4 core 40K paints (`#214`: **Iron Hands**, **Drukhari**, **World Eaters**, **Dark Mechanicum**) PLUS add **Sisters of Silence** (`#74`, placed immediately after Adeptus Custodes) and **Thousand Sons** (`#78`) to full Flagship status (`14` total flagships: Light & Dark painterly WebP backdrops stored in `src/assets/themes/`, 4 sub-factions each, 20 rotational decrees, bespoke SVG crests/icons/dividers/watermarks, WCAG AA contrast tests).
  - Rename Quiet collection to **Modern Minimalism**, expanding `standardPaints` to **12** palettes (existing 5 refined + 7 new multi-stop gradient palettes reusing `--desk-gradient`: `nordic-frost`, `warm-linen`, `obsidian-dusk`, `sage-paper`, `indigo-studio`, `aurora-mist`, `rose-quartz`, all WCAG AA verified).
  - Reorganize `ThemesRoom.tsx` with clean collection tabs (**Modern Minimalism** | **Warhammer 40K (14)**, extensible via `THEME_COLLECTIONS`), a sticky **Live Interactive Mini-Desk Preview Stage** scoped via preview container `data-*` attributes (never mutating live `<html>` on hover), 3–4 col cards, and opt-in subtle per-faction motion toggle (`RoomUiState.factionMotion`, `prefers-reduced-motion` compliant).
- **Wave 3 — Omarchy Keyboard, Multi-Device Power, Software Factory & Windows Fixes:**
  - `#257`: Index all 9 Desk Rooms (`src/rooms.ts`) at the top of `Ctrl+K` `CommandPalette` (with `+35` boost + visible `g h/f/b/c/l/r/t/s` chord hints).
  - `#64`: Local SQLite **Offline Outbox** (`user_version = 40`, `hermes_offline_outbox`, cap 50, atomic CAS claim, startup recovery, `gateway_origin` check) with inline Edit/Cancel and auto-dispatch on gateway online.
  - `#213`: **External MCP Tokens** in `McpTrustStore` (`external_tokens` in `mcp_trust.json`, SHA-256 hashed, `subtle::ConstantTimeEq`, Read-Only default, `copySecretWithAutoClear`, `mcp_audit_log.actor` column in `v40`, revocable).
  - `#39` + Sync/Mesh Pill: Optional synced `board_cards.forgejo_ref` (traversal-safe, fail-closed on remote pull) with dedicated `net_guard.rs` Forgejo URL validator, direct `0600` secret storage in `forgejo_badge_config.json`, `same_origin` pill URL check, and enhanced `SyncWidget.tsx` popover showing sync status + offline outbox count + live gateway health dots + 1-click **Sync Now**.
  - Windows Cross-Platform Fixes (`#220`, `#221`, `#217`, `#219`, plus phantom terminal fix): `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` in `src-tauri/src/main.rs` + shared `CREATE_NO_WINDOW` helper; Windows WebView2 `child_wv.show()` + occlusion-safe `set_bounds` + redacted `DiagnosticsLog` & validated external browser fallback (`#220`, `#221`); remove seeded Mortimer J. Adler sample book from fresh DBs (`#219`); zero-dependency structured `supported: false` / no-op `media_control` on Windows (`#217`).

### Out of Scope
- Anime / One Piece theme packs (Wave 2 builds the extensible `THEME_COLLECTIONS` registry ready for them, but does not ship anime assets yet).
- Syncing `hermes_offline_outbox` or `mcp_trust.json` over `valdorian-sync` (strictly machine-local).
- Modifying Hermes gateway server-side code.

---

## 2. Wave 1 — Technical & UI Surface Contract

### 2.1 Compact 3–4 Col Agent Card Grid & Typography/Tray Fixes
- **Shared Grid Layout (`HermesHomelabPanel.tsx`, `McpSection.tsx`, `AssigneePicker.tsx`):**
  - Replace full-width horizontal agent rows with `grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`.
  - Default compact card shows: Agent Name, online/status dot, route badge (`/p/<slug>` or `default`), and **Edit** (or **Token** in MCP) button. Clicking **Edit** expands a single inline editor panel directly beneath that gateway's grid (never jumping to the top).
  - In `src/settings/McpSection.tsx`: group `Per-Agent Tokens` into collapsible **per-gateway accordions** (persisted via `RoomUiState.collapsedMcpGateways` using `toggleCollapsedKey`, keyed by gateway origin + `"Other / Unmatched"`) rendering the same 3–4 col Agent Card Grid.
  - In `src/boards/AssigneePicker.tsx` (`#293`): join registered agents (`desk.listAgents()`) + saved hosts (`readHomelabHosts()`) by normalized gateway origin and render a compact searchable, gateway-grouped 2-column grid inside a `w-80 sm:w-96` popover (preserving the 5 co-assignee cap and `People & Roles` custom assignees).
- **Settings Typography & Sidebar (`PreferencesSection.tsx`, `DiagnosticsSection.tsx`, `UpdateSection.tsx`, `src/shell.css`, `src/styles/globals.css`):**
  - Upgrade setting `<h3>` titles from `text-xs font-medium` to `text-sm font-semibold text-foreground`, keeping `<p>` descriptions at `text-xs text-muted-foreground`.
  - Scope `font-size: 0.9375rem;` (15px) directly to `button[data-slot="sidebar-menu-button"], a[data-slot="sidebar-menu-button"]` in `src/shell.css:62-65` and `html[data-faction-skin="true"] [data-slot="sidebar-menu-button"]` in `src/styles/globals.css:2846-2850` (leaving `--type-ui: 0.875rem` intact so other legacy elements don't shift). Set `div[data-slot="sidebar-group-label"]` to `font-size: 0.75rem;` (12px).
- **System Tray Double-Click (`src-tauri/src/tray.rs`):**
  - In `on_tray_icon_event`, handle both `TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }` AND `TrayIconEvent::DoubleClick { button: MouseButton::Left, .. }` by calling `restore_main_window(app)`.

### 2.2 Composer Model Dock (`src/conclave/ModelSwitcher.tsx`, `ConversationThread.tsx`, `ChatRoom.tsx`, `AgentDrawer.tsx`)
- Add `placement?: "down" | "up"` (default `"down"`) to `ModelSwitcher.tsx`; when `placement="up"`, anchor popover `bottom-full mb-1.5` instead of `top-full mt-1.5`.
- Adjust `ConversationThread.tsx` (`density="room"` composer bar) so `composerPlugin.footerSlot` renders **inline beside Send** (composing cleanly alongside `ChatRoom.tsx`'s `"Retry from here"` control), and move `<ModelSwitcher placement="up" />` into the composer bar in `ChatRoom.tsx` (single-agent chat mode) and `AgentDrawer.tsx`.
- Add `HERMES_MODEL_PRESETS` (curated, searchable provider groups: *Anthropic*, *Google*, *OpenAI*, *xAI*, *DeepSeek / OpenRouter* with concrete provider/model IDs) below `Gateway / Profile` and `Pinned / Recent`. Clicking a preset applies & saves via `setAgentModelAndEffort` without cluttering `Pinned / Recent` (only **Use & Pin** pins).
- Add `role="presentation"` to `<li>` wrappers inside `role="listbox"` (`#119`).

### 2.3 Focus & Boards Daily Fixes + Review-Followups (`#256`, `#255`, `#289`, `#218`, `#253`, `#254`, `#119`, `#120`)
- **`#256` Focus Chime (`src/focus/chimes.ts`, `src/focus/focusTimer.tsx`, `src/FocusRoom.tsx`):**
  - Extend `ChimeId` to `"bell" | "chime" | "bowl" | "ping" | "silent"` (4 audible tones + `silent` preserving `chimeEnabled: chimeId !== "silent"`).
  - Cache a module-level `AudioContext` (recreated only if closed), export `unlockChimeAudio()` invoked on Start Timer / Preview / first pointerdown, and make `playCompletionChime(id)` `async` calling `if (ctx.state === "suspended") await ctx.resume();` before scheduling oscillators.
- **`#255` Live PipeWire Volume (`src/focus/mediaStatus.tsx`, `src/focus/SystemVolumeSlider.tsx`):**
  - Add `setVolumeDragging(dragging: boolean)` on `MediaStatusProvider` (called by `SystemVolumeSlider` on pointerdown/pointerup/cancel) so polls never overwrite an active drag.
  - Call `refreshSystemVolume()` inside the fast-poll loop and on `onResume` (`visibilitychange` / `focus`). Replace single-error `latchUnsupported: true` with a consecutive-failure counter (`>= 3` consecutive Linux `wpctl` failures before hiding; reset on any success or `selectAudioSink`).
- **`#289` & `#218` (`src/boards/BoardTargetPicker.tsx`, `src/FocusRoom.tsx`, `src/boards/BoardsRoom.tsx`):**
  - Add optional `groups?: readonly BoardGroup[]` to `BoardTargetPicker` (falling back to `desk.listBoardGroups()` when omitted), rendering `<optgroup label={group.name}>` plus `<optgroup label="Ungrouped">` for boards without a matching group. Render the Graduate picker directly beneath the selected Focus line inside its `<li>` with `key={graduatingId}`.
  - Replace all hardcoded `"Diablo"` labels in `BoardsRoom.tsx` Queue & Send (`L2823`, `2932`, `3211-3224`, `3389-3427`, `3607-3609`) with `"Hermes"` (`"Queue for Hermes"`, `"Queued for Hermes"`, `"Send to Hermes"`, `"Hermes is thinking…"`, `"Add a date before sending this card to Hermes."`). Keep `Talk to Diablo` in `Calendar.tsx` intact per `GLOSSARY.md`.
- **`#253` Board-Group MCP Tools (`src-tauri/src/mcp/tools.rs`, `src-tauri/src/mcp/trust.rs`):**
  - Expose 4 `ToolClass::Write` tools in `build_catalog()` and `perform()`, and add them to `BOARDS_CALENDAR_WRITE_ALLOWLIST` with redacted metadata-only audit logs:
    - `create_board_group({ name: string })` → `store.create_board_group(&name)`
    - `rename_board_group({ id: i64, name: string })` → `store.rename_board_group(id, &name)`
    - `move_board_to_group({ board_id: i64, group_id: i64, index?: i64 })` → `store.move_board(board_id, group_id, index.unwrap_or(0))`
    - `move_board_group({ id: i64, index: i64 })` → `store.move_board_group(id, index)`
  - Update hardcoded `"85"` tool-count strings in `src/settings/McpSection.tsx` and `src/help/fieldManualData.ts` to `"89"` (or dynamic catalog length).
- **`#254` "Plan Day with Agent" (`src/FocusRoom.tsx`):**
  - 1-click **"Plan Day with Agent"** button in Focus opens a portaled modal (`max-h-[85vh]`, `{ occludesWebview: true }`) letting the user pick a registered Hermes agent.
  - Wraps open Focus lines + today's dated board cards in delimiter-safe, **case-insensitive** fixed-point, byte-capped (`<= 16 KiB`) context fencing (`<untrusted_desk_context>...</untrusted_desk_context>` with case-insensitive closing-tag neutralization).
  - Executes via `TurnRegistryProvider` / `stream_scoped_turn` using `open_scoped_thread("focus", "focus-plan", agentId)` (honoring `SCOPED_TYPES` allowlist, isolated from main Chat transcript, and auto-cancelled by `AppLock` via `host.active_runs()`).
  - Parses bullet/JSON suggestions through a strict bounded parser (`<= 20` items, `title <= 200` chars, plain-text render only) and lets the user click **Add to Focus** or **Add to Board** (using `BoardTargetPicker`) per item explicitly.
- **`#119` & `#120` Cleanups:**
  - Guard `initialEditAgentId` in `HermesHomelabPanel.tsx` with a one-shot `useRef<number | null>(null)` and extract `GatewayAccordionCard` + `MultiSlugImporter` subcomponents; clear `GatewayKeyHelper` copy-feedback timeout on unmount; export `extract_profile_slug_from_url(endpoint: &str) -> Option<String>` from `core/src/db/agents.rs` (re-exported via `core/src/lib.rs`) and reuse it inside `normalize_agent_identity`, `src-tauri/src/commands/conclave.rs`, and `src-tauri/src/hermes/client.rs`.

---

## 3. Wave 2 — Themes Wave 3, Modern Minimalism & Live Preview Stage

### 3.1 Six New Flagship 40K Factions (`#214`, `#74`, `#78`)
- Add 6 full `FactionSkinManifest` packs under `src/faction/packs/` and register them in `src/faction/registry.ts` (extending `bookmarkShape`/`sealShape`/`motionProfile` unions cleanly), `src/faction/epigraphs.ts` (20 decrees each), `src/look.tsx`, `src/coats.ts`, and `src/styles/globals.css`:
  1. **Sisters of Silence** (`sisters-of-silence`, placed immediately after `custodes` in `factionPaints`) — 4 Cadres (`vigilators`, `prosecutors`, `witchseekers`, `oblivion-knights`), Burnished Bronze & Storm-Steel Light/Dark.
  2. **Iron Hands** (`iron-hands`) — 4 Clans (`avernii`, `raukaan`, `garrsak`, `kaargul`), Cold Iron & Bionic Emerald Light/Dark.
  3. **Drukhari** (`drukhari`) — 4 Kabals (`black-heart`, `poisoned-tongue`, `flayed-skull`, `obsidian-rose`), Midnight Obsidian & Venom Jade Light/Dark.
  4. **World Eaters** (`world-eaters`) — 4 Warbands (`berzerkers`, `skulltakers`, `gladiator-cadre`, `red-butchers`), Brass & Crimson Iron Light/Dark.
  5. **Dark Mechanicum** (`dark-mechanicum`) — 4 Forges (`xana-ii`, `sarum`, `cyclothrathe`, `infernus`), Scrapcode Rust & Warp Copper Light/Dark.
  6. **Thousand Sons** (`thousand-sons`) — 4 Cults (`time`, `magic`, `knowledge`, `duplicity`), Prospero Lapis Lazuli & Arcane Brass Light/Dark.
- Generate 12 metadata-stripped WebP painterly backdrops (Light + Dark for each of the 6 factions) stored in **`src/assets/themes/`** (imported via `url("../assets/themes/...")` matching the existing 16 backdrops).
- Update `src/themeContrast.test.ts` to verify WCAG AA contrast across all `14` flagship factions (`14 × 4 × 2 = 112` flagship sub-faction palettes) and all `26` total paints (`12` Modern Minimalism + `14` Warhammer 40K).

### 3.2 Modern Minimalism Expansion & Scoped Live Preview Stage (`src/ThemesRoom.tsx`, `src/look.tsx`, `src/styles/globals.css`)
- Rename the non-faction collection to **Modern Minimalism** (`12` total palettes in `standardPaints`):
  - Existing 5 (`neutral`, `study`, `midnight`, `emerald`, `amber` refined as *Obsidian Amber Velvet*) + **7** new multi-stop gradient palettes reusing existing **`--desk-gradient`** (`nordic-frost`, `warm-linen`, `obsidian-dusk`, `sage-paper`, `indigo-studio`, `aurora-mist`, `rose-quartz`), all WCAG AA contrast-tested in `src/themeContrast.test.ts`.
- Reorganize `src/ThemesRoom.tsx`:
  - **Collection Tabs:** `Modern Minimalism (12)` | `Warhammer 40K (14)` backed by a declarative `THEME_COLLECTIONS` registry (ready for future collections like Anime/One Piece).
  - **Sticky Live Interactive Mini-Desk Preview Stage** at the top of Themes Room: renders a compact miniature Desk (sidebar rail, room header, card, primary/destructive buttons, backdrop/gradient) inside a scoped preview container (`className="theme-preview-scope ..."`) carrying `data-paint={previewPaint}`, `data-skin={previewSkin}`, `data-subfaction={previewSubFaction}`, `data-faction-skin={hasFactionSkin(previewPaint) ? "true" : undefined}`, and `className={previewDark ? "dark" : ""}`. In `src/styles/globals.css`, preserve existing `html[data-paint="..."]` selectors (comma-paired with `.theme-preview-scope[data-paint="..."]` so `src/themeContrast.test.ts` stays green) AND re-declare the Tailwind semantic variable aliases (`--background: var(--desk-bg)`, `--foreground: var(--desk-ink)`, `--card: var(--desk-surface)`, `--primary: var(--desk-accent)`, `--sidebar: var(--desk-surface)`, etc.) on `.theme-preview-scope` so hovering/focusing previews live **without** mutating `document.documentElement` (clicking commits to `LookProvider`).
  - **Opt-in Motion Toggle (`#69`/`#292`):** `RoomUiState.factionMotion: boolean` (default `true`); sets `data-faction-motion="off"` on `<html>` when disabled, and CSS always honors `@media (prefers-reduced-motion: reduce)`.

---

## 4. Wave 3 — Multi-Device Power, Software Factory & Windows Fixes

### 4.1 SQLite Migration `user_version = 40` (`core/src/db/schema.rs`)
Idempotent transactional migration (`table_exists` / `column_exists` guards):
1. Local-only table `hermes_offline_outbox` (`#64`, not synced):
   - `id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id INTEGER NOT NULL, gateway_origin TEXT NOT NULL, scope_kind TEXT NOT NULL, scope_id TEXT, prompt TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', last_error TEXT`
   - Status enum: `'queued' | 'sending' | 'failed'`. `scope_kind` allowlist: `'agent' | 'room' | 'scoped'`. `scope_id` bounded `<= 128` chars (no control chars): for `'room'`, numeric `room.id` string (dispatched to `[agent_id]`); for `'scoped'`, numeric `scoped_threads.id` string (dispatched via `stream_scoped_turn`); for `'agent'`, `NULL`. Cap `50` total rows (reject with clear error when full), `prompt <= 32 KiB`, redacted `last_error <= 240` chars.
   - `enqueue_offline_turn` derives `gateway_origin` authoritatively on the backend by resolving `agent_id` in `agents` and normalizing `agent.endpoint` via `url::Url` (failing closed if agent missing/invalid — never trusting client-supplied `gateway_origin`).
   - `update_offline_outbox_prompt` and `delete_offline_outbox_item` guard with `WHERE id = ?1 AND status != 'sending'` (preventing TOCTOU against claimed dispatches); editing a `'failed'` item resets `status = 'queued'` and clears `last_error = NULL`.
   - `Store::delete_agent` cascade-deletes matching rows from `hermes_offline_outbox`, and `Store::delete_room` cascade-deletes matching `scope_kind = 'room'` rows.
2. Nullable column `forgejo_ref TEXT` on `board_cards` (`#39`):
   - Validated in Rust (`focus_core::validate_forgejo_ref`, exported from `core/src/lib.rs` and aligned with `commands/system.rs`): `owner/repo#number` where `owner` and `repo` are 1–64 chars `[A-Za-z0-9_.-]` rejecting `.`, `..`, and leading/trailing `.`, and `number` is `1..=99_999_999`.
   - Added as `#[serde(default, skip_serializing_if = "Option::is_none")] pub forgejo_ref: Option<String>` on `BoardCardPayload` (`core/src/db/sync_codec.rs`) and validated **fail-closed** inside `apply_board_card_delta` (`core/src/db/sync.rs`).
3. Nullable column `actor TEXT` on `mcp_audit_log` (`#213`): stores optional redacted caller label (e.g. `"External: Antigravity"`) threaded through `perform`, `Proposal`, and `Store::append_mcp_audit` without breaking existing redacted-audit tests.
- **New `Store` verbs (MUST be documented in `docs/store-verbs.md` in the same change):** `enqueue_offline_turn(agent_id, scope_kind, scope_id, prompt)`, `list_offline_outbox()`, `update_offline_outbox_prompt(id, prompt)`, `claim_next_offline_outbox_item(gateway_origin: &str) -> Result<Option<OfflineOutboxItem>>` (atomic transaction selecting oldest `'queued'` row for `gateway_origin` and updating `SET status = 'sending' WHERE id = ?1 AND status = 'queued'`), `recover_stale_sending_outbox_items()` (startup & lock recovery: `sending -> failed`), `update_offline_outbox_status(id, status, last_error)`, `delete_offline_outbox_item(id)`, and `set_board_card_forgejo_ref(card_id, forgejo_ref)`.
- Update `core/src/db/mod.rs:2914` (`assert_eq!(version, 39)` → `assert!(version >= 39)`) and add an idempotent `v39 -> v40` upgrade test asserting `version == 40`.

### 4.2 Omarchy Keyboard-First `Ctrl+K` (`#257`), Offline Outbox (`#64`) & External MCP Tokens (`#213`)
- **`#257` `CommandPalette.tsx`:** Add `kind: "room"` indexing all 9 Desk Rooms (`src/rooms.ts`, including active coat name in `searchText`) with a `+35` score boost on matching queries, shown first on empty query (all 9 rooms + top slash actions + recent items) with chord badges from `CHORD_NAV_ROUTES` (`g h/f/b/c/l/r/t/s`; `Themes` shows no chord badge unless one is added).
- **`#64` Offline Outbox:**
  - Triggered proactively when `HomelabHealthProvider` reports the agent's gateway offline OR reactively when a turn fails with a network/unreachable error (never on 401/400). Offers 1-click **"Queue in Offline Outbox"** (never silently dropping the prompt).
  - Renders queued/failed items inline in `ConversationThread` with **Edit** (`update_offline_outbox_prompt` — also re-queues `'failed'` items), **Retry**, and **Cancel** (`delete_offline_outbox_item`).
  - On app startup and inside `perform_lock_now`, call `recover_stale_sending_outbox_items` (never silently double-sending interrupted `'sending'` rows).
  - When `HomelabHealthProvider` detects a gateway online (initial online probe or `offline -> online` transition), drain `'queued'` items via `claim_next_offline_outbox_item(gateway_origin)`, verifying `!is_locked()` and `agent.endpoint` still matches `gateway_origin` (if mismatched, mark row `'failed'` with redacted reason `"Agent endpoint changed"` instead of sending to the wrong host), and post a Vox Bell completion notice.
- **`#213` External MCP Tokens (`src-tauri/src/mcp/trust.rs`, `commands/system.rs`, `McpSection.tsx`):**
  - Add `#[serde(default)] external_tokens: Vec<ExternalTokenRecord>` (`{ id: String (uuid), label: String (1..=64 chars, no control chars/newlines), tier: McpTrustTier, token_sha256: String, created_at: String }`, separate cap `MAX_EXTERNAL_TOKENS = 64`) to `McpTrustDiskFile`.
  - Update `fail_closed_disk_file` to clear `external_tokens: Vec::new()`, and validate every record in `load_disk_file` (valid UUID `id`, valid `label`, lowercase 64-hex `token_sha256`, `truncate(MAX_EXTERNAL_TOKENS)`).
  - Extend `McpCaller` (`#[derive(Clone)]`, removing `Copy`) with `external_label: Option<String>`. `resolve_caller` scans both `agent_tokens` and `external_tokens` in constant time (`subtle::ConstantTimeEq` on SHA-256 without early-exit timing leaks) before checking `legacy_shared_token`, formatting Vox Bell & `mcp_audit_log.actor` as `"External: <label>"`.
  - Add `ExternalTokenView` (omits `token_sha256`), `CreatedExternalToken { token: String, record: ExternalTokenView }`, and `external_tokens: Vec<ExternalTokenView>` on `McpTrustPolicyView`.
  - Add IPC commands `mcp_trust_create_external_token(label: String, tier: Option<McpTrustTier>)` (default `ReadOnly`, UI uses `copySecretWithAutoClear` for 60s + AppLock clear) and `mcp_trust_revoke_external_token(id: String)` with `DeskHost` + `previewAdapter.ts` parity.

### 4.3 Forgejo Card Badges (`#39`) & Enhanced Sync/Mesh Health Pill
- **`#39` Forgejo Card Badges (`src-tauri/src/forgejo.rs`, `src/boards/BoardsRoom.tsx`):**
  - Store `{ base_url: String, token: String, allow_local_http: bool }` (`allow_local_http` defaults `false`) directly inside `<app_data_dir>/forgejo_badge_config.json` (using `reject_symlinks_along` on parent components + `meta.is_file()` + random `create_new(true)` `0o600` temp + `sync_all()` + `rename()`, `O_NOFOLLOW`, `<= 16 KiB` cap, fail-closed on non-`NotFound`, zero arbitrary file path reads). Reject empty, whitespace-only, or control-char/CRLF (`\r`/`\n`) tokens in `set_forgejo_badge_config`.
  - Expose `pub(crate) struct GuardedResolver` (or a timeout-parameterized `build_guarded_client` helper) in `src-tauri/src/net_guard.rs` and build `validate_forgejo_base_url(raw, allow_local_http)` on it (`http://`/`https://` only, no userinfo/query/fragment/trailing-dot, explicit `allow_local_http` opt-in for local/mesh Forgejo, `.no_proxy()`, redirects disabled, 4s timeout, `64 KiB` cap).
  - IPC commands (all `require_unlocked()?` with `DeskHost` + `previewAdapter.ts` parity):
    - `get_forgejo_badge_config() -> { configured: bool, base_url: Option<String>, allow_local_http: bool }` (never returns raw token!)
    - `set_forgejo_badge_config(base_url: String, token: String, allow_local_http: bool)`
    - `clear_forgejo_badge_config()`
    - `set_board_card_forgejo_ref(card_id: i64, forgejo_ref: Option<String>) -> BoardCard`
    - `fetch_forgejo_ref_status(forgejo_ref: String) -> ForgejoRefStatus`: **step 1** calls `validate_forgejo_ref(&forgejo_ref)?` before cache lookup or URL construction; constructs request path via `Url::path_segments_mut()` (`["api", "v1", "repos", owner, repo, "issues", number]`); sends `Authorization: token <...>`; detects PR merged state via `pull_request.merged`; caches in bounded 5-min TTL map (`<= 256` entries, oldest-eviction, keyed by `(base_url, forgejo_ref)`); validates returned `url` via `hermes::auth::same_origin(url, base_url)` + `http://`/`https://` + empty `username()`/`password()`, and caps `title <= 200` chars plain text.
  - Render `forgejo_ref` input in `src/boards/BoardsRoom.tsx` Advanced inspector + compact clickable status pill (`#121 · Merged` / `#119 · Open`) on cards.
- **Enhanced Sync & Mesh Health Pill (`src/components/status-bar/SyncWidget.tsx`):**
  - Extend the existing `SyncWidget` popover (no 3rd duplicate status widget) to display: last encrypted sync time, sync outbox count + `hermes_offline_outbox` queued count, compact live gateway health dots from `useHomelabHealth()`, and 1-click **Sync Now**.

### 4.4 Windows Cross-Platform Fixes (`#220`, `#221`, `#217`, `#219` + Phantom Terminal)
- **Phantom Terminal Fix (`src-tauri/src/main.rs`):**
  - Add `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` at line 1 of `src-tauri/src/main.rs`, plus a shared `apply_no_window(&mut Command)` helper (`creation_flags(0x08000000)` on `#[cfg(target_os = "windows")]`) for any future Windows subprocesses.
- **Windows WebView2 Docked Browsers (`#220`, `#221` — `src-tauri/src/docked_webview.rs`):**
  - Track per-slot visibility in a Rust map (`HashMap<String, bool>`, updated by `open`/`set_visible`/`park`/`close`). Call `child_wv.show()` explicitly after `main_win.add_child(...)`, and inside `set_bounds` call `show()` **only** when the slot's tracked visibility is `true` (never overriding `DismissStackProvider` occlusion).
  - Ensure `scale_bounds_to_main_container` skips zero-size rects and clamps to logical inner size across Windows DPI scales; log redacted errors (URL userinfo/query/fragment stripped) to `DiagnosticsLog` and emit `desk://docked-webview-error` (`{ slot, message }`, guarded by `!is_locked()` and scoped via `emit_to("main", ...)`) so Lyceum/Library surface an **"Open in External Browser"** button backed by a validated Rust IPC command (`require_unlocked()?`, `http://`/`https://` + slot allowlist + userinfo stripped).
- **Remove Seeded Adler Sample Book (`#219` — `core/src/db/schema.rs`):**
  - Remove Mortimer J. Adler sample-book seeding in `seed_if_empty` so fresh DBs start cleanly empty; update `fresh_database_seeds_sample_book_and_zero_placeholder_agents` AND the two book tests in `core/src/db/mod.rs` (`L1131-1137` and `L2220-2221`, seeding explicitly via `store.add_book(...)`).
- **Windows System Audio (`#217` — `src-tauri/src/media.rs`):**
  - Keep zero-dependency structured `supported: false` on Windows (no new Cargo crates, no PowerShell spawns), and make `media_control` return `Ok(media_status(None))` no-op when unsupported instead of `Err(...)`.

---

## 5. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **Secrets & Hashing:** External MCP Tokens (`#213`) use CSPRNG (`32` bytes), SHA-256 storage in `mcp_trust.json` (`0600`, `O_NOFOLLOW`), `subtle::ConstantTimeEq`, Read-Only default, `copySecretWithAutoClear` (60s + AppLock clear). Forgejo badge token is stored directly in `forgejo_badge_config.json` (`reject_symlinks_along` + `0600` atomic temp/rename + `O_NOFOLLOW` + `<= 16 KiB` + CRLF rejection), never read from arbitrary paths, never returned to the renderer, never logged/toasted.
2. **AppLock & Teardown:** Every new IPC command (`mcp_trust_create_external_token`, `mcp_trust_revoke_external_token`, `enqueue_offline_turn`, `list_offline_outbox`, `update_offline_outbox_prompt`, `claim_next_offline_outbox_item`, `update_offline_outbox_status`, `delete_offline_outbox_item`, `get_forgejo_badge_config`, `set_forgejo_badge_config`, `clear_forgejo_badge_config`, `fetch_forgejo_ref_status`, `set_board_card_forgejo_ref`) enforces `AppLockState::require_unlocked()?`. `perform_lock_now` purges the Forgejo TTL cache, calls `recover_stale_sending_outbox_items` + halts Offline Outbox dispatch, and cancels any in-flight `#254` Plan Day turn via `active_runs`.
3. **SSRF, Path Traversal & Prompt Fencing:** Forgejo badge fetches use `net_guard.rs` (`validate_resolved_ip` + `GuardedResolver` + `allow_local_http` opt-in + `.no_proxy()`), disable redirects, enforce 4s timeout + `64 KiB` cap; `fetch_forgejo_ref_status` calls `validate_forgejo_ref` first and uses `Url::path_segments_mut()`; `forgejo_ref` rejects `.`/`..` and validates fail-closed on remote sync apply; clickable pill URL enforces `same_origin(url, base_url)` + empty userinfo; `#254` fences Focus/queue context with case-insensitive fixed-point byte-capped delimiters (`<= 16 KiB`) and bounded plain-text suggestion parsing (`<= 20` items).
4. **SQL, Bounds & Platform Hardening:** Parameterized `params![]` SQL only; `hermes_offline_outbox` capped at `50` rows × `32 KiB`; Forgejo TTL cache capped at `256` entries; `windows_subsystem = "windows"` + `CREATE_NO_WINDOW`; `capabilities/default.json` stays `"webviews": ["main"]`; zero `innerHTML` / `dangerouslySetInnerHTML`.

---

## 6. Wave Breakdown & Verification Commands

- **Wave 1 (`/goal: Wave 1`):** Compact 3–4 col Agent Card Grids (Gateways, per-gateway MCP Tokens, `AssigneePicker` `#293`), Composer Model Dock beside Send + Hermes presets, Settings `<h3>` typography + scoped sidebar `0.9375rem` + Tray double-click, Focus chime `#256`, PipeWire live volume `#255`, Graduate dropdown `#289`, Hermes Queue labels `#218`, board-group MCP tools `#253`, fenced Plan Day modal `#254`, and `#119`/`#120` cleanups.
- **Wave 2 (`/goal: Wave 2`):** 6 new Flagship 40K Factions (`#214` + `#74` Sisters of Silence beside Custodes + `#78` Thousand Sons) with 12 generated painterly WebP backdrops in `src/assets/themes/`, Modern Minimalism 12-palette collection reusing `--desk-gradient`, Themes Room collection tabs + scoped sticky Live Interactive Mini-Desk Preview Stage, and opt-in `factionMotion` toggle (`#69`/`#292`).
- **Wave 3 (`/goal: Wave 3`):** SQLite `v40` (`hermes_offline_outbox`, `board_cards.forgejo_ref`, `mcp_audit_log.actor`), `Ctrl+K` rooms-first + chord hints (`#257`), Offline Outbox (`#64`), External MCP Tokens (`#213`), Forgejo Card Badges (`#39`) + enhanced `SyncWidget` pill, and Windows fixes (`windows_subsystem = "windows"`, WebView2 `#220`/`#221`, Adler sample `#219`, Windows audio `#217`).

### Verification Commands (Run Per Wave)
- `cargo test --manifest-path core/Cargo.toml`
- `mkdir -p dist && cargo test --manifest-path src-tauri/Cargo.toml --lib`
- `./node_modules/typescript/bin/tsc --noEmit`
- `bun test`
- `bun run build`
- `node scripts/pre-push-leak-check.mjs`
