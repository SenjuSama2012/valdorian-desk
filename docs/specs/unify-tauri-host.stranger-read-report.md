# Goldfish Stranger-Read Report: `docs/specs/unify-tauri-host.md`

## Fence
- **IS:** Collapsing `src-tauri/src/main.rs` and `src-tauri/src/lib.rs` into one Tauri command module in `valdorian_desk_host`, deleting the 340-line `DeskDb` pass-through in favor of `HostState` + `with_store`, keeping `look`/`click`/`home` wired in the unified `invoke_handler`, restoring all 80 commands on desktop, standardizing blocking Hermes/Diablo operations on `async fn` + `spawn_blocking` without holding mutexes across HTTP I/O, and removing the production `.expect(...)` in `lib.rs::run()`.
- **IS NOT:** Changing `focus_core::Store` verbs (`docs/store-verbs.md`), editing frontend `src/` files, refactoring `core/src/db.rs` or `src/App.tsx`, introducing `HermesPort`/MCP server, modifying `src-tauri/src/hermes.rs`, or retiring `valdorian-desk`.

---

## Round 1

- **Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
- **Status:** Failed Round 1 (1 Blocker, 4 Majors, 4 Minors) → all resolved via autonomous `Fix`; proceeding to Round 2.

| ID | Severity | Raised By | Summary | Triage | Resolution |
| --- | --- | --- | --- | --- | --- |
| R1-1 | **Blocker** | Hostile, Naive | `backfill_mainrig_models` in `.setup()` held SQLite `Mutex` across 120s-timeout HTTP calls, violating the no-lock-across-HTTP invariant and adding a desktop startup freeze. | **Fix** | Moved startup model backfill to an async background task (`spawn` + `spawn_blocking`) with short pre-read / post-write `with_store` locks and zero locks held during HTTP. |
| R1-2 | **Major** | Skeptic, Naive | `mobile_run()` was YAGNI (desktop AppImage only) and missing an explicit `#[cfg(mobile)]` gate on `#[tauri::mobile_entry_point]`. | **Fix** | Dropped `mobile_run()` and `#[tauri::mobile_entry_point]` entirely; `pub fn run() -> Result<(), tauri::Error>`. |
| R1-3 | **Major** | Hostile, Naive, Skeptic | `DeskDb` was described as 1:1 pass-throughs, omitting 23 compound mutate-then-list commands and 2 renamed verbs (`dated_board_cards`, `create_board_in`). | **Fix** | Explicitly specified all 23 compound mutate-then-list commands execute inside a single `with_store` closure to preserve atomicity and exact return shapes, plus named the 2 verb renames. |
| R1-4 | **Major** | Hostile, Naive, Skeptic | Section 4 table misstated `confirm_diablo_card` DB work and left `hermes.client()?` ordering and `room_say` sequential vs concurrent fan-out ambiguous. | **Fix** | Specified exact pre-HTTP validation → `hermes.client()?` check (before any write) → atomic `with_store` write/read → sequential `spawn_blocking` → post-HTTP `with_store` for all 4 mutating Hermes commands. |
| R1-5 | **Major** | Skeptic, Naive | Dead split-host bridge exports (`impl Clone for HermesState`, `hermes_state`, `reset_diablo_session`, `reply_to_diablo`, unused `DEFAULT_UPDATE_MANIFEST`, `pub` updater items) were not marked for cleanup. | **Fix** | Explicitly listed all dead split-host exports for deletion and updater helpers for privatization. |
| R1-6 | **Minor** | Hostile, Naive, Skeptic | Prose counts off (`47` → `52` in `main.rs`, `60+` → `47` `DeskDb` methods, `39` → `40` Boards & Cards commands). | **Fix** | Corrected all three counts in Goal, Fence, and Section 3. |
| R1-7 | **Minor** | Hostile, Naive | `hermes_new_session` table row showed `&str` tuple instead of owned `String` tuple; `HermesState::client()` omitted mutex-poison mapping; `mod brain` command visibility. | **Fix** | Fixed tuple types to owned `String`, added `.lock().map_err(...)` on `HermesState::client()`, and noted `pub(crate)` visibility if using `mod brain`. |
| R1-8 | **Minor** | Hostile | Parallel `cargo test` threads could collide on PID-only `focus-board-<pid>` temp dir. | **Fix** | Required unique per-test temp dir names (test name + PID) in Section Testing & Verification Plan. |

---

## Round 2

- **Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
- **Status:** **Pass.** (0 Blockers; 2 Majors and 3 Minors all fixed cleanly in `docs/specs/unify-tauri-host.md`; 0 `goldfish-followup` issues needed; Spec Hygiene Gate clean.)

| ID | Severity | Raised By | Summary | Triage | Resolution |
| --- | --- | --- | --- | --- | --- |
| R2-1 | **Major** | Skeptic, Naive, Hostile | Startup backfill task was listed before `app.manage(state)`, creating a runtime panic race on `app_handle.state::<HostState>()`. | **Fix** | Reordered `.setup()` so `app.manage(state)` and `app.manage(HermesState(...))` run strictly before `tauri::async_runtime::spawn(...)`. |
| R2-2 | **Major** | Naive, Skeptic | Startup backfill omitted exact `endpoint`/`profile`/`token` resolution and batching behavior. | **Fix** | Specified exact `endpoint` + `profile_token`/`bearer_token` rules inside a single `spawn_blocking` loop over `missing`, followed by one post-HTTP `with_store` batch update. |
| R2-3 | **Minor** | Skeptic, Naive, Hostile | `reply_diablo_card` row wrote `&message` instead of wire parameter `&text`. | **Fix** | Updated to `&text`. |
| R2-4 | **Minor** | Skeptic, Naive, Hostile | Compound command list said `12 set_board_card_*` instead of `10` (`4 + 10 + 9 = 23`). | **Fix** | Updated to `10`. |
| R2-5 | **Minor** | Naive, Skeptic, Hostile | `main.rs` doesn't currently have `windows_subsystem`; `mod brain` path qualification unnecessary; `agent_chat` step 1 returns `agent`. | **Fix** | Removed `windows_subsystem` claim, kept `look`/`click`/`home` directly in `lib.rs`, and clarified `agent_chat` step 1 returns `AgentSummary`. |

### Applied Fixes
- `docs/specs/unify-tauri-host.md`: Reordered `app.manage` ahead of background backfill spawn, fully specified backfill endpoint/token resolution and batching, fixed `&text` wire parameter name, fixed `10 set_board_card_*` count, removed `windows_subsystem` reference, placed Brain commands directly in `lib.rs`, and clarified `agent_chat` agent resolution.

**Pass.**
