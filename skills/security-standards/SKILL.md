---
name: security-standards
description: Stack-agnostic cybersecurity, privacy, AI-agent/MCP, supply-chain, and hardening standards rubric. Loaded during Touchpoint 1 design, Goldfish Hostile audits, implementation of security-sensitive surfaces, and single-pass code-review Standards checks.
---

# Security Standards Rubric

Stack-agnostic, repo-agnostic cybersecurity, privacy, and hardening baseline for web apps, APIs, CLIs, desktop apps, mobile apps, and AI-agent/MCP workflows in any language.

## 1. When to Load (Security-Sensitive Surface Triggers)

Load this skill whenever a spec, ticket, or diff touches any of:
- **Network & URLs:** HTTP clients, webhooks, URL/IP parsers, redirects, CORS, updaters, or local listeners.
- **Auth & Secrets:** Authentication, sessions, cookies, tokens, API keys, permissions, or cryptography.
- **Filesystem & Archives:** Path resolution, file uploads/exports, symlinks, temp files, or ZIP/tar extraction.
- **Rendering & Sandboxes:** Untrusted HTML/Markdown rendering, iframes, CSP, embedded webviews/IPC bridges, `vite.config.*`, `tauri.conf.json`, or `capabilities/*.json`. *(For Electron/Tauri/WebKit desktop-specific OS quirks, also load `skills/desktop-os-nuances/SKILL.md`.)*
- **AI-Agent & MCP:** Tool execution, MCP servers, client-only MCP config files (`.mcp.json`, `mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `claude_desktop_config.json`), external content ingestion, or LLM output rendering.
- **Supply Chain & IaC:** CI/CD workflows (`.github/workflows/`, `.forgejo/workflows/`), `Dockerfile`/compose, install scripts, or dependency lockfiles/manifests.

---

## 2. STRIDE-Lite & OWASP Top 10:2025 Threat Model

Trace every trust boundary against these 10 classes (mapped directly to **OWASP Top 10:2025 A01–A10**). Any unhandled sink, fail-open check, or bypass is a **Blocker** in Goldfish and a **Hard Failure** in `code-review`:

| # | Attack Class | OWASP 2025 | Core Requirement |
| --- | --- | --- | --- |
| **1** | **Injection** *(SQL, Shell, Template, LDAP, Arg)* | A05 | Parameterized queries only (see full 12-point SQL Injection Defense-in-Depth checklist below). Never invoke `sh -c` / `cmd /c` or `spawn(..., { shell: true })` with untrusted text; pass argv arrays directly and separate flags with `--` / `--end-of-options`. On Windows, never interpolate file paths or untrusted strings into `powershell -Command "..."`; pass values via `$env:...`. |
| **2** | **Broken Access Control / IDOR / Confused Deputy** | A01 | Deny by default. Never trust client-supplied paths, roles, tenant IDs, or `read_only` flags, and never send user credentials to hosts read from untrusted target repos/inputs. Resolve opaque IDs in a backend-authoritative registry on every call; cascade-purge sidecars on delete. |
| **3** | **Auth, Sessions, CORS & CSRF** | A01, A07 | Never treat loopback IP (`127.0.0.1`) alone as user identity. Require per-session CSPRNG secrets (`0600`, never in URLs or `argv`) with constant-time comparison (`crypto.timingSafeEqual`). Reject `Origin: null` and non-matching ports with `403`, and reject missing `Origin` on browser-exposed or cookie-auth listeners (never fail open; non-browser API/CLI/MCP Streamable HTTP clients may omit `Origin` only when presenting valid constant-time bearer auth). Cookies set `HttpOnly; Secure; SameSite=Lax/Strict`. Rate-limit auth endpoints. |
| **4** | **SSRF & Redirect Escape** | A01, A08 | Allow `http://` / `https://` only. Reject userinfo (`user:pass@`), trailing-dot `localhost.`, loopback (`127.0.0.0/8`, `::1`), unspecified (`0.0.0.0`, `::`), link-local/metadata (`169.254.0.0/16`, `fe80::/10`), multicast/broadcast, and IPv4-mapped IPv6 (`[::ffff:127.0.0.1]`). Re-validate every redirect hop. |
| **5** | **XSS & Webview / Sandbox Escape** | A05 | Disable scripts in untrusted docs; strip `<script>`, `<meta http-equiv="refresh">`, `<base>`, `<iframe>`, `<object>`, `<embed>`, `on*`; ban `innerHTML` / `dangerouslySetInnerHTML`; never combine iframe `allow-scripts` + `allow-same-origin`. External webviews get zero native IPC/bridge capabilities, live origin allowlists on navigation, and `on_new_window: Deny`. |
| **6** | **Filesystem, Symlinks & TOCTOU** | A01, A08 | Check `symlink_metadata` / `lstat` (reject symlinks) + `canonicalize` + `starts_with(canonical_root)` + reject hidden/system segments (`.git`, `.env`, `node_modules`). Local asset URL sanitizers must reject raw `%` on path segments (or iteratively decode to a fixed point before rejecting `..`, `/`, `\`, NUL) while preserving safe query strings. During archive/unpack extraction, validate symlinks on **every** intermediate directory along the destination path (not only root and leaf). Guard destructive directory operations with explicit `pwd -P` checks. Use atomic non-clobbering writes (`create_new` / `O_CREAT|O_EXCL` or random temp + `sync_all` + `rename`). |
| **7** | **Cryptography & Key Management** | A04 | Never invent crypto. Use vetted libraries: Argon2id/scrypt for passwords, AES-256-GCM or ChaCha20-Poly1305 for AEAD (unique nonces), Ed25519 for signing, CSPRNG (`getrandom` / `crypto.randomBytes`) for tokens/nonces. Never use MD5/SHA-1 for security or `Math.random()` for secrets. Never place tokens in CLI `argv`. |
| **8** | **Unsafe Deserialization, Integrity & Supply Chain** | A03, A08 | Strict typed deserializers; block JS prototype-pollution keys (`__proto__`, `constructor`, `prototype`); disable XXE; block Zip-Slip & Zip-Bomb. Enforce human-in-the-loop approval before pushing/promoting code to shared or public remotes, and verify checksums/signatures on releases. |
| **9** | **DoS, Unbounded Memory & Exceptional Conditions** | A06, A10 | Fail closed on missing headers, invalid input, or scanner errors (never allow same-line bypasses on security gates). Cap file reads, HTTP bodies, query rows/time/size, JSON nesting depth, and storage quotas. Return fixed generic error strings (never leak parser/DB internals). Quarantine corrupt state instead of wiping user data. |
| **10** | **Configuration, Logging, Containers & IaC** | A02, A09 | Keep security docs (`SECURITY.md`) strictly matching shipped controls. Log auth/access accept & reject events with timestamp, path, status, and result (zero secrets/PII). Run containers as non-root (`USER`), pin base images, never bake secrets into `ENV`/`ARG`/layers, drop capabilities (`cap_drop: [ALL]`). |

### SQL Injection Defense-in-Depth Checklist (12 Controls)

Whenever a spec, ticket, or diff touches any database or query layer, Goldfish and `code-review` treat missing controls below as **Blockers / Hard Failures**:

1. **Parameterized queries / prepared statements (non-negotiable):** Bind every value; never concatenate strings into SQL and then prepare the result.
2. **Allowlist dynamic identifiers:** Column names, table names, and `ORDER BY` / sort directions cannot be bound as values — validate them against an explicit server-side allowlist and reject anything else.
3. **ORM without raw-SQL escape hatches:** ORMs are encouraged, but raw-SQL methods (`raw()`, `execute_raw()`, `$queryRawUnsafe`) must never accept untrusted input; any unavoidable raw query must be reviewed code with bound parameters.
4. **Stored procedures only if bound internally:** A stored procedure that concatenates arguments is still vulnerable; require internal parameter binding and audit procedure bodies like application SQL.
5. **Positive server-side input validation:** Validate shape, type, length, and allowed characters on the server before reaching the query layer (never rely on client-side validation).
6. **Least-privilege database accounts:** Application DB roles get only the exact privileges needed for their features — no superuser, no blanket `GRANT ALL`, no shared admin credentials.
7. **Generic error messages:** Return fixed user-facing errors and log a correlation ID — never expose raw SQL, query text, bound values, or driver stack traces.
8. **Context-aware escaping as last resort only:** Never teach escaping as a primary SQLi defense; use only where parameter binding is impossible, matched to the exact dialect/context.
9. **Limit query output:** Enforce explicit row limits, statement timeouts, and response size caps on every app- or agent-triggered query.
10. **WAF as compensating control only:** A WAF never justifies shipping unparameterized SQL; it only layers in front of already-bound queries.
11. **Continuous testing in CI/CD:** Target apps with databases should run SAST / banned-call checks in CI and DAST / IAST / fuzzing against running test instances.
12. **Banned-call linter rule:** Ban raw-query helpers in application code unless a call site is on an explicit reviewed allowlist (never an inline comment bypass).

---

## 3. AI-Agent & MCP Security Guardrails

Treat **both retrieved content and model output as untrusted data**. System prompts are **never** a security boundary — enforce every invariant in code:

- **Indirect Prompt Injection & LLM Context Fencing:** Isolate external/retrieved content (documents, web pages, emails, tracker issues, DB rows, tool errors) as structured data, never instructions, using delimiter-safe, fixed-point, case-insensitive, byte-capped fencing so embedded closing tags cannot break out of the fence. Never let a read-only turn silently chain into mutating or network-egress tools.
- **Interactive HITL Stream Timeouts:** Long-lived human-in-the-loop agent/LLM streams must use pausable idle timeouts with wakeup notifiers rather than short fixed wall-clock read timeouts.
- **Human-in-the-Loop (HITL) Confirmation Tiers:**
  - *Auto-allowed:* Strictly read-only lookups within scoped roots, or reversible local drafts explicitly requested by the user in the current turn.
  - *HITL Confirmation Required:* Destructive deletes/overwrites, writes outside the managed workspace, auth/permission/settings changes, and external network/shell/messaging side effects. Confirmation UI must show the **exact action, target resource, and payload summary**, defaulting to **Deny** on timeout or dismiss.
- **Least-Privilege Tool Schemas:** Expose narrow typed verbs (`archive_item(id)`) instead of raw SQL/shell; resolve opaque IDs server-side; validate every argument in backend code.
- **Never Trust LLM Output:** Render through a scriptless Markdown/text pipeline (zero `innerHTML`), parameterize all SQL, allowlist URL schemes (`http://`, `https://`, `mailto:`), and run LLM-supplied URLs through the SSRF validator.
- **Local Agent / MCP Listener Hygiene:** Bind strictly to `127.0.0.1` (or explicitly opted-in RFC 6598 CGNAT VPN address), constant-time bearer auth, strict `Host`/`Origin` validation, append-only local audit log, and authoritative cleanup on tool-triggered deletes.
- **Client-Only MCP Config Hardening (`.mcp.json`, `mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `claude_desktop_config.json`):** Treat untrusted-repo `command`/`args` entries as arbitrary RCE (require explicit user trust/review before enabling), flag unpinned `npx -y` package invocations, reject committed plaintext secrets in `env`, and disallow sending bearer tokens over non-loopback plain `http://` URLs.
- *Sibling scope:* This section remains authoritative for generic fencing mechanics, HITL confirmation tiers, listener binding (`127.0.0.1` / opted-in RFC 6598 CGNAT VPN), authoritative delete cleanup, and client-only `.mcp.json` supply-chain hardening; MCP server protocol negotiation, schema compatibility, `tools/call` authz/audit delta, and catalog ergonomics follow `skills/mcp-standards/SKILL.md`.

---

## 4. Logging, Diagnostics & Error-Handling Hygiene

- **Never-Log / Never-Toast Blocklist:** Never emit bearer tokens, API keys, `Authorization`/`Cookie` headers, URL userinfo/query params (`?token=`), concrete OS user paths (`/home/<user>/...`, `/Users/<user>/...`, `C:\Users\<user>\...`), raw user prose/PII, or raw DB/stack traces in logs or UI toasts.
- **Backend Pattern:** Wrap secrets in a redacting wrapper type (`Debug`/`Display` prints `[REDACTED]`); strip URL userinfo/query/fragment before logging; map raw IO/DB errors to clean typed user-facing messages.
- **Frontend Pattern:** Strip credentials/query/hash from URLs before logging; scrub concrete OS home paths and `bearer ...` patterns from unknown errors before showing toasts; ban raw payload `console.log` in production.

---

## 5. Supply-Chain, CI/CD & Dependency Hygiene

- **Dependency Audits (when lockfiles/manifests change):**
  - Rust: `cargo audit` + `cargo deny check advisories bans licenses sources`
  - JS/TS: frozen lockfile (`bun install --frozen-lockfile` / `npm ci`) + `bun audit --audit-level=high` / `npm audit`; flag any new `postinstall` or `trustedDependencies` additions for manual review.
  - Python/Go: `pip-audit` / `govulncheck` + pinned lockfiles.
- **AI Package Verification (Slopsquatting Guard):** Whenever adding a new dependency, verify the exact package name and version resolve cleanly from the official registry lockfile and are not hallucinated or typosquatted.
- **CI/CD Workflow Hardening:**
  - Top-level `permissions: {}` (deny-all); grant minimal per-job permissions (`contents: read`; `contents: write` only on tag-triggered release jobs).
  - Pin every third-party GitHub Action to a **full 40-character commit SHA** with version comment; pass `persist-credentials: false` on read-only checkouts.
  - Never interpolate untrusted PR titles/branch names inside `run:` shell scripts (pass via `env:`).
  - **Hard ban:** Never check out untrusted PR head code inside a `pull_request_target` workflow.
  - **Forgejo vs. GitHub Actions & Packaging Tools:** Pin `actions/upload-artifact@v3` / `download-artifact@v3` by commit SHA on Forgejo runners (`v4` is GitHub-only); write API scratch files (`release.json`) to `$RUNNER_TEMP` (never `dist/`); enumerate explicit artifact globs instead of `sha256sum *`; pin and SHA-256 verify CI-fetched packaging tools (`appimagetool`) — never `curl` moving `continuous` tags.

---

## 6. Field-Tested Hardening Patterns

1. **No substring/prefix checks for URL/host/port authorization:** Always parse with a real URL/IP parser (`Host::Ipv4`/`Host::Ipv6`, normalized domain without trailing dot, explicit scheme/port check, zero userinfo).
2. **Disable HTTP redirects on authenticated clients:** Clients sending `Authorization` / bearer tokens or cookies must disable automatic redirects (or re-verify exact `(scheme, host, port)` origin before forwarding credentials).
3. **Lock down popup / new-window escapes in embedded webviews:** Pair navigation allowlists with `on_new_window: Deny` (or route popups through the same validator).
4. **Atomic, symlink-safe file exports with size caps:** Check `lstat`/`symlink_metadata`, cap byte size, block writes into internal app data/config directories, and write via `create_new` temp + `sync_all` + `rename`.
5. **Create secret files with `0o600` atomically:** Set `0o600` at creation time (`OpenOptionsExt::mode(0o600)` on Unix) rather than `write()` followed by `chmod()`.
6. **Never mirror private dev history straight to a public repo:** Scrubbing `HEAD` does not scrub earlier commits; use `skills/public-release/SKILL.md` (`git archive` into a fresh-history public clone).
7. **Least-privilege CI & draft-first releases with checksums:** Explicit top-level `permissions:`, maintainer approval for first-time contributor PRs, draft-first releases, `SHA256SUMS.txt` alongside signed artifacts.
8. **Cross-platform packaging readiness:** Compile-gate OS-specific syscalls/permissions (`#[cfg(unix)]`, `#[cfg(target_os = ...)]`), verify platform icons, and require `https://` + cryptographic signatures on updaters.
9. **Never ship an unowned or guessed public URL:** Default updater URLs to `""` (no-op without network); where a schema or test requires a non-empty URL, use RFC 2606 reserved `https://example.invalid/...` only.
10. **Zero hardcoded private fallbacks in scripts and templates:** Never embed private LAN IPs or private forge owner/repo slugs as shell defaults; resolve from env vars, untracked local config, or `git remote get-url <remote>`, and fail fast if unset.
11. **Invalidate stale bad defaults structurally:** Parse persisted URLs structurally (hostname + path segments) rather than comparing against literal forbidden strings so migrations protect users without tripping leak scanners.
12. **Audit desktop scaffolds & Vite dev servers:** Reject `create-tauri-app` insecure defaults (`csp: null`, `opener:default`, example `greet` command); enforce a concrete CSP, remove unused plugins/commands, start capabilities with `permissions: []`, and keep updaters disabled until signing keys and endpoints are configured. Scope Vite `server.fs.allow` to exact subdirectories via `import.meta.dirname` (never repo root) with `server.fs.strict: true`, `server.cors: false`, and `server.host: false`.
13. **Private release downloads & status redaction:** Forward origin-scoped auth headers on private release tarball downloads (never on cross-origin redirects), and explicitly strip internal fields (`download_headers`, `origins`, tokens) before serializing update/release status JSON to the UI.
14. **Fail-closed policy/trust loaders & token hygiene:** Distinguish `NotFound` (first-run default) from corrupt, symlink, oversized, or I/O errors (always fail closed); hash server-side stored local API tokens (SHA-256, as distinct from client-held `0600` credential files); test static tool allowlists against the live tool registry.
15. **Module-scope secret clipboard auto-clear:** In GUI apps, secret clipboard auto-clear timers must live at module/app scope (surviving modal unmount) and clear immediately on app lock.
16. **RFC reserved test hosts only:** Unit tests, fixtures, and comments must use RFC 2606 / RFC 5737 reserved domains and IPs (`*.example.test`, `192.0.2.x`, `198.51.100.x`, `203.0.113.x`), never CGNAT (`100.64.x.x`) or private LAN IPs.
17. **Guard empty HOME & resolved loopback origins:** Always assert `Boolean(homeDir) && path.isAbsolute(homeDir)` before joining `~/.config/...` user paths or expanding `~/` (preventing confused-deputy CWD reads inside untrusted repos when `HOME` is empty). When resolving relative paths against a loopback base URL (`const base = new URL(baseUrl); const target = new URL(urlPath, base)`), first validate raw `urlPath` segments (reject raw `%` on path segments or iteratively decode to a fixed point before rejecting `..`, `/`, `\`, NUL per §2 row 6, before WHATWG URL normalization can collapse `/safe/../admin`), then validate `target.origin === base.origin`, empty `username`/`password`/`search`/`hash`, explicit integer port `1..65535`, and set `redirect: "error"`.

---

## 7. Code-Review Severity Split

Used by `skills/code-review/SKILL.md` (Standards axis) to keep fixes single-pass and anti-churn:

- **Hard Failures (fix in the single implementer pass):**
  - Any injection sink (SQL/shell/PowerShell/template/arg/HTML), auth/CORS/CSRF bypass, SSRF or authenticated redirect leak, XSS or webview/IPC sandbox escape, unhardened desktop scaffold (`csp: null`, unused plugins) or permissive Vite `server.fs.allow`, symlink/percent-encoded path traversal or intermediate archive symlink bypass, fail-open policy/trust loader, weak/custom crypto, secret/PII leak in source/logs/toasts/UI status JSON, unconfirmed destructive AI/MCP tool, `pull_request_target` untrusted checkout, or hardcoded private/CGNAT IP, OS home path, or credentials.
- **Non-Blocking (`review-followup` issue):**
  - Defense-in-depth hardening on internal-only paths, minor audit-log enrichment, non-critical CI SHA-pinning polish on untouched workflows, missing dependency-audit evidence note when lockfiles changed without introducing known CVEs, or speculative threat-model improvements outside the diff.
