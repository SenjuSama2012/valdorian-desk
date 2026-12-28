# protocol-transport-hygiene

> Keep `stdio` `stdout` strictly pure JSON-RPC with bounded reads, and harden Streamable HTTP listeners with bearer auth, DNS-rebinding checks, session binding, and resource caps.

## Contract

1. **`stdio` transport:**
   - Write strictly newline-delimited JSON-RPC messages to `stdout`. Route all logs, banners, warnings, and panic output exclusively to `stderr`.
   - Enforce a streaming max line/message byte cap **during** read before `\n` (prevents newline-less line-buffer OOM).
   - Exit cleanly without hanging or panicking on EOF or `EPIPE` / broken pipe.
2. **Streamable HTTP binding & auth (`skills/security-standards/SKILL.md` §3 baseline):**
   - Bind strictly to `127.0.0.1` (or explicitly opted-in RFC 6598 CGNAT VPN address).
   - Require constant-time bearer auth on Streamable HTTP listeners; never treat loopback IP alone as identity (except an explicitly documented isolated single-user non-browser local dev/test opt-in).
3. **`Host` & `Origin` DNS-rebinding protection:**
   - Validate `Host` against exact `(host, port)` and `Origin` against exact `(scheme, host, port)`.
   - Reject invalid/non-allowlisted `Host`, `Origin`, or sandboxed-iframe `Origin: null` with HTTP `403 Forbidden`.
   - Reject absent `Origin` with `403` on browser-exposed or cookie-auth listeners; allow absent `Origin` only for non-browser clients presenting valid constant-time bearer auth (per reconciled `security-standards` §2 row 3).
4. **Bounds, batching & session integrity:**
   - Enforce request body byte limits, JSON nesting-depth caps, concurrent SSE stream caps, idle timeouts, and clean session teardown (no orphan tasks).
   - Reject JSON-RPC batch arrays on `>= 2025-06-18` (or strictly cap batch size when explicitly supporting `2025-03-26`).
   - When using stateful `Mcp-Session-Id`: generate with CSPRNG entropy in visible ASCII (`0x21–0x7E`), never treat it as authentication, **bind it to the authenticated principal/bearer-token identity** (HTTP `403` on cross-principal reuse, authorized `DELETE` session termination), and return HTTP `404 Not Found` for unknown, expired, or terminated sessions.
