# Spec: Library (`Athenaeum`) Two-Space Reconstruction

**Status:** Goldfish Review (Round 2)  
**Branch:** `feat/library-athenaeum-reconstruction`  
**Owner:** Valdorian Desk (`Athenaeum` — Custodes coat; `Library` — Quiet name)  
**Approved Design Decisions:** Touchpoint 1 (`1A, 2A, 3A, 4A, 5A, 6A`)

---

## 1. Architecture & Contracts

### 1.1 Two-Space Studio Flow (`Athenaeum Hall` ↔ `Reading Carrel`)
Library is refactored from the monolithic `src/Reader.tsx` skeleton into focused modules under `src/library/` plus two Rust modules under `src-tauri/src/`, preserving zero breaking changes to `core/src/db/` SQLite schema and zero new npm packages (`epubjs` `^0.3.93` and `pdfjs-dist` `6.5.438` are already installed).

- **Book Status Compatibility:** SQLite `books.status` continues using `"reading" | "queued" | "finished" | "reference"` (UI displays `"queued"` as **"To Read"** so existing books remain visible without migration).
- **Mandatory Non-Empty SQLite `location`:** Because `core/src/db/reader.rs` rejects empty `location` on `add_book_note` and `add_book_highlight`, any note or highlight saved without an explicit page/CFI defaults to `"Calibre-Web"` (in Calibre-Web mode) or `"General"` (otherwise).
- **Reference Book URL Validation:** Both Rust (`add_book_with_source`, `update_book`) and the frontend validate non-empty `source_url` to allow only `http://` and `https://` before storing or invoking `@tauri-apps/plugin-opener`.
- **Space 1 — `AthenaeumHall.tsx` (Bookshelf, Active Stack, Dossier & Syntopical View):**
  - **On-the-Desk Active Stack:** Displays up to 5 books sorted by `pinned` first, then `status === "reading"`, then `updated_at` desc. Each card shows a Pin/Unpin toggle, Adler Level badge, Pyramid Tier, reading progress `%`, 4-Questions completion dots, and 1-click **Resume in Carrel**.
  - **Shelf Grid / Catalog:** Filterable by `all | reading | queued ("To Read") | finished | reference`, searchable via `desk.searchLibrary(query)`, with top-bar actions: **Import Local Book** (`.epub`, `.pdf`, `.md` guarded by `deskBridge()`), **Add Reference Book**, and **Open Calibre-Web**.
  - **Book Dossier Panel:** Shows book metadata, `adler.description` (stored in `BookAdlerState`), Adler Level/Genre/Tier selectors, X-Ray summary, 4-Questions progress, Terms & Marks preview, **Open in Carrel**, **Export Dossier**, **Ask Raphael / Ask Luminous**, Edit, and Delete (`ConfirmDialog`).
  - **Light Syntopical Topic Board Tab:** Lazily fetches notes and highlights across all shelf books via batched `Promise.all` when the Syntopical tab is opened (zero new `Store` verbs). Extracts `#topic` tags from both `markMetas[key].topics` and inline `#tag` tokens in note/highlight text, grouping verbatim quotes side-by-side by book/author (no verdict field). Clicking **Export Syntopical Draft to Lyceum** creates a draft via `desk.saveDraftMeta(null, "Syntopical: #<topic>", markdown, "Syntopical", [topic, "syntopical"])`.
- **Space 2 — `ReadingCarrel.tsx` (Focused Split-Screen Study):**
  - **Basic ↔ Scholarly Toggle:** `Basic` hides the Study Rail for a centered reading column (`55ch–72ch` or 2-page EPUB spread on wide screens); `Scholarly` pins the collapsible `AdlerStudyRail` beside the book or Calibre-Web surface.
  - **Source Mode:** Switches between **Local Book** (`LocalBookViewer`) and **Calibre-Web** (embedded Tauri v2 child webview or companion window).
  - **Calibre-Web Pairing Bar:** Displays 1-click **Endpoint Switcher** (`Proxy` ↔ `LAN`), **Active Book Dossier** selector, **Settings** popover (`data-calibre-overlay="true"`), **Open in Companion Window** button (calls `calibreBrowserOpen(..., true)`), and **Close** control.

### 1.2 Authoritative Rust Sidecar (`src-tauri/src/library_adler.rs`)
Zero new SQLite tables or `Store` verbs are added. Structured Adler study metadata and Calibre-Web endpoint config live in `<app_data_dir>/library-adler.json`, managed by `LibraryAdlerStore` in Tauri state:

