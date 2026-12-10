# Spec: Phase 4.3 — First-Run Onboarding Wizard

- **Wayfinder Map:** Forgejo `#1` (*Phase 4 Wayfinder Map: Auth & 2FA, E2EE Multi-Device Sync, and First-Run Onboarding*)
- **Decision Ticket:** Forgejo `#6` (*Track 4.3: First-Run Onboarding & Settings Auth/Sync UX*)
- **Depends On:** `docs/specs/phase-4-1-auth-2fa.md` (Track 4.1 Auth & Local App Lock) & `docs/specs/phase-4-2-e2ee-sync.md` (Track 4.2 E2EE Sync & Recovery Key)
- **Domain Terms (`GLOSSARY.md`):** **Home**, **Sync Account**, **Sync Server**, **Sync Recovery Key**, **Device Session**, **Local App Lock**

---

## 1. Purpose & Fence

### In Scope (Track 4.3)
1. **Onboarding Completion State (`core/src/db/onboarding.rs`, `core/src/db/schema.rs` `user_version = 33`, `docs/store-verbs.md`):**
   - Singleton table `onboarding_state` (`id INTEGER PRIMARY KEY CHECK (id = 1)`, `completed INTEGER NOT NULL DEFAULT 0`, `completed_at TEXT`).
   - **Auto-Complete for Existing Installs:** Migration `v33` runs before `Store::seed_if_empty()`, so a fresh DB has 1 board, 0 cards, 0 drafts, 0 books, 0 notes, and 0 agents. Migration `v33` checks for any existing user data (`boards > 1`, `board_cards > 0`, `drafts > 0`, `books > 0`, `notes > 0`, `highlights > 0`, `calendar_events > 0`, `focus_lines > 0`, `agents > 0`, `rooms > 0`, `chat_threads > 0`, `sync_account_state > 0`, or `local_app_lock > 0`). If any exist, it sets `completed = 1` with a UTC timestamp so upgrading users never see the first-run wizard.
2. **Local Hermes Auto-Detection & Onboarding IPC (`src-tauri/src/commands/onboarding.rs`, `src-tauri/src/mcp.rs`, `src/desk/*`):**
   - `onboarding_get_state() -> OnboardingStateDto` *(`completed: bool`, `completed_at: Option<String>`, `local_hermes_detected: bool` — resolves Hermes dir via `crate::hermes::hermes_home()` (evaluating `Err` to `false`), checks `symlink_metadata(&hermes_dir)` requiring `!is_symlink() && is_dir()`, THEN checks `symlink_metadata(&hermes_dir.join("config.yaml"))` requiring `!is_symlink() && is_file()`, never leaking concrete OS paths into the DTO!)*
   - Harden `connect_local_hermes_mcp_in` (`src-tauri/src/mcp.rs`) to reject a symlinked `hermes_dir` via `symlink_metadata` AND use a CSPRNG random temp filename opened with `OpenOptions::write(true).create_new(true)` + `mode(0o600)` (replacing predictable PID `create(true).truncate(true)`).
   - `onboarding_complete() -> OnboardingStateDto` *(sets `completed = 1`, emits `desk://onboarding-updated`)*
   - `onboarding_reset() -> OnboardingStateDto` *(sets `completed = 0, completed_at = NULL`, emits `desk://onboarding-updated`)*
   - Reuses Track 4.1 (`auth_register`, `auth_login`, `auth_verify_totp`), Track 4.2 (`sync_generate_recovery_key`, `sync_import_recovery_key`, `sync_get_status`), and existing codebase commands (`connect_local_hermes_mcp`, `create_mcp_pairing_code`, `detect_mesh_bind_ips`, `desk_settings`, `set_desk_settings`, `rebind_mcp_listener`, `probe_hermes_gateway`, `save_gateway_api_key`, `add_agent`) — zero duplicate backend logic.
