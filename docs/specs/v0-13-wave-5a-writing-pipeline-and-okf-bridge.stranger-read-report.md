# Goldfish Stranger-Read Report — Wave 5A (`v0-13-wave-5a-writing-pipeline-and-okf-bridge.md`)

**Fence:**
- **IS:** Wave 5A — `Content Pipeline Binding` (`board_cards.linked_doc_kind`/`linked_doc_ref`, Migration v44), synced `Sources Basket` (`lyceum_research_items`, 17th `SyncCodec` entity), Read-Only-by-default First Principles `OKF Vault Bridge`, SSRF-safe Browser v2 metadata fetch + pinned tabs + custom search templates (`#215`), `/cite` + `[[book:`/`[[fp:` autocomplete + APA/MLA/Chicago/BibTeX (`#135`), cross-room `[[draft:id]]`/`[[fp:...]]` links + `+note:`/`+focus:`, `Writing Sprint` reusing `FocusTimer`, and context-rich `AgentDrawer` (`Context Scope`, untrusted-prose fencing, 5 Writing Playbooks → `ProseCompareModal`, 1-click Pin to Sources `#130`).
- **IS NOT:** Wave 5B items, Wave 6 themes/audio, Wave 7 new Desk MCP write tools, new npm packages/Rust crates, or `valdorian-sync` server changes.

---

## Round 1

**Readers:** Naive (`ok`), Skeptic (`ok`), Hostile (`ok`)  
**Outcome:** 3 `Blocker`, 7 `Major`, 4 `Minor`, 1 `Nit` — all unambiguous codebase-verified defects; **all fixed autonomously**, proceeding to **Round 2** (3 fresh stateless readers).

| ID | Severity | Source | Summary | Resolution |
| --- | --- | --- | --- | --- |
| R1-01 | `Blocker` | Skeptic, Hostile, Naive | `ENTITY_DESCRIPTORS` orders `topo_tier` `1..=5` and asserts `entity_type as usize == i`; `LyceumResearchItem = 16` with `topo_tier = 0` fails immediately. Also omitted `entity_field_schema`, `BoardCard` encode, `apply_board_card`, and asymmetric null-pair handling. | **Fixed** — appended at `topo_tier = 5`, added `entity_field_schema` / encode / `apply_board_card` / static quarantine field name, and specified atomic `Draft` sync upsert on `sync_id` backfill. |
| R1-02 | `Blocker` | Hostile, Skeptic, Naive | `validate_research_url` allows RFC 1918/CGNAT/ULA and `GuardedResolver` allows local/mesh IPs; neither matches claimed public-only SSRF blocking. | **Fixed** — mandated `net_guard::validate_public_http_url` + new `PublicOnlyResolver` wrapping `validate_public_ip`, `redirect::Policy::none()`, `no_proxy()`, and manual 3-hop redirect checks. |
| R1-03 | `Blocker` | Hostile | `validate_rel_path` rejects dot-prefixed `.fp-export-manifest.json` and non-`.md` files; `read_confined_file_prefix` truncates instead of failing closed over 4 MiB. | **Fixed** — specified dedicated `read_confined_manifest_bytes(root)` (`O_NOFOLLOW \| O_NONBLOCK \| O_CLOEXEC`, `fstat(is_file())`, `len <= 4 MiB`, `.take(4 MiB + 1)`). |
| R1-04 | `Major` | Skeptic, Naive | Proposed `src/conclave/deskContextFence.ts` duplicated existing `src/desk/promptFence.ts` (missing open-tag/whitespace/backtick stripping in spec wording). | **Fixed** — reused `src/desk/promptFence.ts` inside thin `src/conclave/deskContext.ts`; corrected 900-char slice citation to `src/Writer.tsx:961`. |
| R1-05 | `Major` | Skeptic, Naive | Browser v2 pinned tabs & custom search templates split from `src/lyceum/researchPrefs.ts` and didn't mandate `encodeURIComponent(query)` / `urlGuard.ts` integration. | **Fixed** — consolidated Browser v2 prefs in `src/lyceum/researchPrefs.ts` with `{query}` strict path/query placement & `encodeURIComponent(query)` + `urlGuard.ts` lookup. |
| R1-06 | `Major` | Hostile | Sync 200-item cap on `lyceum_research_items` did not exempt remote pulls (risking permanent divergence/quarantine); BibTeX export lacked injection escaping; `raw/` regex & packet cap unspecified; `ProseCompareModal` lacked `mtimeMs` OCC. | **Fixed** — exempted remote sync pulls from cap 200, specified BibTeX metacharacter escaping, `^raw/[a-z0-9][a-z0-9-]{0,250}\.md$` + `32 KiB` packet cap, and `mtimeMs` OCC check. |
| R1-07 | `Major` | Naive | `saveFocusSitting` overwrites full body (no atomic append); `SprintTarget` / `ActiveTaskRef` mismatch (`focus_line` only). | **Fixed** — added `Store::append_focus_sitting_line` (9th verb) and generalized `ActiveTaskRef` discriminated union on `FocusTimerControlsValue`. |
| R1-08 | `Major` | Skeptic, Naive | Nonexistent `src/boards/CardDetailPane.tsx`, `LinkedBoardCardSummary` `day`/`done` vs `card_date`/`completed_at`, dormant `research_entries` status, `push_draft_to_board_column` delegation, and `doc_ref` 600 vs 641 mismatch. | **Fixed** — pointed to `src/BoardPane.tsx`/`src/boards/BoardsRoom.tsx`, aligned field names, left `research_entries` dormant, delegated legacy verb, and unified `doc_ref <= 641` across SQLite and `entityLinks.ts`. |
| R1-09 | `Major` | Naive | `vault_mount` Read-Only default on first mount vs re-mount unclear; OKF YAML parsing strategy unspecified. | **Fixed** — specified first-mount `read_only = true` override (preserving explicit flag on re-mount) and pure-Rust line-based YAML parser with graceful defaults. |
| R1-10 | `Minor` | Skeptic, Hostile, Naive | Triple `AppLock` check on async vault scans, `MountedVault.kind` `#[serde(default)]`, `LyceumInspectorRail` `grid-cols-6` for `"sources"`, `parseQuickCaptureDetailed` tag handling, `GLOSSARY.md` `"16 synced"` drift, `idx_drafts_sync_id` note. | **Fixed** — updated spec and generalized `GLOSSARY.md` `SyncCodec` count. |
| R1-11 | `Nit` | — | Minor style preferences. | **Dropped**. |