- **Wire Schema (`#[serde(rename_all = "camelCase", default)]` in Rust; matching TS interfaces in `src/desk/types.ts`):**
  - `LibraryAdlerSnapshot`: `{ schemaVersion: 1, calibre: CalibreConfig, books: Record<number, BookAdlerState> }`
  - `CalibreConfig`: `{ primaryUrl: string, lanUrl: string, activeEndpoint: "primary" | "lan" }` (user-configured `primaryUrl` and optional `lanUrl`, `activeEndpoint: "primary"`).
  - `BookAdlerState`: `{ pinned: boolean, description: string, adlerLevel: AdlerLevel, genre: BookGenre, pyramidTier: PyramidTier, lastLocation: string, progressPercent: number, xray: { classification: string, wholeSummary: string, skeletonOutline: string }, fourQuestions: { q1Whole: string, q2Detail: string, q3Truth: string, q4Significance: string, understoodClaimed: boolean, verdict: "" | "agree" | "disagree" | "suspend", criteria: CriticismCriterion[] }, terms: BookTerm[], arguments: BookArgument[], returnPins: ReturnPin[], sittings: ReadingSitting[], markMetas: Record<string, MarkMeta> }`.
  - **`markMetas` Keying:** Strictly prefixed `"highlight:<id>"` or `"note:<id>"` so independent SQLite autoincrement IDs never collide. `MarkMeta = { ink: MarkInk, role: MarkRole, synthesis: string, topics: string[] }`.
  - `LibraryExportResult`: `{ markdownPath: string, jsonPath: string | null, bytesWritten: number }`.
- **Concurrency, Integrity & Bounds:**
  - `LibraryAdlerStore` splits an in-memory `RwLock<CalibreConfig>` (never held across disk I/O so `on_navigation` never stalls) from a `Mutex<LibraryAdlerFile>` for persistence.
  - **Stage-Before-Commit:** Clone state, validate bounds (`book_id > 0`, `<= 5000` total books, `<= 500` terms, `<= 200` arguments, `<= 500` return pins, `<= 200` sittings, `<= 2000` mark metas, `<= 256 KiB` per book, `<= 32 MiB` total store), write atomically to a random dot-prefixed temp file (`rand` + `create_new(true)` + `sync_all()` + `rename`), and commit in-memory state *only after* disk persistence succeeds.
  - **Corrupt File Quarantine:** On startup, if an existing `library-adler.json` fails JSON parsing, rename/copy it to `library-adler.json.corrupt.<unix_ts>`, log via `DiagnosticsLog`, and initialize clean defaults rather than silently wiping user data.
  - **Authoritative Cleanup on Delete:** `delete_book` in `src-tauri/src/lib.rs` (and MCP delete handler) directly calls `LibraryAdlerStore::delete_book(id)` after SQLite deletion so orphaned metadata never leaks across row-ID reuse.
  - **Frontend Save Serialization:** `Reader.tsx` maintains a `latestAdlerRef` and per-book save queue so debounced `onPositionChange` updates never clobber concurrent Study Rail edits.
- **Tauri Commands & `DeskClient` / `previewAdapter.ts` Contracts:**
  1. `library_adler_load()` → `desk.libraryAdlerLoad(): Promise<LibraryAdlerSnapshot>` (preview: in-memory default snapshot).
  2. `library_adler_save_book(bookId, state)` → `desk.libraryAdlerSaveBook(bookId: number, state: BookAdlerState): Promise<BookAdlerState>` (Rust verifies `book_id > 0` and existence in `HostState`; preview: updates in-memory map).
  3. `library_adler_delete_book(bookId)` → `desk.libraryAdlerDeleteBook(bookId: number): Promise<void>` (preview: deletes from in-memory map).
  4. `library_calibre_save_config(primaryUrl, lanUrl, activeEndpoint)` → `desk.libraryCalibreSaveConfig(...): Promise<CalibreConfig>` (strictly validates `activeEndpoint` is `"primary" | "lan"`, non-empty primary or lan URL passes `validate_calibre_url`, updates `RwLock<CalibreConfig>` live; preview: updates in-memory config).
  5. `library_export_dossier_file(dirPath, fileStem, markdown, jsonPayload, overwrite)` → `desk.libraryExportDossierFile(...): Promise<LibraryExportResult>` (preview: rejects with desktop-only error; UI guards `@tauri-apps/plugin-dialog` with `deskBridge()`).
  6. `calibre_browser_open(url, x, y, width, height, forceWindow?)` → `desk.calibreBrowserOpen(...): Promise<ResearchBrowserMode>` (preview: `window.open` and returns `"external"`).
  7. `calibre_browser_bounds(x, y, width, height)` → `desk.calibreBrowserBounds(...): Promise<void>` (preview: no-op).
  8. `calibre_browser_set_visible(visible)` → `desk.calibreBrowserSetVisible(visible: boolean): Promise<void>` (preview: no-op).
  9. `calibre_browser_close()` → `desk.calibreBrowserClose(): Promise<void>` (preview: no-op).
