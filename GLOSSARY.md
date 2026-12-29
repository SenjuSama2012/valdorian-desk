# Desk

The desk he opens on. Home is the first dish. The other rooms wait.

## Language

**Id**:
The name that is never shown. It does not change when the theme changes.

**Coat**:
The name a place shows for the paint that owns that coat. Quiet is the only plain state, and it shows the plain name. A paint does not wear another paint's coat. The coat named on each room below is the Custodes coat.

**Custodes**:
A paint. It shows the Custodes coats. Quiet shows the plain name. Other paints show their own coats.

**Frame**:
Two senses. They are not the same use.
The picture is the mock the Picture stage produces. The Home one is 960 by 512, at craft-assets/home-picture.png. The Home dashboard layout spec means this picture when it says the frame.
The frame rule is the border, the outline between room and paper. The Custodes visual identity spec means this rule when it says the frame.
_Avoid_: using the picture for the border, or the border for the picture

**Quiet**:
A palette state. The plain-name, low-emphasis visual state without faction coats or emblems. Shared by the five standard palettes. Coat and Custodes name it when the plain name shows. The Calendar mark's measurement is taken against Quiet.
_Avoid_: a coat

**Home**:
The short display he opens on, id home, Custodes coat Aegis. It holds Focus, Boards, Lyceum, Library, Chat, and a small grid of Calendar, and where they sit is not this word.
_Avoid_: The page, the book, Last talk

**Focus**:
A room on Home, id focus, Custodes coat Vigil.

**Boards**:
The kanban, id boards, Custodes coat Strategium.
_Avoid_: stratagem

**Lyceum**:
The writing desk, id writing-desk, Custodes coat Scriptorium.
_Avoid_: The page

**Library**:
The room that was the book, id library, Custodes coat Athenaeum.
_Avoid_: the book

**Chat**:
The room where he talks to the agents, id chat, Custodes coat Conclave.
_Avoid_: Last talk

**Calendar**:
The room the small grid opens, id calendar, Custodes coat Chronarium. It is the calendar Diablo keeps, not a second copy.
_Avoid_: a second calendar

**Span**:
A month, a week, or a day of Calendar. A day is the 24 hours of that calendar.
_Avoid_: a fourth span

**Talk to Diablo**:
Legacy name for the agent conversation inside Calendar (kept in internal DB columns and MCP tool names for backward compatibility). User-facing Calendar labels now say **Hermes** to match Home, Boards, and Chat.
_Avoid_: Chat

**Themes**:
The room where he reaches Mode, Paint, and Skin, id themes. No coat is filed.
_Avoid_: a color set

**Command Studio**:
The default structural skin: rounded translucent surfaces, subtle ambient depth, and geometric sans-serif density.

**Atelier**:
A structural skin: editorial serif display headings, crisp 1px hairline borders, and square-edged sheets.

**Monolith**:
A structural skin: zero-radius architectural cells, full-bleed hairline dividers, monospace labels, and high-contrast hover states.

**Agent Drawer**:
The collapsible right-hand drawer available in every room to summon a Hermes agent with live room context attached.

**Desk Status Bar**:
The modular bottom bar holding reorderable, clickable status widgets for Hermes, Desk MCP, Focus timer, and due reminders.

**Sync Account**:
An authenticated identity on a Sync Server that links multiple devices to one encrypted workspace. Optional; the desk works offline in local-only mode without one.
_Avoid_: login, profile

**Sync Server**:
The optional self-hosted relay that authenticates devices and stores encrypted workspace deltas.
_Avoid_: cloud, host

**Sync Recovery Key**:
The client-held root secret that derives the workspace encryption key on each paired device. Never sent to or readable by the Sync Server.
_Avoid_: master password, server key

**Device Session**:
A named, revocable authenticated link between one physical device and a Sync Account.
_Avoid_: cookie, login token

**Local App Lock**:
An optional client-side passphrase overlay that locks the desktop window on demand or after idle timeout without requiring a Sync Account.
_Avoid_: disk encryption, login screen

**Sync Delta**:
An end-to-end encrypted, cursor-ordered change record representing one create, update, or tombstone on a synced workspace entity.
_Avoid_: diff, patch, row

