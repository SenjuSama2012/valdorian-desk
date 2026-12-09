# Grill with Senju — Universal Security & Release Engineering Pack

**Purpose:** Stack-agnostic, repo-agnostic cybersecurity, privacy, and release-hygiene specification designed to be merged directly into the upstream **Grill with Senju** skills repository (`grill-with-docs`, `goldfish`, `implement-spec`, `code-review`, `commit-push-pr`). Applies equally to web apps, APIs, CLIs, desktop apps (Tauri/Electron/Qt), mobile apps, and AI-agent workflows in any language.

---

## 1. Security Across the 5 Grill with Senju Gates

| Workflow Stage | Skill File | Mandatory Security Gate |
|---|---|---|
| **Touchpoint 1 (Design)** | `grill-with-docs/SKILL.md` | **Trust & Privacy Boundary Check** (§2): separate user config from tracked defaults; identify untrusted inputs, auth boundaries, secrets, and deletion semantics. |
| **Touchpoint 2 (Spec Gate)** | `goldfish/SKILL.md` | **Hostile Reader Threat Pass** (§3–§5): attack every trust boundary with STRIDE-Lite, Web/Auth/Crypto/AI-Agent checks before any code is written. |
| **Implementation** | `implement-spec/SKILL.md` | **Config-First & Redaction Hygiene** (§6): zero hardcoded private IPs, personal domains, OS user paths, or raw secret/error leaks in source, tests, or logs. |
| **Single-Pass Review** | `code-review/SKILL.md` | **Supply-Chain, IaC & Boundary Audit** (§8): dependency/advisory checks, lockfile review, CI least-privilege & SHA pinning, CSP/sandbox/container hardening. |
| **Commit & PR** | `commit-push-pr/SKILL.md` | **Automated Pre-Push Secret & PII Leak Gate** (§7): run automated diff/history scanner before `git push`; fail closed on any leak. |

---

## 2. Touchpoint 1: Trust & Privacy Boundary Questions (for `grill-with-docs/SKILL.md`)

Run this check before writing any spec. Word every question so **"A" accepts the safe default**, and emit a `## Trust & Privacy Boundary` block in the spec:

1. **Personal Config & Repo Defaults:**
   > *"Should all environment-specific endpoints (LAN/VPN IPs, self-hosted URLs, local paths) and custom personas live strictly in local config or env vars—with empty defaults and RFC 2606 placeholders (`https://app.example.com`) in tracked source and tests?"*
   - **(A) Yes — config-first, zero personal defaults in git** *(Recommended)*
   - **(B) Env-var overrides only** (`.env.example` with blank values; `.env` gitignored)
2. **Untrusted Inputs & Rendering Sandbox:**
   > *"Which untrusted inputs cross into this feature (external URLs, uploaded/local files, HTML/Markdown, webviews, webhooks, IPC, LLM output)? Should the backend treat every client-supplied path/URL/flag as untrusted and render untrusted content with scripts and native bridges disabled?"*
   - **(A) Yes — backend-authoritative validation + scriptless/sandboxed rendering** *(Recommended)*
   - **(B) Needs interactive remote web content** *(triggers origin allowlist + `on_new_window: Deny` + zero native bridge capabilities)*
3. **Auth, Secrets & Network Exposure:**
   > *"Does this feature handle credentials, sessions, or network listeners? Should secrets live in OS keychain / secret manager / `0600` files (never DB/localStorage/git), listeners bind to `127.0.0.1` unless explicitly opted in, and all state-changing endpoints enforce auth + CSRF/Origin checks?"*
   - **(A) Yes — least-privilege auth, loopback default, secure secret storage** *(Recommended)*
   - **(B) Public/LAN service** *(explicit opt-in, TLS, rate limiting, strict auth & CORS)*
