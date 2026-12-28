# Tier 3 — Headless CLI / API / Protocol Fuzz (`cli-api`)

Use Tier 3 for repositories without a GUI — CLIs, HTTP/gRPC APIs, MCP servers, background daemons, and libraries — or as the backend leg alongside Tier 1 / Tier 2.

## Isolation & Worker Limits

- **Worker cap:** Follow the hardware-aware sizing table in `SKILL.md` §3 (`2`–`8` parallel workers).
- **Isolated workspaces:** Give every worker its own throwaway temp directory (never run destructive commands inside the repo root or real user directories).
- **Ephemeral loopback servers:** Bind test servers strictly to `127.0.0.1:0` (OS-assigned ephemeral port) or `::1:0`. Never bind `0.0.0.0`.
- **Clean teardown:** Kill spawned child processes and delete temp dirs on exit or failure.

## Adversarial Input & Fault Matrix

1. **CLI flag & argument traps:** Missing values, duplicate flags, leading `-` flag injection in user values (e.g., `--input --help`), `--` end-of-options handling, quoted spaces, and non-zero exit codes with actionable `stderr` messages (zero stack-trace secret leaks).
2. **Payload boundary fuzzing:** Empty/whitespace inputs, max-size and oversized (`cap + 1`) payloads, truncated streams, binary NUL bytes, invalid UTF-8, BiDi override / zero-width / control characters, deeply nested JSON/YAML, and prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
3. **Filesystem & archive attacks:** Symlinks (leaf and intermediate directory), `..` traversal, percent-encoded traversal (`%2e%2e`), absolute paths where relative paths are expected, read-only directories, missing parent dirs, and oversized/malformed archives (verify `skills/security-standards/SKILL.md` boundaries).
4. **Concurrency & race stress:** Parallel reads/writes against the same workspace/database/queue, cancellation mid-flight, duplicate idempotent retries, and lock-contention recovery.
5. **External dependency fault injection:** Simulate offline network, slow drip / timeout, malformed JSON, HTTP `429` / `500` / `503`, and unexpected redirects to verify bounded retries and graceful degradation without hung processes.
6. **Determinism, resource & latency budgets:** Confirm bounded memory/CPU/stdout under stress, target p95 latency against the repo rubric, and clean `--help` / `--version` / machine-readable (`--json`) output parity.

## Reporting & Lock-In

- Tag every finding `[PROD]` and map severity per `SKILL.md` §5 (`P0` crash/hang/injection/data loss, `P1` `Major`, `P2` `Minor`).
- Convert every reproducible `P0` and fixed `P1` into a permanent automated unit/integration test using synthetic / RFC 2606 / RFC 5737 fixtures only (`*.example.test`, `192.0.2.x`).
- Log honest scores, stability counts (`0` crashes, `0` hangs, `0` leaked temp dirs), and follow-up `#<n>` links in `docs/FUZZ-SCORECARD.md`.