---

## Round 2 (Final Verification Round)

**Readers:** Naive (`ok`), Skeptic (`ok`), Hostile (`ok`)  
**Outcome:** 1 `Blocker`, 6 `Major`, 6 `Minor` (after deduplication across all 3 readers) — all unambiguous technical defects fixed cleanly directly in `docs/specs/v0-13-wave-5a-writing-pipeline-and-okf-bridge.md`; Spec Hygiene Gate clean; 0 unresolved Blockers; 0 deferred `goldfish-followup` issues.

| ID | Severity | Source | Summary | Resolution |
| --- | --- | --- | --- | --- |
| R2-01 | `Blocker` | Hostile, Skeptic | `apply_single_delta` (`core/src/db/sync.rs:1064-1071`) and `sync_engine.rs:944-957` quarantine **only** `DecodePayloadError::Serde { field_path }`; `Validation` or `Err` from `apply_board_card` aborts the pull loop. | **Fixed** — mandated `DecodePayloadError::Serde { field_path }` validation inside `SyncCodec::decode_payload_detailed` for both `board_card.linked_doc_*` and `lyceum_research_items` field bounds. |
| R2-02 | `Major` | Naive | Draft `sync_id` backfill not specified for `list_lyceum_research_items` / `add_lyceum_research_item` (`Draft` struct omits `sync_id`). | **Fixed** — specified atomic UUID backfill + `Draft` upsert on write verbs (`set_board_card_linked_doc`, `spawn_card_for_doc`, `add_lyceum_research_item`) and clean `Ok(vec![])` fallback on read verbs when `sync_id IS NULL`. |
| R2-03 | `Major` | Naive | Custom search engine IDs collided with `RoomUiState`'s closed 6-member `researchSearchEngine` allowlist (`src/desk/roomUiState.test.ts:287`). | **Fixed** — defined `custom:<slug>` syntax (`^custom:[a-z0-9-]{1,32}$`), allowlist update keeping unknown strings falling back to `duckduckgo`, and deletion fallback to `duckduckgo`. |
| R2-04 | `Major` | Naive, Hostile | TS `validateResearchUrl` (`src/desk/urlGuard.ts:167-251`) allows RFC 1918/CGNAT/ULA, contradicting the "public URL" pinned-tabs/search-template contract. | **Fixed** — specified a new `validatePublicResearchUrl` helper in `src/desk/urlGuard.ts` without breaking existing local interactive browsing. |
| R2-05 | `Major` | Hostile | `validate_public_ip` (`net_guard.rs:131`) omitted NAT64, IPv4-compatible, 6to4, Teredo, discard IPv6 ranges; `validate_public_http_url` lacked length/control-char checks; `research_fetch_url_metadata` lacked strict pre-`;` media type & cookie-free client. | **Fixed** — added all missing IPv6 ranges, URL length/control checks, cookie-free client, and strict pre-`;` media-type equality. |
| R2-06 | `Major` | Hostile | `src/desk/promptFence.ts:26-34` missed `</tag/>` without whitespace and capped nesting at 16 passes; `isRemoteGatewayEndpoint` needed WHATWG-normalized `[::ffff:7f00:1]` matching; BibTeX key sanitization & single-pass escaping omitted. | **Fixed** — tightened `sanitizeFencedBlock` regex and loop bound, specified normalized IPv4-mapped IPv6 matching, key regex `^[a-zA-Z0-9_-]{1,64}$`, and single-pass BibTeX escaping. |
| R2-07 | `Minor` | Skeptic, Naive, Hostile | `VaultRegistry::mount` overwrote `read_only` on re-mount (`vaults.rs:207`) and used `fs::canonicalize` (`:189`); `open_confined_regular_file_capped` (`:589`) lacked `OFlags::NOFOLLOW`; stale `focus_sitting` / `boards.rs` / `:132` citations; `doc_ref` parity (`%2f`/`%5c`/`.`/`//`/hidden/`.md`); `EntityLinkText` path + code-span skipping; `quickCapture.ts` consumer routing; `spawn_card_for_doc` 500-char excerpt cap; `focus_sittings.body` 64 KiB cap; post-await `AppLock` on `research_fetch_url_metadata`; Holding body `12 KiB` prefix cap. | **Fixed** — updated all citations, bounds, and security checks in `docs/specs/v0-13-wave-5a-writing-pipeline-and-okf-bridge.md`. |

---

## Verdict

**Pass.**

- **Spec Path:** `docs/specs/v0-13-wave-5a-writing-pipeline-and-okf-bridge.md`
- **Spec SHA-256:** `6f030c4cf4c21037a4c4694f1249b6f50385de131ae92eb874cf81de1670a060`
- **Goldfish Follow-Up Issues:** None filed (all defects resolved directly in the spec across Rounds 1–2).
- **Files Updated:** `docs/specs/v0-13-wave-5a-writing-pipeline-and-okf-bridge.md`, `docs/adr/0016-content-pipeline-binding-and-okf-bridge.md`, `GLOSSARY.md`.

