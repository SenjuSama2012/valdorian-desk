# Stranger-Read Report — Phase 5: Agent Drawer & Chat Harness 2.0

- **Spec Path:** `docs/specs/phase-5-chat-harness.md`
- **Fence:**
  - **IS:** Shared Turn Engine (`TurnRegistryProvider` + Rust `ActiveRunRegistry`), native Hermes `:8642` SSE `approval.request` / `/approval` / `/stop` wiring, SQLite `v34` Turn Record persistence (`reasoning`, `tool_calls_json`, tokens, `elapsed_ms`, `stopped`), and shared Agent Drawer + Chat harness UX (sticky drawer + Follow Room, queued follow-ups, partial-stop preservation, smart auto-scroll, hover actions, Retry, Up-arrow recall, Slash commands, detachable room-context chip, In-Thread Search, GitHub callouts).
  - **IS NOT:** Tree-branched chat UI, in-place historical message editing, inline shell-argument editing on approvals, `"session"`/`"always"` approval choices, or adding local chat tables to `SYNCED_TABLES`.

---

## Round 1

- **Readers:** Naive (`run`), Skeptic (`run`), Hostile 7-Point OWASP Security Audit (`run`)
- **Deduplicated Summary:** 6 Blockers, 9 Majors, 5 Minors — all unambiguous codebase/protocol/security defects (zero human policy hand-backs).
- **Fixes Applied Before Round 2:**
  1. Removed 60s `read_timeout` on `stream_http`; added 90s idle timeout paused while `pending_approval.is_some()` (15m cap) and UTF-8 / `\r\n` raw-byte SSE framing (`docs/specs/phase-5-chat-harness.md`).
  2. Added `ActiveRunRegistry` with CSPRNG `approval_id`, `["once","deny"]` allowlist, strict `run_id` path-traversal checks, bidi/control char stripping, 64 KiB fail-closed `command` cap, and `Deny` default focus.
  3. Added multi-agent `room_say` leg rebinding (`speaker_start`/`step_done`) and terminal `done`/`error` emission strictly after guard drops.
  4. Added `skip_user_append: Option<bool>` for Retry, `DeskToastProvider` persistent/actionable toast upgrade, `TurnRegistryProvider` sole-consumer ownership of `desk://agent-stream`, and shared `redact_secrets` in `src-tauri/src/diagnostics.rs`.
  5. Verified zero new npm packages, zero new Cargo crates (no `regex`), and `GLOSSARY.md` terms (`Turn Engine`, `Approval Card`, `Turn Record`).
- **Round 1 Verdict:** `FAIL` → Proceeded to Round 2.

---

## Round 2 (Final Verification Round)

- **Readers:** Naive (`run`), Skeptic (`run`), Hostile 7-Point OWASP Security Audit (`run`)
- **Deduplicated Findings (3 Blockers, 7 Majors, 7 Minors — all unambiguous; 0 human policy hand-backs):**

