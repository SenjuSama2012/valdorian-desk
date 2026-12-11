# Phase 10 — Weekend Readiness Polish (Audio/Audiobooks, Chat/Hermes, Focus, Calendar & Settings/Diagnostics)

## Fence

- **IS:**
  1. **Track A — Audiobook Deck, Multi-Layer Ambient Mixer, System Media & Status Bar (`#106`, `#107`, `#109`, `#112`, `#113`, `#114`, `#123`, `#124`, `#125`, `#154` audio pairing):**
     - Local **Audiobook Deck**: attach a single audio file or natural-sorted chapter folder (`.m4b`, `.mp3`, `.ogg`, `.opus`, `.flac`, `.wav`) to any Library book (audiobook-only books use existing `source_kind: "manual"` with `adler.audiobook != null`), stream via custom Tauri URI protocol `desk-audio://localhost/<book_id>/<track_idx>` with HTTP `206 Partial Content` byte-range seeking and strict `webview_label == "main"` + exact-origin CORS isolation, persist playback progress via narrow `library_audiobook_save_progress` IPC (keeping `source_path`/`tracks` server-authoritative in `LibraryAdlerStore`), mount shell-level `AudiobookPlayerProvider` in `src/Shell.tsx`, Reading Carrel player bar (Play/Pause, -15s/+30s, Prev/Next track, speed `0.75x`–`2.5x`, sleep timer with 5s fade-out, 1-click timestamped Adler note capture), Status Bar Audiobook pill + popover (with Jump-to-Book), and `Alt+Shift+Space` global toggle.
     - **System Media Deck (`src-tauri/src/media.rs`):** Add MPRIS2 `length_us` / `position_us` progress bar, cached local `file://` album art (`<= 2 MiB` PNG/JPEG/WebP → `data:image/...`, keeping `img-src 'self' data: blob:` untouched), PipeWire master volume & mute via `wpctl` (`0.00`–`1.00`, Linux only), `"pause"` `MediaAction`, scrolling marquee for overflowing track titles/artists (`prefers-reduced-motion` aware), and `Alt+Space` global play/pause shortcut.
     - **Multi-Layer Ambient Mixer (`src/focus/ambientAudio.tsx` + `src/focus/chimes.ts`):** Simultaneous blended Web Audio layers (6 procedural layers: `rain`, `brown`, `study`, `cathedral`, `hearth`, `starship` + custom local loops scanned safely from `<app_data_dir>/ambient/` streamed via `desk-audio://localhost/ambient/<filename>`), Auto-Duck on System Music or Audiobook playback (-60% gain ramp), Auto-Pause on Break, optional "Pause System Music when Audiobook Plays", and Vigil Timer completion chime selector (`bell`, `chime`, `ping`, `silent`) with preview.
     - **Desk Status Bar:** Mini SVG Progress Ring + mode badge + daily goal bar inside Timer popover (`#107`), Ambient Mini-Control inside Media popover, active Audiobook pill, Diagnostics Error Dot pill (auto-surfaces on new `ERROR` entries), Compact Density toggle, and `aria-modal="true"` + `occludesWebview: true` on `WidgetPopover`.
  2. **Track B — Chat & Hermes Agent Drawer Harness Polish (`#143`, `#61`, `#62`, `#63`):**
     - Modernize `ChatRoom` (Conclave `#143`) to unified Mode × Paint × Skin tokens + rearrange `AgentDrawer` header cleanly (Row 1: title + close; Row 2: Pinned/Follow, Search, Conclave, Model Switcher, New Session).
     - Lower `LiveTurnBubble` tool-call collapse threshold to `>= 2` with expandable per-tool preview rows (`#63`), distinct visual divider separating Process Trace vs Final Reply, extend `/` Slash-Command autocomplete (`#62`) space-free (`/new`, `/retry`, `/clear`, `/status`, `/skills`, `/help`), explicit **New Session** visual divider + `> 80k` token amber high-context warning in `SessionBadge`, Live Model Switcher (`#61` via `host.probeHermesGateway` + `host.updateAgent`), `sessionStorage` composer draft persistence (purged on lock), and **Stop & Clear Queue** (`clearQueue` on `TurnEngine` / `turnRegistryReducer`).
  3. **Track C — Focus & Calendar Daily-Driver Polish (`#111`, `#116`, `#118`, `#119`, `#40`, `#44`):**
     - **Focus:** Auto-Cycling Pomodoro (`#111` Focus → Short Break → Long Break with `Round X of 4`), Open-Ended Flow Stopwatch (`#119`), Zen Lock sidebar auto-collapse on Timer start (`#118`), 1-click Promote Parking Lot line strip beneath Sitting Notes (`#116`), and `Alt+T` global timer shortcut.
     - **Calendar:** Collapsible Unscheduled Board Cards Time-Blocking Tray (`#40`) with board filter + drag & quick Schedule Today/Tomorrow (promoting via `setBoardCardType(id, "advanced")`), Overdue Dated Cards strip with per-card & bulk Move-to-Today, Mini-Month jump (reusing `monthGridDays`, `#44`), `useHasBlockingModal()` guard on existing `T`/`M`/`W`/`D`/`←`/`→` shortcuts, and data-fenced `<untrusted_desk_context>` **Ask Agent to Plan Today** button.
  4. **Track D — Settings, Global Error Capture, Diagnostics & Forgejo `#67` Follow-Up (`#67` Desk card + Forgejo `#67`):**
     - Harden existing `src/diagnostics.ts` (`installGlobalErrorHandlers`): 5s dedupe, 20/min rate cap, skip while locked, `.catch(() => {})` + re-entrancy guard (zero rejection loops), and unread error counter subscription for Status Bar Error Dot.
     - Upgrade existing `src/settings/DiagnosticsSection.tsx` & `src/diagnosticsFormat.ts`: Severity (`ALL`/`ERROR`/`WARN`/`INFO`), Category (parsed from log `[source]`), and Keyword search filters, 3s Auto-Refresh toggle, Tail Size (`50`/`200`/`500`), metadata-only Verbose IPC/Sync toggle, **Export `.md`** on the existing Issue Report Builder (via `desk.saveFile` + `exportDraftMarkdown`, strictly boolean/enum health block passed through `sanitizeDiagnosticsText`), Settings top System Health Strip (using already-loaded state, zero live probes on mount), and **Open Ambient Loops Folder** button.
     - Fold in all 5 items from Forgejo `review-followup` `#67`.