**Conflict Copy**:
An automatically preserved sibling draft or note created when two offline devices concurrently edit the same long-form text body.
_Avoid_: duplicate, backup

**Turn Engine**:
The shared Rust and shell-level streaming state manager that keeps in-flight Hermes agent turns, pending approvals, and queued follow-up prompts alive across room navigation and drawer toggles.
_Avoid_: drawer state, chat loop

**Approval Card**:
An authenticated inline confirmation widget for Hermes tool execution requests (`Approve Once` / `Deny`) bound to an active run ID and immune to Markdown or prompt injection.
_Avoid_: chat prompt, confirm popup

**Turn Record**:
A persisted assistant message together with its collapsible reasoning trace, tool-call timeline, token counts, elapsed duration, and interrupted flag.
_Avoid_: raw reply, log dump

**SyncCodec**:
The single typed Rust module inside `focus-core` that defines canonical `SyncOp` (`Upsert` | `Tombstone`) and `SyncPayload` across all synced workspace entities for backfill, live capture, and remote apply.
_Avoid_: sync JSON helper, delta mapper

**DeskHost**:
The single injected glass-to-host seam (`src/desk/`) owning IPC commands, typed host event subscriptions, native file dialogs, and external URL opening behind `tauriAdapter` and `previewAdapter`.
_Avoid_: Tauri wrapper, IPC client

**ConversationThread**:
The unified glass conversation module shared by `Chat` and `Agent Drawer` that owns transcript rendering, `Ctrl+F` search, scroll detachment, slash commands, prompt history, and optimistic send rollback.
_Avoid_: chat widget, drawer list

**Board Template**:
A named, ordered list of column titles used to seed a new board in one click (either a built-in preset or a user-created template persisted in SQLite and synced via `SyncCodec`).
_Avoid_: preset list, board layout

**Vigil Studio**:
The full-bleed 3-column desktop Focus room layout (`max-w-[1600px]`, `xl:grid-cols-12`) balancing Daily Vigil Sheet & Notes, Vigil Timer Studio & Pinned Board Queue, and System Media & Ambient Audio Deck.
_Avoid_: focus dashboard

**Board Assignee**:
An owner or collaborator assigned to a card — either an auto-populated registered Hermes agent or a user-created custom person/role persisted in SQLite (`board_assignees`) and synced via `SyncCodec`.
_Avoid_: legacy assignee, tag

**Mirrored Card**:
A board card linked by `(external_source, external_key)` to a live external task (such as a Hermes Kanban cycle) carrying an optional `Agent Pulse` status and 1-line pulse note.
_Avoid_: ghost card, webhook card

**Agent Pulse**:
A live operational state on a mirrored card (`idle`, `running`, `blocked`, `needs_review`, `done`) updated atomically over Desk MCP.
_Avoid_: heartbeat, spinner

**Docked Browser**:
A native Tauri v2 child webview embedded directly inside the main Desk window (`Lyceum` Research Browser or `Library` Calibre-Web) with logical-coordinate bounds sync, modal occlusion hiding, and an explicit Pop Out to Window toggle.
_Avoid_: popup window, iframe browser

**Vault Watcher**:
A debounced Rust OS filesystem watcher on the currently active mounted `Lyceum` folder that refreshes the vault tree on external changes and routes dirty-buffer collisions to `ProseCompareModal`.
_Avoid_: polling loop

**Audiobook Deck**:
The persistent shell-level audiobook player (`ReadingCarrel` bar + `Desk Status Bar` pill) streaming local audio files via the `desk-audio://` byte-range protocol with per-book resume, sleep timer, timestamped Adler notes, and ambient auto-ducking.
_Avoid_: mp3 player, tts reader

**Ambient Mixer**:
The multi-layer Web Audio and local-loop soundscape mixer inside `Focus` and the `Desk Status Bar` supporting simultaneous blended layers, auto-ducking on system music or audiobooks, and auto-pause on focus breaks.
_Avoid_: noise generator

