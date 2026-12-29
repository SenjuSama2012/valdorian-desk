use rusqlite::params;

use super::*;

const BOOK_SOURCE_KINDS: &[&str] = &["manual", "url", "pdf", "epub", "md"];
const BOOK_STATUSES: &[&str] = &["reading", "queued", "finished", "reference"];

/// Returns true if `status` is an allowed Library book status.
pub fn is_valid_book_status(status: &str) -> bool {
    BOOK_STATUSES.contains(&status.trim())
}

fn validate_source_kind(kind: &str) -> Result<&str, String> {
    let trimmed = kind.trim();
    if BOOK_SOURCE_KINDS.contains(&trimmed) {
        Ok(trimmed)
    } else {
        Err("Book source must be manual, url, pdf, epub, or md.".to_string())
    }
}

fn book_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<BookSummary> {
    Ok(BookSummary {
        id: row.get(0)?,
        title: row.get(1)?,
        author: row.get(2)?,
        status: row.get(3)?,
        note_count: row.get(4)?,
        source_kind: row.get(5)?,
        source_path: row.get(6)?,
        source_url: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

impl Store {
    pub fn list_books(&self) -> Result<Vec<BookSummary>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT b.id, b.title, b.author, b.status,
                        (SELECT COUNT(*) FROM notes n WHERE n.book_id = b.id AND n.deleted_at IS NULL) AS note_count,
                        b.source_kind, b.source_path, b.source_url, b.updated_at
                 FROM books b
                 WHERE b.deleted_at IS NULL
                 ORDER BY b.updated_at DESC, b.id DESC",
            )
            .map_err(|err| err.to_string())?;

        let rows = statement
            .query_map([], book_from_row)
            .map_err(|err| err.to_string())?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn get_book(&self, id: i64) -> Result<BookSummary, String> {
        self.conn
            .query_row(
                "SELECT b.id, b.title, b.author, b.status,
                        (SELECT COUNT(*) FROM notes n WHERE n.book_id = b.id AND n.deleted_at IS NULL) AS note_count,
                        b.source_kind, b.source_path, b.source_url, b.updated_at
                 FROM books b
                 WHERE b.id = ?1 AND b.deleted_at IS NULL",
                [id],
                book_from_row,
            )
            .map_err(|_| format!("No book with id {id}"))
    }

    pub fn add_book(&self, title: &str, author: &str) -> Result<BookSummary, String> {
        self.add_book_with_source(title, author, "manual", "", "")
    }

    pub fn add_book_with_source(
        &self,
        title: &str,
        author: &str,
        source_kind: &str,
        source_path: &str,
        source_url: &str,
    ) -> Result<BookSummary, String> {
        let title = title.trim();
        if title.is_empty() {
            return Err("A book needs a title.".to_string());
        }
        let kind = validate_source_kind(source_kind)?;
        self.conn
            .execute(
                "INSERT INTO books (title, author, status, source_kind, source_path, source_url, created_at, updated_at)
                 SELECT ?1, ?2, 'reading', ?3, ?4, ?5, stamp, stamp
                 FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS stamp)",
                params![title, author.trim(), kind, source_path.trim(), source_url.trim()],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("book", id);
        self.get_book(id)
    }

    pub fn update_book(
        &self,
        id: i64,
        title: &str,
        author: &str,
        status: &str,
        source_path: Option<&str>,
        source_url: Option<&str>,
    ) -> Result<BookSummary, String> {
        let title = title.trim();
        if title.is_empty() {
            return Err("A book needs a title.".to_string());
        }
        let existing = self.get_book(id)?;
        let next_status = if status.trim().is_empty() {
            existing.status.as_str()
        } else {
            let trimmed = status.trim();
            if !is_valid_book_status(trimmed) {
                return Err("Book status must be reading, queued, finished, or reference.".to_string());
            }
            trimmed
        };
        let next_path = source_path.map_or(existing.source_path.as_str(), str::trim);
        let next_url = source_url.map_or(existing.source_url.as_str(), str::trim);
        self.conn
            .execute(
                "UPDATE books
                 SET title = ?1, author = ?2, status = ?3, source_path = ?4, source_url = ?5,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?6 AND deleted_at IS NULL",
                params![title, author.trim(), next_status, next_path, next_url, id],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_sync_upsert("book", id);
        self.get_book(id)
    }

    pub fn delete_book(&self, id: i64) -> Result<(), String> {
        let _ = self.get_book(id)?;
        if self.maybe_soft_delete_sync_row("books", "book", id)? {
            return Ok(());
        }
        self.conn
            .execute("DELETE FROM books WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    pub fn search_library(&self, query: &str) -> Result<LibrarySearchResult, String> {
        const MAX_LIBRARY_SEARCH_BUCKET: i64 = 100;
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(LibrarySearchResult {
                books: self.list_books()?,
                notes: Vec::new(),
                highlights: Vec::new(),
            });
        }
        let like_pattern = escape_like_pattern(trimmed);
        let fts_query = build_fts5_prefix_query(trimmed);
        let needs_punct_filter = has_search_punctuation(trimmed);

        let books = {
            let mut hits = Vec::new();
            if let Some(ref fts) = fts_query {
                let sql = if needs_punct_filter {
                    "SELECT b.id, b.title, b.author, b.status,
                            (SELECT COUNT(*) FROM notes n WHERE n.book_id = b.id AND n.deleted_at IS NULL) AS note_count,
                            b.source_kind, b.source_path, b.source_url, b.updated_at
                     FROM books_fts f
                     JOIN books b ON b.id = f.rowid
                     WHERE books_fts MATCH ?1 AND b.deleted_at IS NULL
                       AND (LOWER(b.title) LIKE ?2 ESCAPE '\\' OR LOWER(b.author) LIKE ?2 ESCAPE '\\' OR LOWER(b.source_url) LIKE ?2 ESCAPE '\\')
                     ORDER BY b.updated_at DESC, b.id DESC
                     LIMIT ?3"
                } else {
                    "SELECT b.id, b.title, b.author, b.status,
                            (SELECT COUNT(*) FROM notes n WHERE n.book_id = b.id AND n.deleted_at IS NULL) AS note_count,
                            b.source_kind, b.source_path, b.source_url, b.updated_at
                     FROM books_fts f
                     JOIN books b ON b.id = f.rowid
                     WHERE books_fts MATCH ?1 AND b.deleted_at IS NULL
                     ORDER BY b.updated_at DESC, b.id DESC
                     LIMIT ?3"
                };
                let mut stmt = self.conn.prepare(sql).map_err(|err| err.to_string())?;
                hits = stmt
                    .query_map(params![fts, like_pattern, MAX_LIBRARY_SEARCH_BUCKET], book_from_row)
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?;
            }
            if hits.is_empty() {
                let mut stmt = self
                    .conn
                    .prepare(
                        "SELECT b.id, b.title, b.author, b.status,
                                (SELECT COUNT(*) FROM notes n WHERE n.book_id = b.id AND n.deleted_at IS NULL) AS note_count,
                                b.source_kind, b.source_path, b.source_url, b.updated_at
                         FROM books b
                         WHERE b.deleted_at IS NULL
                           AND (LOWER(b.title) LIKE ?1 ESCAPE '\\' OR LOWER(b.author) LIKE ?1 ESCAPE '\\' OR LOWER(b.source_url) LIKE ?1 ESCAPE '\\')
                         ORDER BY b.updated_at DESC, b.id DESC
                         LIMIT ?2",
                    )
                    .map_err(|err| err.to_string())?;
                hits = stmt
                    .query_map(params![like_pattern, MAX_LIBRARY_SEARCH_BUCKET], book_from_row)
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?;
            }
            hits
        };

        let notes = {
            let mut hits = Vec::new();
            if let Some(ref fts) = fts_query {
                let sql = if needs_punct_filter {
                    "SELECT n.id, n.book_id, n.content, n.location
                     FROM notes_fts f
                     JOIN notes n ON n.id = f.rowid
                     WHERE notes_fts MATCH ?1 AND n.deleted_at IS NULL
                       AND (LOWER(n.content) LIKE ?2 ESCAPE '\\' OR LOWER(n.location) LIKE ?2 ESCAPE '\\')
                     ORDER BY n.id DESC
                     LIMIT ?3"
                } else {
                    "SELECT n.id, n.book_id, n.content, n.location
                     FROM notes_fts f
                     JOIN notes n ON n.id = f.rowid
                     WHERE notes_fts MATCH ?1 AND n.deleted_at IS NULL
                     ORDER BY n.id DESC
                     LIMIT ?3"
                };
                let mut stmt = self.conn.prepare(sql).map_err(|err| err.to_string())?;
                hits = stmt
                    .query_map(params![fts, like_pattern, MAX_LIBRARY_SEARCH_BUCKET], |row| {
                        Ok(BookNote {
                            id: row.get(0)?,
                            book_id: row.get(1)?,
                            content: row.get(2)?,
                            location: row.get(3)?,
                        })
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?;
            }
            if hits.is_empty() {
                let mut stmt = self
                    .conn
                    .prepare(
                        "SELECT id, book_id, content, location
                         FROM notes
                         WHERE deleted_at IS NULL
                           AND (LOWER(content) LIKE ?1 ESCAPE '\\' OR LOWER(location) LIKE ?1 ESCAPE '\\')
                         ORDER BY id DESC
                         LIMIT ?2",
                    )
                    .map_err(|err| err.to_string())?;
                hits = stmt
                    .query_map(params![like_pattern, MAX_LIBRARY_SEARCH_BUCKET], |row| {
                        Ok(BookNote {
                            id: row.get(0)?,
                            book_id: row.get(1)?,
                            content: row.get(2)?,
                            location: row.get(3)?,
                        })
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?;
            }
            hits
        };

        let highlights = {
            let mut hits = Vec::new();
            if let Some(ref fts) = fts_query {
                let sql = if needs_punct_filter {
                    "SELECT h.id, h.book_id, h.text, h.location, COALESCE(h.updated_at, h.created_at)
                     FROM highlights_fts f
                     JOIN highlights h ON h.id = f.rowid
                     WHERE highlights_fts MATCH ?1 AND h.deleted_at IS NULL
                       AND (LOWER(h.text) LIKE ?2 ESCAPE '\\' OR LOWER(h.location) LIKE ?2 ESCAPE '\\')
                     ORDER BY h.id DESC
                     LIMIT ?3"
                } else {
                    "SELECT h.id, h.book_id, h.text, h.location, COALESCE(h.updated_at, h.created_at)
                     FROM highlights_fts f
                     JOIN highlights h ON h.id = f.rowid
                     WHERE highlights_fts MATCH ?1 AND h.deleted_at IS NULL
                     ORDER BY h.id DESC
                     LIMIT ?3"
                };
                let mut stmt = self.conn.prepare(sql).map_err(|err| err.to_string())?;
                hits = stmt
                    .query_map(params![fts, like_pattern, MAX_LIBRARY_SEARCH_BUCKET], |row| {
                        Ok(BookHighlight {
                            id: row.get(0)?,
                            book_id: row.get(1)?,
                            text: row.get(2)?,
                            location: row.get(3)?,
                            updated_at: row.get(4)?,
                        })
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?;
            }
            if hits.is_empty() {
                let mut stmt = self
                    .conn
                    .prepare(
                        "SELECT id, book_id, text, location, COALESCE(updated_at, created_at)
                         FROM highlights
                         WHERE deleted_at IS NULL
                           AND (LOWER(text) LIKE ?1 ESCAPE '\\' OR LOWER(location) LIKE ?1 ESCAPE '\\')
                         ORDER BY id DESC
                         LIMIT ?2",
                    )
                    .map_err(|err| err.to_string())?;
                hits = stmt
                    .query_map(params![like_pattern, MAX_LIBRARY_SEARCH_BUCKET], |row| {
                        Ok(BookHighlight {
                            id: row.get(0)?,
                            book_id: row.get(1)?,
                            text: row.get(2)?,
                            location: row.get(3)?,
                            updated_at: row.get(4)?,
                        })
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?;
            }
            hits
        };

        Ok(LibrarySearchResult {
            books,
            notes,
            highlights,
        })
    }

    pub fn list_book_notes(&self, book_id: i64) -> Result<Vec<BookNote>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, book_id, content, location FROM notes
                 WHERE book_id = ?1 AND deleted_at IS NULL ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([book_id], |row| {
                Ok(BookNote {
                    id: row.get(0)?,
                    book_id: row.get(1)?,
                    content: row.get(2)?,
                    location: row.get(3)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn add_book_note(&self, book_id: i64, content: &str, location: &str) -> Result<BookNote, String> {
        let content = content.trim();
        let location = location.trim();
        if content.is_empty() {
            return Err("A note needs text.".to_string());
        }
        if location.is_empty() {
            return Err("A note needs a chapter or page.".to_string());
        }
        self.conn
            .execute(
                "INSERT INTO notes (book_id, content, location, created_at, updated_at)
                 VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![book_id, content, location],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("note", id);
        self.conn
            .query_row(
                "SELECT id, book_id, content, location FROM notes WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    Ok(BookNote {
                        id: row.get(0)?,
                        book_id: row.get(1)?,
                        content: row.get(2)?,
                        location: row.get(3)?,
                    })
                },
            )
            .map_err(|_| format!("No note with id {id}"))
    }

    pub fn update_book_note(
        &self,
        id: i64,
        content: &str,
        location: &str,
    ) -> Result<BookNote, String> {
        let content = content.trim();
        let location = location.trim();
        if content.is_empty() {
            return Err("A note needs text.".to_string());
        }
        if location.is_empty() {
            return Err("A note needs a chapter or page.".to_string());
        }
        let changed = self
            .conn
            .execute(
                "UPDATE notes
                 SET content = ?1, location = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![content, location, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No note with id {id}"));
        }
        self.maybe_enqueue_sync_upsert("note", id);
        self.conn
            .query_row(
                "SELECT id, book_id, content, location FROM notes WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    Ok(BookNote {
                        id: row.get(0)?,
                        book_id: row.get(1)?,
                        content: row.get(2)?,
                        location: row.get(3)?,
                    })
                },
            )
            .map_err(|_| format!("No note with id {id}"))
    }

    pub fn delete_book_note(&self, id: i64) -> Result<(), String> {
        let exists: bool = self
            .conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM notes WHERE id = ?1 AND deleted_at IS NULL)",
                [id],
                |r| r.get(0),
            )
            .map_err(|err| err.to_string())?;
        if !exists {
            return Err(format!("No note with id {id}"));
        }
        if self.maybe_soft_delete_sync_row("notes", "note", id)? {
            return Ok(());
        }
        self.conn
            .execute("DELETE FROM notes WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    pub fn list_book_highlights(&self, book_id: i64) -> Result<Vec<BookHighlight>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, book_id, text, location, COALESCE(updated_at, created_at)
                 FROM highlights
                 WHERE book_id = ?1 AND deleted_at IS NULL ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([book_id], |row| {
                Ok(BookHighlight {
                    id: row.get(0)?,
                    book_id: row.get(1)?,
                    text: row.get(2)?,
                    location: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn add_book_highlight(
        &self,
        book_id: i64,
        text: &str,
        location: &str,
    ) -> Result<BookHighlight, String> {
        let text = text.trim();
        let location = location.trim();
        if text.is_empty() {
            return Err("A highlight needs text.".to_string());
        }
        if location.is_empty() {
            return Err("A highlight needs a chapter or page.".to_string());
        }
        self.conn
            .execute(
                "INSERT INTO highlights (book_id, text, location, created_at, updated_at)
                 SELECT ?1, ?2, ?3, stamp, stamp
                 FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS stamp)",
                params![book_id, text, location],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("highlight", id);
        self.conn
            .query_row(
                "SELECT id, book_id, text, location, COALESCE(updated_at, created_at)
                 FROM highlights WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    Ok(BookHighlight {
                        id: row.get(0)?,
                        book_id: row.get(1)?,
                        text: row.get(2)?,
                        location: row.get(3)?,
                        updated_at: row.get(4)?,
                    })
                },
            )
            .map_err(|_| format!("No highlight with id {id}"))
    }

    pub fn update_book_highlight(
        &self,
        id: i64,
        text: &str,
        location: &str,
    ) -> Result<BookHighlight, String> {
        let text = text.trim();
        let location = location.trim();
        if text.is_empty() {
            return Err("A highlight needs text.".to_string());
        }
        if location.is_empty() {
            return Err("A highlight needs a chapter or page.".to_string());
        }
        let changed = self
            .conn
            .execute(
                "UPDATE highlights
                 SET text = ?1, location = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![text, location, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No highlight with id {id}"));
        }
        self.maybe_enqueue_sync_upsert("highlight", id);
        self.conn
            .query_row(
                "SELECT id, book_id, text, location, COALESCE(updated_at, created_at)
                 FROM highlights WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    Ok(BookHighlight {
                        id: row.get(0)?,
                        book_id: row.get(1)?,
                        text: row.get(2)?,
                        location: row.get(3)?,
                        updated_at: row.get(4)?,
                    })
                },
            )
            .map_err(|_| format!("No highlight with id {id}"))
    }

    pub fn delete_book_highlight(&self, id: i64) -> Result<(), String> {
        let exists: bool = self
            .conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM highlights WHERE id = ?1 AND deleted_at IS NULL)",
                [id],
                |r| r.get(0),
            )
            .map_err(|err| err.to_string())?;
        if !exists {
            return Err(format!("No highlight with id {id}"));
        }
        if self.maybe_soft_delete_sync_row("highlights", "highlight", id)? {
            return Ok(());
        }
        self.conn
            .execute("DELETE FROM highlights WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        Ok(())
    }
}