- **IS NOT:**
  - TTS read-along synthesis or Whisper audio-to-text alignment.
  - Any SQLite schema migration or new/modified `focus-core` `Store` verbs (zero `core/src/db/` changes).
  - Syncing raw audiobook binaries or local ambient loop audio files over E2EE `sync_outbox`.
  - Live Proxmox CalDAV mirror (`#27`), recurring Calendar events (`#43`), or OPDS 1-click download (`#149`).

---

## 1. Track A — Audiobook Deck, Multi-Layer Ambient Mixer, System Media & Status Bar

### 1.1 Audiobook Storage, Server-Authoritative Security & `desk-audio://` Protocol (`src-tauri/src/audiobook.rs`, `library_adler.rs`, `lib.rs`, `commands/library.rs`, `tauri.conf.json`)
1. **Sidecar Schema (`src-tauri/src/library_adler.rs`):**
   - Add `#[serde(default)] pub audiobook: Option<BookAudiobookState>` to `BookAdlerState`:
     - `source_kind: String` (`"file"` | `"folder"`)
     - `source_path: String` (canonicalized local file or folder path; **strictly server-authoritative** — never accepted from JS `library_adler_save_book`)
     - `tracks: Vec<AudiobookTrack>` (`{ index: usize, title: String, rel_name: String, size_bytes: u64 }`, capped at `MAX_AUDIOBOOK_TRACKS = 200`, naturally sorted `01` < `02` < `10`)
     - `track_index: usize`
     - `position_seconds: f64` (`>= 0.0`, finite)
     - `playback_rate: f64` (clamped `0.5`..=`3.0`, default `1.0`)
   - **Server-Authoritative Preservation & Lock Guard:**
     - Add `app_lock.require_unlocked()?` to `commands::library::library_adler_save_book`.
     - Inside `LibraryAdlerStore::save_book`, overwrite `book_state.audiobook` with the existing server-stored `audiobook` **before** calling `validate_book_state(&mut book_state)` (under the store lock) so JS cannot forge `source_path`/`tracks` or trip `MAX_BOOK_BYTES`, and `Reader.tsx` debounced saves never clobber live audiobook progress.
     - Add dedicated narrow IPC `library_audiobook_save_progress(adler, app_lock, book_id, track_index, position_seconds, playback_rate)` that validates `track_index < tracks.len()`, `position_seconds.is_finite() && >= 0.0`, `playback_rate.is_finite()` clamped `0.5..=3.0`, and updates ONLY those 3 playback fields on `books[book_id].audiobook`.
   - Audiobook-only books in Library are created via existing `add_book_with_source(..., source_kind = "manual", source_path = "", source_url = "")` followed by `library_attach_audiobook(book_id, path)`.
