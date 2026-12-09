# Stranger-Read Report: Track 3.2 — Hermes Verified `:8642` Contract & Beginner-Friendly Integration UX

- **Spec:** `docs/specs/track3-2-hermes-contract-and-ux.md`
- **Date:** 2026-12-09
- **Status:** **Pass.** (Round 2 complete; all 3 Round 2 findings unambiguously resolved in spec; 0 Hand-Back items.)

---

## Round 1 Findings & Triage

Three isolated read-only readers (`Naive`, `Skeptic`, `Hostile`) audited the spec against the codebase with zero chat history. Result: **3 Blockers, 5 deduplicated Majors** — all unambiguous, codebase-verifiable fixes (**0 Hand-Back** human decisions).

| # | Severity | Source(s) | Finding | Triage | Resolution Applied to Spec |
|---|---|---|---|---|---|
| 1 | Blocker | Skeptic, Hostile | **`bearer_for` & `discover_missing_models` break single-key local named profiles and leak local bearer to unconfigured remote hosts:** When `env_path` is `None` and `profile` is set, `bearer_for` (`hermes.rs:445-448`) only checked `profiles/{profile}/.env` without falling back to `~/.hermes/.env`; and for remote agents with `env_path == None`, `_ => self.bearer_token()` leaked local keys. | Fix | Updated `bearer_for` and `discover_missing_models` to use `env_path` when set, fall back to `profile_token` → `bearer_token` only on local-machine/`mainrig_base` origins, use `optiplex_token` on `optiplex_base`, and fail closed on other remote origins without `env_path`. |
| 2 | Blocker (Security) | Hostile | **`is_local_machine_url` `UdpSocket::bind` vulnerable to `ip_nonlocal_bind` and unspecified/link-local/multicast/broadcast IPs:** `validate_probe_url` and `is_local_machine_url` did not reject `0.0.0.0`/`::`/link-local/multicast/broadcast, and `ip_nonlocal_bind = 1` makes `UdpSocket::bind` return `Ok` for any remote IP. | Fix | Reject unspecified, link-local, multicast, and broadcast IPs in `validate_probe_url` and `is_local_machine_url`; add RFC 5737 TEST-NET canary bind check (`192.0.2.1:0` / `2001:db8::1:0`) to fail closed to loopback-only if `ip_nonlocal_bind` is enabled. |
| 3 | Blocker | Skeptic, Naive | **Missed `HermesGatewayProbe` TypeScript callers & barrel re-exports:** `HermesWidget.tsx:61-68`, `previewAdapter.ts:1398-1411`, `src/desk/index.ts:35`, and `homelabModel.test.ts:132-144` would fail `bun run build`. | Fix | Added all four files explicitly to Sections 2.1 and 4. |
| 4 | Major | Naive, Skeptic | **Ambiguous `base_url` derivation on `/p/{slug}/v1` URLs:** Stripping `/v1/models` from `validate_probe_url` output preserves `/p/frey`. | Fix | Added `probe_origin(&Url)` helper extracting `{scheme}://{host}:{port}` for `/health`, `/v1/models`, `/v1/profiles`, and `/p/{slug}/v1/models` while keeping `validate_probe_url` intact for its existing test. |
| 5 | Major | Naive, Skeptic | **`deriveAgentStatus` vs Gateway Card status conflict + missing `verifiedNotInDesk` UI contract:** Gateway Card keyed on `health_ok` while `deriveAgentStatus` keyed on `classifyProbeError`, and `verifiedNotInDesk` had no UI section. | Fix | Aligned both Gateway Card and `deriveAgentStatus` on `classifyProbeError(probe).kind` (using `health_ok` only to refine copy between "Gateway reachable" vs "Offline"); specified `Verified profiles — Not in Desk` UI row. |
| 6 | Major | Naive | **Rust vs TS slug regex mismatch & unspecified `resolve_probe_token` error return in `probe_profile`:** Rust allowed leading `-`/`_`, TS required leading alphanumeric. | Fix | Unified both Rust and TS to `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` and specified `Ok(HermesProfileProbe { ok: false, error_code: Some("unauthorized"), ... })` on `resolve_probe_token` error. |
| 7 | Major (Security) | Hostile | **Unvalidated remote `verified_profiles` & unbounded HTTP response reads:** Remote `slug`/`prefix` wasn't validated/capped and `response.text()` had no byte cap. | Fix | Capped all probe HTTP reads to `<= 64 KiB` (`Read::take`), capped `verified_profiles` to `<= 64`, validated every `slug` with `validate_profile_slug`, capped `model` to 128 chars, derived `/p/{slug}/v1` strictly from `origin`, and forbade echoing raw remote bodies. |
| 8 | Major (Security) | Hostile | **Shared `gatewayKeyDraft` across auto-expanded host cards & label-only `peers/{slug}.env` overwrite collision:** Typing Host A's key populated Host B's input; colliding labels clobbered peer `.env` files. | Fix | Scoped `gatewayKeyDrafts` per `host.id` (`Record<string, string>`); incorporated an 8-hex-char origin hash into `peers/{slug}-{hash}.env` when saving gateway keys with a host URL. |


---

## Round 2 Findings & Triage (Final Round)

Three fresh isolated readers (`Naive`, `Skeptic`, `Hostile`) audited the updated spec. Result: **Skeptic: NO BLOCKERS OR MAJORS**; **Naive: 1 Major**; **Hostile: 1 Blocker + 1 Major** (all unambiguous fixes, **0 Hand-Back**).

| # | Severity | Source(s) | Finding | Triage | Resolution Applied to Spec |
|---|---|---|---|---|---|
| 1 | Blocker (Security) | Hostile | **IPv4-mapped IPv6 bypass (`::ffff:169.254.169.254`, `::ffff:0.0.0.0`) & `validate_agent_endpoint_strict` gap:** Rust's IPv6 helpers return `false` on IPv4-mapped IPv6, and `validate_agent_endpoint_strict` lacked the IP blocklist. | Fix | Added shared `validate_allowed_host_ip` rejecting `ipv6.to_ipv4_mapped().is_some()` + unspecified/link-local/multicast/broadcast across `validate_probe_url`, `is_local_machine_url`, and `validate_agent_endpoint_strict` with unit tests. |
| 2 | Major (Security) | Hostile | **`discover_missing_models` lacked `validate_agent_endpoint` check:** Could send bearer tokens to unvalidated stored endpoints. | Fix | Added `validate_agent_endpoint(endpoint)` guard inside `discover_missing_models` before resolving tokens or issuing requests. |
| 3 | Major | Naive | **Missing wire JSON schema for `GET /v1/profiles`:** Envelope (`data`) and optionality of `model`/`prefix` were implicit. | Fix | Specified exact OpenAI-list envelope `{ "data": [{ "slug": String, "model"?: String | null, "prefix"?: String | null }] }` with `model` defaulting to `""` when `null`/omitted. |

**Verdict:** **Pass.**