**Desk OS Command Layer**:
The cross-room navigation, capture, and notification shell uniting the `Ctrl+K` Command Palette (fuzzy search + natural-language quick-capture + slash actions), chord navigation (`g h/b/l/r/f/c`, `?`), inline `[[card:#id]]` / `[[book:id]]` / `[[note:path]]` entity links with derived backlinks, Workspace Modes, Focus Quiet Mode, and the `Vox Bell` inbox.
_Avoid_: global toolbar, launcher bar

**Axiom Stripper**:
The First Principles 4-stage decomposition canvas (`Surface Belief` -> `Constraint Audit` -> `Irreducible Axioms` -> `Rebuild`) stored as YAML-frontmatter Markdown in the `Lyceum` vault with optional grounded Hermes Socratic interrogation.
_Avoid_: brainstorm template

**Mastery Ladder**:
The 4-rung active-recall progression (`1: Recall`, `2: Contrast`, `3: Transfer`, `4: Defend`) for terms, propositions, and axioms, scheduled via local FSRS in the synced `mastery_items` SQLite table and surfaced in the Home 5-minute drill and Library study rail.
_Avoid_: flashcards only

**Vox Bell**:
The unified, non-intrusive Desk notification and activity inbox in the shell/status bar collecting background Hermes turns, MCP approvals/auto-approved audit entries, Focus completions, and Sync alerts — acting as the quiet sink during Focus Quiet Mode.
_Avoid_: toast history

**Opaque Sync Envelope**:
The `valdorian-sync` contract under which the server validates envelope syntax (`entity_type` matching `^[a-z][a-z0-9_]{0,63}$`, `op` in `upsert` | `tombstone`, AEAD/nonce/ciphertext size bounds) without maintaining a compiled catalog of record types, so new Desk tables never break existing sync servers.
_Avoid_: server entity allow-list

**Viewport-Calibrated Dock Bounds**:
The Linux/Wayland child-webview alignment seam in `docked_webview.rs` that scales DOM `getBoundingClientRect()` coordinates by `(main_container_size / window.innerWidth|Height)` so GTK3 integer scaling aligns pixel-exact on fractional-scale compositors like Hyprland.
_Avoid_: hardcoded scale multiplier

**Room UI State**:
The versioned per-device `localStorage` persistence layer (`src/desk/roomUiState.ts`) storing non-domain layout preferences (collapsed board groups, per-column sort, collapsible Assignee/Chat categories, Chat agent sort order, and the Recently Touched Cards rail) across room navigation and app restarts.
_Avoid_: global store dump

**Desk Field Manual**:
The searchable built-in room-by-room guide modal (`F1` or sidebar above Themes/Settings) carrying per-feature `sinceVersion` badges, a dynamic "What's New" section for the active release, and a plain-language Release History.
_Avoid_: help popup, faq tab

**Ultrawide Studio Mode**:
The per-device workspace width toggle (`Standard` vs `Ultrawide Studio`) expanding multi-column canvases up to `2200px`, widening Home/Boards/Focus/Lyceum layouts, and defaulting Library PDF 2-page spread ON for 32"–49" monitors.
_Avoid_: G9 hardcode

**Linux Compatibility Mode**:
Superseded by **Linux Graphics Mode** (`software` mode). Legacy `<app_data_dir>/disable_dmabuf` files are still migrated as `software` on read until replaced by `<app_data_dir>/linux_graphics_mode`.
_Avoid_: forced software mode

**Iron Hands**:
A paint. Home Medusa, Focus Gorgon, Boards Clan, Lyceum Father, Library Vault, Chat Signal, Calendar Council. Medusa is their world. The Gorgon is the primarch's emblem. Father is the Iron Father. Council is the Iron Council.

**Necrons**:
A flagship faction skin, id `necrons`. Home Tomb, Focus Stasis, Boards Dynasty, Lyceum Cryptek, Library Crypt, Chat Canoptek, Calendar Aeon. Four Dynasties (`sautekh`, `szarekhan`, `nihilakh`, `mephrit`). A cryptek keeps what the tomb knows. A canoptek carries it.