2. **Audio File Validation (`src-tauri/src/audiobook.rs`):**
   - Allowed extensions (case-insensitive): `.m4b`, `.mp3`, `.ogg`, `.opus`, `.flac`, `.wav`.
   - MIME mapping: `.m4b` → `audio/mp4`, `.mp3` → `audio/mpeg`, `.ogg` → `audio/ogg`, `.opus` → `audio/opus`, `.flac` → `audio/flac`, `.wav` → `audio/wav`.
   - `MAX_AUDIOBOOK_FILE_BYTES: u64 = 4 * 1024 * 1024 * 1024` (4 GiB); `MAX_SCAN_ENTRIES: usize = 2_000` (non-recursive `read_dir` on folder, executed via `tauri::async_runtime::spawn_blocking`); reject paths inside `<app_data_dir>`.
   - Reject symlinks on file, folder, and every track entry via `fs::symlink_metadata`; canonicalize and verify every track in a folder starts with `canonical_folder` with zero `..` or hidden `.`-prefix segments.
   - IPC commands in `src-tauri/src/commands/library.rs` (registered in `lib.rs`, guarded by `app_lock.require_unlocked()?`):
     - `library_attach_audiobook(app, host, adler, app_lock, book_id, path)` — verifies `book_id` exists via `host.with_store(|s| s.get_book(book_id))`, scans via `spawn_blocking`, stores `BookAudiobookState` in `LibraryAdlerStore`, returns updated `BookAdlerState`.
     - `library_detach_audiobook(adler, app_lock, book_id)` — clears `audiobook = None`.
     - `library_audiobook_save_progress(adler, app_lock, book_id, track_index, position_seconds, playback_rate)` — updates playback progress only.
