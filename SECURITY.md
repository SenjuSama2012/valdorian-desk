# Security Policy

## Supported Versions

Security fixes are released on the latest minor version only.

| Version | Supported |
| --- | --- |
| Latest release | Yes |
| Older releases | No (please upgrade) |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public issues.**

1. Use **GitHub Private Vulnerability Reporting** under **Security → Advisories → Report a vulnerability** (preferred).
2. Include the affected version, OS, reproduction steps, and impact assessment (e.g., IPC escalation, path traversal, SSRF, XSS, or MCP authentication bypass).

We aim to acknowledge reports within **72 hours** and provide a remediation plan within **7 days**.

## Shipped Security Controls

- **Strict Tauri CSP:** `default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` enforced in `src-tauri/tauri.conf.json`.
- **Parameterized SQLite:** All database queries in `core/src/db/` use bound parameters via `rusqlite`.
- **Least-Privilege Local Networking:** Embedded Desk MCP (`:14210`) binds only to `127.0.0.1` and optionally one RFC 6598 mesh VPN IP (Tailscale / NetBird) — never `0.0.0.0`. Foreign `Origin` headers are rejected, bearer tokens are compared in constant time, and destructive MCP actions require explicit in-app user approval.
- **Quick Connect Pairing:** Remote MCP pairing codes are 6-digit random, RAM-only, single-use, expire after 5 minutes, lock out after 3 failed attempts, and return `Cache-Control: no-store`.
- **Safe Secret Storage:** Gateway API keys (`peers/*.env`), MCP bearer tokens (`~/.config/valdorian-desk/mcp-token`), and local Hermes config updates are written atomically with `0600` permissions and symlink rejection.
- **Sanitized Diagnostics:** Diagnostics and issue exports scrub OS home paths, private/mesh IPs, URL credentials, auth headers, cookies, and known token prefixes before copying.
- **Signed Releases:** Official releases include `SHA256SUMS.txt` and Ed25519 updater signatures verified against the pinned public key in `src-tauri/tauri.conf.json`.

## Threat Model & Scope

Valdorian Desk is a **local-first desktop application**.

- **In scope:** Remote code execution, Tauri IPC / capability escapes, untrusted content XSS/sandbox escapes (EPUB/PDF/Markdown), SSRF or origin bypasses in embedded webviews, filesystem traversal outside authorized vaults/folders, local MCP authentication/pairing/origin bypasses, and updater signature verification bypasses.
- **Out of scope:** Attacks requiring an already-compromised local OS user account with full filesystem access, or self-hosted endpoints explicitly misconfigured by the user.