**Aeldari**:
A flagship faction skin, id `aeldari`. Home Craftworld, Focus Path, Boards Seer, Lyceum Bonesinger, Library Circuit, Chat Webway, Calendar Strand. Four Craftworlds (`ulthwe`, `biel-tan`, `saim-hann`, `alaitoc`).

**Drukhari**:
A paint. Home Kabal, Focus Raid, Boards Arena, Lyceum Haemonculus, Library Ossuary, Chat Splinter, Calendar Midnight. The haemonculus is their flesh-wright. Midnight is when the raid goes out.

**Black Templars**:
A flagship faction skin, id `black-templars`. Home Crusade, Focus Vow, Boards Marshal, Lyceum Oath, Library Reliquary, Chat Chapter, Calendar Campaign. Four Crusades (`eternal`, `armageddon`, `helsreach`, `declates`).

**World Eaters**:
A paint. Home Pit, Focus Nails, Boards Warhost, Lyceum Brand, Library Skulls, Chat Howl, Calendar Rampage. The nails are the Butcher's Nails. The pit is their arena. The howl is the legion's cry.

**Adeptus Mechanicus**:
A flagship faction skin, id `mechanicus`. Home Forge, Focus Rite, Boards Synod, Lyceum Schema, Library Noosphere, Chat Cant, Calendar Litany. Four Forge Worlds (`mars`, `ryza`, `stygies-viii`, `metalica`).

**Dark Mechanicum**:
A paint, id dark-mechanicum. Home Schism, Focus Warp, Boards Coven, Lyceum Heretek, Library Blight, Chat Scrapcode, Calendar Unmaking. Scrapcode is their corrupted signal. Unmaking is their opposite of a litany.

**Adeptus Sororitas**:
A flagship faction skin, id `sororitas`. Home Sanctum, Focus Oratory, Boards Preceptory, Lyceum Missal, Library Canonry, Chat Chantry, Calendar Matins. Four Orders Militant (`martyred-lady`, `bloody-rose`, `sacred-rose`, `valorous-heart`).

**Dark Angels**:
A flagship faction skin, id `dark-angels`. Home The Rock, Focus Watch, Boards Hexagram, Lyceum Chronicle, Library Librarius, Chat Cloister, Calendar Reckoning. Four Wings (`greenwing`, `deathwing`, `ravenwing`, `inner-circle`).

**Blood Angels**:
A flagship faction skin, id `blood-angels`. Home Arx, Focus Chalice, Boards Host, Lyceum Canto, Library Scrolls, Chat Chorus, Calendar Vesper. Four Hosts (`baal-host`, `sanguinary-guard`, `death-company`, `flesh-tearers`).

**Decree Plaque**:
The prominent centered engraved banner below the Home masthead displaying the active flagship faction's rotational quote, decree, or demand with a click-to-cycle control.
_Avoid_: footer note

**Faction Skin Manifest**:
The declarative TypeScript descriptor (`src/faction/registry.ts`) bundling a flagship faction's room coats, four sub-factions, structural geometry, motion profile, category, frame/patina mapping, raster `.webp` crest/medallion reference, tiny monochrome room/emblem icons, curated daily epigraphs, and Light/Dark WebP backdrop asset references.
_Avoid_: theme config, custodes flags

**Sub-Faction**:
The per-faction variant persisted in `localStorage` (`desk-subfactions`, migrating legacy `desk-host`) and applied to `<html>` via `data-subfaction` (Shield Host for Custodes, Dynasty for Necrons, Order Militant for Sororitas, Wing for Dark Angels, Forge World for Mechanicus, Crusade for Black Templars, Craftworld for Aeldari, Host of Baal for Blood Angels).
_Avoid_: host only

**Purity Seal / Faction Bookmark**:
The compact heraldic seal and corner ribbon/glyph bookmark rendered on high-priority (`P1`–`P9`) or pinned cards across flagship faction skins without obscuring card titles or changing column density.
_Avoid_: card sticker

**Update Channel**:
The machine-local release track (`stable` → `latest.json` or `nightly` → `nightly.json`) stored in `<app_data_dir>/update_channel.json` (`0600`), selectable during Onboarding and in Settings → Updates & Rollback with cross-channel downgrade support back to Stable.
_Avoid_: branch toggle, beta flag