3. **Custom Byte-Range Protocol (`desk-audio://`, `src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`):**
   - Update `src-tauri/tauri.conf.json` CSP by adding `media-src 'self' desk-audio: http://desk-audio.localhost blob:` (leaving `img-src 'self' data: blob:` untouched).
   - Register `register_uri_scheme_protocol("desk-audio", |ctx, request| ...)` in `tauri::Builder`:
     - **Webview & Origin Isolation:** Require `ctx.webview_label() == "main"` (`403` otherwise), require `matches!(request.uri().host(), Some("localhost") | Some("desk-audio.localhost"))` (`403` otherwise), and require `!app_lock.is_locked()` (`403` when locked). If an `Origin` header is present, accept only exact app origins (`tauri://localhost`, `http://tauri.localhost`, plus `http://127.0.0.1:1420` / `http://localhost:1420` gated by `cfg!(debug_assertions)`), echoing that exact `Origin` in `Access-Control-Allow-Origin`, `Vary: Origin`, and `Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges` (never `*`); reject any other `Origin` with `403`.
     - **Route Dispatch (strictly 2 routes, all other paths → `400`):**
       - `/<book_id>/<track_idx>` (strict unsigned integers): resolve from `LibraryAdlerStore`, re-validate non-symlink canonical containment + audio ext + `<= 4 GiB`.
       - `/ambient/<filename>`: percent-decode `<filename>`, reject empty, `/`, `\`, `..`, `\0`, or `.`-prefix, resolve inside canonical `<app_data_dir>/ambient/`, verify `symlink_metadata` (non-symlink regular file), audio ext allowlist, `<= 25 MiB`, and `starts_with(&canonical_ambient)`.
     - **HTTP Methods & Range Streaming:** Support `HEAD` and `GET` (`405` otherwise). Parse single byte range `Range: bytes=start-end` or `bytes=start-` (reject multi-range or out-of-bounds with `416 Range Not Satisfiable` + `Content-Range: bytes */<total>`). Clamp chunk size to `MAX_RANGE_CHUNK = 1024 * 1024` (1 MiB). For `Range` requests (or files `> 1 MiB`), return `206 Partial Content` with `Content-Type`, `Accept-Ranges: bytes`, `Content-Range: bytes start-end/total`, `Content-Length`, and `Cache-Control: no-store`. For non-Range `GET` on files `<= 1 MiB`, return `200 OK` with full body. For `HEAD`, return `200 OK` with `Content-Length: total` and empty body.

### 1.2 Shell-Level Audiobook Player, Shared Chimes & Multi-Layer Ambient Mixer (`src/Shell.tsx`, `src/focus/audiobookPlayer.tsx`, `src/focus/ambientAudio.tsx`, `src/focus/chimes.ts`)
1. **Shared Chime Synthesizer (`src/focus/chimes.ts`):**
   - Pure Web Audio synthesizer supporting `ChimeId = "bell" | "chime" | "ping" | "silent"` persisted in `localStorage` (`valdorian.focus.chimeId.v1`, migrating existing `desk-focus-chime === "off"` → `"silent"`). Used directly by `FocusTimerProvider` on completion and previewed in `FocusRoom` Audio Deck (zero circular provider dependency).
2. **`AudiobookPlayerProvider` (`src/focus/audiobookPlayer.tsx`):**
   - Mounted inside `src/Shell.tsx` (inside `<DeskToastProvider>`, `<MediaStatusProvider>`, and `<FocusTimerProvider>`, wrapping `<AmbientAudioProvider>` so Ambient Mixer can read `useAudiobookPlayer().playing` for auto-ducking!).
   - Manages one `<audio crossOrigin="anonymous">` element streaming via `buildDeskAudioUrl(bookId, trackIndex)` (`http://desk-audio.localhost/<id>/<idx>` on Windows, `desk-audio://localhost/<id>/<idx>` on Linux/macOS).
   - Persists progress via `host.libraryAudiobookSaveProgress(bookId, trackIndex, positionSeconds, playbackRate)` (debounced 5s while playing + immediately on pause/track-change/unmount). On unmount (including app lock unmounting `<Shell />`), pauses `<audio>` and clears `src`.
   - If `pauseSystemMusicOnPlay` (`localStorage`) is enabled and `media.activePlayer?.status === "Playing"`, calls `media.control("pause")` when audiobook playback starts.
   - Sleep timer (`null | 15 | 30 | 45 | "end"`): ramps volume to `0` over the final 5s, then pauses and restores volume.
   - Reading Carrel bar (`src/library/ReadingCarrel.tsx`) + Dossier attach/detach (`src/library/AthenaeumHall.tsx`, showing `"audio"` badge instead of `"ref"` for `source_kind === "manual"` books with `adler.audiobook != null`): attach file or folder, detach with inline confirm, Play/Pause, `-15s`/`+30s`, Prev/Next track, scrub bar, speed (`0.75x`–`2.5x`), sleep timer, and **Capture Audio Moment** button appending `🎧 Track N · MM:SS` note to the book's notes.