4. **Logs, Retention & Deletion:**
   > *"Should logs and UI errors redact tokens, cookies, URL query strings, OS home paths, and raw user prose, and should deletions authoritatively purge all linked sidecars/caches?"*
   - **(A) Yes — redacted logs/toasts + authoritative cascade delete** *(Recommended)*

---

## 3. Universal Threat Modeling (STRIDE-Lite — 10 Attack Classes)

Trace every trust boundary in a spec against these 10 classes. Any unhandled sink or bypass is a **Blocker** in Goldfish:

| # | Attack Class | Plain-English Check | Concrete Spec Requirement |
|---|---|---|---|
| **1** | **Injection** *(SQL, Shell, Template, LDAP, Arg)* | Can untrusted text become code, SQL, or CLI flags? | Parameterized queries only. Never invoke `sh -c` / `cmd /c`; pass argv arrays directly and separate flags with `--`. |
| **2** | **Broken Access Control / IDOR** | Does the backend trust client-supplied paths, roles, tenant IDs, or `read_only` flags? | Enforce authorization server-side on every call using opaque IDs resolved in an authoritative registry. Purge sidecars on delete to prevent row-ID reuse leaks. |
| **3** | **Auth, Sessions, CORS & CSRF** | Can a stolen cookie, forged cross-site request, or weak token take over a session? | Constant-time token comparison (`subtle`/`crypto.timingSafeEqual`). Cookies use `HttpOnly; Secure; SameSite=Lax/Strict`. Never combine `Access-Control-Allow-Origin: *` with `Allow-Credentials: true`. Rate-limit auth endpoints. |
| **4** | **SSRF & Redirect Escape** | Can untrusted input steer a server fetch, webhook, updater, or embedded browser to internal hosts? | Allow `http://`/`https://` only. Reject userinfo (`user:pass@`), trailing-dot `localhost.`, loopback (`127.0.0.0/8`, `::1`), unspecified (`0.0.0.0`, `::`), link-local/cloud metadata (`169.254.0.0/16`, `fe80::/10`), multicast/broadcast, and **IPv4-mapped IPv6** (`[::ffff:127.0.0.1]`). Re-validate every redirect hop. |
| **5** | **XSS & Webview / Sandbox Escape** | Can untrusted HTML, Markdown, docs, or remote pages run JS or reach privileged APIs? | Disable scripts in untrusted docs, strip `<script>`, `<meta http-equiv="refresh">`, `<base>`, `<iframe>`, `<object>`, `<embed>`, `on*`, ban `innerHTML`/`dangerouslySetInnerHTML`, never combine iframe `allow-scripts` + `allow-same-origin`. External webviews get **zero** native IPC/bridge capabilities, live origin allowlists on navigation, and `on_new_window: Deny`. |
| **6** | **Filesystem, Symlinks & TOCTOU** | Can a symlink or race swap a file between check and read/write? | Check `symlink_metadata` (reject symlinks) + `canonicalize` + `starts_with(canonical_root)` + reject hidden/system segments (`.git`, `.env`, `node_modules`). Use `create_new(true)` (`O_CREAT\|O_EXCL`) or random-temp + `sync_all` + atomic `rename`. Block writes into internal app data or read-only mounts. |
| **7** | **Cryptography & Key Management** | Is the app rolling custom crypto, using weak hashes, or mishandling keys? | Never invent crypto. Use standard vetted libraries: Argon2id/scrypt for passwords, AES-256-GCM or ChaCha20-Poly1305 for authenticated encryption (unique nonces!), Ed25519 for signing, CSPRNG (`getrandom`/`crypto.randomBytes`) for tokens/nonces. Never use MD5/SHA-1 for security or `Math.random()` for secrets. |
| **8** | **Unsafe Deserialization & Archives** | Does the app parse untrusted JSON/YAML/XML/ZIP without schema or size guards? | Strict typed deserializers; block JS prototype-pollution keys (`__proto__`, `constructor`, `prototype`); disable XML external entities (XXE). For ZIP/tar archives: block `..`/absolute paths (**Zip-Slip**) and cap uncompressed bytes + ratio (**Zip-Bomb**). |
| **9** | **DoS, Unbounded Memory & Corruption** | What happens on a 500 MB file, deep nesting, infinite retry loop, or crash mid-write? | Cap file reads, HTTP bodies, JSON nesting depth, collection counts, and browser storage quotas. Enforce request timeouts. Use stage-before-commit atomic writes and quarantine corrupt state (`.corrupt.<ts>`) instead of silently wiping data. |
| **10** | **Containers, IaC & Deployment** | Do Dockerfiles, compose files, or CI workflows run as root or expose secrets? | Run containers as non-root (`USER`), pin base images by digest or minor tag, never bake secrets into `ENV`/`ARG` or image layers, bind internal DB/admin ports to `127.0.0.1`, and drop unnecessary Linux capabilities (`cap_drop: [ALL]`). |

