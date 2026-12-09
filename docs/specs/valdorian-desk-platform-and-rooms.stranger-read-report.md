# Stranger-Read Report — `docs/specs/valdorian-desk-platform-and-rooms.md`

**Fence:**
- **IS:** Platform & room-by-room readiness specification for Valdorian Desk covering the unified 3-axis `Mode × Paint × Skin` design system, shared shell chrome/navigation/context menu, Hermes agent-everywhere & embedded Streamable HTTP Desk MCP server, the 7 rooms (Home, Focus, Boards, Calendar, Lyceum, Library, Chat), and the 5-phase implementation plan (Warhammer 40K Faction Paints in Phase 5).
- **IS NOT:** Global `Cmd+K` Command Palette/cross-room search, background desktop notification daemon/system tray, multi-device SQLite sync/backup, automated `docs/store-verbs.md` generation, third-party cloud SaaS integrations, or rebuilding the Rust `core/src/db/` or `DeskClient` seam.

---

## Round 1

**Readers:**
- Naive (Cold Builder): ran (`flash`)
- Skeptic (YAGNI & Duplication): ran (`flash`)
- Hostile (Break-It Adversary): ran (`inherit`)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R1-B1 | Blocker | Naive, Skeptic, Hostile | Embedded MCP server misplaced in `core/src/db/`, missing port/NetBird/token lifecycle, DNS-rebinding `Origin` check, `HostState` `spawn_blocking`, confirm-gate HTTP lifecycle, and full destructive verb matrix. | **Fix** | Moved hosting to `src-tauri/src/` (`axum`/`tokio`, `spawn_blocking` around `HostState`), pinned default `127.0.0.1:14210`, auto-generated `0600` bearer token + fail-closed + `Origin` check + 1 MB limit, non-blocking `pending_approval` proposal lifecycle (`get_proposal_status`, 10-min TTL, version check), and explicit destructive verb matrix. |
| R1-B2 | Blocker | Naive, Skeptic, Hostile | Library local `.pdf`/`.epub`/`.md` in v1 violates `docs/TYPESCRIPT.md` package lock, `tauri.conf.json` CSP, lacks Tauri file plugins, and risks arbitrary local file read via MCP/Agent Drawer. | **Fix** | Explicitly named required packages/plugins (`tauri-plugin-dialog`, `tauri-plugin-fs`, `pdfjs-dist`, `epubjs`) + CSP updates (`worker-src 'self' blob:`), restricted local file registration strictly to native OS picker (never raw paths from MCP), added canonicalization/extension/100 MB/relocate rules. |
| R1-B3 | Blocker | Naive, Skeptic, Hostile | Hermes streaming, tool-activity pills, cancellation, scoped `(Room/Item × Agent)` SQLite schema, missing `Diablo`/`Frey` seed rows, and session-ID isolation unspecified against blocking `hermes.rs`. | **Fix** | Specified async `reqwest::Client` SSE streaming (`stream: true`, `delta.content`, `delta.tool_calls`, `usage`, graceful fallback), cancellation token + `[stopped]` persistence, connect/idle timeouts, `scoped_threads`/`scoped_messages` table with `hermes_session_id` isolation, and seeding `Diablo`/`Frey` in `agents`. |
| R1-B4 | Blocker | Naive, Skeptic, Hostile | "Manual Calendar Sync toggle" & "writes to Diablo's external Calendar" contradicted ADR 0011 ("The desk does not write that server itself"). | **Fix** | Reconciled with ADR 0011: Desk never writes CalDAV directly; toggle controls *"Prompt to queue for Diablo on date change"* (ON/OFF), plus confirm-gated batch *"Sync queued cards with Diablo"* via `confirm_diablo_card`. |
| R1-M1 | Major | Naive, Skeptic, Hostile | `GLOSSARY.md` / ADR 0007 / route contradictions (`Quiet` vs 5 Standard Palettes, `Themes` vs `Appearance`, `/lyceum` vs `/writing-desk`, new nouns). | **Fix** | Locked `/lyceum` as canonical route (redirecting `/writing-desk`), kept `Themes` as canonical glossary room name (`id: "themes"`), defined `Quiet` as the plain-name/no-emblem state of all 5 Standard Palettes, and listed new nouns for Phase 1 `GLOSSARY.md` update. |
| R1-M2 | Major | Naive, Skeptic, Hostile | `Ctrl/Cmd+1–7` room order ambiguity, `Ctrl/Cmd+K` Boards palette conflict, `Ctrl/Cmd+B` input suppression, and `Esc` precedence stack. | **Fix** | Locked `Ctrl/Cmd+1–7` to sidebar order (`1=Home..7=Chat`), kept `BoardPalette` (`Ctrl/Cmd+K`) room-local, suppressed global shortcuts inside inputs/`contenteditable`/modals, and defined exact `Esc` precedence stack. |
| R1-M3 | Major | Naive, Skeptic, Hostile | Phase 1 CSS consolidation breaks `src/seam.test.ts` and `src/look.tsx`; semantic CSS tokens only lived on unmerged branch `1e0ca1a`; `previewAdapter.ts` omitted; Toast package unapproved. | **Fix** | Documented core semantic CSS tokens directly in Section 2.1, specified `look.tsx` decoupling + `localStorage` persistence + `seam.test.ts` update in Phase 1, required `previewAdapter.ts` parity for all new `DeskClient` methods, upgraded existing `ConfirmDialog.tsx`, and built shell Toast on Radix (no `sonner`). |
| R1-M4 | Major | Naive, Skeptic, Hostile | Multi-agent Conclave (`#22`) missing `room_agents.position`, room history forwarding in `room_say`, `@mention` parsing/error rules, and `chat_threads` retirement path. | **Fix** | Added `room_agents.position`, full-history sequential `room_say`, strict `@mention` rules (case-insensitive word-boundary outside code/emails, error hint on unknown agent, halt-on-error + Retry), and read-only archival of legacy `chat_threads`. |
| R1-M5 | Major | Hostile | `desk://store-changed` stale-edit clobbering race with Lyceum 400ms autosave / Boards inline edit; missing payload schema. | **Fix** | Defined `{ domain, action, ids, updated_at }` payload, 150ms burst coalescing, and non-blocking dirty-edit conflict banner (*"Updated by agent — Reload / Keep my edits"*). |
| R1-M6 | Major | Naive, Hostile | Focus (`#23`) migration timing/idempotency, `pinned_card_id` deletion handling, graduation target/state, timer reload/completion UX, and Status Bar polling. | **Fix** | Defined Shell-boot one-time `localStorage` migration (`focus_migrated_v1` merge), `focus_sittings.pinned_card_id` nullable FK (`ON DELETE SET NULL`), Board+Column graduation picker marking Focus line done, Shell-level timer context + 60s due-reminder polling + `localStorage` widget order. |
| R1-M7 | Major | Naive, Skeptic | Boards (`#24`) omitted `Priority (1–99)`, `Sort`, `Archive` (not "Trash" per ADR 0008), `Cut`/`Paste` in `DeskContextMenu`, and Home (`#28`) live counts / Calendar duplication / Quick-Capture target. | **Fix** | Restored `Priority`, `Sort`, `Archive` toggle, and `Cut`/`Paste` in `DeskContextMenu`; removed duplicate Calendar from Home Block 2, defined exact live counts for each door, replaced `BoardJump` with Focus Strip, and added explicit Quick-Capture target pill (`Focus` / `Board` / `Ask Hermes`). |
| R1-m1 | Minor | Naive, Skeptic, Hostile | Unapproved "Vitest" test runner; Calendar completed-card display; Talk to Diablo midnight reset trigger; non-Custodes SVG icon authoring; unused `src/lib.rs`. | **Fix** | Pinned tests to `bun test`, kept completed dated Advanced cards dimmed/struck-through on Calendar, specified lazy local-midnight Talk to Diablo reset, noted Phase 5 SVG authoring for remaining 8 factions, and kept `src/lib.rs` untouched (YAGNI). |