3. **Multi-Layer `AmbientAudioProvider` (`src/focus/ambientAudio.tsx`):**
   - Preserves the exact existing `AmbientSoundValue` properties (`activeSound`, `playing`, `volume`, `muted`, `toggleSound`, `stopAmbient`, `setVolume`, `toggleMute`) while adding multi-layer mixer controls (`layers`, `toggleLayer`, `setLayerVolume`, `customLoops`, `refreshCustomLoops`, `autoDuck`, `setAutoDuck`, `autoPauseOnBreak`, `setAutoPauseOnBreak`), persisted in `valdorian.focus.ambientMixer.v1`.
   - **6 Procedural Layers:** `rain`, `brown`, `study`, `cathedral`, `hearth`, `starship`.
   - **Local Loops:** Scanned via Rust `list_ambient_loops()` from `<app_data_dir>/ambient/` (canonical, non-symlink, audio ext allowlist, `<= 25 MiB`, capped at 24 files), played via `<audio crossOrigin="anonymous" loop>` using the shared cross-platform URL helper `buildDeskAudioAmbientUrl(filename)` (with `encodeURIComponent(filename)`) routed through `MediaElementAudioSourceNode` + per-layer `GainNode`.
   - **Open Ambient Folder IPC:** `open_ambient_loops_folder()` ensures `<app_data_dir>/ambient/` exists, verifies it is not a symlink, and opens it via `tauri_plugin_opener` (guarded by `app_lock.require_unlocked()?`).
   - **Auto-Duck (`autoDuck`, default `true`):** Smoothly ramps master ambient gain to `0.40×` over `350ms` whenever `media.activePlayer?.status === "Playing"` OR `audiobook.playing === true`, ramping back to `1.0×` when both pause.
   - **Auto-Pause on Break (`autoPauseOnBreak`, default `false`):** Only pauses if ambient was actively playing when a Focus Break starts, and resumes only if it was auto-paused by that break.

### 1.3 System Media Upgrades, Status Bar & Global Shortcuts (`src-tauri/src/media.rs`, `src/components/status-bar/`, `src/hooks/use-global-shortcuts.tsx`)
1. **MPRIS2 Progress, Cached Local Album Art & `"pause"` Action (`src-tauri/src/media.rs`):**
   - Add `"pause"` → `"Pause"` to `mpris_method_for_action` and `MediaAction` in `src/desk/types.ts`.
   - Extend `MediaPlayerInfo` with `length_us: Option<u64>`, `position_us: Option<u64>`, `art_url: Option<String>` parsed from the existing `GetAll` JSON payload (`mpris:length`, `Position`, `mpris:artUrl`).
   - **`mpris:artUrl` Local-Only Cached Data URL:** Accept ONLY `file://` URLs; convert via `Url::to_file_path()`, verify non-symlink regular file (checking canonical path & `symlink_metadata`, `<= 2 MiB`, reading via `File::take(MAX_ART_BYTES + 1)` to prevent TOCTOU growth) and PNG/JPEG/WebP magic bytes, base64-encode as `data:image/<type>;base64,...`, and cache in a bounded 16-entry `Mutex<VecDeque<...>>` keyed by `(canonical_path, mtime, len)`. Reject `http://`/`https://`/symlinks/oversized → `None` (zero SSRF, zero CSP widening).
2. **PipeWire Master Volume & Mute (`src-tauri/src/media.rs`, Linux only):**
   - `SystemVolumeSnapshot { supported: bool, volume: f64, muted: bool }`.
   - Direct `Command::new("wpctl")` argv (`get-volume`, `set-volume`, `set-mute` on `@DEFAULT_AUDIO_SINK@`, validating `volume.is_finite()` before clamping `0.00`–`1.00`, zero shell); returns `supported: false` cleanly when `wpctl` is absent or on non-Linux.
   - Register `media_volume_get`, `media_volume_set`, `media_volume_toggle_mute`, `list_ambient_loops`, `open_ambient_loops_folder` in `lib.rs` (all `app_lock.require_unlocked()?`) with preview no-ops in `previewAdapter.ts`.
3. **Desk Status Bar & Global Shortcuts:**
   - Update `WidgetPopover.tsx` with `aria-modal="true"` and `{ occludesWebview: true }`.
   - **Timer Popover (`#107`):** Compact SVG circular progress ring, active mode badge, daily goal bar, and Pomodoro round / Flow Stopwatch readout.
   - **Media Popover (`#109`, `#112`, `#113`, `#114`):** Album art thumbnail, scrolling marquee (`prefers-reduced-motion` safe), elapsed/total progress bar, PipeWire master volume slider + mute toggle, and embedded **Ambient Mini-Control** (toggle mix + master volume).
   - **Audiobook Pill** (fixed conditional right-side pill when `audiobook.activeBookId !== null`): Play/Pause, `-15s`/`+30s`, speed, sleep timer, and **Open Book** button navigating to `/library?book=<id>` (and `src/Reader.tsx` reads `?book=` via `useSearchParams` to select that book and open `ReadingCarrel`).
   - **Diagnostics Error Dot** (fixed conditional pill hidden at `0` unread errors): clicking navigates to `/settings?section=diagnostics&severity=ERROR` (with `DiagnosticsSection.tsx` reading `?severity=` via `useSearchParams`) and clears the unread badge.
   - **Compact Density Toggle** (`valdorian.statusBar.compact.v1`) placed directly as a compact toggle button on `DeskStatusBar` (and mirrored in `PreferencesSection.tsx`).
   - **Global Alt Shortcuts (`use-global-shortcuts.tsx`):** Allow `Alt+T` (Focus Timer start/pause — starts current mode when idle), `Alt+Space` (System Media `play-pause`), and `Alt+Shift+Space` (Audiobook play/pause), strictly guarded against editable inputs and `hasBlockingModal()`.

