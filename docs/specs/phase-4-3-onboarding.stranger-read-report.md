# Stranger-Read Report: `docs/specs/phase-4-3-onboarding.md`

## Round 1

- **Spec:** `docs/specs/phase-4-3-onboarding.md`
- **Fence:**
  - **IS:** Track 4.3 — `onboarding_state` migration `v33` with existing-install auto-complete, `onboarding_get_state`/`onboarding_complete`/`onboarding_reset` IPC + `DeskClient` seam, centered 4-step `OnboardingWizard.tsx` (Account/Mode → Recovery Key Ceremony with Copy/Print/Spot-Check → Optional Hermes 1-Click Local / Remote Quick Connect → Ready), root `App.tsx` render precedence (`Locked > Onboarding > Shell`), and Settings "Re-run Setup Wizard" button.
  - **IS NOT:** Modifying Track 4.1 auth or Track 4.2 E2EE crypto protocols, mandatory 2FA on signup, or Android F-Droid onboarding.
- **Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`, 7-Point Security Pass)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R1-01 | **Blocker** | Hostile, Skeptic, Naive | `App.tsx` boot fetched `onboarding_get_state()` concurrently with `auth_get_status()`, failing when `is_locked == true` under `require_unlocked` | **Fix** (sequential boot: `auth_get_status()` first; call `onboarding_get_state()` only when `!is_locked` and after unlock; unmount wizard immediately if `is_locked` becomes `true`) |
| R1-02 | **Blocker** | Hostile, Skeptic, Naive | Parent `.hermes` symlink bypass + missing `is_file()` on `config.yaml` + nonexistent `dirs::home_dir()` crate instead of `crate::hermes::hermes_home()` | **Fix** (reuse `hermes::hermes_home()`, check `symlink_metadata` `!is_symlink && is_dir` on `.hermes` and `!is_symlink && is_file` on `config.yaml`, harden `connect_local_hermes_mcp_in`) |
| R1-03 | **Blocker** | Skeptic, Naive, Hostile | Nonexistent command names (`probe_homelab_gateway`, `add_homelab_agent`) and unmounted Agent Drawer / missing `set_desk_settings` + `rebind_mcp_listener` in Step 3 | **Fix** (use real commands `probe_hermes_gateway`, `add_agent`, `save_gateway_api_key`, `desk_settings`, `set_desk_settings`, `rebind_mcp_listener`; render copyable pairing code/prompt directly in wizard) |
| R1-04 | **Major** | Hostile, Skeptic, Naive | Step 2 unhandled `key_loaded == true` & `server_key_check_initialized == null` (fail-open risk), plus StrictMode/Back key-loss hazard, clipboard TTL, and secret input scrubbing | **Fix** (strict 4-way branch: `key_loaded` → Active, `=== false` → explicit button generate + disable Back until spot-check, `=== true` → import, `=== null` → fail-closed Retry/Skip; 60s clipboard clear + scrub all secret inputs on leave/unmount) |
| R1-05 | **Major** | Skeptic, Naive | Missing `App.tsx` state propagation on `onboarding_reset()` / `onboarding_complete()` and missing `navigate("/")` | **Fix** (emit `desk://onboarding-updated` / App callback + explicit `navigate("/")` on complete) |
| R1-06 | **Minor** | Hostile, Skeptic, Naive | `sanitizeDiagnosticsText` + generic DB errors, shared `<SyncAuthForm />` extraction, `previewAdapter.ts` mutator contract, `set_onboarding_completed(false)` clears `completed_at`, `migrate_v33` `books > 0` / `notes > 0` heuristic, rejection sampling on CSPRNG spot-check index | **Fix** (all specified cleanly) |

- **Round 1 Verdict:** **Proceed to Round 2** after applying all autonomous Fixes (`0 Hand back` items).

---

## Round 2 (Final Verification Pass)

- **Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`, 7-Point Security Pass)
- **Raw Counts:** Hostile: **0 Blockers, 0 Majors**, 2 Minors · Naive: **0 Blockers, 0 Majors**, 3 Minors, 2 Nits · Skeptic: **0 Blockers**, 2 Majors, 2 Minors

### Deduplicated Findings & Fixes Applied

| ID | Severity | Raised By | Summary | Move |
| --- | --- | --- | --- | --- |
| R2-01 | **Major** | Skeptic, Naive | Browser-preview `onboarding_reset()` propagation from `AccountSecuritySection` to root `App.tsx` | **Fix** (`previewAdapter.ts` dispatches `window` `CustomEvent("desk:onboarding-updated")` alongside Tauri `desk://onboarding-updated`) |
| R2-02 | **Major** | Skeptic, Naive | `buildQuickConnectPrompt` & `formatPairingCode` were module-private in `McpSection.tsx` | **Fix** (lift both into `src/mcpSettings.ts` + merge `readHomelabHosts` + single `.env` write via `envPath`) |
| R2-03 | **Minor** | Hostile | `connect_local_hermes_mcp_in` temp-file write used predictable PID + `create(true).truncate(true)` | **Fix** (added CSPRNG temp suffix + `create_new(true)` + `mode(0o600)`) |
| R2-04 | **Minor** | Hostile, Naive | Explicit fail-closed retry/lock re-check on `onboardingGetState()` error; keep active `RecoveryKeyDto` ceremony visible until spot-check passes; `hermes_home()` `Err` → `false` | **Fix** (all applied cleanly in `docs/specs/phase-4-3-onboarding.md`) |

- **Follow-Up Issues Filed:** None required (all Round 2 findings were unambiguously fixed in the spec).
- **Spec Hygiene Gate:** Clean (zero process residue, zero open working-rules sections).

**Pass.**