**Round 1 Verdict:** 4 Blockers, 7 Majors, 1 Minor bundle — all unambiguous engineering/codebase fixes applied cleanly. Proceeding to **Goldfish Round 2**.

---

## Round 2 (Final Verification Pass)

**Readers:**
- Naive (Cold Builder): ran (`flash`)
- Skeptic (YAGNI & Duplication): ran (`flash`)
- Hostile (Break-It Adversary): ran (`inherit`)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R2-B1 | Blocker | Naive, Skeptic, Hostile | `scoped_threads` key `(scope_type, scope_id, agent_id)` cannot represent shared multi-agent Conclave rooms and overlapped existing `agent_messages`/`room_messages` + 13 existing `coordinator.rs`/`lib.rs` commands. | **Fix** | Scoped `scoped_threads` strictly to single-agent Drawer threads (`card\|board\|focus\|draft\|book\|calendar\|home`); reused `room_messages` + `room_agents` (adding `position`, `hermes_session_id`, token counts) for Conclave and `agent_messages` for 1-on-1 direct Chat; exposed existing `lib.rs` commands via `DeskClient`. |
| R2-B2 | Blocker | Naive, Skeptic | Missing `Frey` seed config, `discover_missing_models` ignoring `agent.env_path`, and unspecified `hermes_session_id` wire header. | **Fix** | Specified `Diablo` (`peers/optiplex.env`) and `Frey` (`profiles/frey/.env`, editable), updated `discover_missing_models` to honor `agent.env_path`, protected core seeded agents from `delete_agent`, and specified `X-Hermes-Session-Id` header with graceful fallback. |
| R2-B3 | Blocker | Naive, Hostile | MCP token first-boot auto-generation vs fail-closed ambiguity, missing hex encoding, `localStorage` vs Rust startup config, NetBird dropping loopback, and naive `Origin` prefix check. | **Fix** | Auto-generate 64-char lowercase hex token (`0600`) only when absent on first boot (fail-closed if empty/unreadable/invalid); persist MCP `port` & `netbird_bind_ip` (RFC 6598 CGNAT range only, bound alongside `127.0.0.1`) in SQLite `desk_settings`; strict URL host check on `Origin`. |
| R2-M1 | Major | Naive, Hostile | MCP confirm-gate TOCTOU (`highlights.updated_at`, container deletes), `mcp_audit_log` schema, and FIFO approval queue. | **File Follow-Up** | Filed `#30` (`goldfish-followup`). |
| R2-M2 | Major | Skeptic, Hostile | `tauri-plugin-fs` redundant with Rust `book_id` file reader + `epubjs` CSP needs `frame-src`/`font-src`. | **Fix** | Removed `tauri-plugin-fs` / `@tauri-apps/plugin-fs` (served solely via Rust command keyed by `book_id`) and added `frame-src 'self' blob:; font-src 'self' data: blob:` to CSP. |
| R2-M3 | Major | Naive, Hostile | `confirm_diablo_card` one-shot guard vs batch Calendar re-sync, Talk to Diablo SQLite persistence, and Conclave `@mention`/retry/in-flight lock edge cases. | **File Follow-Up** | Filed `#31` (`goldfish-followup`). |
| R2-M4 | Major | Skeptic, Hostile | Shared `Esc` dismiss-stack hook (including `ShortcutOverlay` `?`), `isQuietPaint(paint)` + `"quiet"` fallback, `"9 factions total"` wording, `delete_agent`/`delete_room` in MCP confirm-gate, and gating `focus_migrated_v1` off `previewAdapter.ts`. | **Fix** | Applied directly in `docs/specs/valdorian-desk-platform-and-rooms.md`. |
| R2-M5 | Major | Naive, Hostile | `books` local-file schema columns, `focus_lines` client-UUID atomic migration + archive-unpin behavior, and Focus timer paused/expiry state. | **File Follow-Up** | Filed `#32` (`goldfish-followup`). |