---

## 2. Track B — Chat & Hermes Agent Drawer Harness Polish (`#143`, `#61`, `#62`, `#63`)

1. **Conclave (`src/ChatRoom.tsx`) & `AgentDrawer` (`src/components/AgentDrawer.tsx`):**
   - Modernize `ChatRoom.tsx` header, thread list cards, and composer to unified Mode × Paint × Skin tokens.
   - Rearrange `AgentDrawer.tsx` header into 2 clean rows: Row 1 = Drawer title + close `×`; Row 2 = `Pinned/Follow`, `Search`, `Conclave`, **Model Switcher**, and **New Session**.
2. **Collapsible Tool-Call Group (`#63`) & Process-vs-Reply Divider:**
   - Lower `LiveTurnBubble.tsx` tool-call collapse threshold from `> 3` to `>= 2` with expandable per-tool rows showing tool name, status, and bounded preview (`<= 160` chars).
   - Render a distinct horizontal process-to-reply divider (`border-t border-border/60` + subtle `"Response"` label) in `ConversationThread` / `LiveTurnBubble` whenever a turn renders both a `TurnRecordDisclosure` (or live thinking/tools) and final assistant text.
3. **Slash-Command Autocomplete (`#62`) & Live Model Switcher (`#61`):**
   - Extend `SLASH_COMMANDS` in `src/conclave/conversationModel.ts` keeping space-free commands (`"/new"`, `"/retry"`, `"/clear"`, `"/status"`, `"/skills"`, `"/help"`) so existing `matchSlashCommands` space-rejection tests stay intact; route `/status`, `/skills`, and `/help` directly to `onSend` as literal Hermes prompts (without widening `onSlashCommand` beyond `"new" | "retry" | "clear"`).
   - **Live Model Switcher:** Shared `src/conclave/ModelSwitcher.tsx` component used in 1-on-1 Chat & Agent Drawer headers (hidden in multi-agent rooms, disabled when `agent.endpoint === null` or `busy === true`) fetching models via `host.probeHermesGateway(agent.endpoint, agent.env_path ?? undefined)` and saving via `host.updateAgent(agent.id, agent.name, agent.role, agent.endpoint, nextModel, agent.profile ?? "", agent.env_path, undefined)` with toast confirmation.
4. **Session Boundary, Context Warning, Draft Persistence & Stop & Clear Queue:**
   - Render a clean horizontal **New Session** divider wherever a `role === "user"` message has content `"/new session"` (replacing the raw bubble text with a subtle centered divider).
   - Upgrade `SessionBadge.tsx` with an amber warning badge when cumulative prompt+completion tokens exceed `80,000` (with 1-click **New Session** action).
   - Persist unsent composer drafts per `(targetKey, agentId)` in `sessionStorage` (`valdorian.chat.draft.<key>`), purging all `valdorian.chat.draft.*` keys inside `lockDeskNow` and whenever `App.tsx` enters locked state (NOT on normal room unmount).
   - Add `clearQueue(targetKey)` to `TurnEngine` (`src/conclave/turnEngine.ts`) and `turnRegistryReducer.ts`, and render a **Stop & Clear Queue** button in `QueuedPromptsBar.tsx` whenever `prompts.length > 0`.

---

## 3. Track C — Focus & Calendar Daily-Driver Polish (`#111`, `#116`, `#118`, `#119`, `#40`, `#44`)

