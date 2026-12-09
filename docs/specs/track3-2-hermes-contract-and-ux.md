# Spec: Hermes Verified `:8642` Contract & Beginner-Friendly Integration UX (Track 3.2)

## 1. Problem & Goals

Live multi-machine testing (MainRig + Optiplex) and verification of Hermes's port `:8642` API server revealed a protocol gap and UX friction:

1. **Roster vs. model list conflation:** Hermes's port `:8642` API server has **no** profile roster endpoint (`GET /v1/models` returns only the default profile, typically `hermes-agent`, which is a model ID rather than a display name). Reading local `~/.hermes/profiles/` folders on disk only works on the same machine and includes stopped/unconfigured folders as if they were online.
2. **Named profile verification & single-key auth mismatch:** Named Hermes profiles live at `GET {base}/p/{slug}/v1/models` using the **same single gateway `API_SERVER_KEY`**, and return their own model ID (often the slug itself, e.g. `suiren`, not `hermes-agent`). Currently, clicking a local profile folder guesses `envPath = profiles/{slug}/.env` and `model = probe.models[0]` without verifying whether the gateway is serving `{slug}`, `HermesClient::bearer_for` fails on local named profiles when `env_path` is `None` (without falling back to `~/.hermes/.env`), and remote agents without `env_path` can fall back to the local bearer token.
3. **Engineer-heavy Settings UX:** `HermesHomelabPanel.tsx` exposes `Endpoint URL`, `Profile`, `Model`, and `Env file` up front, defaults the Add Host placeholder to `http://100.x.x.x:8642`, shares one `gatewayKeyDraft` string across host cards, and lacks per-agent status indicators in the Desk Agents roster.