- **Calibre URL Validation (`validate_calibre_url`):**
  - Allows only `http://` and `https://`.
  - Rejects embedded credentials (`!parsed.username().is_empty() || parsed.password().is_some()`).
  - Normalizes trailing dots on hostnames (`host.trim_end_matches('.')`) and rejects `localhost`, `*.localhost`, IPv4 loopback (`127.0.0.0/8`), unspecified (`0.0.0.0`), link-local (`169.254.0.0/16`), multicast/broadcast, IPv6 loopback (`::1`), unspecified (`::`), link-local (`fe80::/10`), multicast, and IPv4-mapped IPv6 loopback/unspecified/link-local (`[::ffff:127.0.0.1]`, `[::ffff:0.0.0.0]`, `[::ffff:169.254.x.x]`).
  - Explicitly allows public HTTPS/HTTP domains (`https://books.example.com/`), RFC 1918 LAN hosts, and RFC 6598 CGNAT VPN addresses.
- **Safe Explicit Folder Export (`library_export_dossier_file`):**
  - Validates `dir_path` via `fs::symlink_metadata` + `fs::canonicalize` as an existing non-symlink directory, AND rejects any `dir_path` equal to or inside `<app_data_dir>` or any mounted `VaultRegistry` root (enforcing *"never auto-write to app data or Obsidian vaults"* at the Rust boundary).
  - Strict allowlist stem sanitization: keeps ASCII alphanumeric, `-`, `_`, space (collapsed to `-`), strips leading `.` and `-`, truncates via `.chars().take(100)`, falls back to `"book-dossier"`.
  - Pre-validates **both** `.md` and optional `.json` target paths (rejecting symlinks and non-regular files) and combined payload `<= 5 MiB` before writing either file. If `overwrite == false` and target exists, appends `-2`, `-3`, … up to `-99` before writing atomically with random `create_new(true)` temp files.

### 1.3 Embedded Calibre-Web Child Webview (`src-tauri/src/calibre_browser.rs`)
- Uses Tauri v2 `Window::add_child` (`label = "library-calibre"`) with companion `WebviewWindowBuilder` fallback (`label = "library-calibre-window"`). Neither label receives Tauri IPC capabilities (external webviews cannot invoke host commands).
- When `force_window == Some(true)` (triggered by **Open in Companion Window**), closes `"library-calibre"` first before opening/focusing `"library-calibre-window"` so two webviews never run simultaneously.
- **Live Origin Allowlist:** `calibre_browser_open`, `on_navigation`, and `on_new_window` dynamically read `LibraryAdlerStore::calibre_config()` (`RwLock`) on every event and verify `(scheme, normalized_host, port_or_known_default())` matches either `primaryUrl` or `lanUrl` (allowing HTTP→HTTPS upgrade on the same configured host). `on_new_window` denies off-origin popups.
- **Event Hygiene:** Emits `"desk://calibre-url"` (`{ url: string }`) with userinfo stripped.
- **Occlusion & Bounds Guard:** `ReadingCarrel.tsx` tracks dock geometry via `ResizeObserver` + window `resize`, watches `document.body` via `MutationObserver` for `[role="dialog"], aside[aria-label="Agent Drawer"], [data-calibre-overlay="true"]` (covering modals, AgentDrawer, compact-mode Study Rail overlay, and Calibre Settings popover), and performs an immediate overlay check right after `calibreBrowserOpen` resolves. Calls `desk.calibreBrowserClose()` when leaving Calibre-Web mode or unmounting Library.