**Warm-Pooled Webview**:
A docked child webview (`lyceum-research` or `library-calibre`) that parks via `hide()` on room switch (and navigates `about:blank` + `hide()` on explicit Close) instead of calling `close()`, avoiding NVIDIA WebKitGTK teardown crashes while still hard-closing on AppLock and app exit.
_Avoid_: zombie tab

**Crash Breadcrumb**:
The atomic, redacted, `<= 16 KiB` JSON summary (`<app_data_dir>/last_crash.json`, `0600`) written on Rust panic or `WebKitWebProcess` termination to drive the Crash Reporter & Session Recovery Modal.
_Avoid_: core dump

**Gateway Accordion**:
A collapsible per-gateway card in Settings (`HermesHomelabPanel`) that groups a Hermes gateway's live status, API key handoff, inline edit form, tolerant multi-slug importer, and its registered agents with inline editing and `↑`/`↓` reordering.
_Avoid_: flat agent dump, top edit form

**Profile Key Gap**:
The diagnosed state (`profile_key_unset`) where a Hermes gateway root `/v1/models` accepts the configured `API_SERVER_KEY` (`200`) while a named profile `/p/<slug>/v1/models` rejects it (`401`/`403`) because that profile's own `.env` has not yet been stamped.
_Avoid_: wrong password, bad gateway key

**System Tray Mode**:
The desktop lifecycle setting (`close_to_tray`, persisted in `<app_data_dir>/tray_settings.json` `0600`, default ON) that hides the `main` window and closes docked child webviews on window close so the Desk MCP server stays reachable via the OS system tray (`Show`, `Lock Desk`, `Quit`, and `Ctrl+Q`).
_Avoid_: background daemon hack