### Goals
- Implement the verified, universal Hermes `:8642` client contract (works identically for same-machine, LAN, NetBird, Tailscale, and VPS installs — zero hardcoded IPs, zero port `9119` dashboard scraping).
- Harden `validate_probe_url`, `is_local_machine_url`, `bearer_for`, `discover_missing_models`, and `save_gateway_api_key` so local keys never leak to remote origins (even with `ip_nonlocal_bind = 1`), single-key local named profiles chat cleanly, and distinct gateways never clobber each other's peer `.env` files.
- Upgrade `probe_gateway` with a two-step check (`GET {origin}/health` without auth + `GET {origin}/v1/models` with the gateway's single bearer key) plus an opportunistic, bounded `GET {origin}/v1/profiles` check (silently ignored on `404` for current Hermes, auto-populated as validated profiles if a future Hermes ships it).
- Add a live named-profile verifier (`probe_hermes_profile` Tauri command calling `GET {origin}/p/{slug}/v1/models` with the gateway's single key) that returns the real profile model ID or clear `profile_unknown` (`404`) / `unauthorized` (`401`) errors.
- Redesign `HermesHomelabPanel.tsx` into a **simple-first** experience: Add Host asks only for Label + Base URL (`http://host:8642`, no `/v1`); online gateway cards offer one-click **Add Default Agent**, **Verified profiles — Not in Desk** (if `/v1/profiles` returned any), inline **Add Agent by Slug** (`Verify & Add`), **Suggested local profiles (click to verify)** on same-machine gateways only, and **Already in Desk** badges; Add/Edit Agent defaults to **Name + Role** with `Endpoint`, `Profile`, `Model`, and `Env file` tucked inside a collapsible **Advanced settings** drawer; Desk Agents roster displays live per-agent status dots.

### Fence
- **IS:** Hardened `validate_probe_url` / `is_local_machine_url` / `bearer_for` / `discover_missing_models` / origin-hashed `save_gateway_api_key`; two-step `/health` + `/v1/models` + bounded opportunistic `/v1/profiles` in `probe_gateway`; new `probe_hermes_profile` Tauri command + `DeskClient.probeHermesProfile` + all TypeScript callers (`types.ts`, `index.ts`, `HermesWidget.tsx`, `previewAdapter.ts`, `homelabModel.test.ts`); updated `homelabModel.ts` helpers (`deriveAgentStatus`, `isValidProfileSlug`, updated `partitionGatewayDiscoveries`); simple-first `HermesHomelabPanel.tsx` with per-host key drafts, collapsible Advanced settings, inline "Add Agent by Slug", local unverified suggestions, and per-agent status dots.
- **IS NOT:** OS Keyring migration (deferred to Track 4 / security pass); port `9119` Hermes dashboard integration; brute-force slug scanning; new SQLite tables or columns; changing `Store` verbs.

---

## 2. Technical Design

### 2.1 Backend Protocol Contract & Hardening (`src-tauri/src/hermes.rs`, `src-tauri/src/commands/conclave.rs`, `src-tauri/src/lib.rs`)

- **IP & Origin Hardening (`src-tauri/src/hermes.rs`):**
  - Add a shared `validate_allowed_host_ip(host: &url::Host<&str>) -> Result<(), String>` helper that rejects unspecified (`0.0.0.0`, `::`), link-local (`169.254.0.0/16`, `fe80::/10`), multicast, broadcast, and **IPv4-mapped IPv6 (`ipv6.to_ipv4_mapped().is_some()`)** addresses, and call it from `validate_probe_url`, `is_local_machine_url`, and `validate_agent_endpoint_strict`.
  - In `is_local_machine_url`: return `true` for `localhost` and loopback IPs; reject any host failing `validate_allowed_host_ip`; for non-loopback valid unicast IPs, check a canary RFC 5737 TEST-NET bind (`192.0.2.1:0` for IPv4, `2001:db8::1:0` for IPv6) — if the canary bind succeeds (`ip_nonlocal_bind = 1` on the OS), fail closed to `false`; otherwise return `UdpSocket::bind((ip, 0)).is_ok()`.
  - Add `fn probe_origin(parsed: &Url) -> Result<String, String>` returning `{scheme}://{host}:{port}` (preserving `validate_probe_url`'s existing `/p/{slug}/v1/models` behavior so existing unit tests stay intact).
  - Add `fn read_capped_body(resp: reqwest::blocking::Response, max_bytes: usize) -> String` using `std::io::Read::take(max_bytes as u64)` capped at **64 KiB (`65_536`)** for all probe HTTP responses; never echo raw remote response bodies into returned `error` strings.
  - Add `pub(crate) fn validate_profile_slug(raw: &str) -> Result<String, String>` enforcing `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` (matches TS `isValidProfileSlug` identically).
- **Single-Key Named Profiles & Fail-Closed Remote Auth (`HermesClient::bearer_for` & `discover_missing_models`):**
  - When `agent.env_path` is `Some(path)` (non-empty): resolve via `resolve_env_path(path)` and read `API_SERVER_KEY` (works for both default and named `/p/{slug}/v1` profiles on any gateway).
  - When `agent.env_path` is `None`:
    - If `is_local_machine_url(endpoint) || same_origin(endpoint, &self.config.mainrig_base)`: if `agent.profile` is `Some(p)`, try `self.profile_token(p)` first and **fall back to `self.bearer_token()`** (`~/.hermes/.env`) so local named profiles sharing the single gateway key work seamlessly.
    - Else if `!self.config.optiplex_base.is_empty() && same_origin(endpoint, &self.config.optiplex_base)`: use `self.config.optiplex_token` (or redacted missing-key error).
    - Else (remote origin with no `env_path`): **fail closed** with `"No API_SERVER_KEY configured for this remote gateway. Set an API key on the gateway card."` (never leak local `~/.hermes/.env` to remote hosts).
  - Apply the exact same origin-gated token resolution in `discover_missing_models`, and call `validate_agent_endpoint(endpoint)` first (skipping invalid endpoints) before resolving tokens or sending HTTP requests.
- **Collision-Free Peer Key Storage (`src-tauri/src/commands/conclave.rs`):**
  - Update `save_gateway_api_key(label: String, api_key: String, host_url: Option<String>) -> Result<String, String>` (and `add_agent` / `update_agent` passing `endpoint.as_deref()`):
    - When `host_url` / `endpoint` is provided, compute a deterministic 8-hex-char FNV-1a hash of its normalized origin (`{scheme}://{host}:{port}`) and write `peers/{slug}-{hash}.env` (still capped at 64 chars total, atomic `create_new` + `0o600` + `sync_all` + `rename`, symlink-safe). That prevents two gateways with colliding labels (`"OptiPlex"` vs `"optiplex!"`) from clobbering each other's key file.
- **Extend `HermesGatewayProbe` (`src-tauri/src/hermes.rs` & `src/desk/types.ts`):**
  - Keep existing fields (`ok`, `endpoint`, `latency_ms`, `models`, `profiles`, `error`) and add:
    - `health_ok: bool` — `true` when unauthenticated `GET {origin}/health` returns `2xx`.
    - `verified_profiles: Vec<VerifiedHermesProfile>` — populated only when opportunistic `GET {origin}/v1/profiles` (with the same bearer key) returns `200` and parses `{ "data": [{ "slug": String, "model"?: String | null, "prefix"?: String | null }] }` (matching Rimuru's OpenAI-list envelope); capped at `<= 64` entries, every `slug` validated via `validate_profile_slug` (allowing `"default"`), `model` defaulted to `""` when `null`/omitted and trimmed/capped at 128 chars, and `prefix` ignored in favor of `{origin}/p/{validated_slug}/v1`. Empty on `404` or any error (never fails the probe).
  - `VerifiedHermesProfile` (`Serialize`, `Clone`, `Debug`): `{ slug: String, model: String }`.
  - Keep `profiles: Vec<String>` strictly for **same-machine** local disk folder suggestions (`discover_local_profiles` gated by `is_local_machine_url`).
- **Two-step `probe_gateway(endpoint: &str, env_path: Option<&str>)`:**
  1. Validate `endpoint` via `validate_probe_url(endpoint)?`, parse `Url`, and derive `origin = probe_origin(&parsed)?`, `health_url = format!("{origin}/health")`, `root_models_url = format!("{origin}/v1/models")`.
  2. Build `reqwest::blocking::Client` with 4s timeout and `redirect::Policy::none()`.
  3. Issue unauthenticated `GET {health_url}`: set `health_ok = resp.status().is_success()` (discarding body via capped read).
  4. Resolve bearer token via `resolve_probe_token(&root_models_url, env_path)`. On `Err(err)`, return `Ok(HermesGatewayProbe { ok: false, health_ok, endpoint: root_models_url, latency_ms, models: vec![], profiles: local_profiles, verified_profiles: vec![], error: Some(err) })`.
  5. Issue `GET {root_models_url}` with optional bearer token and `read_capped_body(resp, 65_536)`.
     - If `!status.is_success()`: return `ok: false, health_ok, error: Some(format!("HTTP {}", status.as_u16()))`.
     - On `200 OK`: parse `ModelsList` into `models: Vec<String>`.
  6. Opportunistically issue `GET {origin}/v1/profiles` with the same bearer token and `read_capped_body(resp, 65_536)`: if `200 OK`, parse and validate up to 64 entries into `verified_profiles`; on `404` or any error, leave `verified_profiles` empty.
- **New `probe_profile(endpoint: &str, slug: &str, env_path: Option<&str>) -> Result<HermesProfileProbe, String>` (`src-tauri/src/hermes.rs`):**
  - `HermesProfileProbe` (`Serialize`, `Clone`, `Debug`):
    `{ ok: bool, slug: String, endpoint: String, model: Option<String>, error_code: Option<String>, error: Option<String> }`.
  - Validate `clean_slug = validate_profile_slug(slug)?` and `origin = probe_origin(&Url::parse(&validate_probe_url(endpoint)?)?)?`.
  - Build `profile_api_base = format!("{origin}/p/{clean_slug}/v1")` and `profile_models_url = format!("{profile_api_base}/models")`.
  - Resolve the **same gateway bearer token** via `resolve_probe_token(&profile_models_url, env_path)`. On `Err(err)`, return `Ok(HermesProfileProbe { ok: false, slug: clean_slug, endpoint: profile_api_base, model: None, error_code: Some("unauthorized".to_string()), error: Some(err) })`.
  - Send `GET {profile_models_url}` with `redirect::Policy::none()`, 4s timeout, and `read_capped_body(resp, 65_536)`:
    - `200 OK`: parse `ModelsList`; set `model = parsed.data.into_iter().next().map(|r| r.id)` and return `ok: true, endpoint: profile_api_base`.
    - `404`: return `ok: false, error_code: Some("profile_unknown".to_string()), error: Some("This gateway is not serving that name. It may be stopped, or it may live on another machine.".to_string())`.
    - `401` / `403`: return `ok: false, error_code: Some("unauthorized".to_string()), error: Some("This profile did not accept the gateway's API key.".to_string())`.
    - Other HTTP status or network error: return `ok: false, error_code: Some("unreachable".to_string()), error: Some("Could not reach profile on gateway (HTTP <code> or connection error).")` (never echoing raw remote body).
- **Tauri Command & TypeScript Seam (`src-tauri/src/commands/conclave.rs`, `src-tauri/src/lib.rs`, `src/desk/*`, `src/components/status-bar/HermesWidget.tsx`):**
  - Register `commands::conclave::probe_hermes_profile` in `src-tauri/src/lib.rs` `generate_handler!`.
  - Update `src/desk/types.ts` (`HermesGatewayProbe`, `VerifiedHermesProfile`, `HermesProfileProbe`) and re-export `VerifiedHermesProfile` and `HermesProfileProbe` from `src/desk/index.ts`.
  - Update `DeskClient` (`src/desk/client.ts`), `tauriAdapter.ts`, and `previewAdapter.ts`:
    - `saveGatewayApiKey(label: string, apiKey: string, hostUrl?: string | null): Promise<string>`
    - `probeHermesProfile(endpoint: string, slug: string, envPath?: string | null): Promise<HermesProfileProbe>`
    - Update `previewAdapter.ts` `probeHermesGateway` to include `health_ok: true, verified_profiles: []`, and implement `probeHermesProfile` returning a realistic mock (`ok: true, model: slug` for valid slugs, `profile_unknown` for `"unknown"`).
  - Update `src/components/status-bar/HermesWidget.tsx:61-68` fallback `HermesGatewayProbe` literal with `health_ok: false, verified_profiles: []`.

### 2.2 Pure Models (`src/conclave/homelabModel.ts`)
- Export `AgentHealthStatus = "online" | "auth" | "offline" | "unknown"`.
- Export `deriveAgentStatus(agent: Pick<AgentSummary, "endpoint">, hosts: readonly HomelabHost[], probes: Readonly<Record<string, HermesGatewayProbe>>): AgentHealthStatus`:
  - Matches host via `sameGatewayOrigin(agent.endpoint, host.hostUrl)`.
  - No host or no probe → `"unknown"`.
  - `probe.ok` → `"online"`.
  - `classifyProbeError(probe).kind === "auth"` → `"auth"`.
  - Otherwise → `"offline"`.
- Export `isValidProfileSlug(raw: string): boolean` matching `/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/`.
- Update `partitionGatewayDiscoveries(host, probe, agents)`:
  - Returns `{ defaultCandidate: GatewayDiscoveryItem | null; verifiedNotInDesk: GatewayDiscoveryItem[]; suggestedLocalSlugs: string[]; alreadyInDesk: AgentSummary[] }`:
    - `alreadyInDesk`: all `agents` where `sameGatewayOrigin(agent.endpoint, host.hostUrl)` is `true`.
    - `defaultCandidate`: when `probe.ok` and no existing agent in `alreadyInDesk` has the root `/v1` endpoint with empty profile, emits one candidate (`kind: "model"`, `endpoint = buildAgentEndpoint(host.hostUrl, "")`, `profile = ""`, `model = probe.models[0] ?? ""`, `envPath = host.envPath.trim()`).
    - `verifiedNotInDesk`: when `probe.ok`, maps `probe.verified_profiles` (excluding `slug === "default"` or already present in `alreadyInDesk` by normalized `(endpoint, profile)`) into verified candidates carrying their exact `model` and `envPath = host.envPath.trim()`.
    - `suggestedLocalSlugs`: when `probe.ok`, lists `probe.profiles` that are NOT already in `alreadyInDesk` and NOT already in `verifiedNotInDesk` — explicitly kept separate as **unverified** local disk suggestions so the UI verifies them via `probeHermesProfile` before pre-filling.

### 2.3 Beginner-Friendly UI Surface Contract (`src/conclave/HermesHomelabPanel.tsx`)
- **Add / Edit Gateway form:**
  - Simple 2-field default: **Host Label** (placeholder `"Home"` or `"Optiplex"`) + **Base URL** (placeholder `"http://host:8642"`, helper: *"Do not append `/v1`. One `API_SERVER_KEY` covers every agent on this gateway."*).
  - Optional `Env file` input tucked inside a `<details>` ("Advanced") disclosure.
- **Per-host inline API key drafts:**
  - Store `gatewayKeyDrafts: Record<string, string>` keyed by `host.id` so typing a key on one gateway card never populates another card's password input.
- **Gateway Card (when probed):**
  1. **Aligned status line (matches `deriveAgentStatus`):**
     - `probe.ok`: Green `Online · {ms}ms` + default model badge (`default: {model}`).
     - `!probe.ok && probeError.kind === "auth"`: Amber (`probe.health_ok ? "Gateway reachable · API key required" : probeError.summary`) + auto-expanded per-host password input + **Save Key & Re-probe** button (calling `desk.saveGatewayApiKey(host.label, key, host.hostUrl)`) + hint (*"Paste the `API_SERVER_KEY` from that gateway's `~/.hermes/.env` file. Use HTTPS or a private mesh like NetBird/Tailscale for remote gateways."*).
     - `!probe.ok && probeError.kind !== "auth"`: Red (`probe.health_ok ? "Gateway error · {summary}" : "Offline · {summary}"`) + hint.
  2. **One-click Default Agent (when `probe.ok && defaultCandidate`):**
     - Button **`+ Add Default Agent`** (pre-fills Name = `host.label`, Role = `"agent"`, collapsed Advanced fields = root `/v1`, `model`, `host.envPath`).
  3. **Verified profiles — Not in Desk (when `probe.ok && verifiedNotInDesk.length > 0`):**
     - One-click **`+ Add {item.label}`** pills that skip re-probing (already verified by `/v1/profiles`) and pre-fill the compact confirm form directly (`name` = capitalized slug, `role` = `"agent"`, collapsed Advanced fields = `item.endpoint`, `item.profile`, `item.model`, `item.envPath`).
  4. **Inline "Add Agent by Slug" (when `probe.ok`):**
     - Compact per-host inline input (`placeholder="Profile slug (e.g. suiren, frey)"`) + **`Verify & Add`** button on **every** online gateway card (local or remote).
     - Calls `desk.probeHermesProfile(host.hostUrl, slug, host.envPath || null)`:
       - On `ok: true`: pre-fills the compact confirm form (`name` = capitalized slug, `role` = `"agent"`, collapsed Advanced: `endpoint = res.endpoint`, `profile = res.slug`, `model = res.model ?? ""`, `envPath = host.envPath.trim()`), focuses Name, and shows `"Verified live on {host.label} (model: {model}). Confirm Name & Role and click Add Agent."`
       - On `ok: false`: displays the exact error banner inline on that gateway card (`profile_unknown` / `unauthorized` / `unreachable`) without opening the form.
  5. **Suggested Local Profiles (when `probe.ok && suggestedLocalSlugs.length > 0`):**
     - Labeled **`Suggested local profiles (click to verify)`**: clicking a pill runs the exact same `verifyAndAddSlug(host, slug)` live check (never blindly adds a stopped folder).
  6. **Already in Desk badges:** Clickable badges opening that agent in Edit mode.
- **Desk Agents Roster:**
  - Each agent row shows a live color-coded status dot (`deriveAgentStatus`: green `Online`, amber `Needs API key`, red `Offline`, muted gray `Not probed`) with accessible `title` / `aria-label`.
- **Add / Edit Agent Form (Simple-First + Collapsible Advanced):**
  - Always visible: **Name** + **Role** (plus confirm/status banner and **Add Agent / Save Changes** submit button).
  - Collapsible **`Advanced settings`** toggle (collapsed by default when pre-filled from a verified probe; auto-expanded if the user clicks "Use host" manually or clicks "Advanced settings"): contains `Endpoint URL (:8642)`, `Profile`, `Model`, `Env file`, and optional `API Key (write-only)`.

---

## 3. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **Slug & Remote Payload Validation:** `validate_profile_slug` enforces `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` on both user-typed slugs and untrusted remote `/v1/profiles` entries (`<= 64` items, `model <= 128` chars, `prefix` ignored). All probe HTTP bodies are capped at `64 KiB` and raw remote bodies are never echoed into error strings.
- **Fail-Closed Local Detection & Bearer Isolation:** Unspecified/link-local/multicast/broadcast IPs are rejected in `validate_probe_url` and `is_local_machine_url`; `is_local_machine_url` detects `ip_nonlocal_bind` via TEST-NET canary and fails closed to loopback-only. `bearer_for`, `discover_missing_models`, and `resolve_probe_token` never send local `~/.hermes/.env` to remote origins. `redirect::Policy::none()` prevents auth leakage on redirects.
- **Isolated Per-Host Key Storage & UI Drafts:** `save_gateway_api_key` writes `peers/{slug}-{origin_hash}.env` atomically (`0o600`, symlink-safe) so colliding labels never overwrite another host's key; `gatewayKeyDrafts` is scoped per `host.id`.
- **Zero Hardcoded IPs / Zero Port 9119 / Zero Production `unwrap`/`expect`.**

---

## 4. Verification Plan & Acceptance Criteria

- **Rust unit tests (`cargo test --manifest-path src-tauri/Cargo.toml --lib`):**
  - `validate_profile_slug` accepts `suiren`, `frey`, `agent_1`, `my-bot` and rejects empty, `-leading`, `_leading`, `../etc`, `a/b`, `a?x=1`, `a#frag`, spaces, and > 64 chars.
  - `validate_probe_url`, `validate_agent_endpoint_strict`, and `is_local_machine_url` reject `0.0.0.0`, `::`, `169.254.169.254`, `fe80::1`, `[::ffff:169.254.169.254]`, `[::ffff:0.0.0.0]`, multicast, and broadcast IPs.
  - `bearer_for` falls back to local `bearer_token` for local named profiles with `env_path == None` and fails closed for remote origins with `env_path == None`.
  - `save_peer_env_file_in` with distinct origins produces distinct non-colliding `peers/{slug}-{hash}.env` filenames.
  - `probe_profile` rejects invalid slugs and non-8642 URLs and maps `200`, `404`, and `401` cleanly.
- **TypeScript unit tests (`bun test`):**
  - `src/conclave/homelabModel.test.ts`: test `isValidProfileSlug`, `deriveAgentStatus` (`online`, `auth`, `offline`, `unknown`), updated `classifyProbeError` (with `health_ok` + `verified_profiles`), and updated `partitionGatewayDiscoveries` (`defaultCandidate`, `verifiedNotInDesk`, `suggestedLocalSlugs`, `alreadyInDesk`).
- **Build & Security Gate:**
  - `bun run build` passes with zero TypeScript errors (including `HermesWidget.tsx`, `previewAdapter.ts`, `src/desk/index.ts`).
  - `node scripts/pre-push-leak-check.mjs` passes with `0 findings`.
