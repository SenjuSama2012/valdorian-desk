# Phase 6.2 — Glass DeskHost Seam, Glass TurnEngine & Shared Sync/Hermes Onboarding (Wave 2)

## Goal

Seal the glass-to-host seam (`DeskHost`) so every frontend module interacts with Tauri exclusively through one injected adapter, deepen the frontend `Turn Engine` (fixing double SQLite reloads, post-lock queue stalls, and deleting 365 lines of dead Phase-4 stream code), and unify `Sync Recovery Key` + Hermes/MCP setup across `Settings` and `Onboarding` (closing Forgejo `#15` and eliminating live security drift).

## Fence & Out of Scope

- **IS:** Frontend architecture deepening in `src/desk/`, `src/conclave/`, `src/settings/`, `src/onboarding/`, `src/sync/`, `src/main.tsx`, `src/App.tsx`, `src/Shell.tsx`, `src/hooks/use-global-shortcuts.tsx`, `src/diagnostics.ts`, `src/diagnosticsFormat.ts`, `src/mcpSettings.ts`, `src/McpApprovalHost.tsx`, `src/McpListenerNotice.tsx`, `src/components/theme-provider.tsx`, `src/components/RoomErrorBoundary.tsx`, `src/focus/focusModel.ts`, `src/library/LocalBookViewer.tsx` (URL sanitizer fix), and mechanical `useDesk()` / `DeskHost` import swaps in caller files (zero behavioral redesign of Wave 3 rooms).
- **IS NOT:** Rust backend changes (Wave 1), `ConversationThread` / `BoardPane` move / `EmbeddedWebviewDock` / `LyceumWorkspace` / full Markdown parser refactors (Wave 3), new visual themes, or new npm packages (`docs/TYPESCRIPT.md`).

---

## 1. Sealed & Injected `DeskHost` Seam (`src/desk/`)

### Problem
11 frontend modules (`App.tsx`, `deskScope.tsx`, `turnRegistry.tsx`, `McpApprovalHost.tsx`, `mcpListenerError.ts`, `Writer.tsx`, `Reader.tsx`, `AthenaeumHall.tsx`, `LocalBookViewer.tsx`, `ExportDossierModal.tsx`, `UpdateSection.tsx`, plus `theme-provider.tsx`) import `@tauri-apps/*` directly. Four fragmented event buses cause silent desyncs (`Home.tsx` mutates Focus without emitting `FOCUS_CHANGED_EVENT`, leaving `Desk Status Bar` stale), `isSafeHttpUrl` fails to reject embedded credentials (`https://user:pass@evil.com`), `previewAdapter` passes unvalidated URLs to `window.open`, `McpApprovalHost` / `McpListenerNotice` bypass IPC error sanitization, and `src/desk/index.ts`'s top-level-`await` singleton blocks room-level tests against `previewAdapter`.

### Design & Contracts
- **Canonical URL validator (`src/desk/urlGuard.ts`):**
  - Export `normalizeSafeHttpUrl(raw: string): string | null` and `isSafeHttpUrl(raw: string): boolean`: trim `raw`, reject C0/DEL control characters (`[\u0000-\u001F\u007F]`) and raw authority `@` (`http://@host`, `http://:@host`), require `parsed.protocol === "https:" || parsed.protocol === "http:"` with `parsed.username === "" && parsed.password === ""`, and return canonical `parsed.href`.
  - Also export `validateHermesGatewayUrl(raw: string): string | null` matching Rust's `validate_agent_endpoint_strict` (`http:`/`https:`, empty userinfo, explicit port `:8642`, empty query/fragment, no `..`, blocking `169.254.0.0/16`, `fe80::/10`, `0.0.0.0`/`::`, multicast, broadcast).
  - Adopt `normalizeSafeHttpUrl` across `ChatMessageBody.tsx`, `src/markdown.tsx`, `src/library/libraryModel.ts` (replacing duplicate `isValidHttpUrl`), `AthenaeumHall.tsx`, `Writer.tsx`, `previewAdapter.ts` (`researchBrowserOpen` and `calibreBrowserOpen` validate and pass canonical URL before `window.open`), and `LocalBookViewer.tsx` (strip control chars & trim before EPUB scheme detection, block protocol-relative `//` links, remove any external `href` failing `normalizeSafeHttpUrl`).