**Agent Card Grid**:
A responsive 3-to-4 column grid (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`) of compact, collapsible rectangular agent cards used inside Gateway Accordions, per-gateway Desk MCP token accordions, and Board card assignee pickers.
_Avoid_: full-width agent row, flat agent table

**Composer Model Dock**:
The Model & Reasoning Effort selector anchored inside the Chat and Agent Drawer composer bar beside Send, opening an upward searchable popover with live gateway/profile models, curated Hermes provider presets, shared pinned models, and reasoning effort controls.
_Avoid_: top header model dropdown

**Modern Minimalism**:
The expanded default non-faction theme collection in Themes Room combining the five Quiet palettes with curated multi-stop ambient gradient palettes and a Live Interactive Mini-Desk Preview Stage.
_Avoid_: plain defaults only

**Sisters of Silence**:
A flagship faction skin, id `sisters-of-silence`, positioned beside Adeptus Custodes. Home Somnus, Focus Vow, Boards Cadre, Lyceum Lex, Library Archive, Chat Null, Calendar Vigil. Four Cadres (`vigilators`, `prosecutors`, `witchseekers`, `oblivion-knights`).

**Thousand Sons**:
A flagship faction skin, id `thousand-sons`. Home Prospero, Focus Enumerations, Boards Cult, Lyceum Grimoire, Library Athenaeum-Tizca, Chat Corvidae, Calendar Astrolabe. Four Cults (`time`, `magic`, `knowledge`, `duplicity`).

**Offline Outbox**:
A bounded local SQLite queue (`hermes_offline_outbox`, cap 50) storing user-approved Hermes prompts targeted at an offline/sleeping NetBird gateway and dispatching them when the gateway heartbeat returns online.
_Avoid_: silent retry loop

**External MCP Token**:
A named, revocable, SHA-256-hashed bearer token stored in `McpTrustStore` (`external_tokens`) for non-Hermes coding harnesses without requiring a registered Hermes agent row.
_Avoid_: shared admin token, fake agent

**Linux Graphics Mode**:
The Linux WebKitGTK rendering backend selected before GTK initializes: `auto` (native Wayland GPU on single-GPU systems; XWayland GPU on hybrid multi-GPU Linux systems), `wayland` (native Wayland GPU DMA-BUF), `x11` (XWayland GPU via `GDK_BACKEND=x11`), or `software` (compatibility mode via `WEBKIT_DISABLE_DMABUF_RENDERER=1` paired with Low-FX CSS).
_Avoid_: NVIDIA hack, laptop mode

**Deferred Sync Row**:
A decrypted remote sync delta parked in `sync_deferred` while waiting for a missing parent entity; counted in `SyncStatusDto.deferred_count` so the Desk Status Bar never claims a clean Synced state while rows remain unapplied.
_Avoid_: quarantined row

**Card Selection**:
The ephemeral set of board card IDs highlighted via marquee drag, `Ctrl/Cmd+Click`, or `Shift+Click` for bulk actions in Boards Room.
_Avoid_: batch mode, multi-card clipboard

**Bulk Action Dock**:
The floating bottom action bar that appears when one or more cards are selected in Boards Room, applying one atomic mutation across the selection.
_Avoid_: mass edit modal

**Board Duplication**:
Creating a new board by cloning an existing board's columns (and optionally its active cards, assignees, and dates) in one atomic transaction with fresh `sync_id`s.
_Avoid_: board copy-paste, board fork

**Vault Explorer**:
The collapsible, drag-resizable Lyceum left file-tree pane browsing Desk Drafts or a mounted OS/Obsidian vault with folder creation, rename, move, inline tree filtering, sorting, safe delete, and OS reveal.
_Avoid_: file picker, drawer list

**Wikilink Auto-Spawn**:
Clicking an unresolved `[[Note]]` link in Lyceum to create the target note in the active writable storage (active Read-Write vault's current folder or Desk Drafts) with strict path sanitization and open it immediately.
_Avoid_: dead link toast, silent file creation

**Composite MCP Read**:
A single read-only Desk MCP tool that returns a bounded, structured multi-entity slice (such as all groups, boards, and columns, one full board snapshot, or a daily brief) so agents avoid sequential N+1 tool round-trips.
_Avoid_: mega dump, raw SQL query

**MCP Tool Annotations**:
Standard MCP `2025-03-26` per-tool metadata hints (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) emitted in `tools/list` alongside caller trust-tier filtering.
_Avoid_: custom safety tags

**MCP Audit Log**:
The local append-only SQLite record (`mcp_audit_log`) of every mutating or confirm-gated Desk MCP call storing tool name, outcome, redacted metadata-only argument summary (never raw prose or secrets), actor label, and timestamp.
_Avoid_: raw tool log, telemetry dump

**Library Agent Roles**:
The two user-configurable per-device Library study slots (**Study Coach** and **Research Assistant**) persisted in `RoomUiState` to replace hardcoded agent names, auto-defaulting to matching `Raphael` / `Luminous` when present or falling back to the first registered agent.
_Avoid_: hardcoded tutor names

**WAL Read-Write Split**:
The SQLite concurrency seam pairing `HostState`'s single-writer `Mutex<Store>` with a dedicated read-only WAL connection (`PRAGMA query_only = ON`) so concurrent UI room switches and searches never stall behind background sync pulls or MCP mutations.
_Avoid_: unlocked sqlite, shared mutable db

**Local FTS5 Index**:
Derived, strictly device-local (never E2EE-synced) SQLite external-content FTS5 virtual tables (`drafts_fts`, `board_cards_fts`, `books_fts`, `notes_fts`, `highlights_fts`) kept in sync by SQLite triggers and backfilled on migration for sub-5ms full-text search.
_Avoid_: synced search index, in-memory scan

**Tick Isolation**:
Splitting high-frequency clock and playback state (1 Hz Focus timer, 4 Hz audiobook `timeupdate`, media polls) into leaf contexts or selector subscriptions so root `ShellFrame` and room components perform zero root re-renders per tick.
_Avoid_: global timer rerender

**Content Pipeline Binding**:
Two-way link between a `Boards` card and a `Lyceum` draft or mounted vault note persisted on `board_cards` (`linked_doc_kind`, `linked_doc_ref`) so `Lyceum` shows a live Pipeline Stage pill and `Boards` cards open or spawn their linked document in one click.
_Avoid_: card copy, detached draft

**OKF Vault Bridge**:
Auto-detection of a mounted First Principles OKF v0.3 export vault (`.fp-export-manifest.json`), defaulting it to Read-Only, surfacing Holding standing badges (`Pressed`, `Principle`, `Under Review`, `Source`) in `Vault Explorer`, and seeding drafts into writable storage with fenced quotes and `[[fp:...]]` backlinks.
_Avoid_: direct export edit, obsidian sync hack

**Sources Basket**:
The per-document synced collection (`lyceum_research_items`) of Research Browser clippings, Librarian Hermes takeaways, and formatted citations attached to a `Lyceum` draft or mounted vault note without mutating Read-Only files.
_Avoid_: frontmatter dump, clipboard history

**Writing Sprint**:
A `Focus` Vigil timer launched directly from `Lyceum` or `Library` (`ReadingCarrel`) that tracks live word or page deltas in a tick-isolated header chip and appends a linked one-line summary to `FocusSitting` on completion.
_Avoid_: separate pomodoro app

**Voice Profile**:
A reusable editorial style guide (audience, POV, cadence, banned phrases, and sample excerpt) persisted in `lyceum_voice_profiles` and injected into `AgentDrawer` inside an `<untrusted_voice_profile>` fence only when explicitly selected alongside opted-in context or a Writing Playbook.
_Avoid_: persona, prompt preset

**Packaging Drawer**:
The wide slide-over `Lyceum` export studio opened from the document header that transforms one Markdown note into Rich HTML, X/Substack threads, spoken Script, Styled Print/PDF/EPUB, or a Canvas OG cover without leaving the editor.
_Avoid_: publish room

**Marginalia**:
Anchored side-margin comment cards stored in `lyceum_marginalia` by quote plus prefix/suffix context so comments attach to drafts and Read-Only vaults without inserting HTML comments into Markdown prose.
_Avoid_: inline HTML comments

**Series Manifest**:
A zero-schema multi-part outline in `Lyceum` grouping drafts or vault notes by YAML `series:` / `#series/<slug>` with `series_order` ordering, per-part Pipeline Stage chips, cumulative word targets, and one-click manuscript compilation.
_Avoid_: folder list


**DeskFrame**:
The manifest-driven 9-slice border plate and seamless surface wrapper component (`src/components/DeskFrame.tsx`) that gives Heirloom and faction surfaces tactile framing and automatically collapses to a crisp 1px hairline in Minimal mode or Low-FX compatibility mode.
_Avoid_: picture frame, css border hack

**Circadian Phase**:
The optional 4th appearance axis (`off`, `auto`, `morning`, `afternoon`, `dusk`, or `nocturnal`) bound to `data-phase` on `<html>` that subtly shifts surface warmth across the local clock without overriding Light or Dark polarity.
_Avoid_: auto dark mode, night light

**Patina**:
The tactile surface-wear dial (`0` to `5`) composited from local seamless `.webp` overlays in Heirloom mode and automatically disabled under Minimal mode or `data-perf="compat"`.
_Avoid_: noise filter, feTurbulence

**Ceremony**:
A brief (`<= 850ms` on boot or lock/unlock, `<= 250ms` on user-initiated quit), click- or `Esc`-skippable, compositor-only (`transform` and `opacity`) visual transition matched to the active collection or faction, bypassed at `0ms` under reduced motion or when toggled off.
_Avoid_: splash blocker, loading screen

**Paper Surface**:
The per-pane `Lyceum` writing background texture (`clean-matte`, `cotton-vellum`, `ruled-linen`, `parchment-scriptorium`, or `slate-felt`) stored in `RoomUiState` with guaranteed text contrast and instant compatibility-mode fallback.
_Avoid_: wallpaper, editor skin

**Column Accent**:
An optional synced semantic visual emphasis token on a `Boards` column (`board_columns.accent`) validated against a fixed nine-value allowlist so each workflow stage can carry its own temperature without storing raw CSS.
_Avoid_: column hex, custom css

**White Scars**:
A flagship faction skin, id `white-scars`. Home Chogoris, Focus Tempest, Boards Ordu, Lyceum Calligraphy, Library Khanate, Chat Wind, Calendar Hunt. Four Brotherhoods (`tulwar`, `stormseer`, `ebon-keshig`, `sagyar-mazan`).

**Space Wolves**:
A flagship faction skin, id `space-wolves`. Home Fenris, Focus Fang, Boards Great Company, Lyceum Saga, Library Skald-Hall, Chat Howl, Calendar Wyrd. Four Great Companies (`blackmanes`, `champions-of-fenris`, `deathwolves`, `firehowlers`).

**Imperial Fists**:
A flagship faction skin, id `imperial-fists`. Home Phalanx, Focus Bastion, Boards Rampart, Lyceum Blueprint, Library Siege-Vault, Chat Vox-Wall, Calendar Bulwark. Four Companies (`phalanx-warders`, `huscarls`, `templar-brethren`, `siege-masters`).

**Ultramarines**:
A flagship faction skin, id `ultramarines`. Home Macragge, Focus Codex, Boards Tetrarchy, Lyceum Treatise, Library Praetorium, Chat Relay, Calendar Civic. Four Companies (`victrix`, `tyrannic-war`, `first-company`, `tetrarchs`).

**Salamanders**:
A flagship faction skin, id `salamanders`. Home Nocturne, Focus Anvil, Boards Forge-Host, Lyceum Crucible, Library Promethean, Chat Hearth, Calendar Ember. Four Companies (`firedrakes`, `pyroclasts`, `promethean-cult`, `artificers`).

**Raven Guard**:
A flagship faction skin, id `raven-guard`. Home Deliverance, Focus Shroud, Boards Talon, Lyceum Cipher, Library Ravenspire, Chat Whisper, Calendar Eclipse. Four Companies (`shadow-captains`, `mor-deythan`, `dark-fury`, `raptors`).

**Emperor's Children**:
A flagship faction skin, id `emperors-children`. Home Chemos, Focus Aria, Boards Host, Lyceum Libretto, Library Pavilion, Chat Chorus, Calendar Crescendo. Four Warbands (`phoenix-guard`, `kakophoni`, `flawless-host`, `palatine-blades`).

**Iron Warriors**:
A flagship faction skin, id `iron-warriors`. Home Medrengard, Focus Attrition, Boards Trench, Lyceum Ballistics, Library Citadel, Chat Iron-Vox, Calendar Siege. Four Grand Companies (`iron-circle`, `havoc-battery`, `warsmiths`, `siege-breakers`).

**Night Lords**:
A flagship faction skin, id `night-lords`. Home Nostramo, Focus Stalk, Boards Claw, Lyceum Indictment, Library Flaying-Pit, Chat Vox-Static, Calendar Midnight-Clad. Four Warbands (`atramentar`, `raptor-cult`, `first-claw`, `kyroptera`).

**Death Guard**:
A flagship faction skin, id `death-guard`. Home Barbarus, Focus Endurance, Boards Vectorium, Lyceum Tally, Library Plague-Vault, Chat Drone, Calendar Blight. Four Plague Companies (`harbingers`, `inexorable`, `ferrymen`, `wretched`).

**Black Legion**:
A flagship faction skin, id `black-legion`. Home Vengeful Spirit, Focus Speartip, Boards Warband, Lyceum Manifesto, Library Eye-Archive, Chat Abaddon-Vox, Calendar Long-War. Four Hosts (`justaerin`, `bringers-of-despair`, `sons-of-cyclops`, `hounds-of-abaddon`).

**Word Bearers**:
A flagship faction skin, id `word-bearers`. Home Colchis, Focus Canticles, Boards Host, Lyceum Lectitio, Library Basilica, Chat Sermon, Calendar Pilgrimage. Four Chapters (`gal-vorbak`, `ashen-circle`, `serrated-sun`, `unspeakable-king`).

**Alpha Legion**:
A flagship faction skin, id `alpha-legion`. Home Hydra, Focus Cell, Boards Operation, Lyceum Dossier, Library Dead-Drop, Chat Ghost-Channel, Calendar Harrowing. Four Cells (`lernaean`, `headhunters`, `effrit`, `ghost-legion`).
