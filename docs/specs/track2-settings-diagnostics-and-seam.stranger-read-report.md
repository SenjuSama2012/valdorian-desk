# Stranger-Read Report — `docs/specs/track2-settings-diagnostics-and-seam.md`

## Round 1

**Fence:**
- **IS:** Grouped Settings subcategory nav pane + `src/settings/*` decomposition + `src/ThemesRoom.tsx`; `sanitizeDiagnosticsText` + GitHub/Forgejo Markdown issue formatter + Agent Drawer handoff + `tauriAdapter.ts` rate-limited redacted error logging + EOF-seek `DiagnosticsLog::tail()`; Boards Card Inspector Prev/Next + arrow-key column navigation + completion auto-advance; `App.tsx` lazy room routes + dynamic `previewAdapter.ts` loading; splitting `src-tauri/src/lib.rs` commands into `src-tauri/src/commands/*` with zero IPC command-name changes.
- **IS NOT:** Conclave/AgentDrawer turn-stream extraction or placeholder agent cleanup (Track 3); Homelab gateway agent discovery or Optiplex MCP debugging (Track 3); `docked_webview` unification (Track 3); Login/2FA or multi-device sync (Track 4); changing any `DeskClient` method name or any `core/src/db/` SQLite schema/Store verb.

**Reader Status:**
- Naive (Cold Builder): completed
- Skeptic (YAGNI & Duplication): completed
- Hostile (Break-It Adversary & AppSec): completed

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding Summary | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R1-1 | **Blocker** | Hostile, Skeptic | Circular ESM TLA cycle (`desk/index.ts` → `tauriAdapter.ts` → `diagnostics.ts` → `desk/index.ts`) + unspecified Vite `es2022` build target | **Fix** | Moved pure redaction/formatting helpers to zero-import `src/diagnosticsFormat.ts` (re-exported from `src/diagnostics.ts`) and explicitly set `build.target: "es2022"` in `vite.config.ts`. |
| R1-2 | **Blocker** | Hostile, Skeptic, Naive | §2.3 referenced nonexistent `filteredCards`/`filter`/`setDone` and contradicted `BoardsRoom.tsx`'s `view`/`activeCards`/`matches`/`orderedCards`/`setCompleted` model | **Fix** | Rewrote §2.3 against `view === "active"`, `activeCards`, `matches(card)`, `orderedCards(...)` (respecting `visibleSwimlanes` order when open), and `setCompleted(id, completed)`. |
| R1-3 | **Major** | Hostile, Skeptic, Naive | Arrow-key navigation lacked overlay/palette guards and left unsaved-edit semantics (`commits/discards`) contradictory | **Fix** | Integrated into existing `BoardsRoom.tsx` `keydown` effect reusing `isEditableKeyboardEvent`, guarded by `!paletteOpen && !helpOpen && ask === null && queuePromptCard === null`, calling `preventDefault()`, and explicitly discarding unsaved edits on switch. |
| R1-4 | **Major** | Hostile, Naive | `sanitizeDiagnosticsText` lacked strict boundaries (risking `desk-settings` corruption), missed query/header/IPv6 patterns, lacked Markdown fence/`<details>` breakout guards, and `reportDeskError` didn't scrub | **Fix** | Specified strict word/prefix-bounded redaction rules, dynamic backtick fence + `</details>` escaping + untrusted-data framing in Agent Drawer handoff, and scrubbing inside `reportDeskError` / `installGlobalErrorHandlers`. |
| R1-5 | **Major** | Hostile, Skeptic, Naive | `tauriAdapter.ts` `withEvents` bypass, 64-entry map eviction policy, and fire-and-forget logging unspecified | **Fix** | Routed `withEvents` through `invokeDesk`, specified prune-expired-then-evict-oldest at 64 entries, and fire-and-forget `log_frontend_error` with `stack: null`. |
| R1-6 | **Major** | Hostile, Naive | `DiagnosticsLog::tail()` chunked UTF-8 decode hazard, leading partial-line drop, and symlink/TOCTOU check | **Fix** | Specified `symlink_metadata` check + `File::open` `ErrorKind::NotFound` handling, forward-order raw byte concatenation with single `from_utf8_lossy`, and dropping partial leading line when stopping before BOF. |
| R1-7 | **Major** | Hostile, Skeptic, Naive | Unspecified `appVersion` source in `DiagnosticsSection`, unbounded handoff size, `title`/empty-field formatting, and `levelFilter` scope | **Fix** | Specified `desk.updateStatus().then(u => u.version).catch(() => "unknown")`, capping issue-report log tail at 80 lines / 16 KiB from `visibleEntries`, `# <title>` heading + `(none provided)` fallbacks, and toast + inline feedback. |
| R1-8 | **Major** | Skeptic, Naive | `src-tauri/src/lib.rs` command split omitted `pub(crate)` visibility for `HermesState`/`HostState`/`host_tests` helpers and legacy chat/`hermes_*` placement | **Fix** | Specified `pub(crate)` visibility, exact placement of legacy chat + `hermes_*` commands in `commands::conclave`, and removed nonexistent `"reading sittings"` from `commands::library`. |
| R1-9 | **Minor** | Hostile, Skeptic, Naive | `React.lazy` named-export wrapper, `TextSize` placement + `storage` DI, single Themes link + `?section=` deep-link support, and `previewAdapter.test.ts` import split | **Fix** | Specified `React.lazy` `.then(m => ({ default: m.X }))`, `TextSize` + optional `storage` in `settingsModel.ts`, single Themes footer link, `?section=` query param support for `McpWidget`/`AgentDrawer`, and exact test import updates. |

