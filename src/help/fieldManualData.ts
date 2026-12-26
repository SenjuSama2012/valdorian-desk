import { normalizeVersionTag, RELEASE_HIGHLIGHTS } from "@/settings/releaseHighlights";

export type FieldManualSectionId =
  | "quick-start"
  | "whats-new"
  | "home"
  | "focus"
  | "boards"
  | "calendar"
  | "lyceum"
  | "library"
  | "chat-mcp"
  | "sync-security"
  | "dictation"
  | "shortcuts"
  | "release-history";

export type FieldManualContentSectionId = Exclude<
  FieldManualSectionId,
  "whats-new" | "release-history"
>;

export interface FieldManualSectionMeta {
  readonly id: FieldManualSectionId;
  readonly label: string;
  readonly description: string;
}

export interface FieldManualEntry {
  readonly id: string;
  readonly section: FieldManualContentSectionId;
  readonly title: string;
  readonly summary: string;
  readonly steps: readonly string[];
  readonly shortcut?: string;
  readonly mcpCapable?: boolean;
  readonly sinceVersion: string;
  readonly technicalNote?: string;
}

export const MAX_MANUAL_QUERY_LENGTH = 200;

export const CURRENT_FIELD_MANUAL_VERSION: string =
  RELEASE_HIGHLIGHTS[0]?.version ?? "0.9.0";

export const FIELD_MANUAL_SECTIONS: readonly FieldManualSectionMeta[] = [
  {
    id: "quick-start",
    label: "Quick Start",
    description: "Get comfortable moving around Valdorian Desk in under two minutes.",
  },
  {
    id: "whats-new",
    label: "What's New",
    description: "Every feature added in the active version of Valdorian Desk.",
  },
  {
    id: "home",
    label: "Home",
    description: "Your daily dashboard, Next-Up countdown, quick task triage, and scratchpad.",
  },
  {
    id: "focus",
    label: "Focus",
    description: "Deep-work timers, daily focus sheet, ambient soundscapes, and audio controls.",
  },
  {
    id: "boards",
    label: "Boards",
    description: "Multi-board Kanban, templates, co-assignees, transfers, and card history.",
  },
  {
    id: "calendar",
    label: "Calendar",
    description: "Month, Week, and Day schedules with timed event blocks and quick capture.",
  },
  {
    id: "lyceum",
    label: "Lyceum",
    description: "Multi-pane Markdown studio, local vaults, wiki-links, outlines, and research browser.",
  },
  {
    id: "library",
    label: "Library",
    description: "EPUB, PDF, and Markdown reading room with Adler coaching, audiobooks, and drills.",
  },
  {
    id: "chat-mcp",
    label: "Chat & Desk MCP",
    description: "Hermes AI agents, the slide-over Agent Drawer, Council critiques, and 89 MCP tools.",
  },
  {
    id: "sync-security",
    label: "Sync & Security",
    description: "Local-first storage, Local App Lock, self-hosted E2EE Sync, and Linux graphics options.",
  },
  {
    id: "dictation",
    label: "Dictation & Voice",
    description: "Using offline voice dictation companions like Superwhisper and Voxtype with Desk.",
  },
  {
    id: "shortcuts",
    label: "Shortcuts",
    description: "Keyboard shortcuts, chord navigation, zoom controls, and quick-capture tricks.",
  },
  {
    id: "release-history",
    label: "Release History",
    description: "Plain-language highlights for every Valdorian Desk release.",
  },
] as const;

const VALID_SECTION_IDS: ReadonlySet<string> = new Set(
  FIELD_MANUAL_SECTIONS.map((section) => section.id),
);

export function isFieldManualSectionId(value: unknown): value is FieldManualSectionId {
  return typeof value === "string" && VALID_SECTION_IDS.has(value);
}

