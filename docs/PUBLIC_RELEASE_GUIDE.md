# Public GitHub Release & Clean-History Publishing Guide

This runbook explains how to publish Valdorian Desk to a **clean-history public GitHub repository** (so private Forgejo history is never exposed) and build signed installers for **macOS (Apple Silicon)**, **Windows 10/11**, and **Linux (AppImage)** via GitHub Actions.

---

## 1. Why a Clean-History Public Repo?

Even after scrubbing personal endpoints from the current tree, pushing the full private Forgejo git history to GitHub would expose earlier commits containing private LAN/VPN addresses or personal notes.

Instead, keep your private Forgejo repo as your daily working repository and publish clean snapshot commits to the public GitHub repository.

### One-Time Clean-History Seed
```bash
# 1. Verify the zero-leak gate passes on your current master
node scripts/pre-push-leak-check.mjs HEAD~1

# 2. Export a clean working tree (no .git history) into a temporary directory
rm -rf /tmp/valdorian-desk-public
git archive --format=tar HEAD | (mkdir -p /tmp/valdorian-desk-public && tar -xf - -C /tmp/valdorian-desk-public)

# 3. Initialize a fresh-history repo and push to your public GitHub repository
cd /tmp/valdorian-desk-public
git init -b main
git add .
git commit -m "Initial public release of Valdorian Desk"
git remote add origin https://github.com/<your-org-or-user>/valdorian-desk.git
git push -u origin main
```

---

## 2. Configure GitHub Actions Secrets (Updater Signing)

Valdorian Desk uses Tauri's Ed25519 minisign updater (`src-tauri/tauri.conf.json` holds the **public** key only). To sign macOS, Windows, and Linux releases automatically in CI:

1. Open your public GitHub repository → **Settings → Secrets and variables → Actions → New repository secret**.
2. Add two secrets:
   - `TAURI_SIGNING_PRIVATE_KEY` — contents of your local Tauri minisign private key file (never commit this file).
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — the password for that key (or empty string if unprotected).
3. Update `plugins.updater.endpoints` in `src-tauri/tauri.conf.json` to match your exact public GitHub repo URL:
   ```
   https://github.com/<your-org-or-user>/valdorian-desk/releases/latest/download/latest.json
   ```

---

## 3. Cut a Multi-Platform Release

Tagging a release triggers `.github/workflows/release.yml`, which builds natively on GitHub's hosted runners:

| Platform | Runner | Installers Built |
|---|---|---|
| **macOS Apple Silicon (M1–M4)** | `macos-14` (`aarch64-apple-darwin`) | `.dmg` + signed `.app.tar.gz` |
| **Windows 10 / 11 (x64)** | `windows-latest` (`x86_64-pc-windows-msvc`) | `.msi` + `.exe` (NSIS) |
| **Linux (x64)** | `ubuntu-22.04` (`x86_64-unknown-linux-gnu`) | `.AppImage` |

It also generates:
- `latest.json` (unified cross-platform updater manifest)
- `SHA256SUMS.txt` (SHA-256 checksums for every uploaded installer)

```bash
# Bump version in package.json, src-tauri/tauri.conf.json, and src-tauri/Cargo.toml, then:
git tag v0.2.0
git push origin v0.2.0
```

The release starts as a **Draft** so you can inspect the artifacts and checksums before clicking **Publish release**.

### Note for macOS Friends (Unsigned Apple Developer Gatekeeper)
Until an Apple Developer ID certificate is added for notarization, macOS Gatekeeper may warn on first launch. Friends on Apple Silicon can open it safely by right-clicking the app → **Open**, or running:
```bash
xattr -cr "/Applications/Valdorian Desk.app"
```

---

## 4. Accepting External PRs Safely

- Enable **Branch Protection** on `main` requiring `.github/workflows/security.yml` (`Leak Gate, Frontend Tests & Build` + `Rust Core & Tauri Backend Tests`) to pass before merging.
- In **Settings → Actions → General**, keep **"Require approval for first-time contributors"** enabled so untrusted PRs never run CI automatically.
- Pull vetted external PRs back into your private Forgejo repo via `git fetch` + `git cherry-pick` or patch import after review.
