# Valdorian Desk — Master Roadmap & Progress Ledger

**Last Updated:** 2026-12-28  
**Live Branch:** `main` (`forgejo` primary remote)  
**Current Baseline:** `v0.12.1` (`b7b0e47`)  
**Release Target:** Nightly soak (`v0.13.0-nightly.0`+) → Signed Stable Release (`v0.13.0`)

This roadmap merges **all open Valdorian Development V-Desk cards**, **open Forgejo follow-up issues**, **Pass 1/2/3 codebase audit findings**, and **proven craft/crate transfers from companion First Principles** (`atelier-oui`, Pure-Rust Audio/Foley, 4-Axis OKLCH Themes & 9-Slice Sculpted Frames, OKF v0.3 Vault Bridge, Canvas 2D Atlas) into sequential `grill-with-senju` waves.

> **Public-Repo User-Agnostic Invariant:** Every wave must ship clean, generic, configurable defaults suitable for any user cloning the public repository (zero hardcoded personal paths, usernames, LAN/VPN IPs, or personal-only brand assumptions).

---

## Live Wave Tracker

| Wave | Focus | Status | PR / Commit | V-Desk Cards | Forgejo Issues |
|---|---|---|---|---|---|
| **Wave 0** | `grill-with-senju` Pack Sync (`7ee104e`: `mcp-standards` + `fuzz-gate`), Master Roadmap & Shipped Card Cleanup | `DONE` | `chore/sync-senju-and-roadmap` | `#313`, `#323`, `#348`, `#349`, `#262`, `#211` *(moved to Done)* | — |
| **Wave 4** | Speed, Snappiness, Stability, FTS5 & Open Engineering Debt Sweep | `DONE` | PR `#177` (`c14412f`) + PR `#178` (`18cd9e7`) *(follow-ups `#169`, `#175`, `#176`)* | `#388`, `#394`, `#22` | `#164`, `#146`, `#147`, `#150`, `#154`, `#155`, `#161`, `#170`–`#174` |
| **Wave 5A** | Content Pipeline, First Principles OKF v0.3 Bridge, Context-Rich Hermes, Sources Basket & Browser v2 | `DONE` | Branch `feat/v0-13-wave-5a-writing-pipeline-and-okf-bridge` *(merging to `main`)* | `#130`, `#135`, `#215` *(+ `#288` core)* | `#179`, `#180`, `#181`, `#182` |
| **Wave 5B** | Digital Writing Craft & Multi-Channel Packaging Studio (Voice Profiles, Series, Rich HTML/X/Substack/Script, Readability, Marginalia/Images, KaTeX, Transclusion, Snippets, Print/PDF, Revision Timeline) | `DONE` | Branch `feat/v0-13-wave-5b-writing-craft-and-packaging` *(merging to `main`, follow-ups `#192`, `#193`)* | `#288`, `#131`, `#134`, `#137`, `#138`, `#141`, `#142` | `#188`, `#189`, `#190`, `#191` |
| **Wave 6A** | First Principles Craft Overhaul: 4-Axis OKLCH Themes, Raster `<DeskFrame>` & Assets (51 + 54 `.webp`), 27 Factions, Lyceum Paper Surfaces, Column Accents & Ceremonies | `DONE` | PR `#204` (`149aaa6`) *(follow-ups `#195`, `#200`, `#201`, `#202`, `#203`)* | `#307`, `#136`, `#29`, `#308`, `#10` | `#196`, `#197`, `#198`, `#199` |
| **Wave 6B** | Pure-Rust 3-Channel Audio Engine (`crates/desk-audio`), WSOLA Audiobooks, Opt-In Writing/Faction Foley, Retire `desk-audio://` & CSP `media-src 'none'` | `NEXT` | — | `#83` | — |
| **Wave 7** | `crates/atelier-oui` Generative UI Plates + Desk MCP Door Expansion (`mcp-standards`) + Field Manual & Homelab Telemetry | `PLANNED` | — | `#389`–`#412` (23 cards), `#212`, `#55`, `#57`, `#60`, `#25` | — |
| **Wave 8** | Connected Workspace & Knowledge Expansion (Atlas Graph, Proxmox CalDAV Mirror, OPDS Sync, Guided Focus, Customizable Home, Library & Boards Power-Ups) | `PLANNED` | — | `#132`, `#27`, `#41`, `#43`, `#45`, `#47`, `#49`, `#149`, `#151`–`#160`, `#209`, `#122`, `#89`, `#92`, `#93`, `#100`, `#32`, `#3`, `#4`, `#7`, `#14`, `#19`, `#59`, `#139` | — |
| **Wave 9** | Deep Fuzz Gate (`fuzz-gate`), Nightly Soak & Signed Stable Release (`v0.13.0`) | `PLANNED` | — | — | — |