---

## 4. AI-Agent & MCP Security Guardrails

Treat **both retrieved content and model output as untrusted input**. System prompts are **never** a security boundary—enforce every invariant in code:

- **Indirect Prompt Injection:** Isolate external/retrieved content (documents, web pages, emails, DB rows, tool errors) as structured data, never instructions. Never let a read-only turn silently chain into mutating or network-egress tools.
- **Human-in-the-Loop (HITL) Confirmation Tiers:**
  - *Auto-allowed:* Strictly read-only lookups within scoped roots, or reversible local drafts explicitly requested by the user in the current turn.
  - *HITL Confirmation Required:* Destructive deletes/overwrites, writes outside managed workspace, auth/permission/settings changes, and external network/shell/messaging side effects. Confirmation UI must show the **exact action, target resource, and payload summary**, defaulting to **Deny** on timeout or dismiss.
- **Least-Privilege Tool Schemas:** Expose narrow typed verbs (`archive_item(id)`) instead of raw SQL/shell; resolve opaque IDs server-side; validate every argument in backend code.
- **Never Trust LLM Output:** Render through a scriptless Markdown/text pipeline (zero `innerHTML`), parameterize all SQL, allowlist URL schemes (`http://`, `https://`, `mailto:`), and run LLM-supplied URLs through the SSRF validator.
- **Local Agent / MCP Listener Hygiene:** Bind strictly to `127.0.0.1` (or explicitly opted-in RFC 6598 CGNAT VPN address), constant-time bearer auth, strict `Host`/`Origin` validation, append-only local audit log, and authoritative cleanup on tool-triggered deletes.

---

## 5. Copy-Pasteable Hostile Reader Prompt Upgrade (for `goldfish/SKILL.md`)

Replace the `**Hostile (Break-It Adversary):**` bullet in `goldfish/SKILL.md` with:

```markdown
* **Hostile (Break-It Adversary & AppSec Threat Modeler):** *"Try to break this spec—both logically and as an attacker. Find contradictions, edge cases, race conditions, and failure modes. Then run the **Hostile Security Pass** against every trust boundary the spec touches (state 'N/A' briefly if a domain is clearly out of scope):*
  1. ***Injection & Untrusted LLM Output:** Any string-interpolated SQL, `sh -c`, `innerHTML`, or unsanitized LLM output passed to SQL/shell/HTML/URLs?*
  2. ***Access Control, Auth & Listeners:** Does the backend trust client-supplied paths, roles, or `read_only` flags instead of an authoritative opaque-ID registry? Are tokens compared in constant time, cookies `HttpOnly; Secure; SameSite`, CORS restricted, and local listeners loopback/opt-in VPN with `Host`/`Origin` checks?*
  3. ***SSRF & Webview/Sandbox Escape:** Do external URLs allow only `http(s)://` and block credentials, `localhost.`, loopback, unspecified, link-local/metadata (`169.254.0.0/16`, `fe80::/10`), multicast, and IPv4-mapped IPv6 (`[::ffff:127.0.0.1]`)? Do external webviews have zero native IPC capabilities, live origin allowlists on navigation, and `on_new_window: Deny`? Do untrusted docs disable scripts and avoid `allow-scripts` + `allow-same-origin`?*
  4. ***Filesystem, Symlinks & TOCTOU:** `symlink_metadata` + `canonicalize` + `starts_with(canonical_root)` + hidden-segment rejection + atomic non-clobbering writes (`create_new` or temp+`sync_all`+`rename`) + blocking internal app data / read-only mounts?*
  5. ***Crypto, Deserialization, Archives & Bounds:** Vetted crypto/CSPRNG only (no custom crypto, MD5/SHA-1, or `Math.random` for secrets)? Strict schemas, Zip-Slip/Zip-Bomb guards, bounded reads/sidecars/quotas, and corrupt-file quarantine?*
  6. ***AI-Agent & MCP Safety (if applicable):** Is retrieved content isolated from instructions? Do destructive/external tools require explicit HITL confirmation showing exact target/payload?*
  7. ***Secrets, Logging & Personal-Data Hygiene:** Zero hardcoded private IPs, personal domains, OS home paths, tokens, or personal personas in tracked defaults? Are logs/toasts redacted?*
  *Tag any unhandled sandbox/IPC escape, SSRF, arbitrary file read/write, injection sink, auth bypass, or unconfirmed destructive agent action as **Blocker**."*
```

---

## 6. Logging, Diagnostics & Error-Handling Hygiene

- **Never-Log / Never-Toast Blocklist:** Never emit bearer tokens, API keys, `Authorization`/`Cookie` headers, URL userinfo/query params (`?token=`), absolute OS user paths (`/home/<user>/...`, `/Users/<user>/...`, `C:\Users\<user>\...`), raw user prose/PII, or raw DB/stack traces in logs or UI toasts.
- **Backend Pattern:** Wrap secrets in a redacting wrapper type (`Debug`/`Display` prints `[REDACTED]`); strip URL userinfo/query/fragment before logging; map raw IO/DB errors to clean typed user-facing error messages.
- **Frontend Pattern:** Strip credentials/query/hash from URLs before logging; scrub `/home/<user>` and `bearer ...` patterns from unknown errors before showing toasts; ban raw payload `console.log` in production.

---

## 7. Automated Pre-Push Secret & PII Leak Gate (for `commit-push-pr/SKILL.md`)

Run a zero-dependency script (`scripts/pre-push-leak-check.mjs`) before every `git push` (and optionally via `.git/hooks/pre-push`):
- **Forbidden filenames & `.gitignore` baseline:** Always gitignore `.env`, `.env.*` (except `*.example`/`*.sample`/`*.template`), `*.local.env`, `*.pem`, `*.key`, `id_ed25519`, `id_rsa`, `*.db`, `*.sqlite`, and `*.sqlite3` from day one (including in `setup-matt-pocock-skills` repo bootstrap).
- **Diff scan + full-tree scan:** Run the diff scanner on staged changes + `<remote>/<base>...HEAD` before every `git push`, **and** run a full-tree `git grep` across all tracked files before any public release or clean-history snapshot (a `HEAD~1` or branch-diff scan only catches *new* leaks and misses legacy leaks sitting in older commits).
- **Forbidden patterns:** RFC 1918 private IPs, RFC 6598 CGNAT VPN IPs, PEM private key blocks, updater secret keys, provider tokens (`ghp_`, `github_pat_`, `glpat-`, `sk-`, `xox*`, `AKIA`), literal `Authorization: Bearer ...`, local OS home directory paths, hardcoded private forge owners/slugs, and unowned placeholder repository URLs.
- **Personal Denylist (Untracked):** Load repo-owner-specific domains, handles, or private personas from untracked `.git/leak-denylist.txt` or `LEAK_DENYLIST` env var — never commit personal terms inside the scanner itself.
- **Redacted output + escape hatch:** Print only redacted previews (`10.0…58`), exit `1` on any hit, and allow `leak-check:ignore` on intentional test/doc lines.

---

## 8. Supply-Chain, CI & Release Signing Hygiene (for `code-review/SKILL.md` & CI)

- **Dependency Audits:**
  - Rust: `cargo audit` (all lockfiles) + `cargo deny check advisories bans licenses sources` (`deny.toml` banning yanked crates, wildcards, unknown registries).
  - JS/TS: frozen lockfile (`bun install --frozen-lockfile` / `npm ci`) + `bun audit --audit-level=high` / `npm audit`; flag any new `postinstall` / `trustedDependencies` additions for manual review.
  - Python/Go: `pip-audit` / `govulncheck` + pinned lockfiles.
- **CI/CD Workflow Hardening:**
  - Top-level `permissions: {}` (deny-all); grant minimal per-job permissions (`contents: read`).
  - Pin every third-party GitHub Action to a **full 40-character commit SHA** with version comment; pass `persist-credentials: false` on read-only checkouts.
  - Never interpolate untrusted PR titles/branch names inside `run:` shell scripts (pass via `env:`).
- **Release Signing, Checksums & `SECURITY.md`:**
  - Keep signing private keys strictly in protected CI Secrets (never in repo or `.env`); commit only public verification keys and `https://` update endpoints.
  - Publish `SHA256SUMS.txt` (and optional build provenance attestations) with every release, plus a root `SECURITY.md` directing reporters to GitHub Private Vulnerability Reporting.