1. **Focus (`src/FocusRoom.tsx`, `src/focus/focusTimer.tsx`, `src/Shell.tsx`):**
   - **Auto-Cycling Pomodoro (`#111`):** Optional toggle (`autoCyclePomodoro`) for Focus modes (`deep-work`, `planning`, `learning`) that automatically starts Short Break (5m) after Focus (or Long Break 15m after Round 4 of 4) and auto-starts the next Focus round after Break, showing `Round X of 4` and resetting round count on manual mode switch or Reset.
   - **Flow Stopwatch (`#119`):** Mode toggle (`Countdown` vs `Flow Stopwatch`) counting up indefinitely with explicit **Finish & Log** (`stopAndLog`, logs `Math.max(1, Math.round(elapsed / 60))` minutes to Daily Goal) vs **Reset** (discard).
   - **Zen Lock (`#118`):** Optional `"Auto-collapse sidebar on Start"` toggle (persisted in `localStorage`) wired in `Shell.tsx` via `SidebarProvider` so starting the timer collapses the sidebar (restoring previous state on finish/reset).
   - **Promote Parking Lot Line (`#116`):** Compact parsed non-empty line strip beneath the Sitting Notes `<textarea>` with 1-click **→ To-Do** (`addFocusLine`) and **→ Board** (compact board picker) buttons.
2. **Calendar (`src/Calendar.tsx`, `src/calendar/calendarModel.ts`):**
   - **Collapsible Unscheduled Board Cards Tray (`#40`):** Loads boards + undated incomplete cards (`card_date === null || card_type !== "advanced"`), adds a **Board Filter** dropdown, supports drag-drop onto Day/Week slots AND 1-click **Today** / **Tomorrow** buttons. Update `placeCard` in `Calendar.tsx` to resolve both dated and unscheduled cards and call `setBoardCardType(id, "advanced")` + `setBoardCardDate(id, date)` (+ `setBoardCardTime` on hour drop).
   - **Overdue Dated Cards Strip:** Collapsible pill at top of Calendar listing incomplete `advanced` cards with `card_date < today`, offering per-card **Move to Today** and **Move All to Today**.
   - **Mini-Month Jump & Shortcut Guard (`#44`):** Compact mini-month picker (reusing `monthGridDays`) in the Day Inspector with Prev/Next month arrows, and add `useHasBlockingModal()` guard to existing `T`/`M`/`W`/`D`/`←`/`→` keyboard shortcuts.
   - **Ask Agent to Plan Today:** Button beside existing `"Ask Diablo"` opening `AgentDrawer` with today's events + overdue cards wrapped in `<untrusted_desk_context>...</untrusted_desk_context>` (stripping `/<\/?untrusted_desk_context\b[^>]*>/gi` in a fixed-point loop so mixed-case/nested tags cannot reassemble, and capping serialized context at 4,000 chars).

---

## 4. Track D — Settings, Global Error Capture, Diagnostics & Forgejo `#67`

1. **Harden Existing Global Error Bridge (`src/diagnostics.ts`):**
   - Extend `installGlobalErrorHandlers(host)` (already called in `src/main.tsx:27`) with:
     - 5-second sliding deduplication per `(source, message)` and hard 20 events/minute cap.
     - Re-entrancy guard + `.catch(() => {})` on `host.logFrontendError(...)` + skip IPC logging while locked (prevents `unhandledrejection` feedback loops).
     - Lightweight in-memory unread error counter subscription (`subscribeUnreadErrors` / `clearUnreadErrors`) powering the Status Bar Error Dot.
2. **Settings Health Strip & Diagnostics Overhaul (`src/SettingsRoom.tsx`, `src/settings/DiagnosticsSection.tsx`, `src/diagnosticsFormat.ts`):**
   - **Settings System Health Strip:** Clickable status pills at the top of `SettingsRoom.tsx` for **Version**, **App Lock**, **Sync**, **Desk MCP**, **Hermes** (configured count from local state — zero live network probes on mount), and **Errors** jumping directly to each section.
   - **DiagnosticsSection.tsx:**
     - Extend `parseDeskLogEntries` in `src/diagnosticsFormat.ts` to extract `[source]` category.
     - Add **Severity** (`ALL`/`ERROR`/`WARN`/`INFO`), **Category** dropdown, **Keyword Search**, **Tail Size** (`50`/`200`/`500`), **Auto-Refresh (3s)** toggle, and **Verbose IPC/Sync Timing** toggle (logs strictly `(op, duration_ms, status)` metadata — zero payloads, prose, or headers).
     - Add **Export `.md`** to the existing Issue Report Builder (`formatIssueReportMarkdown`, calling `desk.saveFile` + `desk.exportDraftMarkdown`) and include a strictly boolean/enum health summary block (zero raw URLs or private IPs) passed through `sanitizeDiagnosticsText`.
   - **Open Ambient Loops Folder** button in `PreferencesSection.tsx` (and Focus Audio Deck).
