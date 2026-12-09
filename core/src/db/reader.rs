use rusqlite::params;

use super::*;

const BOOK_SOURCE_KINDS: &[&str] = &["manual", "url", "pdf", "epub", "md"];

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
                        (SELECT COUNT(*) FROM notes n WHERE n.book_id = b.id) AS note_count,
                        b.source_kind, b.source_path, b.source_url, b.updated_at
                 FROM books b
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
                        (SELECT COUNT(*) FROM notes n WHERE n.book_id = b.id) AS note_count,
                        b.source_kind, b.source_path, b.source_url, b.updated_at
                 FROM books b
                 WHERE b.id = ?1",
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
            status.trim()
        };
        let next_path = source_path.map_or(existing.source_path.as_str(), str::trim);
        let next_url = source_url.map_or(existing.source_url.as_str(), str::trim);
        self.conn
            .execute(
                "UPDATE books
                 SET title = ?1, author = ?2, status = ?3, source_path = ?4, source_url = ?5,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?6",
                params![title, author.trim(), next_status, next_path, next_url, id],
            )
            .map_err(|err| err.to_string())?;
        self.get_book(id)
    }

    pub fn delete_book(&self, id: i64) -> Result<(), String> {
        let changed = self
            .conn
            .execute("DELETE FROM books WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No book with id {id}"));
        }
        Ok(())
    }

    pub fn search_library(&self, query: &str) -> Result<LibrarySearchResult, String> {
        let needle = query.trim().to_lowercase();
        let all_books = self.list_books()?;
        if needle.is_empty() {
            return Ok(LibrarySearchResult {
                books: all_books,
                notes: Vec::new(),
                highlights: Vec::new(),
            });
        }
        let books = all_books
            .into_iter()
            .filter(|book| {
                book.title.to_lowercase().contains(&needle)
                    || book.author.to_lowercase().contains(&needle)
                    || book.source_url.to_lowercase().contains(&needle)
            })
            .collect();

        let mut note_stmt = self
            .conn
            .prepare("SELECT id, book_id, content, location FROM notes ORDER BY id DESC")
            .map_err(|err| err.to_string())?;
        let note_rows = note_stmt
            .query_map([], |row| {
                Ok(BookNote {
                    id: row.get(0)?,
                    book_id: row.get(1)?,
                    content: row.get(2)?,
                    location: row.get(3)?,
                })
            })
            .map_err(|err| err.to_string())?;
        let notes = note_rows
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())?
            .into_iter()
            .filter(|note| {
                note.content.to_lowercase().contains(&needle)
                    || note.location.to_lowercase().contains(&needle)
            })
            .collect();

        let mut mark_stmt = self
            .conn
            .prepare(
                "SELECT id, book_id, text, location, COALESCE(updated_at, created_at)
                 FROM highlights ORDER BY id DESC",
            )
            .map_err(|err| err.to_string())?;
        let mark_rows = mark_stmt
            .query_map([], |row| {
                Ok(BookHighlight {
                    id: row.get(0)?,
                    book_id: row.get(1)?,
                    text: row.get(2)?,
                    location: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            })
            .map_err(|err| err.to_string())?;
        let highlights = mark_rows
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())?
            .into_iter()
            .filter(|mark| {
                mark.text.to_lowercase().contains(&needle)
                    || mark.location.to_lowercase().contains(&needle)
            })
            .collect();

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
                 WHERE book_id = ?1 ORDER BY id",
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
        self.list_book_notes(book_id)?
            .into_iter()
            .find(|note| note.id == id)
            .ok_or_else(|| format!("No note with id {id}"))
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
                 WHERE id = ?3",
                params![content, location, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No note with id {id}"));
        }
        self.conn
            .query_row(
                "SELECT id, book_id, content, location FROM notes WHERE id = ?1",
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
        let changed = self
            .conn
            .execute("DELETE FROM notes WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No note with id {id}"));
        }
        Ok(())
    }

    pub fn list_book_highlights(&self, book_id: i64) -> Result<Vec<BookHighlight>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, book_id, text, location, COALESCE(updated_at, created_at)
                 FROM highlights
                 WHERE book_id = ?1 ORDER BY id",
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
        self.list_book_highlights(book_id)?
            .into_iter()
            .find(|mark| mark.id == id)
            .ok_or_else(|| format!("No highlight with id {id}"))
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
                 WHERE id = ?3",
                params![text, location, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No highlight with id {id}"));
        }
        self.conn
            .query_row(
                "SELECT id, book_id, text, location, COALESCE(updated_at, created_at)
                 FROM highlights WHERE id = ?1",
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
        let changed = self
            .conn
            .execute("DELETE FROM highlights WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No highlight with id {id}"));
        }
        Ok(())
    }
}
