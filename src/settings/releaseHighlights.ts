export interface ReleaseHighlight {
  version: string;
  headline: string;
  summary: string;
  highlights: string[];
  technicalNote?: string;
}

export interface NightlyHighlight {
  readonly targetVersion: string;
  readonly headline: string;
  readonly summary: string;
  readonly items: readonly string[];
  readonly technicalNote?: string;
}

export const NIGHTLY_IN_PROGRESS: NightlyHighlight | null = {
  targetVersion: "0.13.0",
  headline: "First Principles Craft Overhaul (Wave 6A)",
  summary:
    "Brings tactile 9-slice framing, embossed faction crests, optional circadian warmth, all 18 First Founding Legions (27 total factions), Lyceum writing paper surfaces, synced board column accents, and brief skippable ceremonies.",
  items: [
    "27 Full Warhammer 40K Factions: adds the remaining 6 First Founding Loyalist Chapters and 7 Traitor Legions with category filters in Themes.",
    "4-Axis Appearance & 9-Slice Framing: adds optional Circadian Phase, Frame Mode (Auto / Heirloom / Minimal), Patina wear dial (0–5), bundled offline typography (Newsreader, IBM Plex Sans/Mono), and a live draft preview stage.",
    "Lyceum Paper Surfaces: pick Clean Matte, Cotton Vellum, Ruled Linen, Parchment, or Slate Felt per editor pane.",
    "Board Column Accents: assign synced semantic accent tints (8 colors + Neutral) to board columns from the column header or Edit Columns modal.",
    "Skippable Ceremonies: brief boot, lock/unlock, and Ctrl+Q quit transitions that respect reduced motion, compat mode, and your toggle (never delaying tray quit or OS close).",
  ],
  technicalNote:
    "Lands SQLite Migration v46 (board_columns.accent + 3-state OptionalAccentField with post-serde quarantine), modular src/styles/coats/*.css split, 105 verified WebP assets (3.34 MiB / 12 MiB cap) behind scripts/check-desk-assets.mjs, pre-unlock get_linux_graphics_mode boot probe, and lifted root LookProvider/DismissStackProvider.",
};

const LAST_SEEN_VERSION_KEY = "desk-last-seen-version";
const PREVIOUS_VERSION_KEY = "desk-previous-version";