**Round 1 Verdict:** 2 Blockers, 6 Majors, 1 Minor found — all unambiguous codebase-verifiable fixes applied. Proceeding to **Round 2**.

---

## Round 2

**Reader Status:**
- Naive (Cold Builder): completed (0 Blockers)
- Skeptic (YAGNI & Duplication): completed (0 Blockers)
- Hostile (Break-It Adversary & AppSec): completed (0 Blockers)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding Summary | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R2-1 | **Major** | Hostile | `Cookie:`/`Set-Cookie:` multi-cookie leak and JSON-quoted auth header bypass in `sanitizeDiagnosticsText` | **Fix** | Updated Rule 5 to redact full cookie lines/quoted JSON values, expanded query secret keys, ordered IPv4-mapped IPv6 before IPv4, added `169.254.0.0/16` + escaped Windows paths + `/<\/details\s*>/gi` + disallowed `/` before `@` in URL userinfo. |
| R2-2 | **Major** | Hostile, Skeptic, Naive | Settings `?section=<id>` URL vs `localStorage` state sync gap | **Fix** | Specified reactive `useEffect` sync for `?section` + updating `setSearchParams({ section: id }, { replace: true })` on nav clicks, and updating both `AgentDrawer.tsx:485,568` and `McpWidget.tsx:61`. |
| R2-3 | **Major** | Hostile | `Boards` arrow-key navigation active in `inspectorMode === "edit"` and missing blocking-modal guard | **Fix** | Gated arrow-key navigation on `inspectorMode === "preview" && openColumnCardIds.includes(panelId) && !hasBlockingModal()`. |
| R2-4 | **Major** | Hostile | `setCompleted` auto-advance race condition & stale `panelId` / `useDismissLayer` leak | **Fix** | Added `panelIdRef`/`boardIdRef` identity check after `await` and verified `nextAfterComplete` exists as an active card in `nextCards` before setting `panelId` (otherwise `closePanel()`). |
| R2-5 | **Minor** | Hostile, Skeptic, Naive | Tail truncation direction (`...(truncated)\n`), optional `userAgent` on `IssueReportInput`, `!is_file()` FIFO guard in `DiagnosticsLog::tail`, and inline `(card.assignee ?? "") === swim.id` | **Fix** | Specified tail-keep + prepend `...(truncated)\n`, optional `userAgent?: string`, `!meta.file_type().is_file()` guard, and inline assignee match. |

**Round 2 Verdict:** **Pass.** 0 Blockers, 0 remaining Majors, clean Spec Hygiene Gate, 0 `goldfish-followup` issues required. All Round 1 and Round 2 fixes applied to `docs/specs/track2-settings-diagnostics-and-seam.md`. Ready for Autonomous Build Engine.