export const FIELD_MANUAL_ENTRIES: readonly FieldManualEntry[] = [
  // Quick Start
  {
    id: "qs-mcp-ergonomics-and-audit",
    section: "quick-start",
    title: "Desk MCP Ergonomics, Audit Log & Non-Destructive Approvals",
    summary:
      "Give Hermes and external coding agents single-call workspace overviews, inspect every agent action in Settings, and defer approval prompts without accidentally denying them.",
    steps: [
      "Open Settings → Desk MCP to toggle Allow MCP Vault Read (off by default) if you want connected agents to search and read your mounted Lyceum vaults safely.",
      "Expand MCP Activity & Audit Log in Settings → Desk MCP to filter past agent actions by outcome or caller.",
      "When an MCP approval dialog pops up while you are typing, press Esc or click Decide Later to minimize it to the pulsing Desk Status Bar badge until you are ready to Approve or Deny.",
    ],
    sinceVersion: "0.12.0",
  },
  {
    id: "qs-workspace-continuity-and-roles",
    section: "quick-start",
    title: "Lyceum Tab Memory, Council Persistence & Library Agent Roles",
    summary:
      "Switch rooms freely without losing open Lyceum tabs, active Conclave Council debates, or your timed Focus task, and choose which Hermes agents power your Library study rail.",
    steps: [
      "Lyceum automatically restores your open tabs and split panes per vault or Desk Drafts when you return.",
      "Conclave Council debates keep streaming in the background across room switches with a Stop Run button and a 10-run session history.",
      "In Library's Adler Study Rail header, pick your preferred Study Coach and Research Assistant from your Hermes roster.",
    ],
    sinceVersion: "0.12.0",
  },
  {
    id: "qs-update-channels-and-recovery",
    section: "quick-start",
    title: "Stable vs. Nightly Update Channels & Crash Recovery",
    summary:
      "Choose whether to stay on calm Stable releases or test Nightly builds early, and get guided 1-click recovery if a crash ever occurs.",
    steps: [
      "Open Settings → Updates & Rollback to switch between Stable (Recommended) and Nightly (Early Access) anytime.",
      "If a Nightly build ever feels rough, switch back to Stable and click Check for Updates to safely roll back to the latest Stable release.",
      "If Desk or an embedded browser ever crashes, the Crash Reporter modal lets you copy a scrubbed issue report, jump straight to Diagnostics, or enable Linux Compatibility Mode in one click.",
    ],
    sinceVersion: "0.11.0",
  },
  {
    id: "qs-warm-browser-and-search-bar",
    section: "quick-start",
    title: "Warm In-App Browsers & Research Search Engine Bar",
    summary:
      "Search the web straight from the Lyceum Research Browser and switch rooms without losing your page or Calibre-Web session.",
    steps: [
      "In Lyceum's Research Browser, pick your preferred search engine (DuckDuckGo, Brave, Google, Startpage, Kagi, or Grokipedia) beside the address bar and type any search query or URL.",
      "Switch freely between rooms—your Research Browser and Calibre-Web stay warm in the background until you click Close, Lock Desk, or quit.",
      "In Library's Calibre-Web view, use Back, Forward, Home, and Reload right from the top bar while keeping the Adler Study Rail open.",
    ],
    sinceVersion: "0.11.0",
  },
  {
    id: "qs-flagship-faction-skins",
    section: "quick-start",
    title: "Flagship Faction Skins, Sub-Factions & Daily Epigraphs",
    summary:
      "Transform the entire Desk atmosphere with four handcrafted Full Faction Skins—Adeptus Custodes, Necrons, Adeptus Sororitas, and Dark Angels—each with Light & Dark backdrops and four sub-faction variants.",
    steps: [
      "Open Themes from the left sidebar to preview and pick any 'Full Skin' faction alongside Quiet palettes.",
      "Choose a sub-faction accent (Shield Host, Dynasty, Order Militant, or Wing)—Desk remembers your choice for each faction separately.",
      "Use the Daily Faction Epigraph switch in Themes to show or hide the quiet daily line on your Home header.",
    ],
    sinceVersion: "0.10.0",
    technicalNote:
      "Backed by declarative Faction Skin Manifests (src/faction/registry.ts) with 32 WCAG AA-verified palettes and zero-flash boot seeding in index.html.",
  },
  {
    id: "qs-natural-calendar-and-smooth-audio",
    section: "quick-start",
    title: "Natural Ctrl+K Calendar Scheduling, Smooth Audio & Clean Settings",
    summary:
      "Schedule events straight from Ctrl+K by typing a date or time, drag system volume smoothly without jitter, and find Account & Security right at the top of Settings.",
    steps: [
      "Press Ctrl+K and type a natural date or time (such as 'Dentist tomorrow 2pm' or 'cal: Standup Fri 10:00') to jump straight to Add Calendar Event—no '+' prefix needed.",
      "In Focus or the bottom status bar, drag the system volume slider smoothly and pick friendly-named PipeWire speakers.",
      "Open Settings to find Account & Security first under General, Updates & Rollback under System, and card-grouped Preferences.",
    ],
    shortcut: "Ctrl+K",
    sinceVersion: "0.10.0",
  },
  {
    id: "qs-rooms-and-command-palette",
    section: "quick-start",
    title: "Move around rooms and open anything with Ctrl+K",
    summary:
      "Valdorian Desk is organized into calm rooms along the left sidebar, and the Command Palette lets you jump anywhere or capture tasks without lifting your hands.",
    steps: [
      "Click any room in the sidebar (Home, Focus, Boards, Calendar, Library, Lyceum, or Chat) or press Ctrl+1 through Ctrl+7.",
      "Press Ctrl+K (Cmd+K on macOS) to search across cards, drafts, books, and rooms in one box.",
      "Type > in the Command Palette to run actions like starting a Focus timer, or type + followed by a task to capture a card or calendar event.",
      "Press ? anytime to view the quick keyboard shortcut sheet, or F1 to open this Field Manual.",
    ],
    shortcut: "Ctrl+K / F1",
    sinceVersion: "0.7.0",
  },
  {
    id: "qs-zoom-and-ultrawide",
    section: "quick-start",
    title: "Global App Zoom (80%–150%) & Ultrawide Studio Mode",
    summary:
      "Scale the entire interface comfortably for laptops, 4K screens, or super-ultrawide monitors without squinting or wasting screen width.",
    steps: [
      "Press Ctrl+= to zoom in, Ctrl+- to zoom out, and Ctrl+0 to return to 100%, or click the zoom pill in the bottom status bar.",
      "Open Settings → Preferences to fine-tune zoom between 80% and 150% in 5% steps.",
      "Turn on Ultrawide Studio Mode in Settings → Preferences on wide monitors (1536px+) to unlock wider room canvases, a 3-column Home layout, and automatic two-page PDF spreads.",
    ],
    shortcut: "Ctrl+= / Ctrl+- / Ctrl+0",
    sinceVersion: "0.9.0",
    technicalNote:
      "Uses native Tauri webview set_zoom() on desktop and recalibrates docked child webview bounds whenever zoom changes; layout width unlocks via data-desk-layout='ultrawide' at >=1536px.",
  },
  {
    id: "qs-field-manual-whats-new",
    section: "quick-start",
    title: "Using the Desk Field Manual & What's New",
    summary:
      "Every room guide lives right inside the app, with automatic NEW badges highlighting what landed in your current version.",
    steps: [
      "Open the Field Manual from the sidebar button above Themes & Settings, or press F1 anywhere outside a dialog.",
      "Type in the search box at the top to filter across every room guide by keyword, shortcut, or feature name.",
      "Check the What's New tab right below Quick Start to see every feature introduced in the current version, or visit Release History at the bottom for past updates.",
    ],
    shortcut: "F1",
    sinceVersion: "0.9.0",
  },

  // Home
  {
    id: "home-daily-overview",
    section: "home",
    title: "Smart Next-Up countdown & daily command view",
    summary:
      "Home brings your next scheduled item, today's focus queue, open board priorities, recent notes, and reading progress onto one clean canvas.",
    steps: [
      "Glance at Smart Next-Up to see your next timed calendar event or due board card with a live countdown.",
      "Click any board card, draft, or book tile to jump directly to that item in its room.",
      "Enable Ultrawide Studio Mode in Settings → Preferences to arrange Home into a spacious 3-column studio grid on wide screens.",
    ],
    shortcut: "g h",
    sinceVersion: "0.8.0",
  },
  {
    id: "home-inline-priority-quick-complete",
    section: "home",
    title: "Inline priority arrows & one-click completion on Home",
    summary:
      "Finish tasks or adjust what rises to the top without leaving Home — and undo mistakes immediately with Ctrl+Z.",
    steps: [
      "Click the checkmark next to any board task on Home to complete it immediately (repeating cards advance to their next date automatically).",
      "Press Ctrl+Z within 8 seconds if you completed a card by mistake to restore its exact previous state.",
      "Use the up and down priority arrows on a task row to bump urgent work higher or lower on the spot.",
    ],
    shortcut: "Ctrl+Z (undo)",
    sinceVersion: "0.9.0",
    technicalNote:
      "Recurring cards with a date restore their original card_date on undo via setBoardCardDate; priority swaps recalculate clean 1..=99 priorities even across ties or gaps.",
  },
  {
    id: "home-pinned-scratchpad",
    section: "home",
    title: "Pinned Scratchpad with Promote to Card or Draft",
    summary:
      "Jot down rough thoughts, phone numbers, or meeting fragments right on Home and turn them into real work later.",
    steps: [
      "Type freely in the Pinned Scratchpad card on Home — your text stays saved locally automatically.",
      "Click Promote to Card to send the scratchpad contents straight to any board and column.",
      "Click Promote to Draft to turn the note into a full Markdown draft in Lyceum.",
    ],
    sinceVersion: "0.8.0",
  },

  // Focus
  {
    id: "focus-timer-and-quiet-mode",
    section: "focus",
    title: "Focus Vigil timer, Pomodoro & Quiet Mode",
    summary:
      "Run structured Pomodoro cycles or an open-ended Flow Stopwatch with optional Zen Lock and quiet notifications while you work.",
    steps: [
      "Pick Pomodoro (auto-cycling work and break intervals) or Flow Stopwatch in Focus, or press Alt+T from any room to start or pause.",
      "When the timer starts, Focus Quiet Mode automatically silences non-urgent alerts until your session finishes.",
      "Turn on Zen Lock if you want the sidebar to tuck away automatically while a session is running.",
    ],
    shortcut: "Alt+T",
    sinceVersion: "0.7.0",
  },
  {
    id: "focus-drag-reorder-and-estimates",
    section: "focus",
    title: "Drag-reorder Focus lines & sitting estimates",
    summary:
      "Plan your day on the Focus Sheet with time estimates, drag tasks into the exact order you want to tackle them, and hit Play on any item.",
    steps: [
      "Add short lines to your Focus Sheet and attach sitting estimates so you can see how much work fits in your day.",
      "Drag Focus lines (or use the up/down arrow buttons) to reorder both your Focus Sheet and Today's Board Queue.",
      "Click Play beside a line or pinned board card to jump straight into a timed sitting.",
    ],
    mcpCapable: true,
    sinceVersion: "0.9.0",
    technicalNote:
      "Persisted via Store::reorder_focus_lines and exposed to Hermes through the reorder_focus_lines Desk MCP tool with automatic E2EE sync enqueuing.",
  },
  {
    id: "focus-ambient-audiobook-pipewire",
    section: "focus",
    title: "Ambient soundscapes, Audiobooks & PipeWire Audio Picker",
    summary:
      "Blend up to six ambient sound layers, listen to local audiobooks across every room, and choose which Linux audio output Desk controls.",
    steps: [
      "Mix ambient rain, library, fire, or custom local audio loops in Focus (with optional Auto-Duck when other audio plays).",
      "Control system media (Alt+Space) and audiobooks (Alt+Shift+Space) from the persistent bottom status bar.",
      "On Linux PipeWire, open the audio output picker in Focus or the status bar Media widget to choose your speakers, headphones, or DAC — Desk remembers your preferred device by name.",
    ],
    shortcut: "Alt+Space / Alt+Shift+Space",
    sinceVersion: "0.9.0",
    technicalNote:
      "Queries PipeWire nodes via bounded wpctl calls and validates sink targets strictly before adjusting volume or mute.",
  },

  // Boards
  {
    id: "boards-multi-board-and-templates",
    section: "boards",
    title: "Multi-board Kanban, Board Groups & Visual Column Editor",
    summary:
      "Organize separate projects into Board Groups, start from 8 built-in templates, and safely reshape columns without losing open or archived cards.",
    steps: [
      "Create boards inside Board Groups, right-click any board or group in the sidebar to rename, copy, paste, or delete, and drag groups to reorder them.",
      "Click Edit Columns on a board to preview columns visually, drag or use arrows to reorder them, or merge columns from a template.",
      "If you remove a column that still holds open or archived cards, Desk asks you to choose a destination column first so nothing is ever lost.",
    ],
    shortcut: "g b",
    mcpCapable: true,
    sinceVersion: "0.8.0",
  },
  {
    id: "boards-grouped-transfer",
    section: "boards",
    title: "Transfer cards between boards (grouped by Board Group)",
    summary:
      "Move a card cleanly to another board and column without retyping its description, checklist, or co-assignees.",
    steps: [
      "Click a card to open its preview pane and select Transfer.",
      "Pick a destination board from the dropdown — boards are organized neatly under their Board Group headings (with ungrouped boards at the bottom).",
      "Choose the target column and click Move Card; use the toast's Jump to Board link if you want to follow it immediately.",
    ],
    mcpCapable: true,
    sinceVersion: "0.9.0",
    technicalNote:
      "Uses move_board_card_to_board on both UI and Desk MCP, preserving co-assignees 1–5 and card history.",
  },
  {
    id: "boards-assignees-recurrence-mirroring",
    section: "boards",
    title: "Up to 5 co-assignees, recurrence & live Hermes mirroring",
    summary:
      "Assign cards to multiple people and Hermes agents at once, schedule repeating work, and let agents mirror external task lists onto a board.",
    steps: [
      "Open a card and pick up to 5 co-assignees from your registered Hermes agents and custom people or roles.",
      "Switch a card to Advanced mode to add a due date, time, reminder, or repeating cadence (daily, weekly, or monthly) and place it on Calendar.",
      "Drag cards across columns or assignee swimlanes, pin any card to Focus in one click, or inspect the card's append-only activity feed.",
    ],
    mcpCapable: true,
    sinceVersion: "0.5.0",
  },

  // Calendar
  {
    id: "calendar-timed-blocks-and-dots",
    section: "calendar",
    title: "Timed duration blocks, mini-month dots & Week/Day layout",
    summary:
      "Schedule events with realistic durations so your Week and Day columns show true proportional time blocks, plus spot busy dates at a glance.",
    steps: [
      "When creating or editing a Calendar event, pick a start time and a duration (30m, 1h, 1.5h, 2h, or 3h).",
      "Switch to Week or Day view to see timed blocks sized proportionally and laid out cleanly side by side when two items overlap.",
      "Check the mini-month calendar to see indicator dots on dates that hold scheduled events or dated board cards.",
    ],
    shortcut: "g c",
    mcpCapable: true,
    sinceVersion: "0.9.0",
    technicalNote:
      "Validated 1..=1440 minute duration_minutes stored in SQLite v38 and synced transparently across devices.",
  },
  {
    id: "calendar-quick-add-and-timeblocking",
    section: "calendar",
    title: "Natural-language Quick-Add & Ctrl+K Calendar capture",
    summary:
      "Type plain phrases like 'Dentist tomorrow 2pm' to schedule events in seconds, or drag unscheduled board cards onto a day.",
    steps: [
      "Use the quick-add box at the top of Calendar to type natural date and time phrases and add an event immediately.",
      "From any room, press Ctrl+K and type + followed by your note (for example, + Design review Fri 10am) to choose between Add Calendar Event or Create Board Card.",
      "Open the Unscheduled Board Cards tray in Calendar to slot backlog tasks onto specific days.",
    ],
    shortcut: "Ctrl+K then +",
    mcpCapable: true,
    sinceVersion: "0.9.0",
  },

  // Lyceum
  {
    id: "lyceum-editor-vaults-and-autopair",
    section: "lyceum",
    title: "Markdown Studio, local vaults & Obsidian [ / [[ auto-pairing",
    summary:
      "Write in Live Preview, Read, or Source mode across split panes, mount local Obsidian/Markdown vaults, and link notes effortlessly.",
    steps: [
      "Press [ outside code blocks to auto-pair [], then press [ a second time to create [[|]] and open the wiki-link picker immediately.",
      "Pick any draft or vault note from the popup to insert a clean [[Note Title]] link (with automatic backlinks in the right inspector).",
      "Mount local Markdown or Obsidian folders from the left sidebar — live file watching keeps notes updated while preserving YAML frontmatter.",
      "Set a per-note Word Goal using the target pill in the editor footer to track completion percentage and live words-per-minute pace.",
    ],
    shortcut: "g l / Ctrl+O",
    mcpCapable: true,
    sinceVersion: "0.9.0",
    technicalNote:
      "CodeMirror inputHandler skips fenced code blocks and inline backticks, and consumes up to 2 trailing ] characters when completing a wiki-link.",
  },
  {
    id: "lyceum-outline-drag-reorder",
    section: "lyceum",
    title: "Drag-reorder Outline headings & whole sections",
    summary:
      "Restructure long essays, specs, or research notes by dragging headings in the right-hand Outline — nested subsections move right along with them.",
    steps: [
      "Open the Outline tab in Lyceum's right inspector rail.",
      "Drag any heading row onto another heading (or click its up/down arrow buttons) to move that entire Markdown section and its subheadings.",
      "Click a heading without dragging to jump straight to that line in the editor; read-only vault notes keep reordering disabled to protect locked files.",
    ],
    sinceVersion: "0.9.0",
  },
  {
    id: "lyceum-research-browser-and-thinking-tools",
    section: "lyceum",
    title: "Docked Research Browser, Lenses & Feynman Teach-Back",
    summary:
      "Keep web sources right beside your draft, clip citations in one click, and sharpen ideas with Axiom Canvas and Teach-Back veiling.",
    steps: [
      "Toggle the Research Browser from Lyceum's toolbar to browse docked beside your notes, clip citations at the cursor, or pop it out into its own window (Desk remembers your preference).",
      "Switch the right inspector to Lenses for First Principles Axiom Canvas, Decision Journal templates, and 5 Philosophical Lenses.",
      "Switch to Teach to veil your note prose and explain the topic from memory with a Feynman Teach-Back scorecard.",
    ],
    sinceVersion: "0.9.0",
  },

  // Library
  {
    id: "library-pdf-spread-and-outline",
    section: "library",
    title: "PDF Two-Page Spread & Table of Contents drawer",
    summary:
      "Read long PDFs like an open book on wide monitors and jump directly to chapters with the built-in Table of Contents drawer.",
    steps: [
      "Open any local PDF in Library and toggle Two-Page Spread (automatically defaulted on when Ultrawide Studio Mode is enabled).",
      "Use Fit Width to scale both pages cleanly side by side, and highlight passages on either the left or right page.",
      "Click the Outline / Table of Contents button to open the collapsible chapter drawer (press Escape to close it anytime).",
    ],
    shortcut: "g r",
    sinceVersion: "0.9.0",
    technicalNote:
      "Renders dual pages with independent cancellable pdfjs RenderTasks and traverses PDF outlines with depth/item bounds while ignoring external URLs.",
  },
  {
    id: "library-adler-audiobooks-mastery",
    section: "library",
    title: "Adler Reading Coach, Audiobooks & FSRS Mastery Drills",
    summary:
      "Turn passive reading into lasting recall with structured notes, timestamped audiobook bookmarks, Quote-to-Lyceum, and spaced-repetition drills.",
    steps: [
      "Import local EPUB, PDF, or Markdown books (or connect your optional Calibre-Web shelf in Settings) and capture highlights and notes in the Adler rail.",
      "Attach a local audiobook to any book and press Alt+B while listening to drop clickable [mm:ss] timestamp bookmarks.",
      "Send key passages straight to Lyceum with Quote-to-Lyceum, compare authors in the Syntopical Roundtable, or review your Mastery Ladder flashcards.",
    ],
    shortcut: "Alt+B",
    mcpCapable: true,
    sinceVersion: "0.7.0",
  },

  // Chat & Desk MCP
  {
    id: "chat-conclave-and-drawer",
    section: "chat-mcp",
    title: "Conclave Chat, Slide-Over Agent Drawer & Council",
    summary:
      "Talk to your self-hosted Hermes AI agents in full-screen Conclave or keep the Agent Drawer open beside any room.",
    steps: [
      "Press Ctrl+J (or click Agents in the top bar) from any room to slide open the Agent Drawer — pin it to stay put or let it follow your current room.",
      "Agents in Chat are organized cleanly by host so homelab, local, and remote gateways stay easy to scan.",
      "Review collapsible thinking traces and tool calls inline, approve or deny sensitive tool actions right inside the message, or launch a multi-agent Council critique.",
    ],
    shortcut: "Ctrl+J / g t",
    sinceVersion: "0.8.0",
  },
  {
    id: "chat-desk-mcp-setup",
    section: "chat-mcp",
    title: "Embedded Desk MCP (89 tools) & Per-Agent Trust Tiers",
    summary:
      "Let your Hermes agents read and update Boards, Calendar, Focus, Lyceum, Library, and Conclave safely over localhost or your private mesh VPN.",
    steps: [
      "Open Settings → Desk MCP to connect a local Hermes instance in 1 click, or generate a 5-minute single-use Quick Connect code for a remote Tailscale/NetBird agent.",
      "Choose a global trust tier (Standard, Boards & Calendar Only, or Read-Only) or issue per-agent scoped tokens with least-privilege permissions.",
      "Every destructive delete action still pops up an in-app approval dialog before anything is removed.",
    ],
    mcpCapable: true,
    sinceVersion: "0.9.0",
    technicalNote:
      "Binds strictly to 127.0.0.1 and an optional single Tailscale/NetBird IP (never 0.0.0.0); per-agent tokens are stored as SHA-256 digests only.",
  },

  // Sync & Security
  {
    id: "sync-e2ee-and-app-lock",
    section: "sync-security",
    title: "Local-first storage, Local App Lock & Self-Hosted E2EE Sync",
    summary:
      "Your data stays on your machine first, locks behind an optional local passcode, and syncs across your devices with end-to-end encryption.",
    steps: [
      "Enable Local App Lock in Settings → Security to require a passcode on launch or whenever you click Lock Desk in the sidebar.",
      "To sync across multiple computers, connect to your own valdorian-sync server in Settings → Sync and back up your Recovery Key safely.",
      "If Desk updates before your sync server does, any newer record types wait safely in the outbox with an amber notice while everything else keeps syncing.",
    ],
    sinceVersion: "0.8.0",
    technicalNote:
      "Sync envelopes are encrypted client-side before leaving the device; the sync server validates opaque envelope syntax and quotas without an entity allow-list.",
  },
  {
    id: "sync-linux-gpu-compat-mode",
    section: "sync-security",
    title: "Linux Graphics Mode (Wayland, Hybrid Laptops & Low-FX Fallback)",
    summary:
      "Linux desktops get full GPU speed by default, hybrid AMD/Intel + NVIDIA laptops automatically use fast XWayland GPU mode to prevent silent Wayland freezes, and a 4-mode picker lets you switch anytime.",
    steps: [
      "Leave Linux Graphics Mode on Auto (Recommended): single-GPU desktops use native Wayland GPU DMA-BUF, while hybrid NVIDIA + AMD/Intel laptops automatically use XWayland GPU for full speed without freezing.",
      "Switch modes anytime in Settings → Diagnostics or from the Linux System Tray submenu (Auto, Wayland GPU, XWayland GPU, or Software Compatibility), then click Restart Desk Now.",
      "If you ever need Software Compatibility mode as a last resort, Desk automatically enables Low-FX mode (removing blur and heavy shadows) so CPU rendering stays responsive.",
    ],
    sinceVersion: "0.9.0",
    technicalNote:
      "Persists <app_data_dir>/linux_graphics_mode (0600, O_NOFOLLOW; migrates legacy disable_dmabuf), probes /sys/class/drm/card*/device/vendor in Auto mode, uses internal restart markers so app.restart() cleanly switches GDK_BACKEND / WEBKIT_DISABLE_DMABUF_RENDERER, and always respects explicit user environment overrides.",
  },

  // Dictation
  {
    id: "dictation-companion-overview",
    section: "dictation",
    title: "Voice dictation with Superwhisper & Voxtype",
    summary:
      "Dictate notes in Lyceum, cards in Boards, or prompts in Chat using your system's offline voice-to-text tool — zero cloud audio uploads required.",
    steps: [
      "Install an OS dictation companion such as Superwhisper or Voxtype on your machine (Valdorian Desk never runs or installs binaries behind your back).",
      "Open Settings → Preferences → Dictation & Voice to confirm whether Desk detects Superwhisper or Voxtype on your system PATH.",
      "Focus any text box in Lyceum, Boards, Home Scratchpad, or Chat and trigger your dictation shortcut — spoken text types straight into Desk.",
    ],
    sinceVersion: "0.9.0",
    technicalNote:
      "Read-only PATH inspection checks executable files named superwhisper or voxtype without executing them or exposing local filesystem paths.",
  },
  {
    id: "dictation-everyday-tips",
    section: "dictation",
    title: "Tips for clean voice capture in Valdorian Desk",
    summary:
      "Pair voice dictation with Quick Capture and Focus Quiet Mode for hands-free brainstorming.",
    steps: [
      "Press Ctrl+K, type +, and dictate a task or calendar appointment aloud to file it straight onto a Board or Calendar.",
      "Use Lyceum's Daily Note or Feynman Teach-Back panel to speak rough ideas quickly, then ask Hermes in the Agent Drawer to tighten or outline them.",
      "On Linux PipeWire, check the Focus or status bar audio picker if your microphone or playback device switches after plugging in headphones.",
    ],
    sinceVersion: "0.9.0",
  },

  // Shortcuts
  {
    id: "shortcuts-global-and-chords",
    section: "shortcuts",
    title: "Global shortcuts & two-key room chords",
    summary:
      "Navigate every room, overlay, and media control from the keyboard without reaching for the mouse.",
    steps: [
      "Global controls: Ctrl+K (Command Palette), F1 (Field Manual), ? (Shortcut Sheet), Ctrl+J (Agent Drawer), Ctrl+B (Sidebar), Ctrl+Z (Undo), Ctrl+, (Settings), Esc (close topmost layer).",
      "Room chords (press g then a letter within 1 second): g h (Home), g f (Focus), g b (Boards), g c (Calendar), g l (Lyceum), g r (Library), g t (Chat), g s (Settings).",
      "Zoom & Media: Ctrl+= / Ctrl+- / Ctrl+0 (Zoom), Alt+T (Focus timer), Alt+Space (System media), Alt+Shift+Space (Audiobook), Alt+B (Audiobook bookmark).",
    ],
    shortcut: "? / F1",
    sinceVersion: "0.9.0",
  },
];