export const RELEASE_HIGHLIGHTS: readonly ReleaseHighlight[] = [
  {
    version: "0.12.1",
    headline: "Desk MCP Connection Fix for Newer AI Clients",
    summary:
      "Fixes an issue where newer AI coding clients could not connect to Desk MCP after updating to v0.12.0, so assistants like Antigravity connect smoothly again.",
    highlights: [
      "Reliable Desk MCP Handshake: newer AI assistants that request a newer MCP protocol version now negotiate down cleanly to the version Desk supports instead of being rejected on startup.",
      "Strict Post-Handshake Safety: malformed version inputs and unsupported protocol headers on follow-up requests remain strictly rejected.",
    ],
    technicalNote:
      "Updates negotiate_initialize_protocol in src-tauri/src/mcp/server.rs to return LATEST_PROTOCOL (2025-06-18) with HTTP 200 for unrecognized non-empty initialize protocolVersion values per the MCP lifecycle version-negotiation spec, while preserving 2025-03-26 default fallback, 400/-32600 validation for non-string or empty inputs, and strict post-initialize MCP-Protocol-Version checks.",
  },
  {
    version: "0.12.0",
    headline:
      "Multi-Wave Overhaul: Desk MCP Ergonomics, Lyceum Vault Explorer, Boards Power & 14 Flagship Skins",
    summary:
      "Ships a complete Desk MCP upgrade with 133 tools, an in-app Audit Log, and minimize-to-status-bar approvals—alongside 14 Warhammer 40K flagship skins, 12 Modern Minimalism palettes with a live preview stage, Offline Outbox auto-drain, Forgejo Card Badges, Board Duplication & Multi-Select, Lyceum's full Obsidian-style Vault Explorer, and everyday fixes across every room.",
    highlights: [
      "Wave 3 — Desk MCP Ergonomics, Audit Log & Daily-Driver Polish: expands Desk MCP to 133 tools (adding column/board/template/bulk/Mastery Ladder/Adler/Conclave verbs, 5 single-call overview & patch tools, and opt-in Read-Only Mounted Vault access), lets you minimize MCP approval popups to the Status Bar with Esc without accidentally denying, adds a filterable MCP Activity & Audit Log in Settings, persists Lyceum tabs and split panes across room switches, unlocks Forgejo badges on Simple cards, lifts the active Focus task to the Status Bar and Home, keeps Conclave Council debates alive across room switches, adds configurable Library Study Coach & Research Assistant roles, and fixes Adler unmount saves and broken deep links.",
      "Wave 2 — Lyceum Vault Explorer & Obsidian-Grade Markdown UX: turns Lyceum's sidebar into a drag-resizable Vault Explorer (create/rename/move/filter/sort/safe empty-folder delete/reveal in OS), remembers your active vault with a 1-click Copy Bridge between Desk Drafts and mounted Obsidian/Hermes vaults, upgrades [[wikilinks]] with Enter/Tab exit past ]], aliases, headings, and click-to-spawn for missing notes, and adds smart list/blockquote continuation + balanced Markdown auto-pairing.",
      "Wave 1 — Crash-Free Linux Shutdown, Resizable Agent Drawer & Boards Power: eliminates NVIDIA WebKit exit crashes during quit/restart/lock, lets you drag-resize the Agent Drawer (360–760px) with a portaled Model & Effort popover and a quiet (i) shortcut hint, adds 1-click Board Duplication, and brings marquee/Ctrl/Shift-click Multi-Select with a floating Bulk Action Dock in Boards.",
      "14 Full Flagship Warhammer 40K Skins & Modern Minimalism (12 Palettes): adds Sisters of Silence, Iron Hands, Drukhari, World Eaters, Dark Mechanicum, and Thousand Sons alongside a redesigned Themes Room with collection tabs, a sticky Live Mini-Desk Preview Stage, and an opt-in Faction Motion toggle.",
      "Compact Agent Card Grids, Inline Model Dock, Offline Outbox & Forgejo Badges: adds compact 3–4 column agent cards, an inline Model & Reasoning Effort dock beside Send, 1-click Offline Outbox queueing with auto-drain, External MCP Tokens, clickable Forgejo Card Badges, and Hybrid-GPU Linux Graphics Mode.",
    ],
    technicalNote:
      "Lands SQLite v39–v42 (hermes_offline_outbox, board_cards.forgejo_ref, mcp_audit_log.actor, board/audit indexes), 133 Desk MCP tools with 2025-03-26/2025-06-18 negotiation, instructions, annotations, 36-site + guarded() redacted audit logging, rustix::fs::openat vault confinement, net_guard public-only SSRF validation, 18 Arc<VaultRegistry> extractors, StrictMode-safe CouncilStoreProvider & McpApprovalProvider, 112 WCAG AA-verified flagship sub-faction combos, and Wave 1–3 PRs (#148, #151, Wave 3).",
  },
  {
    version: "0.11.0",
    headline: "Stable & Nightly Channels, Crash-Free Warm Browser Pool & Crash Reporter",
    summary:
      "Lets you choose between Stable milestones and Nightly early-access builds, keeps embedded browsers warm across room switches without crashing on Linux/NVIDIA, adds a Search Engine bar to Research Browser, and introduces a friendly Crash Reporter & Session Recovery modal.",
    highlights: [
      "Stable vs. Nightly Update Channels: pick Stable (Recommended) or Nightly (Early Access) during Onboarding or anytime in Settings → Updates & Rollback—and switch back to Stable safely whenever you want (with automatic .AppImage.prev backup).",
      "Crash-Free Warm In-App Browsers: switching rooms now keeps your Research Browser and Calibre-Web sessions warm in the background instead of tearing them down—preventing NVIDIA WebKit crashes and preserving your scroll position and login. Clicking Close clears the page cleanly, and Lock Desk or quitting still closes everything.",
      "Research Browser Search Engine Bar & Calibre-Web Parity: type normal search queries straight into the Research Browser URL bar using DuckDuckGo, Brave, Google, Startpage, Kagi, or Grokipedia; Calibre-Web now has Back, Forward, Home, a URL readout, and smooth resizing when toggling the Adler Study Rail.",
      "Crash Reporter & Session Recovery Modal: if Desk or an embedded browser ever hits a crash or crash loop, a calm recovery dialog explains what happened in plain language with 1-click Copy Redacted Issue Report, Open Diagnostics, and (on Linux WebKit crashes) 1-click Linux Compatibility Mode.",
      "Smarter Ctrl+K Time Parsing: phrases with a space before AM/PM like 'Dentist next wednesday at 6 PM' now schedule cleanly at 18:00.",
    ],
    technicalNote:
      "Stores machine-local update_channel.json (0600, O_NOFOLLOW) with prerelease-parity version_comparator and hardened Forgejo/GitHub nightly.yml workflows; adds docked_webview::park, atomic <=16 KiB last_crash.json breadcrumbs with IP/path redaction, and portaled CrashReporterModal.",
  },
  {
    version: "0.10.1",
    headline: "Grimdark Faction Polish, Rotational Decrees & Everyday Fixes",
    summary:
      "Turns up the grimdark atmosphere across all four flagship Warhammer 40K skins, adds clickable rotational faction decrees on Home, makes volume sliding effortless, cleans up PipeWire device names, and polishes Ctrl+K Calendar scheduling and EPUB cover detection.",
    highlights: [
      "Dramatic New Necrons Backdrops & Ultrawide Scrims: Necrons now feature stepped Tomb World pyramids, blazing Gauss pyres, and a looming Triarch death-mask pylon, while all four flagship skins use radial scrims that keep center cards crisp and let the outer flanks shine on wide monitors.",
      "Clickable Rotational Faction Decrees: each flagship faction now carries 20 grimdark quotes, decrees, and demands on the Home header with a subtle cycle button to summon the next line anytime.",
      "Effortless Volume Sliding & Friendlier PipeWire Names: dragging the system volume slider stays locked smoothly even if your pointer drifts above or below the bar, and raw PipeWire ALSA/EasyEffects names now display cleanly.",
      "Instant Ctrl+K Calendar Refresh & Smarter Parsing: adding a Calendar event from Ctrl+K updates the Calendar immediately without switching rooms, trims trailing 'at'/'on' words cleanly, and stops bare 3-letter words like 'Sun Tzu' from hijacking search.",
      "Automatic EPUB Cover Detection: importing an EPUB without cover metadata now falls back to the first page's cover image automatically, matching PDFs.",
    ],
    technicalNote:
      "Rebuilds SystemVolumeSlider with a 24px vertical hit-zone and full-window pointermove tracking; adds valdorian:calendar-changed live sync, EPUB spine-0 DOMParser cover fallback, and closes Forgejo #97.",
  },
  {
    version: "0.10.0",
    headline: "Flagship Warhammer 40K Faction Skins, Custodes Polish & Everyday Ergonomics",
    summary:
      "Transforms Valdorian Desk when switching between flagship Warhammer 40K themes—adding full Necrons, Adeptus Sororitas, and Dark Angels skins alongside a polished Adeptus Custodes—plus smoother audio controls, smarter Ctrl+K scheduling, cleaner Settings, and a rock-solid zoomed EPUB reader.",
    highlights: [
      "Four Full Flagship Faction Skins: switch between Adeptus Custodes, Necrons, Adeptus Sororitas, and Dark Angels in Themes to transform the entire workspace with custom Light & Dark atmospheric backdrops, unique panel geometry, bespoke sidebar crests and room icons, custom controls, card bookmarks, subtle watermarks, optional daily epigraphs, and 4 sub-faction variants each (remembered per faction).",
      "Adeptus Custodes Polish & Live Themes Preview: sharpened Light-mode gold contrast and ultrawide readability, restored Auramite card borders and sheen on Boards, extended Custodes craft to the Status Bar, Ctrl+K, Field Manual, Focus Audio Deck, Conclave Council, and Calendar, and added a Live Faction Preview Card in Themes.",
      "Cleaner Settings & Preferences: Account & Security now sits right at the top of Settings, Updates & Rollback lives under System, and Preferences uses neat card groups with theme-matched buttons.",
      "Smoother Focus Audio & PipeWire Controls: Ambient Mixer now sits in its own matching card, the system volume slider glides smoothly without jumping mid-drag, and PipeWire speaker/microphone names are easier to read.",
      "Smarter Ctrl+K Calendar Scheduling & Zoomed EPUB Fix: type a natural date or time directly in Ctrl+K (like 'Dentist tomorrow 2pm') to schedule a Calendar event without needing '+', and read EPUB books in 2-page spread cleanly at any zoom level.",
    ],
    technicalNote:
      "Introduces declarative Faction Skin Manifests (src/faction/registry.ts + packs/*) with 32 WCAG AA-verified Light/Dark palettes (256 contrast pairs), 6 metadata-stripped WebP backdrops, portaled CommandPalette, guarded EPUB ResizeObserver, unmount-safe SystemVolumeSlider, and Forgejo #91 polish fixes.",
  },
  {
    version: "0.9.0",
    headline: "Ultrawide Studio, Global Zoom, Desk Field Manual & Faster Browsing",
    summary:
      "Makes Valdorian Desk smoother on large and high-DPI displays, adds an interactive built-in handbook, and brings everyday speed-ups across Focus, Calendar, Boards, Lyceum, Library, and Home.",
    highlights: [
      "Faster, rock-solid Docked Browser: Research Browser and Calibre-Web now stay aligned at any zoom level, remember whether you prefer docked or popped-out windows, and run at full GPU speed by default (with an optional Linux Compatibility Mode switch in Settings → Diagnostics).",
      "Global App Zoom (80%–150%) & Ultrawide Studio Mode: scale the entire Desk comfortably with Ctrl+=, Ctrl+-, and Ctrl+0 (or the bottom status bar pill), and turn on Ultrawide Studio Mode in Settings → Preferences to use wide monitors with a 3-column Home layout and spacious rooms.",
      "System Audio Picker & Dictation Companion: choose which speakers or headphones Desk controls in Focus and the status bar on Linux PipeWire, and check detected voice dictation tools (Superwhisper or Voxtype) in Settings → Preferences.",
      "Built-in Desk Field Manual (F1): open a searchable, plain-language handbook for every room directly from the sidebar, with automatic 'What's New' badges and full Release History.",
      "Calendar Timed Blocks, Mini-Month Dots & Ctrl+K Capture: give events a duration (30m to 3h) to see proportional time blocks in Week and Day views, spot busy days with dots on the mini calendar, and capture either a Board Card or Calendar Event straight from Ctrl+K (+ ...).",
      "Daily-Driver Power-Ups: group target boards by Board Group when transferring cards, auto-pair [ and [[ wiki-links and drag-reorder Outline headings in Lyceum, read PDFs in a Two-Page Spread with a Table of Contents drawer in Library, drag-reorder Focus lines, and complete or bump priorities right on Home.",
    ],
    technicalNote:
      "SQLite schema v38 adds validated duration_minutes (1..=1440) to calendar_events with opaque E2EE sync support; Linux GPU DMA-BUF rendering is now enabled by default unless <app_data_dir>/disable_dmabuf is opted in; Desk MCP expands to 85 tools with reorder_focus_lines and Calendar durations.",
  },
  {
    version: "0.8.1",
    headline: "Clean Startup Fix & Daily-Driver Upgrades",
    summary:
      "Fixes a startup crash when Desk MCP is enabled on launch and bundles all of the Phase 12 browser, sync, and board improvements.",
    highlights: [
      "Reliable launch with Desk MCP enabled: Valdorian Desk now starts cleanly even when your local AI agent server is turned on at boot.",
      "Docked Browser alignment on Linux: fixed fractional-scaling offsets so the built-in Research Browser and Calibre-Web sit squarely inside their pane and recover automatically if a web page crashes.",
      "Smoother Sync across updates: if a newer Desk adds a new record type before you update your self-hosted sync server, Desk holds only that new type aside with a clear amber notice while everything else keeps syncing normally.",
      "Boards, Chat & Room upgrades: visual Edit Columns & template merge modal, Transfer Card Between Boards, Recently Touched Cards rail, Per-Column Sort, Host-grouped Chat agents, Home Next-Up & Scratchpad, Focus time estimates, Calendar quick-add, and Lyceum word goals.",
    ],
    technicalNote:
      "Enters Tauri's Tokio runtime before binding Desk MCP TCP sockets during synchronous setup(); adds opaque entity_type validation in valdorian-sync and fail-closed MCP trust policy loading.",
  },
  {
    version: "0.8.0",
    headline: "Docked Browser Alignment, Resilient Sync & Board Power-Ups",
    summary:
      "Improves Linux docked browser stability and sync compatibility while making Boards, Chat, Home, Focus, Calendar, and Lyceum faster to navigate every day.",
    highlights: [
      "Docked Browser alignment & recovery: embedded browser panes stay lined up cleanly on scaled Linux desktops and reload gracefully if a web tab freezes.",
      "Resilient Sync: updates to Valdorian Desk no longer stall sync against older self-hosted sync servers — unsupported item types wait safely while the rest of your workspace stays in sync.",
      "Boards & Chat upgrades: Edit Columns modal with live board preview and template merging, Transfer Card Between Boards, Recently Touched Cards rail, Per-Column Sort, remembered room layouts, and Chat agents neatly grouped by host.",
      "Everyday polish: Home Next-Up countdown and Pinned Scratchpad, Focus session estimates and one-click Play, Calendar natural-language quick-add, and Lyceum per-note word goals with live writing pace.",
    ],
    technicalNote:
      "Viewport-to-container bounds calibration for docked WebKitGTK child webviews, batch-partitioned sync outbox handling, and portaled update offer dialog.",
  },
  {
    version: "0.7.0",
    headline: "Command Palette, Cross-Room Links & Active Study Studio",
    summary:
      "Connects every room in Valdorian Desk with fast keyboard navigation, cross-room links, and structured thinking and reading tools.",
    highlights: [
      "Global Command Palette (Ctrl+K): jump to any card, note, book, or room, run quick actions (> start focus, > teach back, > weekly digest), or capture tasks with + natural-language phrasing.",
      "Fast keyboard navigation & cross-room links: move anywhere with g + letter chords (? shows shortcuts), link cards, books, and notes together with [[...]] backlinks, switch Workspace Modes, and undo actions with Ctrl+Z.",
      "Deep thinking in Lyceum: Axiom Canvas and Decision Journal templates, 5 Philosophical Lenses, and Feynman Teach-Back mode to test your understanding from memory.",
      "Active reading & recall in Library: Adlerian Reading Coach, one-click Quote-to-Lyceum, clickable audiobook timestamps (Alt+B), multi-book Syntopical Roundtable, and spaced-repetition Mastery Drills synced across devices.",
      "Multi-agent Conclave & controls: ask multiple Hermes agents to critique in parallel, set per-agent MCP permissions, and review daily Focus timelines and Weekly Synthesis digests.",
    ],
    technicalNote:
      "Adds FSRS 4-rung mastery scheduling, cryptographic SHA-256 per-agent MCP trust tiers with local SQLite telemetry, and sanitized Rust panic diagnostics.",
  },
  {
    version: "0.6.0",
    headline: "Built-in Research Browser, Vault Watcher & Persistent Audio",
    summary:
      "Brings web research directly inside Lyceum, adds persistent audiobooks and ambient soundscapes, and upgrades the Focus timer and status bar.",
    highlights: [
      "Built-in Research Browser & Calibre-Web: browse reference pages side by side with your notes in Lyceum, clip citations straight into your draft, or pop the browser into its own window.",
      "Live Markdown Vaults: mount local Markdown or Obsidian folders with automatic live refresh, draggable split panes, clickable task checkboxes, and automatic book cover extraction.",
      "Persistent Audiobook & Ambient Soundscape Mixer: listen to local audiobooks across any room, blend 6 ambient sound layers with Auto-Duck, and control playback from the bottom status bar.",
      "Focus & Calendar upgrades: auto-cycling Pomodoro sessions, Flow Stopwatch, an unscheduled Board Cards tray in Calendar for quick time-blocking, and an in-app Diagnostics viewer.",
    ],
    technicalNote:
      "Streams local audiobooks over the main-webview-gated desk-audio:// protocol and watches mounted vaults via notify-debouncer.",
  },
  {
    version: "0.5.0",
    headline: "Multi-Assignee Boards & Live Agent Kanban Mirroring",
    summary:
      "Turns Boards into a shared command surface for both people and Hermes AI agents.",
    highlights: [
      "Up to 5 co-assignees per card: assign cards to any combination of your registered Hermes agents and custom people or roles.",
      "Live agent Kanban mirroring: let Hermes agents keep external task lists mirrored onto a Valdorian Desk board automatically.",
      "Faster card triage: check off checklist items right on the board preview, pin any card to Focus in one click, and focus on a single column at a time.",
    ],
    technicalNote:
      "Adds board_assignees and card_assignees tables, upsert_mirrored_card and sync_kanban_snapshot MCP verbs, and atomic drag-priority updates.",
  },
  {
    version: "0.4.0",
    headline: "Board Templates, Quick Composer & Linux Stability",
    summary:
      "Makes creating boards and capturing cards faster while smoothing out Linux Wayland rendering.",
    highlights: [
      "8 built-in Board Templates: spin up Kanban, Sprint, Research, or Writing boards in one click, and save your own custom templates.",
      "Faster card entry: add cards directly at the top of any column and reorder board groups with smooth pointer dragging.",
      "Wider Focus studio & Linux polish: expanded 3-column Focus layout and fixed column renaming on Linux WebKitGTK.",
    ],
    technicalNote:
      "Includes Hermes profile 404 auto-reverification and signed Linux AppImage release pipeline improvements.",
  },
  {
    version: "0.3.0",
    headline: "Agent Drawer, Tool Approvals & Encrypted Self-Hosted Sync",
    summary:
      "Brings full Hermes AI conversations right beside your work and introduces optional end-to-end encrypted sync between your devices.",
    highlights: [
      "Rich Agent Conversations: view collapsible thinking steps and tool calls, approve sensitive actions right inline, stop runs anytime, and queue follow-up messages.",
      "Slide-over Agent Drawer: keep an AI helper pinned beside you as you switch rooms, or let it follow your current room automatically.",
      "End-to-End Encrypted Sync & Local App Lock: sync your Desk across machines through your own sync server using a Recovery Key, and lock the app with a local passcode.",
    ],
    technicalNote:
      "Client-side XChaCha20-Poly1305 AEAD envelope encryption with Argon2id key derivation and OS keychain recovery-key storage.",
  },
];

