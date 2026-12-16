---
name: public-release
description: Stack-agnostic playbook for sanitizing a private/Forgejo repo, publishing clean-history snapshots to a public GitHub repo via the two-clone model, hardening public CI/releases, and responding to secret or history leaks.
---

# Public Release & Clean-History Publishing

Two publishing shapes. Pick from the repo, not from habit.

- A public repo whose history was already cleaned is a push mirror. Do not cut a fresh-history snapshot of it.
- A private repo whose history was never gutted still uses the snapshot below when it is opened to the public.

The sanitizing steps stay. They are how a private repo becomes public without a leak.


Stack-agnostic workflow for taking any repository developed on a private Forgejo instance (or local machine) and publishing it cleanly to a public GitHub repository without exposing private git history, homelab endpoints, or credentials.

## When to Run

- Open-sourcing an existing private repository for the first time.
- Cutting a recurring public release snapshot from a private Forgejo dev repository.
- Hardening a public GitHub repository's CI, branch protection, checksums, and external PR intake.
- Responding to an accidental secret or private-history leak.

---

## 1. Pre-Open-Source Sanitization Playbook

Before seeding or syncing a public repository:

1. **Sanitize workflow docs in place — never delete or `.gitignore` them:**
   Keep `AGENTS.md`, `CLAUDE.md`, `GLOSSARY.md`, `docs/`, and `skills/` tracked. Rewrite any personal endpoints, usernames, or private forge slugs to environment variables (`$FORGEJO_URL`) or RFC 2606 placeholders (`https://app.example.com`, `https://example.invalid/...`).
2. **Inspect non-code surfaces:**
   Check screenshots (window titles, terminal prompts, bookmarks), test fixtures, scripts, Goldfish reports (`*stranger-read-report*.md`), and `docs/agents/` for concrete OS home paths, private LAN/VPN IPs, hardcoded forge owners, or unowned placeholder updater URLs.
3. **Prove full-tree cleanliness:**
   Run the full-tree leak gate across the entire repository (never rely on a single-commit diff):
   ```sh
   node scripts/pre-push-leak-check.mjs --full-tree --check-identity
   ```
   If `gitleaks` is installed, also run `gitleaks git --redact --verbose .`. Document any intentional RFC 5737 test fixtures rather than weakening the scanner.
4. **Fresh-clone smoke test:**
   Build and launch the project from a clean temporary directory with an empty app data directory to verify first-run onboarding succeeds with zero pre-existing personal config.

---

## 2. Two-Clone Clean-History Publishing Model

Scrubbing `HEAD` does **not** scrub earlier commits. Keep your private Forgejo clone separate from your public GitHub clone so a routine push can never accidentally leak private history.

**Hard rule:** Never add the public GitHub remote to the private Forgejo dev clone (if multiple remotes must ever coexist in one clone, set `git config push.default nothing` and always name remotes explicitly).

### Initial Clean-History Seed
```sh
# 1. Verify the sanitized private HEAD passes the full-tree leak gate
node scripts/pre-push-leak-check.mjs --full-tree

# 2. Export a clean working tree (no .git history) into a separate public clone directory
rm -rf /tmp/<repo>-public
mkdir -p /tmp/<repo>-public
git archive --format=tar HEAD | tar -xf - -C /tmp/<repo>-public

# 3. Initialize fresh history, add public origin, stage all files, verify, commit, and push
cd /tmp/<repo>-public
git init -b main
git remote add origin https://github.com/<owner>/<repo>.git
git add -A
node scripts/pre-push-leak-check.mjs --full-tree --check-identity
git commit -m "Initial public release"
git push -u origin main
```

### Recurring Snapshot Sync (Release #2, #3, ...)
When publishing later releases from your private Forgejo repo into the separate public clone:

```sh
# 1. In the private repo: verify sanitized HEAD
node scripts/pre-push-leak-check.mjs --full-tree

# 2. In the separate public clone: verify exact directory BEFORE clearing tracked files
PUBLIC_CLONE="/path/to/<repo>-public"
PRIVATE_CLONE="/path/to/<repo>-private"
cd "$PUBLIC_CLONE" || exit 1
[ "$(pwd -P)" = "$(cd "$PUBLIC_CLONE" && pwd -P)" ] || { echo "ABORT: not in PUBLIC_CLONE" >&2; exit 1; }
[ "$(pwd -P)" != "$(cd "$PRIVATE_CLONE" && pwd -P)" ] || { echo "ABORT: refusing to wipe PRIVATE_CLONE" >&2; exit 1; }
git rm -rfq -- .
git -C "$PRIVATE_CLONE" archive --format=tar HEAD | tar -xf - -C .

# 3. Stage all files, verify full-tree + GitHub author identity, commit, push, and tag
git add -A
node scripts/pre-push-leak-check.mjs --full-tree --check-identity
git commit -m "Release vX.Y.Z"
git push -u origin main
git tag vX.Y.Z
git push origin vX.Y.Z
```

