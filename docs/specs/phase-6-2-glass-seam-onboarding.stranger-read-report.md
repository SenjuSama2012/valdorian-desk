# Stranger-Read Report — `docs/specs/phase-6-2-glass-seam-onboarding.md`

## Fence
- **IS:** Frontend architecture deepening in `src/desk/`, `src/conclave/`, `src/settings/`, `src/onboarding/`, `src/sync/`, `src/main.tsx`, `src/App.tsx`, `src/Shell.tsx`, `src/diagnostics.ts`, `src/mcpSettings.ts`, `src/McpApprovalHost.tsx`, `src/McpListenerNotice.tsx`, `src/components/theme-provider.tsx`, `src/focus/focusModel.ts`, and mechanical `useDesk()` caller updates.
- **IS NOT:** Rust backend changes (Wave 1), `ConversationThread` / `BoardPane` move / `EmbeddedWebviewDock` / `LyceumWorkspace` / full Markdown parser refactors (Wave 3), new visual themes, or new npm packages.

---

## Round 1 — 2026-12-10

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Triage |
| --- | --- | --- | --- | --- |
| W2-R1-01 | Blocker | Hostile, Skeptic | `isSafeHttpUrl` allows embedded credentials (`user:pass@`), `previewAdapter` `researchBrowserOpen`/`calibreBrowserOpen` call unvalidated `window.open`, and desktop `openExternalUrl` must fail closed (no `window.open` fallback). | **Fix** (added `src/desk/urlGuard.ts` & tightened §1) |
| W2-R1-02 | Blocker | Naive, Skeptic, Hostile | `"auth-updated"` & `"focus-changed"` have zero Rust `desk://` emitters; `DeskHost` needs adapter-internal auto-emission (no public forgeable `emit()`) and `"focus-changed"` must exclude `saveFocusSitting` to prevent FocusRoom scratchpad data loss. | **Fix** (updated §1 & Trust Boundary) |
| W2-R1-03 | Blocker | Hostile | `SyncRecoveryFlow` unmount cleanup cancelling the 60s clipboard timer breaks the normal Copy → Continue happy path; needs module-scoped `copySecretWithAutoClear` surviving unmount (and covering TOTP backup codes). | **Fix** (updated §3 & Trust Boundary) |
| W2-R1-04 | Blocker | Naive, Skeptic, Hostile | Recovery Key is **11 groups** (`VALD-` + 10×5 + 1×3 = 53 chars, spot-check `1..=10`), not 10 groups; needs QR code (`bg-white` quiet-zone exception), Print button, and `Esc` gating during one-time key/backup acknowledgment. | **Fix** (updated §3 & UI Surface Contract) |
| W2-R1-05 | Blocker | Hostile, Skeptic, Naive | `hermesSetup` overlapped `src/mcpSettings.ts`, overclaimed backend SSRF check on `save_gateway_api_key`, didn't abort on `!probe.ok`, risked duplicate agents on `HermesHomelabPanel`, and silently rebound `ips[0]` / fell back to `127.0.0.1`. | **Fix** (extended `src/mcpSettings.ts`, updated §3) |
| W2-R1-06 | Blocker | Naive, Skeptic, Hostile | `useTurnTarget` / `useTurnAlerts` omitted queue edit/remove, `bumpRevision`, `activeTurns`, `focusTarget`, and drawer/chat navigation state; `TurnEngine` needed typed `TurnDispatchRequest`, single-settlement `settledTurnIds`, `Map`/validated `target_key`, `lastSeqByTurn` eviction, sanitized errors, `respondApproval` double-submit guard, and removal of dead `midnight`. | **Fix** (updated §2) |
| W2-R1-07 | Major | Hostile, Naive | `SyncServerDeployCard` `"Ask Hermes to Deploy"` is a dead click in Onboarding outside `<Shell>`; make `onAskHermes` optional and lift `DismissStackProvider` into `App.tsx`. | **Fix** (updated §1, §3, UI Surface Contract) |
| W2-R1-08 | Major | Hostile, Naive, Skeptic | Clarify async `<DeskProvider>` boot in `src/main.tsx` (folding `setWindowTheme` into `DeskHost`), `createDeskHost()`, non-React `diagnostics.ts(host)` injection, `subscribeReady` for `McpListenerNotice`, error sanitization in `McpApprovalHost`/`McpListenerNotice`, and full `AccountSecuritySection` sub-modules (`TotpEnrollmentDialog` + Disable 2FA, `LocalAppLockCard`, `DeviceSessionsCard`, `OwnerInviteModal`). | **Fix** (updated §1 & §3) |