3. **Centered 4-Step Onboarding Wizard (`src/onboarding/OnboardingWizard.tsx`, `src/onboarding/onboardingModel.ts`):**
   - **Root Render Gating in `src/App.tsx` (Strict Sequential Boot & Lock Precedence):**
     1. Call `desk.authGetStatus()` **first** (show neutral themed loading frame while resolving; on IPC error show a scrubbed retry screen).
     2. If `auth.is_locked === true` → render **only** `<AppLockOverlay />` (never call `onboarding_get_state()` while locked!). If `auth.is_locked` transitions to `true` mid-onboarding (e.g. idle lock), immediately unmount `<OnboardingWizard />` (triggering Step 2 secret scrubbing) and mount `<AppLockOverlay />`.
     3. Once `auth.is_locked === false` (on boot or immediately after `local_lock_unlock()` succeeds), call `desk.onboardingGetState()`. On IPC error, fail closed to the same scrubbed retry screen (and if the error indicates lock, re-fetch `desk.authGetStatus()` to mount `<AppLockOverlay />`).
     4. If `!onboarding.completed` → render **only** `<OnboardingWizard />` (unmounting `<Shell />`, `<Routes>`, and `<McpApprovalHost />`; note `<OnboardingWizard />` uses `ThemeProvider` / `BrowserRouter` from `src/main.tsx` and does not call `useDeskToast` or `useLook`).
     5. Else → render normal `<Shell />` + `<Routes>` + `<McpApprovalHost />`.
     6. `App.tsx` subscribes to Tauri event `desk://onboarding-updated` (empty payload; re-fetches `desk.onboardingGetState()`) AND `window.addEventListener("desk:onboarding-updated", ...)` (dispatched by `previewAdapter.ts` on `onboardingComplete`/`onboardingReset`) so clicking **"Re-run Setup Wizard"** in Settings swaps immediately to `<OnboardingWizard />`, and clicking **Enter Valdorian Desk** calls `onboardingComplete()` + `navigate("/")` to land cleanly on **Home**.
   - **Four Focused Steps (`max-w-2xl` centered card):**
     - **Step 1 — Account & Sync Mode:** If already signed in (e.g. wizard re-run), shows `"Signed in as <username>"` with **Continue**; otherwise choose **Start Local Only** (skips Step 2 straight to Step 3) OR **Sign In / Create Sync Account** (reuses a shared `<SyncAuthForm />` component extracted for both Settings and Onboarding: Sync Server URL defaulting to `""` / placeholder `https://sync.example.invalid`, explicit local/mesh `http://` checkbox, Bootstrap Token / Invite Code, inline MFA challenge).
     - **Step 2 — Sync Recovery Key Ceremony** *(shown only when signed into a Sync Account; strict 4-way state handling)*:
       - If `recoveryKey !== null` (active one-time generation ceremony in progress): keep showing the key + QR + spot-check until the spot-check passes (even though `syncStatus.key_loaded` flipped `true` on `201`)!
       - Else if `syncStatus.key_loaded === true`: show `"E2EE Sync Recovery Key is already loaded on this device"` + **Continue**.
       - Else if `syncStatus.server_key_check_initialized === false`: show an explicit **"Generate Sync Recovery Key"** button (plus **Skip for now** before generating; never auto-triggered in `useEffect`, preventing React StrictMode double-fire!) calling `sync_generate_recovery_key()`. Once `201` returns, disable **Back** until spot-check completes (preventing accidental loss of the one-time key), display formatted `VALD-XXXXX-...` + QR (`<img src="data:image/png;base64,...">`) + **Copy Key** (triggers a 60s best-effort clipboard clear + clipboard-manager notice) + **Print Recovery Card** (`window.print()` with `@media print` CSS — zero app-initiated disk writes) + **Single-Group Spot-Check** (picks 1 of 10 five-char Crockford groups via `crypto.getRandomValues` rejection sampling `byte < 250 ? (byte % 10) + 1`, enabling **Continue** on exact case-insensitive match).
       - Else if `syncStatus.server_key_check_initialized === true`: show **Enter Sync Recovery Key** input calling `sync_import_recovery_key()` (with **Skip for now** fallback so a user without their key right now is never trapped).
       - Else (`server_key_check_initialized === null` — offline/server error): **fail closed** (never call `sync_generate_recovery_key()`!), show a scrubbed error banner + **Retry** + **Skip for now**.
     - **Step 3 — Optional Hermes AI & Desk MCP:**
       - Prominent **Skip — Use Valdorian Desk Standalone** button at top and bottom.
       - **This Computer (1-Click Auto-Connect)** (highlighted when `local_hermes_detected === true`): reads `desk_settings().mcp_port` (default `14210`), calls `connect_local_hermes_mcp(port)` to wire `~/.hermes/config.yaml`.
       - **Remote Homelab / VPS** tab: guides Host Label, Gateway URL, and API Key — merges into `readHomelabHosts(localStorage)` via `normalizeHostBase` + `writeHomelabHosts` (`src/conclave/homelabModel.ts`), calls `probe_hermes_gateway`, `save_gateway_api_key` (receiving `envPath`), and `add_agent` with `endpoint = buildAgentEndpoint(hostUrl, "")`, `envPath`, and `apiKey: null` (single `.env` write, matching `HermesHomelabPanel.tsx`) — plus **5-Min Quick Connect** pairing (calls `detect_mesh_bind_ips`, `set_desk_settings` + `rebind_mcp_listener` via `saveMcpSettings`, then `create_mcp_pairing_code`, displaying the 6-digit code + copyable `buildQuickConnectPrompt` lifted alongside `formatPairingCode` into `src/mcpSettings.ts` so both `McpSection.tsx` and `OnboardingWizard.tsx` share one source of truth!).
     - **Step 4 — Ready:** Concise summary badges (`Local-Only` or `Sync Active`, `Hermes Connected` or `Standalone`), primary **Enter Valdorian Desk** button calling `desk.onboardingComplete()` + `navigate("/")`.
   - Settings → **Account & Security** (`src/settings/AccountSecuritySection.tsx`) adds a secondary **"Re-run Setup Wizard"** button calling `desk.onboardingReset()`.