---

## 3. Public Repo Readiness & Release Hygiene

- **Root `SECURITY.md`:** Add a `SECURITY.md` directing security researchers to GitHub Private Vulnerability Reporting (never public issues).
- **CI/CD Hardening & Multi-OS Resilience:**
  - Enforce top-level `permissions: {}`, per-job minimal permissions (`contents: read`; `contents: write` only on tag-triggered release jobs), full 40-char Action SHA pins, `persist-credentials: false` on read-only checkouts, `env:` for PR metadata, and zero `pull_request_target` checkouts of untrusted PR head code.
  - **Forgejo vs. GitHub artifact actions:** Forgejo Actions runners must pin `actions/upload-artifact@v3` / `actions/download-artifact@v3` by commit SHA (`v4` targets the GitHub-only artifact backend).
  - **Clean artifact directories & checksums:** Write API response scratch files (e.g., `release.json`) to `$RUNNER_TEMP`, never inside `dist/`, and enumerate explicit artifact globs/filenames for `SHA256SUMS.txt` instead of `sha256sum *`.
  - **Standalone publish / finalizer jobs:** Standalone GitHub release `publish` jobs must run `actions/checkout` (or set explicit `GH_REPO` on checkout-less finalizer jobs) before `gh release create`.
  - **Pinned packaging tools & copy-list audits:** Pin and SHA-256 verify CI-fetched packaging tools (e.g., `appimagetool`) — never `curl` moving `continuous` tags; audit packager copy-lists whenever new runtime files/assets are added.
  - **Multi-OS matrix resilience & YAML lint:** Lint workflow YAML (`actionlint` or YAML syntax check) before merge; use `strategy.fail-fast: false` on multi-OS matrices and handle cancelled non-critical OS legs gracefully in finalizer jobs (`if: ${{ !cancelled() }}` with explicit `needs.<job>.result` checks); on Ubuntu 24.04 Linux desktop runners, install `libayatana-appindicator3-dev` instead of `libappindicator3-dev` to avoid apt conflicts (see `skills/desktop-os-nuances/SKILL.md` when installed).
- **Branch Protection & External PRs:**
  - Require CI + `pre-push-leak-check.mjs` checks to pass before merging to `main`.
  - In **Settings -> Actions -> General**, enable **"Require approval for first-time contributors"** so untrusted PRs never execute CI automatically.
  - Pull vetted external PRs back into your private Forgejo repo via `git fetch` + `git cherry-pick` or patch import after review.
- **Draft-First Releases & Checksums:**
  - Keep signing private keys strictly in protected CI Secrets (commit only public verification keys and `https://` endpoints).
  - Publish releases as **Draft** first so you can inspect artifacts before publishing.
  - Generate and attach `SHA256SUMS.txt` (and optional provenance attestations) with every release.

---

## 4. Optional Stack Reference Addenda (Non-Normative)

- **Signed Desktop Installers (e.g., Tauri / Electron):**
  - Store updater signing private keys (`TAURI_SIGNING_PRIVATE_KEY` / password) only in CI Secrets; keep only the public verification key in tracked config and default updater endpoints to `""` (or `https://example.invalid/...` in schemas) until the public repo URL is owned.
  - Before multi-OS releases, verify OS-specific syscalls/permissions are compile-gated and platform icons (`.icns`, `.ico`, `.png`) exist.
  - Until an Apple Developer ID notarization certificate is configured, document for macOS users that Gatekeeper may warn on first launch (right-click -> **Open**, or `xattr -cr "/Applications/<App Name>.app"`).

---

## 5. Incident Response: If a Secret or Private History Leaks

1. **Rotate First, Rewrite Second:** Assume any secret pushed to a public or shared remote is compromised within minutes. Revoke and rotate the key/token/password immediately before touching git history.
2. **Audit Access Logs:** Inspect provider/server logs for unauthorized usage during the exposure window.
3. **Purge or Re-Seed (Never `git filter-branch`):** Ban `git filter-branch`. For a fresh public repo, delete and re-seed from a clean `git archive` snapshot; for an established repo, scrub with `git filter-repo`, then run `git show-ref` and verify zero `refs/original/*` refs and zero empty scrub commits remain before force-pushing and notifying collaborators to re-clone.
4. **Add a Regression Guard:** Add the leaked pattern or filename class to `scripts/pre-push-leak-check.mjs` (or `<git-common-dir>/leak-denylist.txt`) so it can never recur.
