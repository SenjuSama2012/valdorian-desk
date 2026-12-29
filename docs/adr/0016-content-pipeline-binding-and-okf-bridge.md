# ADR 0016 — Content Pipeline Binding, Synced Sources Basket, and Read-Only OKF v0.3 Vault Bridge

**Status:** Accepted  
**Date:** 2026-12-28  
**Context:** Wave 5A (`docs/specs/v0-13-wave-5a-writing-pipeline-and-okf-bridge.md`)

## Decision

1. **Two-Way Content Pipeline Binding on `board_cards` (Migration v44):**
   - Add two nullable, non-`UNIQUE` columns to `board_cards`: `linked_doc_kind TEXT` (`'draft'` | `'vault'`) and `linked_doc_ref TEXT` (the target draft's canonical `sync_id` when `'draft'`, or `<vaultId>:<relPath>` when `'vault'`).
   - Add both fields as optional `#[serde(default)]` properties on `BoardCardPayload` in `SyncCodec` so older clients and existing `valdorian-sync` servers require zero changes (Opaque Sync Envelope).
   - Never enforce `UNIQUE` on `(linked_doc_kind, linked_doc_ref)`: multiple cards may point to the same document across boards/devices without causing offline pull conflicts. Lyceum surfaces the most recently updated non-archived linked card (plus a `+N` switcher when multiple exist). Missing or unmounted targets render a quiet *"Linked note unavailable"* badge with an explicit manual **Unlink** button rather than auto-deleting links.

2. **Synced `Sources Basket` in SQLite (`lyceum_research_items`) Rather Than YAML Frontmatter:**
   - Persist per-document Research Browser clippings, Librarian Hermes takeaways (`#130`), and structured citations in a new synced SQLite table `lyceum_research_items` (registered as `EntityType::LyceumResearchItem` in `ENTITY_DESCRIPTORS`, additive Opaque Sync Envelope).
   - Bind rows by `(doc_kind, doc_ref)` (`'draft'` + draft `sync_id`, or `'vault'` + `<vaultId>:<relPath>`), avoiding mutating Markdown prose files and ensuring Read-Only vaults (including First Principles OKF v0.3 exports) support clippings and pinned takeaways identically across synced devices.

3. **Read-Only-by-Default First Principles `OKF Vault Bridge` & Zero-Injection Browser Clipping:**
   - Detect First Principles OKF v0.3 export vaults via `.fp-export-manifest.json` (`schema_version == 1`, `exporter == "first-principles-ledger-export"`) and default newly mounted OKF vaults to `read_only = true` so Desk never triggers `skipped_conflicts` during `first-principles-app` re-exports.
   - Route 1-click *"Draft Essay / Substack Note / X Thread from Holding"* into active writable Desk Drafts or a user-chosen writable vault, embedding fenced quotes (`Breaker`, `Cost`, `Impartial Spectator Note`, linked `raw/` excerpts) and `[[fp:<vaultId>:<relPath>]]` backlinks.
   - Keep the docked `lyceum-research` child webview strictly isolated (zero JS/IPC injection into third-party pages). Browser v2 **Clip to Sources** captures page title and description via an optional Rust `net_guard` public-only SSRF-safe fetch (`validate_public_http_url` + `PublicOnlyResolver`, `<= 256 KiB`, HTML stripped, zero JS execution) paired with an editable excerpt/note popover.

## Alternatives Considered

- **Inline `[[draft:id]]` inside `board_cards.description`:** Rejected because draft integer `id`s are local to each SQLite instance and diverge across E2EE-synced devices, and editing card descriptions would silently sever bindings.
- **YAML frontmatter storage for clippings & Librarian takeaways:** Rejected because it cannot attach research to Read-Only vaults, creates merge churn inside Obsidian/OKF vaults, and leaks workspace metadata into published prose.
- **Injecting a clipping script into `lyceum-research`:** Rejected because it weakens webview origin isolation on untrusted third-party sites.

## Consequences

- `ENTITY_DESCRIPTORS` grows from 16 to 17 synced entities (appended at `topo_tier = 5` to preserve non-decreasing tier order and enum discriminant parity; no foreign-key parent required on pull; zero `valdorian-sync` server changes).
- `board_cards` gains one non-destructive `ALTER TABLE` migration (v44) and one non-`UNIQUE` lookup index on `(linked_doc_kind, linked_doc_ref)`.
- Desk and `first-principles-app` interoperate cleanly through stable on-disk OKF v0.3 files with zero shared database coupling.
