# Tier 1 — Dev-Server / Browser Preview Fuzz (`web-browser`)

Use Tier 1 for web apps, UI-bearing SPAs, fast feature checks, and the browser-preview leg of dual-mode fuzzing.

## Worker Limits & Binding

- **Worker cap:** `1–4` parallel browser subagents or Playwright workers (follow the hardware-aware sizing table in `SKILL.md`).
- **Loopback only:** Bind every dev server and static preview server strictly to `127.0.0.1` (never `0.0.0.0`).
- **Pre-release `dist/` check:** On Full Milestone / Pre-Release runs, test the **built production `dist/` bundle** served from a plain loopback static server — not Vite/framework dev middleware alone — so broken asset paths, missing fonts, and CSP/build-time issues surface before shipping.

## Unavailable-Driver Fallback

If neither Playwright nor a browser subagent/MCP is available in the environment:
- Report the missing driver explicitly.
- Run Tier 3 / static checks where applicable or output a concise manual test checklist.
- **Never** mark a Tier 1 run as passed without actually driving the rendered app.

## Core Exploratory Sweeps

1. **Runtime Error Hook:** Capture `window.onerror`, `unhandledrejection`, `console.error`, and failed network requests (`>= 400`, excluding intentionally tested negative cases). Zero uncaught errors is a Hard Floor requirement.
2. **Interactive State & Draft-Persistence Matrix:** Execute all 4 flows from `SKILL.md` §4 (unsaved draft survival, keyboard-only completion, `900×700` / `1024×768` / `1280×800` / `1440×900` collision sweep, and dark/light theme polarity sweep).
3. **Adversarial Input Probes:** Empty/whitespace submissions, maximum-length strings, Unicode/BiDi/emoji/control characters, HTML/script strings (`<img src=x onerror=alert(1)>`), rapid double-clicks, and back/forward navigation mid-request.
4. **Persona Splits (Parallel Workers):**
   - Worker 0: First-Time / Everyday User (cold start, empty states, plain-language clarity, primary CTA reachability).
   - Worker 1: Power User / Domain Expert (keyboard flow, deep features, edge cases, multi-step workflows).
   - Worker 2–3 (when allocated): Visual/Responsive/Theme Sweeper + Hostile Breaker (network failure/offline simulation, invalid URLs/IDs, modal stacking, draft clobbering).

## Paired Codebase Truth-Check (`[PROD]` vs `[PREVIEW-ONLY]`)

Because browser preview adapters and mock backends can either hide native bugs or introduce stub-only defects, verify every finding against live source code before fixing:
- Tag **`[PREVIEW-ONLY]`** when caused solely by a dev-server mock/adapter stub (defer as `fuzz-followup` `Minor` if worth keeping in parity; never add bogus production guards).
- Tag **`[PROD]`** when reproducible in real application code or built `dist/` (prioritize per `SKILL.md` §5).

## Ephemeral Artifacts

Save screenshots and console transcripts under OS temp or gitignored `.scratch/fuzz-<runId>/` only. Delete temporary artifacts after logging honest scores in `docs/FUZZ-SCORECARD.md`.