export function normalizeVersionTag(version: string | null | undefined): string {
  if (!version) return "";
  return version.trim().replace(/^v/i, "");
}

export function findReleaseHighlight(version: string | null | undefined): ReleaseHighlight | null {
  const normalized = normalizeVersionTag(version);
  if (!normalized) return null;
  return (
    RELEASE_HIGHLIGHTS.find((entry) => normalizeVersionTag(entry.version) === normalized) ?? null
  );
}

export function findPreviousCatalogHighlight(
  currentVersion: string | null | undefined,
  recordedPreviousVersion: string | null | undefined,
): ReleaseHighlight | null {
  const recorded = findReleaseHighlight(recordedPreviousVersion);
  const normalizedCurrent = normalizeVersionTag(currentVersion);
  if (recorded && normalizeVersionTag(recorded.version) !== normalizedCurrent) {
    return recorded;
  }
  const idx = RELEASE_HIGHLIGHTS.findIndex(
    (entry) => normalizeVersionTag(entry.version) === normalizedCurrent,
  );
  if (idx >= 0 && idx + 1 < RELEASE_HIGHLIGHTS.length) {
    return RELEASE_HIGHLIGHTS[idx + 1] ?? null;
  }
  return RELEASE_HIGHLIGHTS[1] ?? null;
}

export function trackInstalledVersion(
  currentVersion: string | null | undefined,
  storage: Storage | null = typeof localStorage !== "undefined" ? localStorage : null,
): string | null {
  const normalized = normalizeVersionTag(currentVersion);
  if (!normalized || !storage) return null;
  try {
    const lastSeen = normalizeVersionTag(storage.getItem(LAST_SEEN_VERSION_KEY));
    if (lastSeen && lastSeen !== normalized) {
      storage.setItem(PREVIOUS_VERSION_KEY, lastSeen);
    }
    storage.setItem(LAST_SEEN_VERSION_KEY, normalized);
    const prev = normalizeVersionTag(storage.getItem(PREVIOUS_VERSION_KEY));
    return prev && prev !== normalized ? prev : null;
  } catch {
    return null;
  }
}

export function formatReleaseHighlightMarkdown(entry: ReleaseHighlight | null): string {
  if (!entry) return "";
  const lines = [
    `### ${entry.headline}`,
    "",
    entry.summary,
    "",
    ...entry.highlights.map((item) => `- ${item}`),
  ];
  return lines.join("\n");
}
