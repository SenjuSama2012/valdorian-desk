# 0015 — WAL Read-Write Split, Strictly Local FTS5 Indexes & Binary Book IPC

**Status:** accepted (Wave 4, 2026-12-28)

## Context
Profiling Valdorian Desk (`v0.12.1`) for Card `#388` uncovered three structural bottlenecks on the Rust/SQLite/IPC boundary:
1. `HostState` wrapped a single `rusqlite::Connection` in `Mutex<Store>`, and 217 of 280 Tauri commands were synchronous `fn` handlers running on the GTK/WebKit main thread. Background `sync_engine` pulls and MCP requests contended on the same mutex, stalling UI clicks and room switches.
2. Full-text search across Drafts, Library (`books`, `notes`, `highlights`), and Boards had zero FTS5 tables — loading full draft bodies and entire library tables into Rust memory for linear string matching.
3. `read_book_file` synchronously read up to `100 MiB` on the main thread and returned `Result<Vec<u8>, String>`, which Tauri serialized as a JSON integer array (~350–400 MB JSON parse stall).

## Decision
1. **WAL Read-Write Split:** Keep all SQLite mutations serialized through the single-writer `Mutex<Store>` (`journal_mode = WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`, `foreign_keys = ON`), and pair it with a dedicated read-only connection (`Store::open_readonly` with `PRAGMA query_only = ON`, `busy_timeout = 5000`, `foreign_keys = ON`) wrapped in its own `Mutex<Store>` inside `HostState` (for file-backed DBs; in-memory test DBs transparently share the single connection). Hot Tauri commands run on `spawn_blocking`, routing pure reads to the read-only connection (with `Store::focus_sitting()` refactored to be strictly read-only) so UI queries never stall behind sync pulls or MCP mutations.
2. **Strictly Local FTS5 External-Content Indexes (Migration v43):** Create five external-content FTS5 virtual tables (`drafts_fts`, `board_cards_fts(title, description)`, `books_fts(title, author, source_url)`, `notes_fts(content, location)`, `highlights_fts(text, location)`) maintained automatically by SQLite `AFTER INSERT`/`UPDATE`/`DELETE` triggers and backfilled once during `migrate_v43`. FTS5 tables are strictly derived and **never** registered in `ENTITY_DESCRIPTORS` or E2EE-synced (`sync_codec.rs` untouched), so sync envelopes and remote peers remain 100% compatible.
3. **Binary Book IPC (`tauri::ipc::Response`):** Convert `read_book_file` to `async fn` using `spawn_blocking`, open with `O_NOFOLLOW | O_NONBLOCK` + `.take(MAX_LIBRARY_FILE_BYTES + 1)`, and return raw bytes via `tauri::ipc::Response::new(bytes)` so the frontend consumes an `ArrayBuffer`/`Uint8Array` directly without JSON array encoding.

## Consequences
- UI room switches, searches, and book opens never block the GTK/WebKit main thread or wait on background sync writes.
- Remote sync servers and older paired devices require zero upgrades because FTS5 tables are purely local derived state.
- `Store::open_readonly` fails closed if any write statement is attempted against the read connection (`PRAGMA query_only = ON`).