### Out of Scope (Explicitly Parked)
- **Changes to Track 4.1 auth or Track 4.2 E2EE crypto protocols:** Track 4.3 consumes their IPC commands verbatim.
- **TOTP 2FA mandatory enrollment during onboarding:** TOTP 2FA remains optional-at-signup, recommended-in-Settings (per Track 4.1).
- **Android F-Droid onboarding UI:** Out of scope for Phase 4.

---

## 2. Schema, Store Verbs & `DeskClient` Contract

### 2.1 SQLite Migration (`core/src/db/schema.rs` `user_version = 33` + `core/src/db/onboarding.rs`)
Matches existing `core/src/db/` conventions (`id INTEGER PRIMARY KEY CHECK (id = 1)`, UTC ISO-8601 `TEXT`, `Result<T, String>` returning fixed generic user-facing errors, never leaking raw `rusqlite` strings):
```sql
CREATE TABLE IF NOT EXISTS onboarding_state (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    completed    INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT
);
```
**Core Store Verbs (`core/src/db/onboarding.rs` + `docs/store-verbs.md`):**
- `get_onboarding_state(&self) -> Result<OnboardingStateRow, String>`
- `set_onboarding_completed(&self, completed: bool) -> Result<OnboardingStateRow, String>` *(sets UTC `completed_at` when `true`, resets `completed_at = NULL` when `false`)*

### 2.2 IPC & `DeskClient` Contract (`src-tauri/src/commands/onboarding.rs` + `src/desk/*`)
All 3 Rust commands enforce `require_unlocked(&lock_state)?` and map to `DeskClient` camelCase methods:
- `onboarding_get_state` → `desk.onboardingGetState(): Promise<OnboardingStateDto>`
- `onboarding_complete` → `desk.onboardingComplete(): Promise<OnboardingStateDto>`
- `onboarding_reset` → `desk.onboardingReset(): Promise<OnboardingStateDto>`
- In `previewAdapter.ts` (`bun run dev` browser preview): maintains an in-memory `completed` boolean (defaulting to `true` so dev preview lands directly on Home) toggled by `onboardingComplete()` / `onboardingReset()` so "Re-run Setup Wizard" works cleanly in browser preview too.