| ID | Severity | Sources | Finding | Disposition |
| --- | --- | --- | --- | --- |
| R2-B1 | Blocker | Hostile, Skeptic, Naive | Local App Lock unmounts `<Shell>` / `TurnRegistryProvider` with no re-hydration IPC; mid-lock `with_store_bypass_lock` also returned transcript rows; `room_say` continued to Speaker 2 while locked; `on_event` Channel wasn't lock-gated. | **Fixed in spec** (§2.1.7, §5.1, §5.3, §6.1: lock-gate both `Channel` + `emit`, re-check `require_unlocked()?` before returning rows, break `room_say` loop on lock, add `list_active_turns` re-hydration IPC). |
| R2-B2 | Blocker | Hostile, Skeptic | `validate_allowed_host_ip` missed `0.0.0.0/8` literal IPs (bypassing DNS resolver); `validate_agent_endpoint_strict` didn't validate `v1_base` path; `probe_gateway` / `execute_profile_probe` omitted `.no_proxy()` & DNS guard. | **Fixed in spec** (§2.1.3: delegate to `net_guard::is_always_blocked_ip`, strictly allow `/v1` or `/p/{slug}/v1`, harden all 4 Hermes HTTP builders, validate on `add_agent`/`update_agent`). |
| R2-B3 | Blocker | Skeptic, Naive | `skip_user_append: true` left trailing assistant row in outgoing `turns` (invalid assistant-final prompt) and hit empty-`content` check; stopped empty-`content` assistant rows sent `{"role":"assistant","content":""}`. | **Fixed in spec** (§4.3: filter empty-content assistant rows globally from outgoing `turns`; on `skip_user_append: true` skip empty check, require prior user row, and slice trailing assistant rows from outgoing `turns`). |
| R2-M1 | Major | Hostile, Skeptic | Unbounded `response.text().await` in error/JSON fallbacks; missing `/approval` timeout; post-cap frontend event flooding; pre-append SSE cap & UTF-8 boundary truncation. | **Fixed in spec** (§2.1.5, §3.1, §3.3: `read_capped_body_async`, 15s `/approval` timeout, stop emitting past caps, pre-append 256 KiB check, UTF-8 char-boundary truncation & 64 KiB `tool_calls_json` summary trimming). |
| R2-M2 | Major | Hostile, Skeptic, Naive | Destructive pre-HTTP `Option::take()` prevented retry on 5xx; no `Notify` wakeup to re-arm 90s idle timer; unclamped `timeout_secs` & empty `choices`; missing invisible/ANSI sanitizer & `<pre>` wrap; `approval_resolved` field mismatch & `host_label` origin. | **Fixed in spec** (§2.1.2, §2.1.4, §3.1–3.3: `in_flight` flag + `Arc<Notify>` wakeup + local expiry check, clamp `1..=900`, default `["once","deny"]` keeping `"deny"`, expanded sanitizer + `whitespace-pre-wrap break-all`, aligned `approval_choice` field name, verified upstream `completion_id == run_id`). |
| R2-M3 | Major | Hostile, Skeptic, Naive | Missing per-`target_key` serialization for `drawer:`/`agent:`, non-RAII cleanup, and incomplete `delete_agent` / `mcp.rs` / `set_*_session` cancellation scope. | **Fixed in spec** (§2.1.2, §2.1.7, §5.1: unified RAII `ActiveTurnGuard` per `target_key` with 32-run cap, cancel by `meta.agent_id == id` in both `commands/conclave.rs` and `mcp.rs`, cancel in `set_*_session` & `remove_room_agent`). |
| R2-M4 | Major | Naive | `HermesPort` trait methods, `TurnText` fields, `ActiveRunMeta.profile: Option<String>`, and `cancel_agent_turn` `HermesState` wiring omitted. | **Fixed in spec** (§3.3, §5.1). |
| R2-M5 | Major | Skeptic, Naive | `room_say` returns `Ok(RoomSayOutcome { error: Some(..) })`; tool `"running"` -> `"ok"` completion mapping omitted; `clear_*_messages` parent/session semantics & streaming slash-command guards underspecified. | **Fixed in spec** (§3.2, §4.2–4.3, §5.1, §6.2.6). |
| R2-M6 | Major | Hostile | `redact_secrets` omitted JSON auth/TOTP/recovery keys and live `tool_progress`/`status`/`error` scrubbing. | **Fixed in spec** (§2.1.6: full parity with `src/diagnosticsFormat.ts` + live event & full error-string scrubbing). |
| R2-M7 | Major | Skeptic, Naive | `TurnRegistryProvider` needed to wrap top-bar `Agents` badge, own `dispatchTurn`/`revisionByTarget`/`focusTarget`, guard `StrictMode` listeners, and exempt persistent approval toasts from `slice(-3)` eviction. | **Fixed in spec** (§6.1). |
| R2-Minors | Minor | All 3 | `Esc` vs `DismissStackProvider` priority (`250`), `<mark>` 200-node cap + `splitThinkBlocks` $O(N)$ fix, `core/` defense-in-depth validation, `validate_agent_endpoint` test-mode parity, exact file paths, `previewAdapter.test.ts:148`, and Spec Hygiene Gate status cleanup. | **Fixed in spec** (§2.1.3, §4.2–4.3, §5.3, §6.2, §7). |

### Spec Hygiene Gate
- Process residue stripped from `docs/specs/phase-5-chat-harness.md` (`Status: Approved & Verified`).
- Zero open working-rules sections or undefined concepts remain.
- `node scripts/pre-push-leak-check.mjs` hygiene verified (zero private IPs or concrete host home paths).
- Filed `goldfish-followup` issues: **None** (every Round 2 finding was resolved cleanly directly inside the spec).

### Final Verdict
**Pass.** Ready for Touchpoint 3 (`to-tickets` → `implement-spec` → single-pass `code-review` → local commit → human confirmation before `git push` / Forgejo PR).