### 1.4 Upgraded Local Reader (`src/library/LocalBookViewer.tsx`)
- **EPUB Security & Ergonomics (`epubjs` `^0.3.93`):**
  - Renders with `allowScriptedContent: false`; enforces iframe `sandbox` excluding `allow-scripts` and `allow-top-navigation`; registers an `epubjs` content hook stripping `<script>` elements and inline `on*` handlers; intercepts `<a href>` clicks so internal spine links navigate cleanly while external `http(s)://` links open via validated `openUrl` and non-HTTP schemes are blocked.
  - Collapsible TOC drawer with highlight/pin density counts matched by spine `href`/CFI prefix.
  - Generates locations asynchronously (`book.locations.generate(1600)`) for accurate `%` progress; restores `adler.lastLocation` and emits debounced `onPositionChange(cfi, percent)`.
  - Typography comfort bar: Font Size (`14–24px`), Serif/Sans, Line Height / Margins, Paper (`auto`, `sepia`, `dark`), and `1-Page` vs `2-Page Spread` toggle (wide screens).
  - Keyboard `←`/`→` wired on both parent `window` (ignoring inputs) and `rendition.on("keydown", ...)` for iframe focus; `Alt+←` pops a 20-entry location back-stack (pushed on TOC/highlight/pin jumps).
  - Real iframe text selection (`rendition.on("selected", ...)` via typed narrowing helpers — zero `any`/`as`) snapshots `{ cfi, text }` into React state and opens a floating bar (**Save Quote**, **Mark Term**, **Ask Raphael**, **Ask Luminous**); after capture, clears iframe selection.
  - `jumpToLocation` navigates directly to any saved CFI.
- **PDF (`pdfjs-dist` `6.5.438`):**
  - Caches `PDFDocumentProxy` per `bytes` buffer (destroyed on `bytes` change/unmount) so paging/zooming never re-parses the PDF.
  - Cancels any in-flight `RenderTask` before starting a new render on page/zoom change.
  - Zoom controls (`75%`, `100%`, `125%`, `150%`, `200%`, `Fit`), page jump input, keyboard `←`/`→`, remembered `page:N` + `%` progress, and `jumpToLocation("page:N")`.
  - Renders selectable text spans from `page.getTextContent()` using React text nodes (never `innerHTML`) aligned over the canvas, feeding the same floating capture bar.
- **Markdown (`.md`):**
  - Enforces a `5 MiB` decode/render cap (showing a clear size notice above 5 MiB to prevent renderer freeze).
  - Adds opt-in `headingIds?: boolean` and `focusDim?: boolean` props to `src/markdown.tsx` (default `false` so `Writer.tsx` and `ChatMessageBody.tsx` are untouched) for TOC heading jump and Focus Dim reading ruler, plus text selection capture.

### 1.5 Surface-Level Adler Study Rail (`src/library/AdlerStudyRail.tsx`)
- **Top Strip:** Adler Level selector (`Elementary`, `Inspectional`, `Analytical`, `Syntopical`), Genre selector (`Philosophy`, `Practical`, `History`, `Science`, `Literature`, `General` — adapts labels via `genreLabels`), and **15-Min Inspectional X-Ray Timer** (Start/Pause/Reset + log to Sitting Log).
- **Warm-Up Banner:** Shown only when a prior Recall Note or unresolved Return Pin exists; dismissible per session.
- **4 Tabs:**
  1. **X-Ray & 4Q:** Book X-Ray (Classification, Whole in 2 Sentences, Skeleton Outline, Pyramid Tier) + Four-Questions (`Q1 Whole`, `Q2 Detail`, `Q3 Truth`, `Q4 Significance / Action`). **Rule 9 Gate:** Q3 verdict buttons (`Agree`, `Disagree`, `Suspend`) stay disabled until `understoodClaimed` is checked. Disagree/Suspend offers Four-Criteria tags (`Uninformed`, `Misinformed`, `Illogical`, `Incomplete`). Practical books include **Push to Focus** (`desk.addFocusLine`) and **Push to Board** (`desk.addBoardCard` + `setBoardCardDescription`) actions on Q4.
  2. **Marks:** Captures highlights & notes with Semantic Ink (`gold`/`indigo`/`amber`/`emerald`), Adler Role, Empty-Box Synthesis, `#topic` tags, 1-click **Paste Quote from Clipboard**, **Copy Citation**, click-to-jump, **Push to Focus / Board**, and **Ask Raphael / Ask Luminous**.
  3. **Terms & Args:** **Terms Glossary** (`Term → Meaning + Location`) and **Arguments Scratchpad** (`Premise → Conclusion` + *"Ask Raphael: Hidden premises?"*).
  4. **Pins & Sittings:** **Return Pins** (mark-to-return checklist with click-to-jump & resolve) + **1-Sentence Recall Check** + Quiet Sitting Log (date + minutes, zero gamified scores).