---

## 3. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **Secret Hygiene Across Steps 1–3:** All secret inputs (password, bootstrap token, invite code, TOTP code, Recovery Key import/spot-check, Remote Hermes API key) set `autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off"` and are explicitly scrubbed from React state (`""` / `null`) on step transition and component unmount. Recovery Key Print uses `@media print` (`window.print()`) with zero app-initiated disk writes; **Copy Key** schedules a 60s best-effort clipboard clear with a clipboard-manager notice.
2. **Symlink-Safe Local Hermes Detection & Zero Path Leakage:** `onboarding_get_state()` uses `crate::hermes::hermes_home()`, checks `symlink_metadata` on both `hermes_dir` (`!is_symlink && is_dir`) and `config.yaml` (`!is_symlink && is_file`), and returns only `local_hermes_detected: bool` (never concrete OS paths). `connect_local_hermes_mcp_in` rejects symlinked `hermes_dir`.
3. **Lock Precedence:** `AppLockState` (`is_locked == true`) always takes precedence over Onboarding in both Rust IPC (`require_unlocked`) and `src/App.tsx` sequential boot.
4. **Unbiased CSPRNG Spot-Check Index:** Uses `crypto.getRandomValues` with rejection sampling (`byte < 250`, `(byte % 10) + 1`).
5. **Scrubbed Error Banners & Safe Rendering:** All Onboarding error banners pass through `sanitizeDiagnosticsText` (`src/diagnosticsFormat.ts`); QR renders strictly via `<img>` (zero `dangerouslySetInnerHTML`, zero unlisted npm packages).

---

## 4. UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

- **Centered Stepper Card:** `max-w-2xl mx-auto`, responsive down to `<= 640px` with zero horizontal overflow; uses existing theme tokens (`bg-background`, `bg-card`, `text-foreground`, `border-border`) for WCAG AA contrast in Light and Dark themes.
- **Full Keyboard & Accessibility Coverage:** All step buttons, inputs, and mode toggles are keyboard-focusable (`Tab`/`Enter`/`Space`); active step heading receives programmatic focus on step transition; errors announce via `role="alert"`.
- **Interactive States:** Explicit loading states on Sign-In / Key Generation / 1-Click Local Hermes / Remote Probe; scrubbed inline error banners with Retry; explicit Skip buttons on every optional step so no user can ever get trapped.

---

## 5. Testing Surface

1. **`core` Rust unit tests (`core/src/db/onboarding.rs`):**
   - Fresh pre-seed DB → `migrate_v33` leaves `completed = 0`.
   - DB with any existing card, draft, book, note, second board, or configured agent → `migrate_v33` auto-sets `completed = 1`.
   - `set_onboarding_completed(true)` sets `completed_at`; `set_onboarding_completed(false)` resets `completed_at = NULL`.
2. **`src-tauri` Rust unit tests (`src-tauri/src/commands/onboarding.rs`, `src-tauri/src/mcp.rs`):**
   - `onboarding_get_state` enforces `require_unlocked`, rejects symlinked `.hermes` dir AND symlinked/directory `config.yaml`, and returns boolean only.
   - `connect_local_hermes_mcp_in` rejects a symlinked `.hermes` directory.
3. **Frontend `bun:test` tests (`src/onboarding/onboardingModel.test.ts`):**
   - Step transitions (`Local-Only` skips Step 2; Step 2 strict 4-way branch for `key_loaded`, `false`, `true`, `null`), unbiased spot-check index (`1..=10`) & case-insensitive matcher, and `App.tsx` root render precedence (`Locked > Onboarding > Shell`).
