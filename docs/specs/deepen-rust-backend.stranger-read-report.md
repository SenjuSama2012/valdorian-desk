# Goldfish Stranger-Read Report: `docs/specs/deepen-rust-backend.md`

## Fence
- **IS:** Splitting `core/src/db.rs` into `core/src/db/` submodules behind unchanged `focus_core::Store` with a shared audited card-field update tail helper; introducing `HermesPort` (implemented on `HermesClient` + `InMemoryHermesAdapter` in tests) and `coordinator` (`src-tauri/src/coordinator.rs`) with offline unit tests; replacing the 3 hardcoded local `~/.hermes` paths with lazy `hermes_home()`; removing dead unused `HermesClient::auth_source`.
- **IS NOT:** Adding/renaming/removing public `focus_core::Store` verbs (`docs/store-verbs.md`), editing frontend `src/` files, adding new Cargo dependencies, building an MCP server, or changing Diablo `/new session` behavior.

---

## Round 1

- **Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
- **Status:** Failed Round 1 (2 Blockers, 4 Majors, 4 Minors) → all resolved via autonomous `Fix`; proceeding to Round 2.

| ID | Severity | Raised By | Summary | Triage | Resolution |
| --- | --- | --- | --- | --- | --- |
| R1-1 | **Blocker** | Hostile, Naive, Skeptic | Cited non-existent SQLite column `reminder_dismissed_at` and table `card_events` instead of `reminded_at` and `board_card_events`. | **Fix** | Replaced with exact column `reminded_at` and table `board_card_events` throughout spec and test plan. |
| R1-2 | **Blocker** | Hostile, Naive, Skeptic | `update_audited_card_field` wrongly included unaudited `dismiss_board_card_reminder` and omitted validation-order and no-op early-return invariants. | **Fix** | Scoped to `commit_audited_card_update` tail helper, excluded `dismiss_board_card_reminder`, and explicitly preserved validation-before/after-load order and no-op early-returns. |
| R1-3 | **Major** | Hostile, Naive | `backfill_missing_models` omitted empty-`missing` and empty-`models` short-circuits. | **Fix** | Specified both early-returns and `handle.state::<HostState>()` inside `.setup()`'s background spawn. |
| R1-4 | **Major** | Hostile, Naive | `HermesConfig::from_env()` must call `hermes_home()` lazily (only when `FOCUS_HERMES_ENV` / `FOCUS_HERMES_OPTIPLEX_ENV` are absent), and `OsString` cannot be `.trim()`med directly. | **Fix** | Specified `resolve_hermes_home(Option<&str>, Option<&str>)` and lazy invocation in `from_env()`. |
| R1-5 | **Major** | Hostile, Naive, Skeptic | `core/src/lib.rs` uses an explicit `pub use db::{ ... }` list (including `diablo_calendar_message` and `DEFAULT_*_BASE`), not `pub use db::*;`; Store has 77 `pub fn` methods, not 73; no `now_iso`/`sql_err` helpers exist. | **Fix** | Fixed re-export list, verb count (77 + 1 free fn), and dropped phantom `now_iso`/`sql_err`. |
| R1-6 | **Major** | Naive, Skeptic, Hostile | `HermesState` lacked `maybe_port()` (so `.port().ok()` would swallow mutex poison), `HttpHermesAdapter` naming was ambiguous, `InMemoryHermesAdapter` location and `tauri::async_runtime::block_on` test driver were unspecified. | **Fix** | Added `HermesState::maybe_port()`, clarified `HermesPort` implemented directly on `HermesClient`, placed `InMemoryHermesAdapter` in `coordinator.rs` `#[cfg(test)]`, and specified `tauri::async_runtime::block_on`. |
| R1-7 | **Minor** | Hostile, Naive, Skeptic | Existing tests `parses_main_hermes_env_key` (`MAINRIG_ENV_FILE`) and `hermes_state_returns_error_when_unconfigured` (`state.client()`) must be updated; `room_say` single-turn payload and private `mod coordinator;` visibility. | **Fix** | Documented both test updates, `room_say` single-turn slice, and private `mod coordinator;`. |

---

## Round 2

- **Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
- **Status:** **Pass.** (0 Blockers, 0 Majors, 1 trivial Minor fixed cleanly in `docs/specs/deepen-rust-backend.md`; 0 `goldfish-followup` issues needed; Spec Hygiene Gate clean.)

| ID | Severity | Raised By | Summary | Triage | Resolution |
| --- | --- | --- | --- | --- | --- |
| R2-1 | **Minor** | Skeptic, Naive, Hostile | `commit_audited_card_update` sketched `record` before `board_card(id)` reload, which prevented SQLite `strftime('now')` setters (`archive_board_card`, `set_board_card_diablo_mark`) from reading the new timestamp. | **Fix** | Updated helper to reload `next = self.board_card(id)?` before `self.record(...)` and extract `new_value(&next)`. |

### Applied Fixes
- `docs/specs/deepen-rust-backend.md`: Reordered `commit_audited_card_update` to reload `BoardCard` before calling `self.record(...)` using `new_value: impl FnOnce(&BoardCard) -> Option<String>`.

**Pass.**