### Real Fixes Applied to `docs/specs/valdorian-desk-platform-and-rooms.md`
- Separated single-agent Drawer `scoped_threads` from existing `room_messages` / `agent_messages` and wired existing `src-tauri/src/lib.rs` commands into `DeskClient`.
- Pinned `Diablo` & `Frey` seed rows, `discover_missing_models` `env_path` handling, seeded-agent delete protection, and `X-Hermes-Session-Id` wire header.
- Pinned MCP `desk_settings` SQLite persistence, dual-bind `127.0.0.1` + NetBird RFC 6598 CGNAT range, 64-char hex `0600` first-boot token + fail-closed rules, and strict URL `Origin` validation.
- Removed redundant `tauri-plugin-fs`, added `epubjs` CSP `frame-src`/`font-src`, added `ShortcutOverlay` (`?`) + shared Shell dismiss-stack hook, added `isQuietPaint(paint)` fallback, gated `focus_migrated_v1` on real Tauri store, and corrected 9-faction count wording.

### Filed `goldfish-followup` Issues
- `#30`: `[goldfish] MCP confirm-gate: TOCTOU container checks, highlights.updated_at, audit table & FIFO approval queue`
- `#31`: `[goldfish] Calendar & Chat: confirm_diablo_card re-sync state, Talk persistence, and multi-agent @mention/retry edge cases`
- `#32`: `[goldfish] Library & Focus: books local-file schema columns, focus_lines UUID idempotency, and timer paused/expiry state`

**Pass.**