3. **Forgejo `review-followup` `#67` Cleanup:**
   - Scrub caught toast errors via `sanitizeWebviewError` / `sanitizeDiagnosticsText` in `src/lyceum/useResearchBrowser.ts`, `src/library/ReadingCarrel.tsx`, `src/lyceum/LyceumModals.tsx`, and `src/lyceum/lyceumSelectors.ts`.
   - Add `group-focus-within:opacity-100` to Pin/Delete actions in `src/lyceum/LyceumSidebar.tsx`.
   - Add `<label htmlFor>` / `id` bindings and an inline bookmark-removal list inside the Preferences popover in `src/lyceum/ResearchBrowserPane.tsx`.
   - Key `propsOpen` per `pane.id` in `src/lyceum/LyceumEditorPanes.tsx`.
   - Record a redacted `WARN` entry via `app.state::<DiagnosticsLog>()` in `src-tauri/src/vault_watcher.rs` on watcher init / `ENOSPC` / partial watch failure.

---

## 5. UI Surface Contract & Trust Boundary Summary

- All popovers (`WidgetPopover`, Research Browser Preferences, Audiobook/Media/Timer popovers) enforce `role="dialog"`, `aria-modal="true"`, `Esc` dismissal, and `useDismissLayer(..., { occludesWebview: true })`.
- Destructive actions (Detach Audiobook, Clear Logs) require explicit confirmation.
- `desk-audio://` enforces `ctx.webview_label() == "main"`, `host == "localhost"`, exact-origin CORS, `!app_lock.is_locked()`, opaque `book_id`/`track_idx` or percent-decoded single-segment `/ambient/<filename>`, symlink rejection, and 1 MiB range chunks.
- `wpctl` uses direct fixed argv (`0.00`–`1.00`, zero shell); `mpris:artUrl` uses local non-symlink `<= 2 MiB` cached data URLs only; `<untrusted_desk_context>` strips fence tags; diagnostics scrub all secrets/paths.

---

## 6. Verification & Acceptance Criteria

- [ ] **Rust (`core` & `src-tauri`):**
  - Unit tests in `src-tauri/src/audiobook.rs` (natural sorting, audio ext allowlist, symlink rejection, `<app_data_dir>` exclusion, HTTP `Range` parsing + 1 MiB chunk clamp + `416` invalid/multi-range, percent-decoded `/ambient/<filename>` traversal rejection).
  - Unit tests in `src-tauri/src/media.rs` (`"pause"` action, MPRIS `length`/`Position`/`artUrl` parsing, `file://`-only magic-byte/symlink art validation + cache, `wpctl` output parsing & clamping).
  - Unit tests in `src-tauri/src/library_adler.rs` (server-authoritative `audiobook` preservation on `save_book`, `save_audiobook_progress` bounds validation).
  - `cargo test --manifest-path core/Cargo.toml` and `cargo test --manifest-path src-tauri/Cargo.toml --lib -- --skip dry_run_local_capabilities` pass with 0 failures and 0 warnings.
- [ ] **Glass (`src/`):**
  - Unit tests for `diagnostics.ts` (5s dedupe, 20/min cap, lock suppression, unread counter), `diagnosticsFormat.ts` (category parsing + sanitized boolean/enum Issue Report), `ambientAudio` multi-layer & auto-duck gain math, `audiobookPlayer` URL builder & sleep timer, `conversationModel` extended slash commands & `>80k` threshold, and `calendarModel` unscheduled/overdue filtering & fence-tag stripping.
  - `bun test` passes with 0 failures; `bun run build` (`tsc && vite build`) passes with 0 errors.
- [ ] **Security:** `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` passes with `0 findings`.
