export interface ReleaseHighlight {
  version: string;
  headline: string;
  summary: string;
  highlights: string[];
}

const LAST_SEEN_VERSION_KEY = "desk-last-seen-version";
const PREVIOUS_VERSION_KEY = "desk-previous-version";

export const RELEASE_HIGHLIGHTS: readonly ReleaseHighlight[] = [
  {
    version: "0.8.1",
    headline: "Startup Hotfix + Hyprland Docked Browser, Opaque Sync & Daily-Driver Ergonomics",
    summary:
      "Fixes a startup Tokio runtime panic when Desk MCP initializes on boot, and delivers the full Phase 12 Hyprland browser, opaque sync, and ergonomics upgrade.",
    highlights: [
      "Startup Hotfix: enters Tauri's Tokio runtime before binding Desk MCP sockets on boot so Valdorian Desk launches cleanly when Desk MCP is enabled.",
      "Hyprland / Linux Docked Browser Fix: self-calibrating viewport-to-container dock bounds (eliminating 0.8x fractional-scaling offset), NVIDIA-gated WEBKIT_DISABLE_DMABUF_RENDERER=1 crash mitigation, and shared auto-reload recovery across all child & companion webviews.",
      "Sync Forward-Compatibility: opaque entity_type validation on valdorian-sync plus resilient batch partitioning and plain-language amber 'held' notices in Desk so older sync servers never stall your workspace on an app update.",
      "Boards, Chat & Daily-Driver Power-Ups: Edit Columns modal with live visual preview, Transfer Card Between Boards, persistent Room UI State, Recently Touched Rail, Per-Column Sort, Host-grouped + sorted Chat agents, Home Next-Up & Scratchpad, Focus estimates + Play, Calendar NL Quick-Add, and Lyceum word goals.",
    ],
  },
  {
    version: "0.8.0",
    headline: "Hyprland Docked Browser Fix, Opaque Sync & Daily-Driver Ergonomics",
    summary:
      "Hardens Linux/Hyprland docked browsers and sync forward-compatibility while upgrading Boards, Chat, Home, Focus, Calendar, and Lyceum.",
    highlights: [
      "Hyprland / Linux Docked Browser Fix: self-calibrating viewport-to-container dock bounds (eliminating 0.8x fractional-scaling offset), NVIDIA-gated WEBKIT_DISABLE_DMABUF_RENDERER=1 crash mitigation, and shared auto-reload recovery across all child & companion webviews.",
      "Sync Forward-Compatibility: opaque entity_type validation on valdorian-sync plus resilient batch partitioning and plain-language amber 'held' notices in Desk so older sync servers never stall your workspace on an app update.",
      "Boards & Chat Upgrades: Edit Columns & Insert Template modal with live visual preview + arrow/drag reorder, Transfer Card Between Boards (UI + Desk MCP), persistent Room UI State, Recently Touched Cards rail, Per-Column Sort, non-clobbering Card Type Switch, auto-growing description boxes, collapsible Assignee categories, and Host-grouped + sorted Chat agents.",
      "Daily-Driver Power-Ups: Home Smart Next-Up countdown & Pinned Scratchpad (Promote to Card / Draft), Focus sitting estimates + direct Play, Calendar natural-language quick-add, Lyceum per-draft word goals & live wpm pace meter, fail-closed MCP trust, and portaled Update Offer modal.",
    ],
  },
  {
    version: "0.7.0",
    headline: "Desk OS Command Layer, First Principles & Adler Mastery Engine",
    summary:
      "Turns Valdorian Desk into an interconnected command center and active learning studio across every room.",
    highlights: [
      "Global Ctrl+K Command Palette with fuzzy entity jump, slash actions (> start focus, > teach back, > weekly digest), and + natural-language quick-capture.",
      "Chord navigation (g h/f/b/c/l/r/t/s, ? cheat sheet), cross-room [[card:#id]] / [[book:id]] / [[note:path]] links with backlinks, Workspace Modes, Vox Bell inbox, Focus Quiet Mode, and unified Ctrl+Z undo.",
      "First Principles Axiom Stripper & Decision Journal templates, 5 Philosophical Lenses + Socratic Stripping Margin Cards, and Feynman Teach-Back Scorecard in Lyceum.",
      "Adlerian Reading Coach with Rule 11–15 Fair Criticism Guard, Quote-to-Lyceum, clickable Audiobook [mm:ss] bookmarks (Alt+B), Citation-Only Syntopical Roundtable, and 4-Rung FSRS Mastery Ladder synced across devices.",
      "Conclave Council parallel multi-agent critique + Synthesize Verdict, cryptographic Per-Agent MCP Trust Policy & Telemetry, Focus Daily Timeline + Shutdown Ritual + Weekly Synthesis Digest, and Rust panic diagnostics logging.",
    ],
  },
  {
    version: "0.6.0",
    headline: "In-App Docked Browser, Lyceum Vault Watcher & Weekend Readiness Audio/Status Bar",
    summary:
      "Brought the Research Browser directly inside Lyceum, added persistent audiobooks and multi-layer ambient audio, and polished every room for daily use.",
    highlights: [
      "Native in-app Docked Browser in Lyceum (Grokipedia default, Quick-Bookmarks, Clip-to-Note, Pop Out / Re-dock) and Calibre-Web controls in Library.",
      "Live Lyceum Vault Watcher, draggable multi-pane splits, interactive CodeMirror task checkboxes, and automatic EPUB/PDF cover extraction.",
      "Persistent Audiobook Deck streaming local audio over desk-audio://, 6-layer Ambient Mixer with Auto-Duck and local loop support, and upgraded Desk Status Bar.",
      "Auto-cycling Focus Pomodoro, Flow Stopwatch, Calendar Unscheduled Board Cards time-blocking tray, Model Switcher, and hardened Diagnostics viewer.",
    ],
  },
  {
    version: "0.5.0",
    headline: "Boards Command Center, Multi-Assignees & Live Hermes Kanban Mirroring",
    summary:
      "Upgraded Boards into a real-time multi-agent orchestration surface with dynamic assignees and live mirroring.",
    highlights: [
      "Dynamic multi-assignee roster (up to 5 co-assignees per card), auto-populated from registered Hermes agents plus custom assignees.",
      "Live Hermes Kanban mirroring (upsert & snapshot sync), interactive checklist toggles on card previews, 1-click Pin to Focus, and Column Focus Mode.",
      "Smoother group dragging and atomic drag-sync priority ordering.",
    ],
  },
  {
    version: "0.4.0",
    headline: "Daily Driver Polish, Board Templates & WebKitGTK Hardening",
    summary:
      "Streamlined board creation, top-of-column card entry, and Linux Wayland/WebKitGTK responsiveness.",
    highlights: [
      "Board Template modal with 8 built-in presets, top-of-column quick card composer, and pointer-based group dragging.",
      "Wider 3-column Focus Vigil studio layout and WebKitGTK column rename-on-Enter crash fix.",
      "Hermes profile 404 auto-reverification and native Arch/Linux release pipeline improvements.",
    ],
  },
  {
    version: "0.3.0",
    headline: "Phase 5 Chat & Agent Drawer Harness + Self-Hosted E2EE Sync",
    summary:
      "Delivered the full Hermes agent harness inside Desk alongside end-to-end encrypted sync.",
    highlights: [
      "Persistent Turn Records with collapsible thinking traces, tool-call timelines, inline Hermes tool approvals, live Stop, and follow-up queuing.",
      "Pinned vs Follow Agent Drawer persistence across rooms and active-turn pill switcher.",
      "Self-hosted E2EE Sync Server setup guide, Recovery Key vault, and Local App Lock.",
    ],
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