### 1.6 Raphael & Luminous Co-Study + Explicit Selective Export
- **Agent Targeting (`deskScope.tsx`, `Shell.tsx`, `AgentDrawer.tsx`):**
  - Extend `openAgentDrawer(initialPrompt?: string, options?: { preferredAgentName?: string })`.
  - When `preferredAgentName` is provided (e.g., `"Raphael"` or `"Luminous"`), `AgentDrawer` matches `agents` case-insensitively by `name` (exact or substring); if found, selects that agent for the session; if not configured in SQLite, keeps the active agent cleanly and pre-fills the prompt.
  - `AgentDrawer` remembers the user-selected Library agent in `localStorage` (`"desk-library-default-agent"`) when `pathname.startsWith("/library")` via `selectAgent`, without overwriting it on room navigation.
  - **Dual-Track Prompt Chips** (in `ReadingCarrel.tsx` / `AdlerStudyRail.tsx`, pre-filling the prompt so the user reviews before sending):
    - **Raphael (Socratic Tutor):** *Quiz me on Q1/Q2*, *Surface hidden premises*, *Steelman this claim*, *Challenge my objection*.
    - **Luminous (Wiki Librarian):** *Cross-reference my wiki*, *Check existing Term notes*, *Find contradicting sources*.
    - Zero "summarize chapter" shortcuts.
- **Selective Export Modal (`src/library/ExportDossierModal.tsx`):**
  - Checkboxes (`X-Ray`, `4Q`, `Terms`, `Arguments`, `Quotes`, `Notes`, `Return Pins`, `Include JSON bundle`).
  - Multi-line quotes prefix every line with `> ` to prevent Markdown/callout injection.
  - **Send to Lyceum Draft** (`desk.saveDraftMeta`) OR **Export to Chosen Folder** (`deskBridge()`-guarded `@tauri-apps/plugin-dialog` → `desk.libraryExportDossierFile`).

---

## 2. UI Surface Contract
- **Responsive Breakpoints:**
  - Desktop (`>= 1024px`): Athenaeum Hall displays multi-column shelf grid + side Dossier panel; Reading Carrel displays side-by-side book/Calibre surface + `360px` collapsible `AdlerStudyRail`.
  - Compact (`< 1024px` down to `<= 640px`): Single-column shelf; Reading Carrel renders the Study Rail as a toggleable overlay drawer (`absolute inset-y-0 right-0 z-20`, `data-calibre-overlay="true"`) with zero horizontal overflow.
- **Dual-Register Atmosphere:**
  - Quiet palettes: plain `Library` name, 1px borders, warm calm study surfaces.
  - Custodes paint: `Athenaeum` coat, `<FactionCorners paint={paint} />` on Hall cards and Study Rail, crimson cloth seals on Active Stack and Adler Level badges.
- **Accessibility & Standards:** Explicit `aria-label` on icon-only buttons; `role="dialog"` + `useDismissLayer` on modals; `docs/TYPESCRIPT.md` (zero `any`, zero overriding `as`, zero non-null `!`, zero `@ts-*`); Rust zero production `unwrap`/`expect` or `unsafe`.

---

## 3. Verification Plan
1. **Rust Unit Tests (`cargo test --manifest-path src-tauri/Cargo.toml`):**
   - `library_adler::tests`: atomic roundtrip load/save/delete, corrupt JSON quarantine backup, per-book bounds enforcement, `validate_calibre_url` (public HTTPS, RFC1918 LAN, NetBird CGNAT allowed; `file://`, `javascript:`, `localhost`, `localhost.`, `127.0.0.1`, `0.0.0.0`, `169.254.x.x`, `::1`, `fe80::1`, `[::ffff:127.0.0.1]`, and credentials rejected), `export_dossier_file` (stem sanitization, `<app_data_dir>` / vault rejection, symlink rejection, unique suffix when `overwrite=false`, combined 5 MiB cap).
   - `calibre_browser::tests`: configured-origin allowlist matching with `port_or_known_default()` + HTTP→HTTPS same-host upgrade + foreign origin rejection.
2. **TypeScript Unit Tests (`bun test`):**
   - `src/library/libraryModel.test.ts`: `genreLabels`, Rule 9 `canUnlockTruthVerdict`, `formatCitation`, `selectActiveDeskBooks`, `buildSyntopicalTopicMap`, `compileBookDossierMarkdown` (selective checkboxes + multi-line quote `> ` escaping), and `compileBookDossierJson`.
3. **Build Check:** `bun run build` (`tsc && vite build` with 0 errors).

---

## 4. Out of Scope (Logged to Board 5: Library Phase 2)
- OPDS / Calibre-Web REST API metadata sync.
- Re-Read visual diff / timeline across multiple reading passes.
- Spaced Repetition flashcard drills.
- Full Syntopical Issue Matrix.
- Audiobook pairing / TTS read-along Listening Layer.
- Photo-of-Page OCR capture.