---

## Detailed Wave Specifications

### Wave 0 — Pack Sync, Master Roadmap & V-Desk Housekeeping
- Sync `grill-with-senju` into this repo (`9fc8262` → `7ee104e`), installing `mcp-standards`, `fuzz-gate`, and refreshed cross-agent rules (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules/senju-chat.mdc`).
- Publish this living ledger (`docs/ROADMAP.md`) for triple-sync tracking across Git/Forgejo, `factory/repos.md`, and Valdorian Desk boards.
- Move already-shipped Waves 1–3 cards (`#313`, `#323`, `#348`, `#349`, `#262`, `#211`) to `Done`.

---

### Wave 4 — Speed, Snappiness, Stability, FTS5 & Open Debt Sweep
**Goal:** Make every room switch, click, search, book open, and update teardown feel instantaneous and rock-solid before layering new features.

**Frontend Tick Isolation & Render Hygiene (`#388`):**
- Split `AudiobookPlayerProvider` (`timeupdate` ~4 Hz) and `MediaStatusProvider` into stable Controls vs. Clock contexts so `ShellFrame`, `Reader`, `AthenaeumHall`, and `ReadingCarrel` (and the 1,915-line `LocalBookViewer`) stop re-rendering 4×/sec during playback.
- Move `useFocusTimer()` out of `Home.tsx` and `FocusRoom.tsx` roots into dedicated leaf readout components (`useFocusTimerControls()` at room root).
- Memoize `Home.tsx` cockpit derivations (eliminating per-second regex scans of draft bodies) and move vault `reviewDate:` scanning off sequential main-thread loops.
- Add selector subscriptions to `useRoomUiState()` so resizing a sidebar/drawer does not broadcast re-renders to every mounted room.
- Deduplicate redundant `listBoards() -> listBoardCards()` N+1 fan-outs across Home, Calendar, Focus, and Command Palette; remove unused `.room-stub` CSS (`#22`).

**Backend, SQLite FTS5 & IPC De-choking (`#388`, `#394`):**
- Move hot synchronous Tauri commands (`commands/boards.rs`, `calendar.rs`, `lyceum.rs`, `library.rs`) onto `async fn` + `spawn_blocking` (and wrap Axum MCP `dispatch()` in `spawn_blocking`) so background sync and MCP never block the GTK/WebKit main thread on `Mutex<Store>`.
- Convert `read_book_file` to `async fn` returning binary `tauri::ipc::Response` (eliminating 100 MiB main-thread sync reads + ~350–400 MB JSON integer-array serialization stalls).
- Make `library_adler.json` persistence async & debounced (never synchronously serializing/fsyncing 32 MiB with covers on the GTK thread during audiobook ticks).
- Deduplicate last-rect inside `docked_webview::set_bounds` so resize/drag ticks do not spam GTK `queue_draw()` + GDK `raise()`.
- Add **SQLite FTS5** unified search indexes for Drafts, Library (books/notes/highlights), and Board Cards, plus expose `patch_board_card`, `get_board_snapshot`, `list_calendar_events_range`, and `patch_draft` to the window UI to stop returning full-board / all-time arrays on minor edits.
- Fix `#394` (Forgejo `#164`): mirror `restart_desk_app`'s clean teardown (`set_app_exiting(true)`, `tray.set_allow_exit(true)`, close docked webviews) inside `download_update` and `rollback_update`.
- Close remaining open Forgejo engineering follow-ups (`#146`, `#147`, `#150`, `#154`, `#155`, `#161`) and clear any `db-hygiene-check --full-tree` hard violations.

---

### Wave 5 — Content Creation & Digital Writing Studio + First Principles Bridge
**Goal:** Turn **Lyceum + Boards + Library + Focus + Hermes + First Principles** into an end-to-end **Truth → Research → Draft → Package → Publish** content creation factory (`#288`).

**Cross-Room Bridges & Two-Way Content Pipeline:**
- First-class `[[draft:id]]` entity links (`entityLinks.ts`) + clickable entity chips inside **Focus lines**, **Home scratchpad**, and **Calendar event rows**.
- Extend `Ctrl+K` quick-capture with `+note: <title>` and `+focus: <line>`.
- Two-way binding between any Lyceum Draft **or** Mounted Vault note and a `Content Pipeline` Board card: live Pipeline Stage pill in Lyceum (`Ideas → Outline → Drafting → Editing → Published` + due date + checklist count) and 1-click **"Open / Spawn Linked Draft"** on Board cards.
- **1-Click Writing & Reading Sprints:** Launch a 25m Focus Vigil directly from Lyceum or Reading Carrel linked to the active draft/note/book, tracking words written / pages read and auto-logging to Focus sitting history.

**First Principles OKF v0.3 Vault Bridge & Live Library Citations (`#135`):**
- Auto-detect `.fp-export-manifest.json` on mounted First Principles OKF v0.3 vaults; surface `Pressed` / `Principle` / `Tension` / `Source` frontmatter badges in Vault Explorer.
- 1-click **"Draft Essay / Substack Note / X Thread from Holding"** workflow seeding a linked Lyceum note with the Holding's verified quotes, falsifier/cost, and steelman.
- Live `/cite` and `[[book:` / `[[fp:` CodeMirror autocomplete querying Desk Library highlights, Adler terms/arguments, and mounted First Principles holdings to insert formatted blockquotes, Markdown footnotes (`[^1]`), and auto-maintained References (plus BibTeX/CSL export `#135`).

**Digital Writing Craft & Multi-Channel Content Factory (`#288`, `#130`, `#131`, `#134`, `#137`, `#138`, `#141`, `#142`, `#215`):**
- **Voice & Brand Style Profiles:** Reusable editorial voice guides (audience, POV, cadence, banned clichés, golden samples) selectable per draft/folder and injected as fenced context into Hermes co-writing and selection actions.
- **Series & Multi-Part Outline Studio:** Folder/tag-backed Series Manifest view for Book Chapters, Substack Series, or Video Seasons showing per-part stage chips, cumulative word targets, hook summaries, drag ordering, and 1-click "Compile Manuscript."
- **Multi-Channel Packaging & Publishing Drawer:**
  - **Copy as Rich HTML** (`text/html` + `text/plain` clipboard for lossless paste into Substack, Ghost, Medium, Google Docs, Notion).
  - **X / Social Thread & Substack Note Studio** (split by `---` or H2, live 280-char / Note / LinkedIn counters, hook validator, numbered thread copy).
  - **Video / Podcast Script Mode** (~140 wpm spoken-time pacing + visual/B-roll cue blocks).
  - **Styled Print / PDF Export** (`#141`), **Inline Image Drop into `_assets/`** (`#131`), **Canvas OG / Substack Cover Card Generator**, **KaTeX Math & Footnote Popovers** (`#134`), **Transclusion `![[Note#Heading]]`** (`#137`), **Custom `/` Snippet & Macro Library** (`#138`), and **Visual Revision Timeline** (`#142`).
- **Live Readability, Pacing & Hook Diagnostics:** Zero-latency pure-TS prose analyzer (Flesch-Kincaid grade, sentence-length variance, wall-of-text / passive / hedge / echo warnings, Opening Hook first-100-word concreteness check).
- **Context-Rich Hermes Editorial Passes & Persistent Research Basket (`#130`, `#131`, `#215`):**
  - Scope-selectable `Include Context` in `AgentDrawer` (`Metadata` / `Selection` / `Active Note Body` / `Book Highlights`), fixing blind vault notes and 900-char truncation.
  - Surface **Agent Playbooks** directly in `AgentDrawer` and Lyceum's selection toolbar with built-in Writing Passes (*Developmental Audit*, *Hook & Ending Doctor*, *Cut 20%*, *Claim & Source Audit*, *Repurpose Atomizer*), routing rewrites into **`ProseCompareModal`** diff-apply.
  - Upgrade Research Browser into **In-App Browser v2** (`#215`: pinned website tabs + custom search engine templates) + persistent **Sources & Clippings Basket** (excerpt + title + URL + 1-click citation insert) and persisted `FirstPrinciplesRail` / `FeynmanTeachBack` / `AdlerCoach` margin cards (`#130`, `#131`).

---

### Wave 6 — First Principles Craft Overhaul: 4-Axis Themes, 9-Slice Sculpted Frames, Generated Assets, Pure-Rust Studio Audio & Ceremonies
**Goal:** Bring First Principles' museum-grade visual, typographic, asset, and audio craft (`ADR-0004`, `ADR-0005`, `ADR-0013`) into Valdorian Desk so every room feels intentional, tactile, and signature.

**4-Axis Modular OKLCH Theme Engine & True Structural Skins:**
- Refactor flat-hex `globals.css` (5,719 lines) into modular **Painter's Recipe OKLCH** tonal systems (`Recess → Base → Midtone → Highlight → Specular`) driven by orthogonal root attributes (`data-polarity`, `data-frame-mode`, `data-phase`, `data-patina`).
- Add **4-Phase Circadian Lighting** (*Morning*, *Afternoon*, *Dusk*, *Nocturnal*, automatic local clock or manual lock) + **Patina Dial (`0–5`)** (`data-perf="compat"`-safe).
- Bundle offline editorial fonts (`IBM Plex Sans/Mono`, `Source Serif 4`, `Newsreader` alongside `Cinzel` & `Cormorant Garamond`) and give **Command Studio**, **Atelier**, and **Monolith** real architectural differentiation (elevation, grid lines, density, typography) even alongside faction paints.
- Per-column subtle visual accents in Boards (`#10`) and expand extensible modular manifests to cleanly accommodate remaining Loyalist & Chaos Space Marine factions (`#29`, `#308`).

**Manifest-Driven `<DeskFrame>` 9-Slice Plates & Generated Visual Assets (`#136`):**
- Build a static asset manifest + CI asset validator (`scripts/check-desk-assets.mjs`: dimensions, 9-slice insets, alpha transparency, byte budgets, zero external URLs).
- Generate bespoke `.webp` assets (`image-generator`):
  - **9-Slice Sculpted `<DeskFrame>` plates** (`border-image` rails & corner bosses for flagship Warhammer 40K families + architectural hairline frames for Modern Minimalism).
  - **Seamless tileable surface textures** (`#136`: rag cotton vellum, subtle lined writing paper, brushed auramite/steel, dark slate, matte obsidian) toggleable per pane and compat-safe.
  - **Material patina overlays** + **embossed multi-tone faction crests** & sub-faction backdrop variants.

**Opening, Closing & Lock Ceremonies (`#307`):**
- Fast, skippable, `prefers-reduced-motion`-respecting boot, lock, and close transitions: sleek color-matched geometric transition for Modern Minimalism; bespoke heraldic crest/seal ceremonies for Warhammer 40K factions.

**Pure-Rust Studio Audio & Writing Foley (`#83`, adapted from `crates/ledger-audio`):**
- Introduce `#![forbid(unsafe_code)]` workspace crate `crates/desk-audio` (`rodio 0.23` + `symphonia` + `cpal` + pure-Rust `wsola 0.3`) on a dedicated non-Tokio mixer thread with graceful headless fallback.
- Embed compact verified CC0 `.ogg` ambient loops + **opt-in Tactile Writing & Faction Foley** (dip-pen, mechanical/typewriter clack, muted wax-seal thud on card completion, faint vox-chime on Hermes reply, stone click on room switch — off by default in Settings).
- Retire `desk-audio://` and WebAudio/HTML5 `<audio>` hacks cleanly, permanently eliminating WebKitGTK GStreamer/codec glitches and audio-tick UI stutter.

---

### Wave 7 — `crates/atelier-oui` Generative UI Plates, Desk MCP Door Expansion & Homelab Telemetry
**Goal:** Give Hermes rich visual communication inside Desk and full, audited MCP parity validated under `mcp-standards`.

**Atelier OpenUI Generative UI (`crates/atelier-oui` transfer):**
- Add standalone `#![forbid(unsafe_code)]` `crates/atelier-oui` (OpenUI-Lang 1.0 declarative streaming parser, bounded DAG resolver, DoS budgets, fail-closed actions, zero telemetry) to the Rust workspace.
- Define a **Valdorian Desk GenUI Catalog** (room-scoped 5–6 primitives per prompt for small/local model reliability): *Content Brief*, *Outline Tree*, *Social Thread Preview*, *Readability Scorecard*, *Research Comparison*, *Priority Triage*, *Daily Brief Plate*, *Homelab Telemetry Grid*, and *Field Manual Card*.
- Parse live inside Rust SSE streaming (`turn_engine.rs`) and render theme-native interactive `<DeskAtelierPlate>` cards inside Chat, Agent Drawer, and Lyceum (with an ephemeral Sitting Pinboard + 2-Up Compare).

**Desk MCP Door Expansion (`#389`–`#412`, validated with `mcp-standards`):**
- Seat policy & diagnostics: `#395` (internal desk agent seat unlocked for all Writes & Asks while preserving human confirmation), `#391` (clear denied-tool errors naming required tier/ask), `#412` (hard keep-off-door guardrails for lock/keys/tokens/app controls).
- New & exposed MCP tools: `#389` (direct `delete_column` when empty), `#390` (`set_board_columns` ordered sync), `#392`/`#396`/`#397` (board assignee/archive/place parity), `#393`/`#398`–`#404` (rooms, focus, lyceum, library, mastery, plain chat threads), `#405` (list/cancel active turns), `#406` (roster update without secrets), `#407` (mounted vault write/create with mtime OCC), `#408` (audiobook bookmarks/progress/detach), `#409` (latest draft, folder/tags meta, markdown export text), `#410` (offline outbox enqueue/status), `#411` (`list_pending_mcp_proposals`).
- Add MCP **`resources/*` & `prompts/*`** (`desk://brief/daily`, `desk://draft/<id>`, `desk://content-pipeline`, `desk://mastery/due`) + Wire-Handshake Conformance Matrix & `tools/list` Catalog Linter Tests.

**Field Manual Deep Links & Homelab Cockpit (`#212`, `#55`, `#57`, `#60`, `#25`):**
- Connect Desk Field Manual with Agent Drawer (`#212`: Hermes deep-links to exact manual sections + side-by-side Q&A).
- Live Homelab Activity Feed & Token Usage Dashboard (`#55`), Scheduled Hermes Cron & Routine Monitor (`#57`), Shared Homelab Memory & Pinned Facts Drawer (`#60`), and dead-code cleanup (`#25`).

---

### Wave 8 — Connected Workspace & Knowledge Expansion
**Goal:** Round out every high-value room feature across Knowledge Graph, Calendar, Library, Focus, Home, and Boards.
- **Lyceum Knowledge Graph (`#132`):** Canvas 2D interactive local/vault graph (adapted from First Principles' **Atlas** architecture with WCAG AA focus index and click-to-open split pane).
- **Calendar Power-Ups (`#27`, `#41`, `#43`, `#45`, `#47`, `#49`):** Live read-only Proxmox CalDAV mirror in Rust (Diablo stays write confirmation gate per ADR 0011), 1-click Morning Briefing rollup, native recurring calendar events/tasks, cross-room Next-Up widget & quick-schedule popout, focus time-block heatmap, and multi-calendar color tags.
- **Library Power-Ups (`#149`, `#151`–`#160`):** OPDS 1.2 / Calibre-Web metadata, cover & 1-click local EPUB download sync; Re-Read passes & growth timeline; in-book full-text search & highlight density minimap; persistent inline EPUB highlight rendering; custom shelves/reading pathways; offline word-vs-term dictionary popover.
- **Focus & Home Comfort (`#209`, `#122`, `#89`, `#92`, `#93`, `#100`, `#32`):** Guided Focus Ritual Wizard floating modal; weekly focus heatmap & best-hour analytics; customizable drag-reorder Home dashboard with widget toggles; 7-day completion streak sparkline; Vox Log recent activity timeline; Focus header ambient mini-control; full-desk JSON export/import.
- **Boards & Dictation Extras (`#3`, `#4`, `#7`, `#14`, `#19`, `#59`, `#139`):** Board tags, card time tracking, board minimap, pluggable status bar dock popout, habit tracker view, and Superwhisper voice-to-markdown / push-to-talk integration.

---

### Wave 9 — Pre-Release Hardening Checkpoint, Deep Fuzz Gate, Nightly Soak & Signed Stable Release (`v0.13.0`)
- **Mini-Hardening & Architecture Checkpoint (Wave 4 Encore):** Run a targeted deep-module review (`improve-codebase-architecture`), verify `0` hard violations across `pre-push-leak-check --full-tree`, `ui-slop-check --full-tree`, and `db-hygiene-check --full-tree`, audit slow-IPC timings and render-count tests across all newly added Wave 5–8 surfaces, and tighten any shallow wrappers before fuzzing.
- Run `skills/fuzz-gate/SKILL.md` across Native + Browser personas, latency budgets, multi-theme contrast, and migration continuity (`v42 -> vNext`).
- Lock every reproducible defect into permanent Rust/TS regression tests.
- Bump Nightly (`v0.13.0-nightly.0`), verify clean AppImage/Windows builds & updater restart (`#394` verified), soak on daily use, then cut signed **Stable `v0.13.0`** with plain-language Release Highlights and updated Field Manual.

---

## Triple-Sync Protocol (After Every Merged Wave PR)
1. **Repo Ledger (`docs/ROADMAP.md`):** Mark wave `DONE`, record merged PR `#` and short `main` SHA, advance `NEXT`.
2. **Git & Factory (`~/Projects/factory/repos.md`):** Merge PR on Forgejo, fast-forward local `main`, delete merged local/remote feature branch, run `retro` if a reusable scar occurred, and update `valdorian-desk` SHA in `factory/repos.md`.
3. **Valdorian Desk Boards:** Move completed cards to `Done`, move the next active wave's cards to `In Build`, and log any new `review-followup` / `goldfish-followup` issues cleanly.