---

## 9. Incident Response: If a Secret or Private History Leaks

1. **Rotate First, Rewrite Second:** Assume any secret pushed to a public or shared remote is compromised within minutes. Revoke and rotate the key/token/password immediately before touching git history.
2. **Audit Access Logs:** Check provider/server logs for unauthorized usage during the exposure window.
3. **Purge or Re-Seed:** For a fresh public repo, delete and re-seed from a clean orphan commit; for an established repo, scrub with `git filter-repo` and force-push, notifying collaborators to re-clone.
4. **Add a Regression Guard:** Add the leaked pattern/file class to `scripts/pre-push-leak-check.mjs` so it can never recur.

---

## 10. Pre-Open-Source Sanitization Playbook

1. **Seed a fresh-history public repo** from a sanitized snapshot (`git checkout --orphan main` or a brand-new repo) rather than pushing private prototype history.
2. **Sanitize in place—never delete or `.gitignore` your engineering workflow:** Keep `AGENTS.md`, `CLAUDE.md`, `PRODUCT.md`, `DESIGN.md`, `docs/`, `skills/`, and `research_notes/` tracked. Rewrite personal lines in place with generic placeholders or env vars (`$FORGEJO_URL`, `$FORGEJO_OWNER/$FORGEJO_REPO`) rather than deleting or ignoring workflow files.
3. **Inspect screenshots, fixtures, scripts, and agent docs** (`AGENTS.md`, `docs/agents/`, `skills/`, `scripts/`) for visible usernames, private URLs, hardcoded forge owners, or unowned placeholder endpoints.
4. **Prove cleanliness across the entire tracked tree:** Run a full-tree `git grep` across all tracked files (not just `HEAD~1` or the latest diff) plus `pre-push-leak-check.mjs` and `gitleaks git --redact --verbose .`, and check `git log` author identity. Document any intentional public-standard CIDR or synthetic unit-test fixtures explicitly rather than silently weakening either the scanner or the test suite.
5. **Dual-remote hygiene:** Keep private-history clones separate from public-history clones (or set `git config push.default nothing` and always push with explicit remote names).
6. **Fresh-clone smoke test:** Build and launch from a clean temp directory with an empty app data dir to verify first-run onboarding works with zero pre-existing config.


---

## Field-Tested Hardening Patterns (Universal)

