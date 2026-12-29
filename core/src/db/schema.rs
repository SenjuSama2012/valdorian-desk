use rusqlite::params;

use super::agents::{port_from_endpoint, profile_api_base};
use super::*;

const SCHEMA_V1: &str = "
CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS highlights (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    note_id INTEGER REFERENCES notes(id) ON DELETE SET NULL,
    text TEXT NOT NULL,
    location TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_entries (
    id INTEGER PRIMARY KEY,
    book_id INTEGER REFERENCES books(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    last_active TEXT
);

CREATE INDEX IF NOT EXISTS notes_book_id ON notes(book_id);
CREATE INDEX IF NOT EXISTS highlights_book_id ON highlights(book_id);
CREATE INDEX IF NOT EXISTS research_entries_book_id ON research_entries(book_id);
";

/// Default NetBird API bases (port 8642 only).

impl Store {
    pub(super) fn migrate(&self) -> Result<(), String> {
        let initial_version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;
        let seed_legacy_agents = initial_version > 0;
        let version = initial_version;

        if version < 1 {
            self.conn
                .execute_batch(SCHEMA_V1)
                .map_err(|err| err.to_string())?;
            self.conn
                .pragma_update(None, "user_version", 1)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 2 {
            self.migrate_v2(seed_legacy_agents)?;
            self.conn
                .pragma_update(None, "user_version", 2)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 3 {
            self.migrate_v3()?;
            self.conn
                .pragma_update(None, "user_version", 3)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 4 {
            self.migrate_v4()?;
            self.conn
                .pragma_update(None, "user_version", 4)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 5 {
            self.migrate_v5(seed_legacy_agents)?;
            self.conn
                .pragma_update(None, "user_version", 5)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 6 {
            self.migrate_v6()?;
            self.conn
                .pragma_update(None, "user_version", 6)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 7 {
            self.migrate_v7()?;
            self.conn
                .pragma_update(None, "user_version", 7)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 8 {
            self.migrate_v8()?;
            self.conn
                .pragma_update(None, "user_version", 8)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 9 {
            self.migrate_v9()?;
            self.conn
                .pragma_update(None, "user_version", 9)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 10 {
            self.migrate_v10()?;
            self.conn
                .pragma_update(None, "user_version", 10)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 11 {
            self.migrate_v11()?;
            self.conn
                .pragma_update(None, "user_version", 11)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 12 {
            self.migrate_v12()?;
            self.conn
                .pragma_update(None, "user_version", 12)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 13 {
            self.migrate_v13()?;
            self.conn
                .pragma_update(None, "user_version", 13)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 14 {
            self.migrate_v14()?;
            self.conn
                .pragma_update(None, "user_version", 14)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 15 {
            self.migrate_v15()?;
            self.conn
                .pragma_update(None, "user_version", 15)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 16 {
            self.migrate_v16()?;
            self.conn
                .pragma_update(None, "user_version", 16)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 17 {
            self.migrate_v17()?;
            self.conn
                .pragma_update(None, "user_version", 17)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 18 {
            self.migrate_v18()?;
            self.conn
                .pragma_update(None, "user_version", 18)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 19 {
            self.migrate_v19()?;
            self.conn
                .pragma_update(None, "user_version", 19)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 20 {
            self.migrate_v20()?;
            self.conn
                .pragma_update(None, "user_version", 20)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 21 {
            self.migrate_v21()?;
            self.conn
                .pragma_update(None, "user_version", 21)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 22 {
            self.migrate_v22()?;
            self.conn
                .pragma_update(None, "user_version", 22)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 23 {
            self.migrate_v23()?;
            self.conn
                .pragma_update(None, "user_version", 23)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 24 {
            self.migrate_v24()?;
            self.conn
                .pragma_update(None, "user_version", 24)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 25 {
            self.migrate_v25()?;
            self.conn
                .pragma_update(None, "user_version", 25)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 26 {
            self.migrate_v26()?;
            self.conn
                .pragma_update(None, "user_version", 26)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 27 {
            self.migrate_v27()?;
            self.conn
                .pragma_update(None, "user_version", 27)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 28 {
            self.migrate_v28(seed_legacy_agents)?;
            self.conn
                .pragma_update(None, "user_version", 28)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 29 {
            self.migrate_v29()?;
            self.conn
                .pragma_update(None, "user_version", 29)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 30 {
            self.migrate_v30()?;
            self.conn
                .pragma_update(None, "user_version", 30)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 31 {
            self.migrate_v31()?;
            self.conn
                .pragma_update(None, "user_version", 31)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 32 {
            self.migrate_v32()?;
            self.conn
                .pragma_update(None, "user_version", 32)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 33 {
            self.migrate_v33()?;
            self.conn
                .pragma_update(None, "user_version", 33)
                .map_err(|err| err.to_string())?;
        }

        if version < 34 {
            self.migrate_v34()?;
            self.conn
                .pragma_update(None, "user_version", 34)
                .map_err(|err| err.to_string())?;
        }

        if version < 35 {
            self.migrate_v35()?;
            self.conn
                .pragma_update(None, "user_version", 35)
                .map_err(|err| err.to_string())?;
        }

        if version < 36 {
            self.migrate_v36()?;
            self.conn
                .pragma_update(None, "user_version", 36)
                .map_err(|err| err.to_string())?;
        }

        if version < 37 {
            self.migrate_v37()?;
            self.conn
                .pragma_update(None, "user_version", 37)
                .map_err(|err| err.to_string())?;
        }

        if version < 38 {
            self.migrate_v38()?;
            self.conn
                .pragma_update(None, "user_version", 38)
                .map_err(|err| err.to_string())?;
        }

        if version < 39 {
            self.migrate_v39()?;
            self.conn
                .pragma_update(None, "user_version", 39)
                .map_err(|err| err.to_string())?;
        }

        if version < 40 {
            self.migrate_v40()?;
            self.conn
                .pragma_update(None, "user_version", 40)
                .map_err(|err| err.to_string())?;
        }

        let version: i64 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|err| err.to_string())?;

        if version < 41 {
            self.migrate_v41()?;
            self.conn
                .pragma_update(None, "user_version", 41)
                .map_err(|err| err.to_string())?;
        }

        if version < 42 {
            self.migrate_v42()?;
            self.conn
                .pragma_update(None, "user_version", 42)
                .map_err(|err| err.to_string())?;
        }

        if version < 43 {
            // Updates PRAGMA user_version = 43 inside the same BEGIN IMMEDIATE transaction.
            self.migrate_v43()?;
        }

        if version < 44 {
            // Updates PRAGMA user_version = 44 inside the same BEGIN IMMEDIATE transaction.
            self.migrate_v44()?;
        }

        if version < 45 {
            // Updates PRAGMA user_version = 45 inside the same BEGIN IMMEDIATE transaction.
            self.migrate_v45()?;
        }

        if version < 46 {
            // Updates PRAGMA user_version = 46 inside the same BEGIN IMMEDIATE transaction.
            self.migrate_v46()?;
        }

        Ok(())
    }

    /// Wave 6A: Nullable semantic `accent` column on `board_columns` (`NULL` = neutral).
    /// Uses static literal SQL and propagates query errors fail-closed (no `unwrap_or(false)`).
    pub(crate) fn migrate_v46(&self) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            let table_exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'board_columns'",
                    [],
                    |row| row.get(0),
                )
                .map_err(|err| err.to_string())?;
            if table_exists > 0 {
                let exists: i64 = self
                    .conn
                    .query_row(
                        "SELECT COUNT(*) FROM pragma_table_info('board_columns') WHERE name = 'accent'",
                        [],
                        |row| row.get(0),
                    )
                    .map_err(|err| err.to_string())?;
                if exists == 0 {
                    self.conn
                        .execute("ALTER TABLE board_columns ADD COLUMN accent TEXT", [])
                        .map_err(|err| err.to_string())?;
                }
            }
            self.conn
                .pragma_update(None, "user_version", 46)
                .map_err(|err| err.to_string())?;
            Ok(())
        })
    }

    /// Wave 5B: Synced editorial craft tables (`lyceum_voice_profiles`, `lyceum_snippets`,
    /// `lyceum_marginalia`). Surrogate integer PKs, nullable `sync_id`/`sync_hlc`/`deleted_at`,
    /// partial unique indexes on `sync_id`, zero `UNIQUE` constraints on mutable natural keys.
    pub(crate) fn migrate_v45(&self) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            self.conn
                .execute_batch(
                    "
                    CREATE TABLE IF NOT EXISTS lyceum_voice_profiles (
                        id INTEGER PRIMARY KEY,
                        name TEXT NOT NULL,
                        audience TEXT NOT NULL DEFAULT '',
                        pov TEXT NOT NULL DEFAULT '',
                        cadence TEXT NOT NULL DEFAULT '',
                        banned_phrases TEXT NOT NULL DEFAULT '',
                        sample_excerpt TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        sync_id TEXT,
                        sync_hlc TEXT,
                        deleted_at TEXT
                    );
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_lyceum_voice_profiles_sync_id
                        ON lyceum_voice_profiles(sync_id) WHERE sync_id IS NOT NULL;

                    CREATE TABLE IF NOT EXISTS lyceum_snippets (
                        id INTEGER PRIMARY KEY,
                        trigger TEXT NOT NULL,
                        label TEXT NOT NULL,
                        body TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        sync_id TEXT,
                        sync_hlc TEXT,
                        deleted_at TEXT
                    );
                    CREATE INDEX IF NOT EXISTS idx_lyceum_snippets_trigger
                        ON lyceum_snippets(trigger) WHERE deleted_at IS NULL;
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_lyceum_snippets_sync_id
                        ON lyceum_snippets(sync_id) WHERE sync_id IS NOT NULL;

                    CREATE TABLE IF NOT EXISTS lyceum_marginalia (
                        id INTEGER PRIMARY KEY,
                        doc_kind TEXT NOT NULL,
                        doc_ref TEXT NOT NULL,
                        quote_text TEXT NOT NULL,
                        prefix_context TEXT NOT NULL DEFAULT '',
                        suffix_context TEXT NOT NULL DEFAULT '',
                        body TEXT NOT NULL,
                        resolved INTEGER NOT NULL DEFAULT 0,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        sync_id TEXT,
                        sync_hlc TEXT,
                        deleted_at TEXT
                    );
                    CREATE INDEX IF NOT EXISTS idx_lyceum_marginalia_doc
                        ON lyceum_marginalia(doc_kind, doc_ref, created_at ASC)
                        WHERE deleted_at IS NULL;
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_lyceum_marginalia_sync_id
                        ON lyceum_marginalia(sync_id) WHERE sync_id IS NOT NULL;
                    ",
                )
                .map_err(|err| err.to_string())?;
            self.conn
                .pragma_update(None, "user_version", 45)
                .map_err(|err| err.to_string())?;
            Ok(())
        })
    }

    /// Wave 5A: Additive Content Pipeline Binding columns on `board_cards` (nullable,
    /// non-UNIQUE) and synced `lyceum_research_items` table (Sources Basket).
    pub(crate) fn migrate_v44(&self) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            if self.table_exists("board_cards") {
                if !self.column_exists("board_cards", "linked_doc_kind") {
                    self.conn
                        .execute("ALTER TABLE board_cards ADD COLUMN linked_doc_kind TEXT", [])
                        .map_err(|err| err.to_string())?;
                }
                if !self.column_exists("board_cards", "linked_doc_ref") {
                    self.conn
                        .execute("ALTER TABLE board_cards ADD COLUMN linked_doc_ref TEXT", [])
                        .map_err(|err| err.to_string())?;
                }
                self.conn
                    .execute(
                        "CREATE INDEX IF NOT EXISTS idx_board_cards_linked_doc
                         ON board_cards(linked_doc_kind, linked_doc_ref)
                         WHERE deleted_at IS NULL AND linked_doc_kind IS NOT NULL",
                        [],
                    )
                    .map_err(|err| err.to_string())?;
            }
            self.conn
                .execute_batch(
                    "
                    CREATE TABLE IF NOT EXISTS lyceum_research_items (
                        id INTEGER PRIMARY KEY,
                        doc_kind TEXT NOT NULL,
                        doc_ref TEXT NOT NULL,
                        item_kind TEXT NOT NULL,
                        title TEXT NOT NULL,
                        url TEXT,
                        excerpt TEXT NOT NULL DEFAULT '',
                        note TEXT NOT NULL DEFAULT '',
                        author TEXT NOT NULL DEFAULT '',
                        source_meta TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        sync_id TEXT,
                        sync_hlc TEXT,
                        deleted_at TEXT
                    );
                    CREATE INDEX IF NOT EXISTS idx_lyceum_research_doc
                        ON lyceum_research_items(doc_kind, doc_ref, updated_at DESC)
                        WHERE deleted_at IS NULL;
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_lyceum_research_sync_id
                        ON lyceum_research_items(sync_id)
                        WHERE sync_id IS NOT NULL;
                    ",
                )
                .map_err(|err| err.to_string())?;
            self.conn
                .pragma_update(None, "user_version", 44)
                .map_err(|err| err.to_string())?;
            Ok(())
        })
    }

    /// Wave 4: Strictly local external-content FTS5 search indexes + audit actor index.
    /// Never registered in `ENTITY_DESCRIPTORS` or E2EE-synced.
    pub(crate) fn migrate_v43(&self) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            if self.table_exists("drafts") {
                self.conn
                    .execute_batch(
                        "
                        CREATE VIRTUAL TABLE IF NOT EXISTS drafts_fts USING fts5(
                            title, body, folder, tags_json,
                            content='drafts',
                            content_rowid='id',
                            tokenize='unicode61 remove_diacritics 2'
                        );
                        CREATE TRIGGER IF NOT EXISTS drafts_fts_ai AFTER INSERT ON drafts BEGIN
                            INSERT INTO drafts_fts(rowid, title, body, folder, tags_json)
                            VALUES (new.id, new.title, new.body, new.folder, new.tags_json);
                        END;
                        CREATE TRIGGER IF NOT EXISTS drafts_fts_ad AFTER DELETE ON drafts BEGIN
                            INSERT INTO drafts_fts(drafts_fts, rowid, title, body, folder, tags_json)
                            VALUES ('delete', old.id, old.title, old.body, old.folder, old.tags_json);
                        END;
                        CREATE TRIGGER IF NOT EXISTS drafts_fts_au AFTER UPDATE ON drafts BEGIN
                            INSERT INTO drafts_fts(drafts_fts, rowid, title, body, folder, tags_json)
                            VALUES ('delete', old.id, old.title, old.body, old.folder, old.tags_json);
                            INSERT INTO drafts_fts(rowid, title, body, folder, tags_json)
                            VALUES (new.id, new.title, new.body, new.folder, new.tags_json);
                        END;
                        INSERT INTO drafts_fts(drafts_fts) VALUES('rebuild');
                        ",
                    )
                    .map_err(|err| err.to_string())?;
            }
            if self.table_exists("board_cards") {
                self.conn
                    .execute_batch(
                        "
                        CREATE VIRTUAL TABLE IF NOT EXISTS board_cards_fts USING fts5(
                            title, description,
                            content='board_cards',
                            content_rowid='id',
                            tokenize='unicode61 remove_diacritics 2'
                        );
                        CREATE TRIGGER IF NOT EXISTS board_cards_fts_ai AFTER INSERT ON board_cards BEGIN
                            INSERT INTO board_cards_fts(rowid, title, description)
                            VALUES (new.id, new.title, COALESCE(new.description, ''));
                        END;
                        CREATE TRIGGER IF NOT EXISTS board_cards_fts_ad AFTER DELETE ON board_cards BEGIN
                            INSERT INTO board_cards_fts(board_cards_fts, rowid, title, description)
                            VALUES ('delete', old.id, old.title, COALESCE(old.description, ''));
                        END;
                        CREATE TRIGGER IF NOT EXISTS board_cards_fts_au AFTER UPDATE ON board_cards BEGIN
                            INSERT INTO board_cards_fts(board_cards_fts, rowid, title, description)
                            VALUES ('delete', old.id, old.title, COALESCE(old.description, ''));
                            INSERT INTO board_cards_fts(rowid, title, description)
                            VALUES (new.id, new.title, COALESCE(new.description, ''));
                        END;
                        INSERT INTO board_cards_fts(board_cards_fts) VALUES('rebuild');
                        ",
                    )
                    .map_err(|err| err.to_string())?;
            }
            if self.table_exists("books") {
                self.conn
                    .execute_batch(
                        "
                        CREATE VIRTUAL TABLE IF NOT EXISTS books_fts USING fts5(
                            title, author, source_url,
                            content='books',
                            content_rowid='id',
                            tokenize='unicode61 remove_diacritics 2'
                        );
                        CREATE TRIGGER IF NOT EXISTS books_fts_ai AFTER INSERT ON books BEGIN
                            INSERT INTO books_fts(rowid, title, author, source_url)
                            VALUES (new.id, new.title, new.author, new.source_url);
                        END;
                        CREATE TRIGGER IF NOT EXISTS books_fts_ad AFTER DELETE ON books BEGIN
                            INSERT INTO books_fts(books_fts, rowid, title, author, source_url)
                            VALUES ('delete', old.id, old.title, old.author, old.source_url);
                        END;
                        CREATE TRIGGER IF NOT EXISTS books_fts_au AFTER UPDATE ON books BEGIN
                            INSERT INTO books_fts(books_fts, rowid, title, author, source_url)
                            VALUES ('delete', old.id, old.title, old.author, old.source_url);
                            INSERT INTO books_fts(rowid, title, author, source_url)
                            VALUES (new.id, new.title, new.author, new.source_url);
                        END;
                        INSERT INTO books_fts(books_fts) VALUES('rebuild');
                        ",
                    )
                    .map_err(|err| err.to_string())?;
            }
            if self.table_exists("notes") {
                self.conn
                    .execute_batch(
                        "
                        CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                            content, location,
                            content='notes',
                            content_rowid='id',
                            tokenize='unicode61 remove_diacritics 2'
                        );
                        CREATE TRIGGER IF NOT EXISTS notes_fts_ai AFTER INSERT ON notes BEGIN
                            INSERT INTO notes_fts(rowid, content, location)
                            VALUES (new.id, new.content, new.location);
                        END;
                        CREATE TRIGGER IF NOT EXISTS notes_fts_ad AFTER DELETE ON notes BEGIN
                            INSERT INTO notes_fts(notes_fts, rowid, content, location)
                            VALUES ('delete', old.id, old.content, old.location);
                        END;
                        CREATE TRIGGER IF NOT EXISTS notes_fts_au AFTER UPDATE ON notes BEGIN
                            INSERT INTO notes_fts(notes_fts, rowid, content, location)
                            VALUES ('delete', old.id, old.content, old.location);
                            INSERT INTO notes_fts(rowid, content, location)
                            VALUES (new.id, new.content, new.location);
                        END;
                        INSERT INTO notes_fts(notes_fts) VALUES('rebuild');
                        ",
                    )
                    .map_err(|err| err.to_string())?;
            }
            if self.table_exists("highlights") {
                self.conn
                    .execute_batch(
                        "
                        CREATE VIRTUAL TABLE IF NOT EXISTS highlights_fts USING fts5(
                            text, location,
                            content='highlights',
                            content_rowid='id',
                            tokenize='unicode61 remove_diacritics 2'
                        );
                        CREATE TRIGGER IF NOT EXISTS highlights_fts_ai AFTER INSERT ON highlights BEGIN
                            INSERT INTO highlights_fts(rowid, text, location)
                            VALUES (new.id, new.text, new.location);
                        END;
                        CREATE TRIGGER IF NOT EXISTS highlights_fts_ad AFTER DELETE ON highlights BEGIN
                            INSERT INTO highlights_fts(highlights_fts, rowid, text, location)
                            VALUES ('delete', old.id, old.text, old.location);
                        END;
                        CREATE TRIGGER IF NOT EXISTS highlights_fts_au AFTER UPDATE ON highlights BEGIN
                            INSERT INTO highlights_fts(highlights_fts, rowid, text, location)
                            VALUES ('delete', old.id, old.text, old.location);
                            INSERT INTO highlights_fts(rowid, text, location)
                            VALUES (new.id, new.text, new.location);
                        END;
                        INSERT INTO highlights_fts(highlights_fts) VALUES('rebuild');
                        ",
                    )
                    .map_err(|err| err.to_string())?;
            }
            if self.table_exists("mcp_audit_log") && self.column_exists("mcp_audit_log", "actor") {
                self.conn
                    .execute(
                        "CREATE INDEX IF NOT EXISTS idx_mcp_audit_log_actor ON mcp_audit_log(actor) WHERE actor IS NOT NULL",
                        [],
                    )
                    .map_err(|err| err.to_string())?;
            }
            self.conn
                .pragma_update(None, "user_version", 43)
                .map_err(|err| err.to_string())?;
            Ok(())
        })
    }

    /// Wave 3: Additive query performance indexes (zero table rebuilds, zero UNIQUE on synced keys).
    pub(crate) fn migrate_v42(&self) -> Result<(), String> {
        if self.table_exists("board_cards") {
            self.conn
                .execute(
                    "CREATE INDEX IF NOT EXISTS idx_board_cards_board_id ON board_cards(board_id)",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if self.table_exists("boards") {
            self.conn
                .execute(
                    "CREATE INDEX IF NOT EXISTS idx_boards_group_id ON boards(group_id)",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if self.table_exists("mcp_audit_log") {
            self.conn
                .execute(
                    "CREATE INDEX IF NOT EXISTS idx_mcp_audit_log_outcome_id ON mcp_audit_log(outcome, id DESC)",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    /// Local-only `sync_quarantine` table for decode-failed decrypted sync deltas (never stores payload body).
    pub(crate) fn migrate_v41(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS sync_quarantine (
                    seq INTEGER NOT NULL,
                    entity_type TEXT NOT NULL,
                    entity_sync_id TEXT NOT NULL,
                    field_path TEXT NOT NULL,
                    quarantined_at TEXT NOT NULL,
                    PRIMARY KEY (seq, entity_sync_id)
                );
                ",
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Wave 3: Local-only `hermes_offline_outbox` table, synced `board_cards.forgejo_ref`,
    /// and `mcp_audit_log.actor` for External MCP Token attribution.
    pub(crate) fn migrate_v40(&self) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS hermes_offline_outbox (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL,
                gateway_origin TEXT NOT NULL,
                scope_kind TEXT NOT NULL,
                scope_id TEXT,
                prompt TEXT NOT NULL,
                created_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'queued',
                last_error TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_hermes_offline_outbox_gateway_status
                ON hermes_offline_outbox(gateway_origin, status, id);
            ",
        )
        .map_err(|err| err.to_string())?;
        if self.table_exists("board_cards") && !self.column_exists("board_cards", "forgejo_ref") {
            tx.execute("ALTER TABLE board_cards ADD COLUMN forgejo_ref TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        if self.table_exists("mcp_audit_log") && !self.column_exists("mcp_audit_log", "actor") {
            tx.execute("ALTER TABLE mcp_audit_log ADD COLUMN actor TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        tx.commit().map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Add `reasoning_effort` and `position` to local-only `agents` table and backfill `position = id`.
    pub(crate) fn migrate_v39(&self) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        if self.table_exists("agents") {
            if !self.column_exists("agents", "reasoning_effort") {
                tx.execute("ALTER TABLE agents ADD COLUMN reasoning_effort TEXT", [])
                    .map_err(|err| err.to_string())?;
            }
            if !self.column_exists("agents", "position") {
                tx.execute(
                    "ALTER TABLE agents ADD COLUMN position INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|err| err.to_string())?;
            }
            tx.execute("UPDATE agents SET position = id WHERE position = 0", [])
                .map_err(|err| err.to_string())?;
        }
        tx.commit().map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Phase 13: Optional event duration in minutes (1..=1440) on `calendar_events`.
    pub(crate) fn migrate_v38(&self) -> Result<(), String> {
        if self.table_exists("calendar_events")
            && !self.column_exists("calendar_events", "duration_minutes")
        {
            self.conn
                .execute(
                    "ALTER TABLE calendar_events ADD COLUMN duration_minutes INTEGER",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    /// Phase 11: Synced 4-rung FSRS-lite Mastery Ladder table.
    pub(crate) fn migrate_v37(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS mastery_items (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sync_id TEXT UNIQUE,
                    sync_hlc TEXT,
                    deleted_at TEXT,
                    title TEXT NOT NULL,
                    prompt TEXT NOT NULL,
                    reference_answer TEXT NOT NULL DEFAULT '',
                    source_ref TEXT NOT NULL DEFAULT '',
                    rung INTEGER NOT NULL DEFAULT 1 CHECK (rung BETWEEN 1 AND 4),
                    stability REAL NOT NULL DEFAULT 1.0,
                    difficulty REAL NOT NULL DEFAULT 5.0,
                    reps INTEGER NOT NULL DEFAULT 0,
                    lapses INTEGER NOT NULL DEFAULT 0,
                    due_at TEXT NOT NULL,
                    last_reviewed_at TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_mastery_items_due
                    ON mastery_items(due_at) WHERE deleted_at IS NULL;
                CREATE INDEX IF NOT EXISTS idx_mastery_items_sync_id
                    ON mastery_items(sync_id);
                ",
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Phase 8: Custom board assignees table + atomic board_cards rebuild dropping legacy
    /// 3-name assignee CHECK while adding multi-assignee and Hermes Kanban live mirror columns.
    pub(crate) fn migrate_v36(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS board_assignees (
                    id INTEGER PRIMARY KEY,
                    slug TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    kind TEXT NOT NULL DEFAULT 'person',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    sync_id TEXT,
                    sync_hlc TEXT,
                    deleted_at TEXT
                );
                CREATE UNIQUE INDEX IF NOT EXISTS idx_board_assignees_sync_id
                    ON board_assignees(sync_id) WHERE sync_id IS NOT NULL;
                CREATE INDEX IF NOT EXISTS idx_board_assignees_slug
                    ON board_assignees(LOWER(slug)) WHERE deleted_at IS NULL;
                ",
            )
            .map_err(|err| err.to_string())?;

        if !self.table_exists("board_cards") {
            return Ok(());
        }

        // Always disable FKs outside the rebuild tx and restore unconditionally afterward.
        self.conn
            .execute_batch("PRAGMA foreign_keys = OFF;")
            .map_err(|err| err.to_string())?;

        let rebuild_result: Result<(), String> = (|| {
            let tx = self
                .conn
                .unchecked_transaction()
                .map_err(|err| err.to_string())?;
            tx.execute_batch(
                "
                CREATE TABLE board_cards_new (
                    id INTEGER PRIMARY KEY,
                    lane TEXT NOT NULL,
                    title TEXT NOT NULL,
                    position INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    card_date TEXT,
                    board_id INTEGER,
                    column_id INTEGER,
                    at_time TEXT,
                    description TEXT,
                    card_type TEXT NOT NULL DEFAULT 'simple',
                    completed_at TEXT,
                    archived_at TEXT,
                    diablo_marked_at TEXT,
                    remind_minutes INTEGER,
                    reminded_at TEXT,
                    cadence TEXT CHECK (cadence IN ('day', 'week', 'month')),
                    assignee TEXT,
                    priority INTEGER CHECK (priority IS NULL OR (priority >= 1 AND priority <= 99)),
                    diablo_synced_at TEXT,
                    sync_id TEXT,
                    sync_hlc TEXT,
                    deleted_at TEXT,
                    assignees_json TEXT,
                    external_source TEXT,
                    external_key TEXT,
                    agent_pulse TEXT,
                    pulse_note TEXT,
                    pulse_updated_at TEXT
                );

                INSERT INTO board_cards_new (
                    id, lane, title, position, created_at, updated_at, card_date, board_id,
                    column_id, at_time, description, card_type, completed_at, archived_at,
                    diablo_marked_at, remind_minutes, reminded_at, cadence, assignee, priority,
                    diablo_synced_at, sync_id, sync_hlc, deleted_at, assignees_json,
                    external_source, external_key, agent_pulse, pulse_note, pulse_updated_at
                )
                SELECT
                    id, lane, title, position, created_at, updated_at, card_date, board_id,
                    column_id, at_time, description, card_type, completed_at, archived_at,
                    diablo_marked_at, remind_minutes, reminded_at, cadence,
                    CASE WHEN assignee IS NOT NULL AND TRIM(assignee) != '' THEN LOWER(TRIM(assignee)) ELSE NULL END,
                    priority, diablo_synced_at, sync_id, sync_hlc, deleted_at,
                    CASE WHEN assignee IS NOT NULL AND TRIM(assignee) != '' THEN json_array(LOWER(TRIM(assignee))) ELSE NULL END,
                    NULL, NULL, NULL, NULL, NULL
                FROM board_cards;

                DROP TABLE board_cards;
                ALTER TABLE board_cards_new RENAME TO board_cards;

                CREATE INDEX IF NOT EXISTS board_cards_lane ON board_cards(lane, position, id);
                CREATE INDEX IF NOT EXISTS board_cards_column ON board_cards(column_id);
                CREATE INDEX IF NOT EXISTS board_cards_date ON board_cards(card_date);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_board_cards_sync_id
                    ON board_cards(sync_id) WHERE sync_id IS NOT NULL;
                CREATE INDEX IF NOT EXISTS idx_board_cards_mirror_key
                    ON board_cards(board_id, external_source, external_key)
                    WHERE external_source IS NOT NULL AND external_key IS NOT NULL AND deleted_at IS NULL;
                ",
            )
            .map_err(|err| err.to_string())?;
            let has_fk_violations = tx
                .prepare("PRAGMA foreign_key_check")
                .and_then(|mut stmt| stmt.exists([]))
                .map_err(|err| err.to_string())?;
            if has_fk_violations {
                return Err("Foreign key check failed during board_cards rebuild; rolled back.".to_string());
            }
            tx.commit().map_err(|err| err.to_string())?;
            Ok(())
        })();

        let restore_fk = self
            .conn
            .execute_batch("PRAGMA foreign_keys = ON;")
            .map_err(|err| err.to_string());
        rebuild_result?;
        restore_fk?;

        let fk_violations: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| {
                r.get(0)
            })
            .unwrap_or(0);
        if fk_violations > 0 {
            return Err("Foreign key integrity check failed after v36 board_cards rebuild.".to_string());
        }
        Ok(())
    }

    /// Phase 7: Custom board column templates table (synced via SyncCodec).
    pub(crate) fn migrate_v35(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS board_templates (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    columns_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    sync_id TEXT,
                    sync_hlc TEXT,
                    deleted_at TEXT
                );
                CREATE UNIQUE INDEX IF NOT EXISTS idx_board_templates_sync_id
                    ON board_templates(sync_id) WHERE sync_id IS NOT NULL;
                ",
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Phase 5: Persisted Turn Record metadata columns across agent, room, and scoped messages.
    pub(crate) fn migrate_v34(&self) -> Result<(), String> {
        const MESSAGE_TABLES: [&str; 3] = ["agent_messages", "room_messages", "scoped_messages"];
        const NEW_COLUMNS: [(&str, &str); 6] = [
            ("reasoning", "TEXT"),
            ("tool_calls_json", "TEXT"),
            ("prompt_tokens", "INTEGER"),
            ("completion_tokens", "INTEGER"),
            ("elapsed_ms", "INTEGER"),
            ("stopped", "INTEGER NOT NULL DEFAULT 0"),
        ];

        for table in MESSAGE_TABLES {
            if !self.table_exists(table) {
                continue;
            }
            for (column, col_type) in NEW_COLUMNS {
                if !self.column_exists(table, column) {
                    self.conn
                        .execute(
                            &format!("ALTER TABLE {table} ADD COLUMN {column} {col_type}"),
                            [],
                        )
                        .map_err(|err| err.to_string())?;
                }
            }
        }
        Ok(())
    }

    /// Track 4.1: Local Sync Account non-secret state & optional Local App Lock verifier.
    fn migrate_v31(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS sync_account_state (
                    id               INTEGER PRIMARY KEY CHECK (id = 1),
                    server_url       TEXT NOT NULL,
                    account_id       TEXT NOT NULL,
                    username         TEXT NOT NULL,
                    device_id        TEXT NOT NULL,
                    device_name      TEXT NOT NULL,
                    is_owner         INTEGER NOT NULL DEFAULT 0,
                    totp_enabled     INTEGER NOT NULL DEFAULT 0,
                    using_local_http INTEGER NOT NULL DEFAULT 0,
                    signed_in_at     TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS local_app_lock (
                    id                INTEGER PRIMARY KEY CHECK (id = 1),
                    passphrase_hash   TEXT NOT NULL,
                    idle_timeout_secs INTEGER NOT NULL DEFAULT 900,
                    updated_at        TEXT NOT NULL
                );",
            )
            .map_err(|err| err.to_string())
    }

    /// Track 4.2: Additive sync_id / sync_hlc / deleted_at columns across 13 active synced tables + sync bookkeeping tables.
    fn migrate_v32(&self) -> Result<(), String> {
        for table in super::sync::SYNCED_TABLES {
            if !self.table_exists(table) {
                continue;
            }
            if !self.column_exists(table, "sync_id") {
                self.conn
                    .execute(&format!("ALTER TABLE {table} ADD COLUMN sync_id TEXT"), [])
                    .map_err(|err| err.to_string())?;
            }
            if !self.column_exists(table, "sync_hlc") {
                self.conn
                    .execute(&format!("ALTER TABLE {table} ADD COLUMN sync_hlc TEXT"), [])
                    .map_err(|err| err.to_string())?;
            }
            if !self.column_exists(table, "deleted_at") {
                self.conn
                    .execute(&format!("ALTER TABLE {table} ADD COLUMN deleted_at TEXT"), [])
                    .map_err(|err| err.to_string())?;
            }
            self.conn
                .execute(
                    &format!(
                        "CREATE UNIQUE INDEX IF NOT EXISTS idx_{table}_sync_id ON {table}(sync_id) WHERE sync_id IS NOT NULL"
                    ),
                    [],
                )
                .map_err(|err| err.to_string())?;
        }

        self.conn
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS sync_cursor_state (
                    id               INTEGER PRIMARY KEY CHECK (id = 1),
                    last_pulled_seq  INTEGER NOT NULL DEFAULT 0,
                    last_synced_at   TEXT,
                    initial_backfill INTEGER NOT NULL DEFAULT 0,
                    last_hlc         TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS sync_outbox (
                    delta_id       TEXT PRIMARY KEY,
                    topo_tier      INTEGER NOT NULL,
                    entity_type    TEXT NOT NULL,
                    entity_sync_id TEXT NOT NULL,
                    op             TEXT NOT NULL,
                    hlc            TEXT NOT NULL,
                    base_hlc       TEXT,
                    payload_json   TEXT,
                    created_at     TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_sync_outbox_order ON sync_outbox(topo_tier, created_at);
                CREATE TABLE IF NOT EXISTS sync_deferred (
                    delta_id       TEXT PRIMARY KEY,
                    entity_type    TEXT NOT NULL,
                    entity_sync_id TEXT NOT NULL,
                    op             TEXT NOT NULL,
                    hlc            TEXT NOT NULL,
                    base_hlc       TEXT,
                    device_name    TEXT NOT NULL,
                    payload_json   TEXT,
                    deferred_at    TEXT NOT NULL
                );",
            )
            .map_err(|err| err.to_string())
    }

    /// Track 4.3: First-Run Onboarding state with existing-install auto-complete.
    fn migrate_v33(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS onboarding_state (
                    id           INTEGER PRIMARY KEY CHECK (id = 1),
                    completed    INTEGER NOT NULL DEFAULT 0,
                    completed_at TEXT
                );",
            )
            .map_err(|err| err.to_string())?;

        let count_of = |table: &str| -> i64 {
            if !self.table_exists(table) {
                return 0;
            }
            self.conn
                .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
                .unwrap_or(0)
        };

        let has_existing_user_data = count_of("boards") > 1
            || count_of("board_cards") > 0
            || count_of("drafts") > 0
            || count_of("books") > 0
            || count_of("notes") > 0
            || count_of("highlights") > 0
            || count_of("calendar_events") > 0
            || count_of("focus_lines") > 0
            || count_of("agents") > 0
            || count_of("rooms") > 0
            || count_of("chat_threads") > 0
            || count_of("sync_account_state") > 0
            || count_of("local_app_lock") > 0;

        if has_existing_user_data {
            self.conn
                .execute(
                    "INSERT OR IGNORE INTO onboarding_state (id, completed, completed_at)
                     VALUES (1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    [],
                )
                .map_err(|err| err.to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT OR IGNORE INTO onboarding_state (id, completed, completed_at)
                     VALUES (1, 0, NULL)",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    /// Phase 3 tables and columns: Focus lines/sittings, multi-draft Lyceum metadata, and Library local file sources.
    fn migrate_v30(&self) -> Result<(), String> {
        let sitting_sql = if self.table_exists("board_cards") {
            "CREATE TABLE IF NOT EXISTS focus_sittings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                body TEXT NOT NULL DEFAULT '',
                pinned_card_id INTEGER REFERENCES board_cards(id) ON DELETE SET NULL,
                updated_at TEXT NOT NULL
            );"
        } else {
            "CREATE TABLE IF NOT EXISTS focus_sittings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                body TEXT NOT NULL DEFAULT '',
                pinned_card_id INTEGER,
                updated_at TEXT NOT NULL
            );"
        };
        self.conn
            .execute_batch(&format!(
                "
                CREATE TABLE IF NOT EXISTS focus_lines (
                    id INTEGER PRIMARY KEY,
                    text TEXT NOT NULL,
                    done INTEGER NOT NULL DEFAULT 0,
                    position INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                {sitting_sql}
                INSERT OR IGNORE INTO focus_sittings (id, body, pinned_card_id, updated_at)
                VALUES (1, '', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
                "
            ))
            .map_err(|err| err.to_string())?;
        if self.table_exists("drafts") {
            if !self.column_exists("drafts", "folder") {
                self.conn
                    .execute(
                        "ALTER TABLE drafts ADD COLUMN folder TEXT NOT NULL DEFAULT ''",
                        [],
                    )
                    .map_err(|err| err.to_string())?;
            }
            if !self.column_exists("drafts", "tags_json") {
                self.conn
                    .execute(
                        "ALTER TABLE drafts ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'",
                        [],
                    )
                    .map_err(|err| err.to_string())?;
            }
        }
        if self.table_exists("books") {
            if !self.column_exists("books", "source_kind") {
                self.conn
                    .execute(
                        "ALTER TABLE books ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'manual'",
                        [],
                    )
                    .map_err(|err| err.to_string())?;
            }
            if !self.column_exists("books", "source_path") {
                self.conn
                    .execute(
                        "ALTER TABLE books ADD COLUMN source_path TEXT NOT NULL DEFAULT ''",
                        [],
                    )
                    .map_err(|err| err.to_string())?;
            }
            if !self.column_exists("books", "source_url") {
                self.conn
                    .execute(
                        "ALTER TABLE books ADD COLUMN source_url TEXT NOT NULL DEFAULT ''",
                        [],
                    )
                    .map_err(|err| err.to_string())?;
            }
        }
        Ok(())
    }

    /// The moment a queued card was last accepted by Diablo, plus direct-chat session totals.
    fn migrate_v29(&self) -> Result<(), String> {
        if self.table_exists("board_cards") && !self.column_exists("board_cards", "diablo_synced_at")
        {
            self.conn
                .execute(
                    "ALTER TABLE board_cards ADD COLUMN diablo_synced_at TEXT",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if !self.table_exists("agents") {
            return Ok(());
        }
        if !self.column_exists("agents", "hermes_session_id") {
            self.conn
                .execute(
                    "ALTER TABLE agents ADD COLUMN hermes_session_id TEXT",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("agents", "prompt_tokens") {
            self.conn
                .execute(
                    "ALTER TABLE agents ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("agents", "completion_tokens") {
            self.conn
                .execute(
                    "ALTER TABLE agents ADD COLUMN completion_tokens INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    /// Drawer threads, desk settings, and (for legacy DB upgrades) the Diablo and Frey rows.
    fn migrate_v28(&self, seed_legacy_agents: bool) -> Result<(), String> {
        self.ensure_highlight_updated_at()?;
        self.ensure_room_agent_columns()?;
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS desk_settings (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    mcp_port INTEGER NOT NULL DEFAULT 14210,
                    netbird_bind_ip TEXT
                );
                INSERT INTO desk_settings (id, mcp_port)
                SELECT 1, 14210
                WHERE NOT EXISTS (SELECT 1 FROM desk_settings WHERE id = 1);

                CREATE TABLE IF NOT EXISTS scoped_threads (
                    id INTEGER PRIMARY KEY,
                    scope_type TEXT NOT NULL CHECK (scope_type IN (
                        'card', 'board', 'focus', 'draft', 'book', 'calendar', 'home'
                    )),
                    scope_id TEXT NOT NULL,
                    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
                    hermes_session_id TEXT,
                    model TEXT,
                    prompt_tokens INTEGER NOT NULL DEFAULT 0,
                    completion_tokens INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    UNIQUE (scope_type, scope_id, agent_id)
                );
                CREATE TABLE IF NOT EXISTS scoped_messages (
                    id INTEGER PRIMARY KEY,
                    thread_id INTEGER NOT NULL REFERENCES scoped_threads(id) ON DELETE CASCADE,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS scoped_messages_thread_id
                    ON scoped_messages(thread_id, id);

                CREATE TABLE IF NOT EXISTS mcp_audit_log (
                    id INTEGER PRIMARY KEY,
                    tool_name TEXT NOT NULL,
                    args_json TEXT NOT NULL,
                    outcome TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TRIGGER IF NOT EXISTS mcp_audit_log_no_update
                BEFORE UPDATE ON mcp_audit_log
                BEGIN
                    SELECT RAISE(ABORT, 'mcp_audit_log is append-only');
                END;
                CREATE TRIGGER IF NOT EXISTS mcp_audit_log_no_delete
                BEFORE DELETE ON mcp_audit_log
                BEGIN
                    SELECT RAISE(ABORT, 'mcp_audit_log is append-only');
                END;
                ",
            )
            .map_err(|err| err.to_string())?;
        if seed_legacy_agents {
            self.ensure_named_agent(
                "Diablo",
                "calendar",
                &format!("{DEFAULT_OPTIPLEX_BASE}/v1"),
                "diablo",
                "peers/optiplex.env",
            )?;
            self.ensure_named_agent(
                "Frey",
                "agent",
                &profile_api_base(DEFAULT_MAINRIG_BASE, Some("frey")),
                "frey",
                "profiles/frey/.env",
            )?;
        }
        self.copy_card_diablo_lines()?;
        Ok(())
    }

    /// Copy each card's Diablo lines into one drawer thread. A thread that already has lines is left alone.
    fn copy_card_diablo_lines(&self) -> Result<(), String> {
        if !self.table_exists("card_diablo_lines") || !self.table_exists("scoped_threads") {
            return Ok(());
        }
        let diablo_id: i64 = match self.conn.query_row(
            "SELECT id FROM agents WHERE name = 'Diablo' ORDER BY id LIMIT 1",
            [],
            |row| row.get(0),
        ) {
            Ok(id) => id,
            Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(()),
            Err(err) => return Err(err.to_string()),
        };
        let mut statement = self
            .conn
            .prepare("SELECT DISTINCT card_id FROM card_diablo_lines ORDER BY card_id")
            .map_err(|err| err.to_string())?;
        let card_ids = statement
            .query_map([], |row| row.get::<_, i64>(0))
            .map_err(|err| err.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())?;
        drop(statement);

        for card_id in card_ids {
            let tx = self
                .conn
                .unchecked_transaction()
                .map_err(|err| err.to_string())?;
            let scope_id = card_id.to_string();
            let existing: Option<i64> = match tx.query_row(
                "SELECT id FROM scoped_threads
                 WHERE scope_type = 'card' AND scope_id = ?1 AND agent_id = ?2",
                params![scope_id, diablo_id],
                |row| row.get(0),
            ) {
                Ok(id) => Some(id),
                Err(rusqlite::Error::QueryReturnedNoRows) => None,
                Err(err) => return Err(err.to_string()),
            };
            let thread_id = if let Some(id) = existing {
                id
            } else {
                tx.execute(
                    "INSERT INTO scoped_threads (
                        scope_type, scope_id, agent_id, prompt_tokens, completion_tokens, updated_at
                     ) VALUES ('card', ?1, ?2, 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    params![scope_id, diablo_id],
                )
                .map_err(|err| err.to_string())?;
                tx.last_insert_rowid()
            };
            let copied: i64 = tx
                .query_row(
                    "SELECT COUNT(*) FROM scoped_messages WHERE thread_id = ?1",
                    [thread_id],
                    |row| row.get(0),
                )
                .map_err(|err| err.to_string())?;
            if copied > 0 {
                continue;
            }
            let mut lines = tx
                .prepare(
                    "SELECT role, content FROM card_diablo_lines WHERE card_id = ?1 ORDER BY id",
                )
                .map_err(|err| err.to_string())?;
            let copied_lines = lines
                .query_map([card_id], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(|err| err.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|err| err.to_string())?;
            drop(lines);
            for (role, content) in copied_lines {
                tx.execute(
                    "INSERT INTO scoped_messages (thread_id, role, content, created_at)
                     VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    params![thread_id, role, content],
                )
                .map_err(|err| err.to_string())?;
            }
            tx.commit().map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn ensure_room_agent_columns(&self) -> Result<(), String> {
        if !self.table_exists("room_agents") {
            return Ok(());
        }
        if !self.column_exists("room_agents", "position") {
            self.conn
                .execute(
                    "ALTER TABLE room_agents ADD COLUMN position INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("room_agents", "hermes_session_id") {
            self.conn
                .execute(
                    "ALTER TABLE room_agents ADD COLUMN hermes_session_id TEXT",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("room_agents", "prompt_tokens") {
            self.conn
                .execute(
                    "ALTER TABLE room_agents ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("room_agents", "completion_tokens") {
            self.conn
                .execute(
                    "ALTER TABLE room_agents ADD COLUMN completion_tokens INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn ensure_highlight_updated_at(&self) -> Result<(), String> {
        if !self.table_exists("highlights") {
            return Ok(());
        }
        if !self.column_exists("highlights", "updated_at") {
            self.conn
                .execute("ALTER TABLE highlights ADD COLUMN updated_at TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        self.conn
            .execute(
                "UPDATE highlights SET updated_at = created_at WHERE updated_at IS NULL",
                [],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Insert one agent when that name is missing. An existing row is left as it is.
    fn ensure_named_agent(
        &self,
        name: &str,
        role: &str,
        endpoint: &str,
        profile: &str,
        env_path: &str,
    ) -> Result<(), String> {
        let exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM agents WHERE name = ?1",
                [name],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        if exists > 0 {
            return Ok(());
        }
        self.conn
            .execute(
                "INSERT INTO agents (name, role, endpoint, port, profile, env_path, last_active)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL)",
                params![
                    name,
                    role,
                    endpoint,
                    port_from_endpoint(endpoint),
                    profile,
                    env_path
                ],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// The first priority column stopped at 5. This widens that check to 99 and keeps stored numbers.
    fn migrate_v27(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "priority") {
            self.conn
                .execute(
                    "ALTER TABLE board_cards ADD COLUMN priority INTEGER CHECK (priority IS NULL OR (priority >= 1 AND priority <= 99))",
                    [],
                )
                .map_err(|err| err.to_string())?;
            return Ok(());
        }
        self.conn
            .execute(
                "ALTER TABLE board_cards ADD COLUMN priority_wide INTEGER CHECK (priority_wide IS NULL OR (priority_wide >= 1 AND priority_wide <= 99))",
                [],
            )
            .map_err(|err| err.to_string())?;
        self.conn
            .execute("UPDATE board_cards SET priority_wide = priority", [])
            .map_err(|err| err.to_string())?;
        self.conn
            .execute("ALTER TABLE board_cards DROP COLUMN priority", [])
            .map_err(|err| err.to_string())?;
        self.conn
            .execute(
                "ALTER TABLE board_cards RENAME COLUMN priority_wide TO priority",
                [],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    fn migrate_v26(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "priority") {
            self.conn
                .execute(
                    "ALTER TABLE board_cards ADD COLUMN priority INTEGER CHECK (priority IS NULL OR (priority >= 1 AND priority <= 5))",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v25(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS board_groups (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    position INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                ",
            )
            .map_err(|err| err.to_string())?;
        if !self.column_exists("boards", "group_id") {
            self.conn
                .execute("ALTER TABLE boards ADD COLUMN group_id INTEGER", [])
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("boards", "position") {
            self.conn
                .execute(
                    "ALTER TABLE boards ADD COLUMN position INTEGER NOT NULL DEFAULT 0",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        let groups: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM board_groups", [], |row| row.get(0))
            .map_err(|err| err.to_string())?;
        let group_id = if groups == 0 {
            self.conn
                .execute(
                    "INSERT INTO board_groups (name, position, created_at, updated_at)
                     VALUES ('General', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    [],
                )
                .map_err(|err| err.to_string())?;
            self.conn.last_insert_rowid()
        } else {
            self.conn
                .query_row(
                    "SELECT id FROM board_groups ORDER BY position, id LIMIT 1",
                    [],
                    |row| row.get(0),
                )
                .map_err(|err| err.to_string())?
        };
        let mut statement = self
            .conn
            .prepare("SELECT id FROM boards WHERE group_id IS NULL ORDER BY id")
            .map_err(|err| err.to_string())?;
        let ids = statement
            .query_map([], |row| row.get::<_, i64>(0))
            .map_err(|err| err.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())?;
        let mut position: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) FROM boards WHERE group_id = ?1",
                [group_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        for id in ids {
            position += 1;
            self.conn
                .execute(
                    "UPDATE boards SET group_id = ?1, position = ?2 WHERE id = ?3",
                    params![group_id, position, id],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v24(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "cadence") {
            self.conn
                .execute(
                    "ALTER TABLE board_cards ADD COLUMN cadence TEXT CHECK (cadence IN ('day', 'week', 'month'))",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("board_cards", "assignee") {
            self.conn
                .execute(
                    "ALTER TABLE board_cards ADD COLUMN assignee TEXT CHECK (assignee IN ('default', 'frey', 'gabiru'))",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v23(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS card_diablo_lines (
                    id INTEGER PRIMARY KEY,
                    card_id INTEGER NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS card_diablo_lines_card
                    ON card_diablo_lines(card_id, id);
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn migrate_v22(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "remind_minutes") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN remind_minutes INTEGER", [])
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("board_cards", "reminded_at") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN reminded_at TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v21(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS board_card_events (
                    id INTEGER PRIMARY KEY,
                    card_id INTEGER NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
                    at TEXT NOT NULL,
                    field TEXT NOT NULL,
                    old_value TEXT,
                    new_value TEXT,
                    actor TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS board_card_events_card
                    ON board_card_events(card_id, id);
                CREATE INDEX IF NOT EXISTS board_cards_column
                    ON board_cards(column_id);
                CREATE INDEX IF NOT EXISTS board_cards_date
                    ON board_cards(card_date);
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn migrate_v20(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "diablo_marked_at") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN diablo_marked_at TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v19(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "archived_at") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN archived_at TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v18(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "completed_at") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN completed_at TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v17(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "card_type") {
            self.conn
                .execute(
                    "ALTER TABLE board_cards ADD COLUMN card_type TEXT NOT NULL DEFAULT 'simple'",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        self.conn
            .execute(
                "UPDATE board_cards SET card_type = 'advanced' WHERE card_date IS NOT NULL",
                [],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    fn migrate_v16(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "at_time") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN at_time TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("board_cards", "description") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN description TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v15(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS boards (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS board_columns (
                    id INTEGER PRIMARY KEY,
                    board_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    position INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS board_columns_board
                    ON board_columns(board_id, position, id);
                ",
            )
            .map_err(|err| err.to_string())?;
        let boards: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM boards", [], |row| row.get(0))
            .map_err(|err| err.to_string())?;
        if boards == 0 {
            self.conn
                .execute(
                    "INSERT INTO boards (name, created_at, updated_at)
                     VALUES ('Board', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        let board_id: i64 = self
            .conn
            .query_row("SELECT id FROM boards ORDER BY id LIMIT 1", [], |row| row.get(0))
            .map_err(|err| err.to_string())?;
        let columns: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM board_columns WHERE board_id = ?1",
                [board_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        if columns == 0 {
            self.seed_columns(board_id)?;
        }
        if !self.column_exists("board_cards", "board_id") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN board_id INTEGER", [])
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("board_cards", "column_id") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN column_id INTEGER", [])
                .map_err(|err| err.to_string())?;
        }
        self.conn
            .execute(
                "UPDATE board_cards SET board_id = ?1 WHERE board_id IS NULL",
                [board_id],
            )
            .map_err(|err| err.to_string())?;
        self.conn
            .execute(
                "UPDATE board_cards
                 SET column_id = (
                     SELECT c.id FROM board_columns c
                     WHERE c.board_id = board_cards.board_id
                       AND c.position = CASE board_cards.lane
                           WHEN 'week' THEN 1
                           WHEN 'routines' THEN 2
                           ELSE 0
                       END
                 )
                 WHERE column_id IS NULL",
                [],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    pub(super) fn seed_columns(&self, board_id: i64) -> Result<(), String> {
        for (position, name) in [(0_i64, "Today"), (1, "Week"), (2, "Routines")] {
            self.conn
                .execute(
                    "INSERT INTO board_columns (board_id, name, position, created_at, updated_at)
                     VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    params![board_id, name, position],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v14(&self) -> Result<(), String> {
        if self.table_exists("notes") && !self.column_exists("notes", "location") {
            self.conn
                .execute(
                    "ALTER TABLE notes ADD COLUMN location TEXT NOT NULL DEFAULT ''",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v13(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS chat_threads (
                    id INTEGER PRIMARY KEY,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id INTEGER PRIMARY KEY,
                    thread_id INTEGER NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS chat_messages_thread
                    ON chat_messages(thread_id, id);
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn migrate_v12(&self) -> Result<(), String> {
        if !self.column_exists("calendar_events", "at_time") {
            self.conn
                .execute("ALTER TABLE calendar_events ADD COLUMN at_time TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v11(&self) -> Result<(), String> {
        if !self.column_exists("board_cards", "card_date") {
            self.conn
                .execute("ALTER TABLE board_cards ADD COLUMN card_date TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS calendar_events (
                    id INTEGER PRIMARY KEY,
                    day TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    text TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS calendar_events_day
                    ON calendar_events(day, id);
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn migrate_v10(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS drafts (
                    id INTEGER PRIMARY KEY,
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn migrate_v9(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS board_cards (
                    id INTEGER PRIMARY KEY,
                    lane TEXT NOT NULL,
                    title TEXT NOT NULL,
                    position INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS board_cards_lane
                    ON board_cards(lane, position, id);
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn migrate_v8(&self) -> Result<(), String> {
        if !self.column_exists("room_messages", "speaker") {
            self.conn
                .execute(
                    "ALTER TABLE room_messages ADD COLUMN speaker TEXT NOT NULL DEFAULT 'You'",
                    [],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v7(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS rooms (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS room_agents (
                    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
                    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
                    PRIMARY KEY (room_id, agent_id)
                );
                CREATE TABLE IF NOT EXISTS room_messages (
                    id INTEGER PRIMARY KEY,
                    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS room_messages_room_id
                    ON room_messages(room_id, id);
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn migrate_v6(&self) -> Result<(), String> {
        if !self.column_exists("agents", "env_path") {
            self.conn
                .execute("ALTER TABLE agents ADD COLUMN env_path TEXT", [])
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    fn migrate_v2(&self, seed_legacy_agents: bool) -> Result<(), String> {
        let has_endpoint: bool = self
            .conn
            .prepare("SELECT COUNT(*) FROM pragma_table_info('agents') WHERE name = 'endpoint'")
            .and_then(|mut stmt| {
                stmt.query_row([], |row| row.get::<_, i64>(0))
                    .map(|n| n > 0)
            })
            .map_err(|err| err.to_string())?;

        if !has_endpoint {
            self.conn
                .execute("ALTER TABLE agents ADD COLUMN endpoint TEXT", [])
                .map_err(|err| err.to_string())?;
            self.conn
                .execute("ALTER TABLE agents ADD COLUMN profile TEXT", [])
                .map_err(|err| err.to_string())?;
        }

        if !seed_legacy_agents {
            return Ok(());
        }

        self.conn
            .execute(
                "UPDATE agents SET name = 'Constantine Valdor' WHERE name = 'FIL'",
                [],
            )
            .map_err(|err| err.to_string())?;

        let base = DEFAULT_MAINRIG_BASE;
        let backfill = [
            (
                "Constantine Valdor",
                "main agent",
                profile_api_base(base, None),
                None::<&str>,
            ),
            (
                "Chat",
                "One-on-one conversation",
                profile_api_base(base, None),
                None,
            ),
            (
                "Browser",
                "Browser pane",
                profile_api_base(base, None),
                None,
            ),
            (
                "Code",
                "Code view",
                profile_api_base(base, Some("gabiru")),
                Some("gabiru"),
            ),
            (
                "Markdown",
                "Markdown editing",
                profile_api_base(base, Some("hakuro")),
                Some("hakuro"),
            ),
        ];

        for (name, role, endpoint, profile) in backfill {
            let updated = self
                .conn
                .execute(
                    "UPDATE agents SET role = ?2, endpoint = ?3, profile = ?4
                     WHERE name = ?1 AND (endpoint IS NULL OR endpoint = '')",
                    params![name, role, endpoint, profile],
                )
                .map_err(|err| err.to_string())?;

            if updated == 0 {
                let exists: i64 = self
                    .conn
                    .query_row(
                        "SELECT COUNT(*) FROM agents WHERE name = ?1",
                        [name],
                        |row| row.get(0),
                    )
                    .map_err(|err| err.to_string())?;
                if exists == 0 {
                    self.conn
                        .execute(
                            "INSERT INTO agents (name, role, endpoint, profile, last_active)
                             VALUES (?1, ?2, ?3, ?4, NULL)",
                            params![name, role, endpoint, profile],
                        )
                        .map_err(|err| err.to_string())?;
                }
            }
        }

        Ok(())
    }

    fn migrate_v3(&self) -> Result<(), String> {
        if !self.column_exists("agents", "port") {
            self.conn
                .execute("ALTER TABLE agents ADD COLUMN port INTEGER", [])
                .map_err(|err| err.to_string())?;
        }
        if !self.column_exists("agents", "model") {
            self.conn
                .execute("ALTER TABLE agents ADD COLUMN model TEXT", [])
                .map_err(|err| err.to_string())?;
        }

        let mut statement = self
            .conn
            .prepare("SELECT id, endpoint FROM agents WHERE port IS NULL AND endpoint IS NOT NULL")
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)))
            .map_err(|err| err.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())?;
        drop(statement);

        for (id, endpoint) in rows {
            if let Some(port) = port_from_endpoint(&endpoint) {
                self.conn
                    .execute("UPDATE agents SET port = ?1 WHERE id = ?2", params![port, id])
                    .map_err(|err| err.to_string())?;
            }
        }
        Ok(())
    }

    fn migrate_v5(&self, seed_legacy_agents: bool) -> Result<(), String> {
        if !seed_legacy_agents {
            return Ok(());
        }
        let exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM agents WHERE lower(name) = 'optiplex'",
                [],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        if exists > 0 {
            return Ok(());
        }
        let endpoint = format!("{DEFAULT_OPTIPLEX_BASE}/v1");
        self.conn
            .execute(
                "INSERT INTO agents (name, role, endpoint, port, model, profile, last_active)
                 VALUES ('OptiPlex', 'main agent', ?1, 8642, 'hermes-agent', NULL, NULL)",
                [endpoint],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    fn migrate_v4(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS agent_messages (
                    id INTEGER PRIMARY KEY,
                    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS agent_messages_agent_id
                    ON agent_messages(agent_id, id);
                ",
            )
            .map_err(|err| err.to_string())
    }

    fn column_exists(&self, table: &str, column: &str) -> bool {
        let sql = format!("SELECT COUNT(*) FROM pragma_table_info('{table}') WHERE name = ?1");
        self.conn
            .query_row(&sql, [column], |row| row.get::<_, i64>(0))
            .map(|count| count > 0)
            .unwrap_or(false)
    }

    fn table_exists(&self, name: &str) -> bool {
        self.conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [name],
                |row| row.get::<_, i64>(0),
            )
            .map(|count| count > 0)
            .unwrap_or(false)
    }

    /// Fresh databases start cleanly empty (no sample books or placeholder agents).
    pub(super) fn seed_if_empty(&self) -> Result<(), String> {
        Ok(())
    }
}