- **Extend `DeskClient` into `DeskHost` (`src/desk/client.ts`, `types.ts`, `tauriAdapter.ts`, `previewAdapter.ts`):**
  - Keep `DeskClient` as the base interface (`export interface DeskHost extends DeskClient`) so existing plain-TS helpers stay compatible.
  - Define explicit `DeskHostEvents` map in `src/desk/types.ts` (with runtime payload guards on every topic — zero `any`/overriding `as`):
    - `"store-changed": StoreNote | null` (aligning with `src/conclave/storeChanged.ts`'s `StoreNote` and handling `lib.rs:246`'s unit `()` / `null` sync emit without dropping refreshes)
    - `"focus-changed": void`
    - `"agent-stream": AgentStreamPayload`
    - `"onboarding-updated": void`
    - `"auth-updated": void`
    - `"research-url": { url?: string }`
    - `"mcp-approval-requested": McpProposal`
    - `"mcp-listener-error": string | null`
    - `"update-progress": UpdateProgressPayload`
    *(Note: `"desk://calibre-url"` and `"desk://sync-updated"` have zero frontend subscribers today and stay out of scope until consumed.)*
  - Add `subscribe<K extends DeskHostEventName>(topic: K, handler: (payload: DeskHostEvents[K]) => void): () => void` and `subscribeReady<K extends DeskHostEventName>(topic: K, handler: ...): Promise<() => void>` (with dispose-before-resolve cleanup so React `StrictMode` double-mounts never leak duplicate Tauri listeners).
  - **In-process event emitter inside BOTH adapters (no public forgeable `DeskHost.emit()`):**
    - Auto-emit `"auth-updated"` on mutating `auth*`/`localLock*` calls **only on actual state transitions** (`authRegister`, `authVerifyTotp`, `authLogout`, `authTotpConfirm`, `authTotpDisable`, `authRevokeDevice`, `localLockEnable`, `localLockChangePassphrase`, `localLockUpdateTimeout`, `localLockDisable`, `localLockLockNow`; `authLogin` only when `outcome.status === "authenticated"`; `localLockUnlock` only when `res.unlocked === true`, and drop duplicate `onUnlocked` reload in `App.tsx`).
    - Auto-emit `"onboarding-updated"` in-process inside `previewAdapter` only (`tauriAdapter` already receives Rust's `desk://onboarding-updated`, preventing double `loadBootState()`).
    - Auto-emit `"focus-changed"` **strictly on Focus line mutations only** (`addFocusLine`, `setFocusLineDone`, `updateFocusLine`, `deleteFocusLine`, `graduateFocusLine`, `importFocusLegacy` — **explicitly excluding** `saveFocusSitting` and `setFocusPinnedCard` so debounced scratchpad typing never triggers a self-overwrite reload).
    - Delete `FOCUS_CHANGED_EVENT` and `emitFocusChanged()` from `src/focus/focusModel.ts` and migrate all callers (`FocusRoom.tsx`, `Home.tsx`, `FocusSheetWidget.tsx`, `Writer.tsx`, `AdlerStudyRail.tsx`) to `host.subscribe("focus-changed", ...)`.
    - `previewAdapter.ts` removes all 5 `window.dispatchEvent` hacks and emits `"store-changed"` with valid `StoreNote` objects on preview mutations.
  - **Host shell primitives on `DeskHost`:**
    - `isDesktop: boolean`
    - `pickFile(options?: FileDialogOptions): Promise<string | null>`, `pickDirectory(options?: FileDialogOptions): Promise<string | null>`, `saveFile(options?: SaveDialogOptions): Promise<string | null>` (return `null` in preview; `Writer.tsx` keeps its Blob fallback when `!host.isDesktop`).
    - `openExternalUrl(url: string): Promise<boolean>` — calls `normalizeSafeHttpUrl(url)`; returns `false` on invalid URL; on desktop calls `@tauri-apps/plugin-opener` `openUrl(canonical)` inside `try/catch` and **fails closed** returning `false` (never falling back to `window.open`); in preview opens `canonical` via `window.open(canonical, "_blank", "noopener,noreferrer")`.
    - `setWindowTheme(theme: "light" | "dark" | null): Promise<void>` — folds `theme-provider.tsx`'s Tauri window theme call into `DeskHost` so **zero** `@tauri-apps/*` imports exist outside `src/desk/tauriAdapter.ts`.
    - `mcpApprove(proposalId: string): Promise<void>`, `mcpDeny(proposalId: string): Promise<void>`, `mcpListenerError(): Promise<string | null>` — routed through `tauriAdapter`'s sanitized error logger. Harden `McpApprovalHost` with an in-flight `proposalId` double-submit guard, dismissal on expired/failed deny (never trapping the modal), bounded `max-h-60 overflow-y-auto break-words` dialog body, and `sanitizeDiagnosticsText` on all displayed errors. Collapse `src/mcpListenerError.ts` down to pure `listenerErrorMessage` and update `src/mcpListener.test.ts` + `src/settings/McpSection.tsx`.
- **Async Boot, Injection & Global `Esc` Seam (`src/desk/DeskProvider.tsx`, `src/main.tsx`, `src/hooks/use-global-shortcuts.tsx`):**
  - Export `createDeskHost(): Promise<DeskHost>` (removing top-level `await` from `src/desk/index.ts`), `DeskProvider`, and `useDesk(): DeskHost`.
  - `src/main.tsx` keeps `<NextThemesProvider>` outside `<DeskBootstrap>` (so boot loading/error shells are themed), mounts `<DeskProvider host={host}><TauriThemeSync /><BrowserRouter><App /></BrowserRouter></DeskProvider>` once resolved, and installs `installGlobalErrorHandlers(host)` inside `DeskBootstrap` (returning a cleanup function for test isolation).
  - Lift `<DismissStackProvider>` into `src/App.tsx` above `<OnboardingWizard>` and `<Shell>` (removing `<DismissStackProvider>` from `src/Shell.tsx`), and move the single `Escape` `keydown` listener into `DismissStackProvider` (removing duplicate `dismissTop()` handling from `useGlobalShortcuts` so `Esc` works in Onboarding modals and never double-pops inside `Shell`).
  - Pass `host` into `<RoomErrorBoundary host={host}>` (class component) and `reportDeskError(host, ...)`, delete the global `export const desk` singleton and `deskBridge()` export, and update `src/desk/previewAdapter.test.ts`.

---

## 2. Deep Glass `TurnEngine` & Dead Phase-4 Stream Deletion (`src/conclave/`)

### Problem
`src/conclave/turnRegistry.tsx` (751 lines) exposes a 23-member context with stringly-typed keys, 3 duplicated dispatchers, unused `midnight` plumbing, double SQLite reloads on turn completion, a post-`Local App Lock` hydration queue stall (`templatesRef` is empty), prototype-pollution-prone plain `Record<string, ...>` indexing on unvalidated `target_key`, unbounded `lastSeqByTurnRef` leaks on error/finish, raw unsanitized error banners, and no double-submit guard on `respondApproval`. Meanwhile `useTurnStream.ts` + `streamEvent.ts` + their 2 test files (365 lines) have zero production callers.

### Design & Contracts
- **Delete dead Phase-4 stream code:** Remove `src/conclave/useTurnStream.ts`, `src/conclave/useTurnStream.test.ts`, `src/conclave/streamEvent.ts`, and `src/conclave/streamEvent.test.ts` (365 lines), and delete unused `DispatchTemplate.midnight` plumbing.
- **Framework-agnostic `TurnEngine` (`src/conclave/turnEngine.ts`):**
  - Re-exports or migrates reducer helpers cleanly (updating `phase5Harness.test.ts` and `QueuedPromptsBar.tsx` imports).
  - Tighten `parseTargetKey` to `/^(drawer|agent|room):([1-9][0-9]*)$/` + `Number.isSafeInteger(id)`, validate both `payload.target_key` and `HYDRATE_SNAPSHOTS` `snap.target_key`, always key `Map`s by canonical `${parsed.kind}:${parsed.id}`, and bound `lastSeqByTurn` (FIFO max 256) with cleanup on `FINISH_TURN`, `MARK_TURN_ERROR`, and terminal stream events. Update `phase5Harness.test.ts` assertions accordingly.
  - Accepts one `TurnEnginePort` adapter at its seam:
    - Transport: `streamTurn(target, turnId, request, onChannelEvent)`, `cancelTurn(turnId)`, `respondApproval(turnId, runId, approvalId, decision)`, `listActiveTurns()`, `subscribeStream(handler)`, `logError(scope, message)`
    - Notifications: `pushToast(toast)` (covering approval toasts, background reply toasts, queue-full/cancel/expired warnings), `dismissToast(id)`
    - Visibility/routing: `isTargetVisible(target)`, `focusTarget(target)`
  - **Unified `dispatch(target, request)` & hydrated queue drain:**
    - `TurnDispatchRequest`: `{ kind: "drawer"; text: string; contextPrefix?: string | null; label: string; speaker: string; skipUserAppend?: boolean } | { kind: "agent"; text: string; label: string; speaker: string; skipUserAppend?: boolean } | { kind: "room"; text: string; agentIds: number[] | null; fromAgentId?: number | null; skipUserAppend?: boolean; label: string; speaker: string }`.
    - `send(request)` returns `{ ok: boolean; failedAgentId?: number | null; error?: string | null }` so `ChatRoom`/`AgentDrawer` handle optimistic rollback and partial-room `Retry` while `useEffect([revision])` is the **sole** SQLite message/seat reloader (no double reload).
    - `QueuedPrompt` stores `contextPrefix?: string | null` explicitly so `UPDATE_QUEUED_PROMPT` preserves it on edit; draining a queued prompt after `Local App Lock` hydration derives `label`/`speaker` from `ActiveTurnState` (populated by `ActiveTurnSnapshot.agent_name`) and `TurnTarget` without requiring `templatesRef`.
  - **Single-settlement deduplication (fixes double SQLite reload):**
    - Track a bounded `settledTurnIds` FIFO set (max 128) so whichever arrives first — `streamTurn` IPC resolution or stream `"done"` — increments `revision` **exactly once** per `turnId`, while preserving mid-turn `"step_done"` `revision` increments for multi-agent rooms.
  - **Security & resilience:** Pass all `STREAM_EVENT` `kind === "error"` (`payload.text`), `MARK_TURN_ERROR`, `cancelTurn`, `respondApproval` messages, and `TurnEnginePort.logError` strings through `sanitizeDiagnosticsText` (and add `VALDORIAN_DESK_MCP_TOKEN` to `ENV_SECRET_RE` in `src/diagnosticsFormat.ts`); guard `respondApproval` with an in-flight `Set<string>` preventing double-submit; use `crypto.randomUUID()` (with `crypto.getRandomValues` fallback, no `Math.random()`).
- **Focused React hooks (`src/conclave/turnRegistry.tsx`):**
  - `useTurnTarget(target: TurnTarget | null)`: `{ turn, queue, send, enqueue, removeQueuedPrompt, updateQueuedPrompt, cancel, respondApproval, clearError, bumpRevision, revision }`.
  - `useTurnAlerts()`: `{ activeTurns, pendingApprovalCount, activeCount, getTargetStatus(target), focusTarget }`.
  - `useTurnNavigation()`: `{ drawerTarget, setDrawerTarget, followRoom, setFollowRoom, chatSelection, setChatSelection }`.

---

## 3. Shared `Sync Recovery Key` & Hermes Setup Modules (`src/sync/`, `src/mcpSettings.ts`, `Closes #15`)

### Problem
`AccountSecuritySection.tsx` (1,138 lines, `#15`) and `OnboardingWizard.tsx` (752 lines) duplicate the `Sync Recovery Key` ceremony and `Sync Server` help card with live security drift: Settings omits 60s clipboard auto-clear and spot-check; Onboarding omits `looksLikeRecoveryKey` import check, omits `hostUrl` on `saveGatewayApiKey`, ignores `!probe.ok`, silently rebinds MCP onto `ips[0]`, and falls back to `127.0.0.1` for remote pairing.

### Design & Contracts
- **Module-scoped Clipboard Auto-Clear Scheduler (`src/sync/clipboardGuard.ts`):**
  - `copySecretWithAutoClear(secret: string, ttlMs = 60_000): Promise<{ ok: boolean; expiresAtMs: number; error?: string }>` and `clearSecretClipboardNow(): Promise<void>`.
  - Awaits `navigator.clipboard.writeText(secret)` and surfaces errors cleanly (never claims `"Copied"` on rejection).
  - Schedules the 60s `navigator.clipboard.writeText("")` clear at **module scope** (deduplicating repeated copies) so unmounting `SyncRecoveryFlow` or `TotpEnrollmentDialog` never cancels the clear. If `writeText("")` rejects because the window is unfocused (`NotAllowedError`), set a `pendingClear` flag and retry automatically on `window` `focus` / `document` `visibilitychange` until cleared; invoke `clearSecretClipboardNow()` whenever `localLockLockNow()` engages.
  - Route **all** in-scope secret copies through `copySecretWithAutoClear`: `SyncRecoveryFlow`, `TotpEnrollmentDialog` backup codes, `OwnerInviteModal` invite code, `McpSection.tsx::copyMcpTokenOnce`, and Onboarding Quick Connect pairing prompt.
- **Shared Sync UI (`src/sync/`):**
  - `SyncRecoveryFlow.tsx` (supporting `mode: "generate" | "import"`, `presentation: "inline" | "modal"`, optional `initialKey?: RecoveryKeyDto | null`):
    - Displays all **11 groups** (`VALD-` + 10 five-character groups + 1 three-character checksum tail = 53 Crockford Base32 chars, reusing `onboardingModel.ts` & `accountSecurityModel.ts` helpers — never truncating the 11th checksum group!), `qr_png_base64` inside a dark-mode-safe white quiet zone (`bg-white p-3`), optional Print Recovery Card button, `copySecretWithAutoClear` with live wall-clock countdown, unbiased CSPRNG spot-check (`1..=10`), and `looksLikeRecoveryKey` validation on import.
    - While an unacknowledged one-time key is open in modal mode, **stay registered at `DISMISS_PRIORITY.blockingModal` with `active = true` and a consuming `dismiss` callback** (displaying an inline warning rather than closing — never setting `active = false`, so `hasBlockingModal()` remains `true` and `Cmd/Ctrl+1..7` / `Esc` cannot bypass or destroy the key).
  - `SyncServerDeployCard.tsx`: shared expanded card body (`valdorian-sync` explanation, 3-step instructions, `buildSyncServerDockerSnippet()`, optional `onAskHermes?: (prompt: string) => void` omitted during Onboarding outside `<Shell>`, and `Advanced Setup Guide` trigger opening `src/settings/SyncServerGuideModal.tsx`).
- **Unified Hermes & MCP Setup Workflows (extending existing `src/mcpSettings.ts`, plus `src/sync/usePairingCountdown.ts` for the React hook):**
  - Extend `src/mcpSettings.ts` with plain-TS workflows taking `{ desk, storage, now? }` (and sanitize all errors via `sanitizeDiagnosticsText` in `mcpSettingsFailure`, `McpSection.tsx`, and `UpdateSection.tsx`):
    - `connectLocalHermesMcpWorkflow(...)` (shared by Onboarding Step 3 and `McpSection`).
    - `configureRemoteHermesGateway(...)`: validates via `validateHermesGatewayUrl(normalized)` **before** calling `desk.saveGatewayApiKey(label, key, hostUrl)` (scoping `peers/{slug}-{hash}.env` per origin), runs `desk.probeHermesGateway`, returns structured `{ ok, probe, envPath?, error? }` (aborting before persisting `HomelabHost` or adding/updating agents when `!probe.ok`, while letting `HermesHomelabPanel` display `probe` diagnostics cleanly), and takes `agentMode: "add-default" | "update-existing"` (skipping duplicate `addAgent` if an agent on `sameGatewayOrigin` already exists).
    - `issueRemoteMcpQuickConnect(...)`: requires **explicit user confirmation** before rebinding MCP off `127.0.0.1` regardless of whether `ips.length` is `1` or `> 1`, strictly validates `bindIp` (non-loopback, non-unspecified, non-link-local IPv4, zero whitespace/newlines), `port` (`1..65535`), 6-digit `code`, and `normalizeSafeHttpUrl(mcpUrl)`, and never falls back to `127.0.0.1` for remote pairing. Onboarding Step 3 renders a clean bind-IP confirmation selector when `>= 1` mesh IP is detected (and lets remote gateway setup finish cleanly with a non-blocking MCP hint when `0` mesh IPs are detected). `src/sync/usePairingCountdown.ts` provides the shared wall-clock `expiresAtMs - Date.now()` countdown (auto-clearing at `0`).
- **Decompose `src/settings/AccountSecuritySection.tsx` (`Closes #15`):**
  - Extract focused sub-modules in `src/settings/`: `TotpEnrollmentDialog.tsx` (enrollment + `copySecretWithAutoClear` for backup codes + Disable 2FA modal, keeping `DISMISS_PRIORITY.blockingModal` `active = true` with a consuming `Esc` handler until backup codes are acknowledged), `LocalAppLockCard.tsx` (scrubbing passphrase inputs on cancel/close), `DeviceSessionsCard.tsx`, and `OwnerInviteModal.tsx`, each managing its own initial-focus and return-focus lifecycle, coordinated by a slim `useAccountSecurity()` state hook with sanitized errors and zero `window.dispatchEvent` calls.

---

## Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **Client-Side Cryptography & Clipboard Hygiene:** `SyncRecoveryFlow` renders all 11 groups (53 chars) verbatim, enforces `looksLikeRecoveryKey` on import, enforces `1..=10` CSPRNG spot-check before acknowledging generated keys, and uses module-scoped `copySecretWithAutoClear` (surviving unmount) on Recovery Keys and TOTP backup codes.
2. **External URLs & Safe Openers:** `isSafeHttpUrl` strictly requires `http:`/`https:` with empty `username`/`password`. `DeskHost.openExternalUrl` fails closed on desktop (zero `window.open` fallback) and `previewAdapter` validates `researchBrowserOpen`/`calibreBrowserOpen` through `isSafeHttpUrl`.
3. **Auth & Lock Integrity:** Adapter-internal `"auth-updated"` auto-emission ensures `App.tsx` immediately arms/disarms the `Local App Lock` idle timer and renders `<AppLockOverlay>` with zero forgeable public `DeskHost.emit()`.
4. **MCP & Remote Gateway Safety:** `configureRemoteHermesGateway` validates URLs and aborts on `!probe.ok` before persisting hosts/agents; `issueRemoteMcpQuickConnect` never silently binds unconfirmed network interfaces or emits `127.0.0.1` remote pairing prompts; `McpApprovalHost` and `McpListenerNotice` sanitize all displayed errors.
5. **Strict TS & Dependencies:** Zero new npm packages; zero `any`, overriding `as`, non-null `!`, `@ts-*`, or `dangerouslySetInnerHTML`.

---

## UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

- **Interactive states:** Every extracted card/modal renders explicit loading, empty, and sanitized error states; clipboard copy failures surface inline feedback; `SyncServerDeployCard` omits `"Ask Hermes to Deploy"` when `onAskHermes` is absent (zero dead clicks in Onboarding); destructive actions require confirmation.
- **Keyboard & Focus Accessibility:** `DismissStackProvider` mounts in `App.tsx` above both Onboarding and Shell; standard modals preserve `role="dialog"`, `aria-modal="true"`, `Esc` close, and focus restoration; one-time secret acknowledgment modals (`SyncRecoveryFlow` generate mode, `TotpEnrollmentDialog` backup-code step) explicitly gate `Esc` to prevent accidental permanent secret loss.
- **Theme & Contrast Parity:** Semantic theme tokens everywhere, with one explicit contrast exception for scannable QR code quiet zones (`bg-white p-3` around `qr_png_base64`).
- **Responsive bounds:** Settings cards, 11-group Recovery Key display (`break-all`/wrapping grid), and Onboarding steps stay overflow-free down to `<= 640px`.

---

## Verification & Acceptance Criteria

- [ ] `grep -rn "@tauri-apps/" src/` returns matches **only** in `src/desk/tauriAdapter.ts`.
- [ ] `grep -rn "FOCUS_CHANGED_EVENT\|emitFocusChanged\|new CustomEvent(\"desk:" src/` returns zero matches.
- [ ] `src/conclave/useTurnStream.ts` and `src/conclave/streamEvent.ts` (and their tests) are deleted; zero references remain.
- [ ] `isSafeHttpUrl` tests verify rejection of `javascript:`, `file:`, `mailto:`, and `https://user:pass@example.com`.
- [ ] `DeskHost` tests verify Focus line mutations auto-emit `"focus-changed"`, `saveFocusSitting` does **not** emit `"focus-changed"`, and `auth*`/`localLock*` mutations auto-emit `"auth-updated"`.
- [ ] `TurnEngine` tests (against an in-memory `TurnEnginePort`) verify: seq deduplication & cleanup, single settlement per `turnId` (no double reload), mid-turn `step_done` refresh, post-lock hydrated queue auto-drain & `contextPrefix` preservation on edit, `respondApproval` double-submit guard, prototype-pollution-safe `target_key` handling, and visibility-gated `Approval Card` toasts.
- [ ] `src/mcpSettings.ts` tests verify `isSafeHttpUrl` guard, `hostUrl` passed to `saveGatewayApiKey`, abort on `!probe.ok`, no duplicate agent on `"update-existing"`, no `127.0.0.1` remote pairing fallback, and wall-clock pairing expiry countdown.
- [ ] `SyncRecoveryFlow` & `clipboardGuard` tests verify all 11 groups rendered, unmount-surviving 60s clipboard auto-clear + rejection handling, `1..=10` spot-check gating, and `looksLikeRecoveryKey` import validation.
- [ ] `AccountSecuritySection.tsx` decomposed into focused sub-modules (`Closes #15`).
- [ ] `bun test`, `bun run build`, and `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` pass with 0 errors and 0 findings.