These high-leverage bug classes recur across desktop, web, and CLI repos and should be checked explicitly during single-pass `code-review`:

1. **Never use substring or prefix checks for URL/host/port authorization:** Checking `url.contains(":8080")` or `host.starts_with("10.")` is trivially bypassed by query strings (`?x=:8080`), userinfo (`user:8080@evil.com`), trailing-dot domains (`localhost.`), or attacker domains (`10.evil.com`). Always parse with a real URL/IP parser (`Host::Ipv4`/`Host::Ipv6`, normalized domain without trailing dot, explicit scheme/port check, zero userinfo).
2. **Disable HTTP redirects on authenticated clients:** HTTP clients that attach `Authorization` / bearer tokens or cookies must disable automatic redirects (or re-verify exact `(scheme, host, port)` origin before forwarding credentials) so a `302` cannot exfiltrate tokens to an external host.
3. **Lock down popup / new-window escapes in embedded webviews:** Navigation allowlists on embedded webviews are incomplete unless `on_new_window` (`window.open`, `target="_blank"`) is explicitly denied or routed through the same validator.
4. **Atomic, symlink-safe file exports with size caps:** Every user-facing file export must check `symlink_metadata` (never follow symlinks), enforce a maximum byte size, block writes into the app's own data/config directory, and write via `create_new` temp file + `sync_all` + `rename`.
5. **Create secret files with `0o600` atomically:** Never `write()` a secret file under default umask and `chmod(0o600)` afterward — set `0o600` at file creation (`OpenOptionsExt::mode(0o600)` on Unix) to close the permission race window.

6. **Never mirror a private dev repo's full git history straight to a public repo:** Scrubbing `HEAD` does not scrub earlier commits. When open-sourcing an existing private repo, export a clean tree (`git archive HEAD`) into a fresh-history public repository and keep a pre-push leak gate active on every commit thereafter.
7. **Least-privilege CI & draft-first releases with checksums:** Every CI workflow must declare explicit top-level `permissions:` (`contents: read` for PR checks; `contents: write` only on tag-triggered release jobs), require maintainer approval for first-time contributor PRs, publish releases as drafts until verified, and attach a `SHA256SUMS.txt` alongside signed artifacts.
8. **Cross-platform packaging readiness check:** Before cutting a multi-OS release, verify OS-specific syscalls/permissions are compile-gated (`#[cfg(unix)]`, `#[cfg(target_os = ...)]`), platform icon formats (`.icns`, `.ico`, `.png`) exist, and updater manifests use `https://` with cryptographic signature verification.
9. **Never ship an unowned or guessed public URL (updater/release supply-chain guard):** Pointing an updater or default config at an unowned GitHub org/repo is an account-takeover hazard—anyone who registers that org could serve malicious payloads. Default updater URLs to `""` and make empty update checks no-op immediately with a clear `"No update source set."` without touching the network. Where a schema or test fixture requires a non-empty URL (e.g., Tauri `updater.endpoints`), use an RFC 2606 reserved `.invalid` domain only.
10. **Zero hardcoded fallbacks in release scripts and skill templates:** Never put private LAN IPs or private forge owner/repo slugs as shell defaults (`${FORGE_BASE:-...}` / `${FORGE_REPO:-...}`) in scripts, `docs/agents/issue-tracker.md`, or `skills/`. Require explicit env vars (`FORGEJO_BASE`, `FORGEJO_OWNER`, `FORGEJO_REPO`) and fail fast with a one-line error if unset, or derive the host/repo dynamically from `git remote get-url <remote>` (local-only `.git/config`).
11. **Invalidate stale bad defaults structurally without re-embedding forbidden strings:** When migrating or clearing a previously shipped bad URL from `localStorage` or persisted config, parse the URL structurally (hostname + path segments) rather than comparing against the literal forbidden URL string—protecting existing users without tripping the repo's own leak scanner.