**Round 1 Verdict:** Needs Round 2 verification (all Blockers/Majors fixed autonomously; 0 Hand-Backs).

---

## Round 2 (Final) — 2026-12-10

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed).

### Real Fixes Applied to `docs/specs/phase-6-2-glass-seam-onboarding.md`
1. **URL & EPUB Sandbox Hardening:** Added `normalizeSafeHttpUrl` (trim, reject C0/DEL control chars & raw `@` authority, return canonical `parsed.href`) and `validateHermesGatewayUrl` (strict `:8642` / SSRF pre-check before `saveGatewayApiKey`) in `src/desk/urlGuard.ts`; fixed `LocalBookViewer.tsx` EPUB whitespace/tab/`//` scheme bypass; failed closed on desktop `openExternalUrl`.
2. **Global `Esc` & One-Time Secret Protection:** Added `src/hooks/use-global-shortcuts.tsx` to Fence, moved the single `Escape` listener into lifted `DismissStackProvider` (removing duplicate `Shell` provider and `useGlobalShortcuts` dispatch), and kept `SyncRecoveryFlow` (generate) & `TotpEnrollmentDialog` (backup codes) registered at `DISMISS_PRIORITY.blockingModal` with `active = true` + consuming callback so `hasBlockingModal()` stays `true`.
3. **Clipboard & Error Hygiene:** Added unfocused `NotAllowedError` retry-on-focus + `clearSecretClipboardNow()` on lock in `clipboardGuard.ts`, wired `McpSection::copyMcpTokenOnce`, `OwnerInviteModal`, and Onboarding pairing prompt through `copySecretWithAutoClear`, sanitized all `TurnEngine` stream/approval errors + `mcpSettings`/`McpSection`/`UpdateSection`, and added `VALDORIAN_DESK_MCP_TOKEN` to `ENV_SECRET_RE`.
4. **Seam & Contract Alignment:** Fixed `TurnDispatchRequest` (`room.agentIds: number[] | null`, `agent.skipUserAppend?: boolean`, removed duplicate `drawer.payload`, `send()` returns `{ ok, failedAgentId?, error? }`, `respondApproval(turnId, runId, approvalId, decision)`), tightened `parseTargetKey` regex + `HYDRATE_SNAPSHOTS` + 256-entry `lastSeqByTurn` cap, aligned `DeskHostEvents["store-changed"]` to `StoreNote | null`, gated `"auth-updated"` on actual state transitions, added dispose-before-resolve `subscribe()` cleanup, required explicit confirmation before rebinding MCP off `127.0.0.1` for 1 or >1 interfaces + Onboarding Step 3 bind-IP UI, hardened `McpApprovalHost` double-submit & expired-proposal dismissal, kept `<NextThemesProvider>` outside `DeskBootstrap` + `<BrowserRouter>` inside + `<RoomErrorBoundary host={host}>`, and split `usePairingCountdown` to `src/sync/usePairingCountdown.ts`.

### Filed `goldfish-followup` Issues
None (all Round 2 Blockers and Majors resolved directly in the spec).

**Spec Hygiene Gate:** Clean (zero process residue, zero open working rules).
**Pass.**