export function resolveActiveManualVersion(runtimeVersion: string | null | undefined): string {
  const normalized = normalizeVersionTag(runtimeVersion);
  if (!normalized || normalized.includes("preview")) {
    return CURRENT_FIELD_MANUAL_VERSION;
  }
  return normalized;
}

export function isEntryNewInVersion(
  entry: Pick<FieldManualEntry, "sinceVersion">,
  currentVersion: string | null | undefined,
): boolean {
  const target = normalizeVersionTag(currentVersion);
  if (!target) {
    return false;
  }
  return normalizeVersionTag(entry.sinceVersion) === target;
}

export function getWhatsNewEntries(
  entries: readonly FieldManualEntry[],
  currentVersion: string | null | undefined,
): FieldManualEntry[] {
  const target = normalizeVersionTag(currentVersion);
  if (!target) {
    return [];
  }
  return entries.filter((entry) => normalizeVersionTag(entry.sinceVersion) === target);
}

export function sanitizeManualQuery(rawQuery: string): string {
  return rawQuery.slice(0, MAX_MANUAL_QUERY_LENGTH).trim();
}

export function filterManualEntries(
  entries: readonly FieldManualEntry[],
  query: string,
): FieldManualEntry[] {
  const clean = sanitizeManualQuery(query).toLowerCase();
  if (clean.length === 0) {
    return [...entries];
  }
  return entries.filter((entry) => {
    if (entry.title.toLowerCase().includes(clean)) return true;
    if (entry.summary.toLowerCase().includes(clean)) return true;
    if (entry.section.toLowerCase().includes(clean)) return true;
    if (entry.sinceVersion.toLowerCase().includes(clean)) return true;
    if (entry.shortcut && entry.shortcut.toLowerCase().includes(clean)) return true;
    if (entry.technicalNote && entry.technicalNote.toLowerCase().includes(clean)) return true;
    if (entry.mcpCapable && "mcp".includes(clean)) return true;
    return entry.steps.some((step) => step.toLowerCase().includes(clean));
  });
}
