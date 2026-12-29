use rusqlite::params;

use super::agents::blank;
use super::*;

const SCOPED_TYPES: &[&str] = &[
    "card", "board", "focus", "draft", "book", "calendar", "home",
];

const MCP_AUDIT_OUTCOMES: &[&str] = &["ok", "pending", "approved", "denied", "stale", "error"];
const MAX_MCP_AUDIT_LIMIT: i64 = 100;
const DEFAULT_MCP_AUDIT_LIMIT: i64 = 25;

fn validate_mcp_audit_outcome(outcome: &str) -> Result<&str, String> {
    let trimmed = outcome.trim();
    if MCP_AUDIT_OUTCOMES.contains(&trimmed) {
        Ok(trimmed)
    } else {
        Err(format!("Invalid MCP audit outcome '{trimmed}'."))
    }
}

impl Store {
    /// The one desk settings row: MCP port and optional NetBird bind address.
    pub fn desk_settings(&self) -> Result<DeskSettings, String> {
        self.conn
            .query_row(
                "SELECT mcp_port, netbird_bind_ip FROM desk_settings WHERE id = 1",
                [],
                |row| {
                    Ok(DeskSettings {
                        mcp_port: row.get(0)?,
                        netbird_bind_ip: row.get(1)?,
                    })
                },
            )
            .map_err(|err| err.to_string())
    }

    /// Replace the MCP port and NetBird bind. An empty bind clears it.
    pub fn set_desk_settings(
        &self,
        port: i64,
        netbird_bind_ip: Option<&str>,
    ) -> Result<DeskSettings, String> {
        if !(1..=65535).contains(&port) {
            return Err("MCP port must be from 1 to 65535.".to_string());
        }
        let bind = netbird_bind(netbird_bind_ip)?;
        let changed = self
            .conn
            .execute(
                "UPDATE desk_settings SET mcp_port = ?1, netbird_bind_ip = ?2 WHERE id = 1",
                params![port, bind],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            self.conn
                .execute(
                    "INSERT INTO desk_settings (id, mcp_port, netbird_bind_ip) VALUES (1, ?1, ?2)",
                    params![port, bind],
                )
                .map_err(|err| err.to_string())?;
        }
        self.desk_settings()
    }

    /// Get or create the one drawer thread for this scope and agent.
    pub fn open_scoped_thread(
        &self,
        scope_type: &str,
        scope_id: &str,
        agent_id: i64,
    ) -> Result<ScopedThread, String> {
        if !SCOPED_TYPES.contains(&scope_type) {
            return Err(format!("Unknown scope type '{scope_type}'."));
        }
        let scope_id = scope_id.trim();
        if scope_id.is_empty() {
            return Err("A scoped thread needs a scope id.".to_string());
        }
        if !self.agent_exists(agent_id)? {
            return Err(format!("No agent with id {agent_id}"));
        }
        if let Some(existing) = self.find_scoped_thread(scope_type, scope_id, agent_id)? {
            return Ok(existing);
        }
        self.conn
            .execute(
                "INSERT INTO scoped_threads (
                    scope_type, scope_id, agent_id, prompt_tokens, completion_tokens, updated_at
                 ) VALUES (?1, ?2, ?3, 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![scope_type, scope_id, agent_id],
            )
            .map_err(|err| err.to_string())?;
        self.scoped_thread(self.conn.last_insert_rowid())
    }

    /// Lines on one drawer thread, oldest first.
    pub fn scoped_messages(&self, thread_id: i64) -> Result<Vec<ScopedMessage>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, thread_id, role, content, created_at,
                        reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped
                 FROM scoped_messages
                 WHERE thread_id = ?1
                 ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([thread_id], |row| {
                let raw_tools: Option<String> = row.get(6)?;
                let stopped: i64 = row.get(10)?;
                Ok(ScopedMessage {
                    id: row.get(0)?,
                    thread_id: row.get(1)?,
                    role: row.get(2)?,
                    content: row.get(3)?,
                    created_at: row.get(4)?,
                    reasoning: row.get(5)?,
                    tool_calls: super::parse_tool_calls_json(raw_tools),
                    prompt_tokens: row.get(7)?,
                    completion_tokens: row.get(8)?,
                    elapsed_ms: row.get(9)?,
                    stopped: stopped != 0,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Append one line and mark the thread as updated.
    pub fn append_scoped_message(
        &self,
        thread_id: i64,
        role: &str,
        content: &str,
    ) -> Result<(), String> {
        self.append_scoped_message_with_meta(
            thread_id,
            role,
            content,
            &super::TurnMetadata::default(),
        )
        .map(|_| ())
    }

    /// Append one scoped message along with its Turn Record metadata.
    pub fn append_scoped_message_with_meta(
        &self,
        thread_id: i64,
        role: &str,
        content: &str,
        meta: &super::TurnMetadata,
    ) -> Result<ScopedMessage, String> {
        super::validate_message_role(role)?;
        super::validate_message_content(role, content, meta)?;
        self.scoped_thread(thread_id)?;
        let (reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped) =
            super::normalize_turn_metadata(meta);
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        tx.execute(
            "INSERT INTO scoped_messages (
                thread_id, role, content, created_at,
                reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped
             )
             VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                thread_id,
                role,
                content,
                reasoning,
                tool_calls_json,
                prompt_tokens,
                completion_tokens,
                elapsed_ms,
                stopped
            ],
        )
        .map_err(|err| err.to_string())?;
        let inserted_id = tx.last_insert_rowid();
        tx.execute(
            "UPDATE scoped_threads
             SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?1",
            [thread_id],
        )
        .map_err(|err| err.to_string())?;
        tx.commit().map_err(|err| err.to_string())?;

        self.conn
            .query_row(
                "SELECT id, thread_id, role, content, created_at,
                        reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped
                 FROM scoped_messages
                 WHERE id = ?1",
                [inserted_id],
                |row| {
                    let raw_tools: Option<String> = row.get(6)?;
                    let stopped: i64 = row.get(10)?;
                    Ok(ScopedMessage {
                        id: row.get(0)?,
                        thread_id: row.get(1)?,
                        role: row.get(2)?,
                        content: row.get(3)?,
                        created_at: row.get(4)?,
                        reasoning: row.get(5)?,
                        tool_calls: super::parse_tool_calls_json(raw_tools),
                        prompt_tokens: row.get(7)?,
                        completion_tokens: row.get(8)?,
                        elapsed_ms: row.get(9)?,
                        stopped: stopped != 0,
                    })
                },
            )
            .map_err(|err| err.to_string())
    }

    /// Clear local messages on a scoped drawer thread while preserving its Hermes session id.
    pub fn clear_scoped_thread_messages(&self, thread_id: i64) -> Result<(), String> {
        self.scoped_thread(thread_id)?;
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        tx.execute(
            "DELETE FROM scoped_messages WHERE thread_id = ?1",
            [thread_id],
        )
        .map_err(|err| err.to_string())?;
        tx.execute(
            "UPDATE scoped_threads
             SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?1",
            [thread_id],
        )
        .map_err(|err| err.to_string())?;
        tx.commit().map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Store the Hermes session id for a drawer thread. Blank clears it.
    pub fn set_scoped_session(
        &self,
        thread_id: i64,
        session_id: &str,
    ) -> Result<ScopedThread, String> {
        self.scoped_thread(thread_id)?;
        self.conn
            .execute(
                "UPDATE scoped_threads SET hermes_session_id = ?1 WHERE id = ?2",
                params![blank(Some(session_id)), thread_id],
            )
            .map_err(|err| err.to_string())?;
        self.scoped_thread(thread_id)
    }

    /// Insert one MCP audit row without scanning the full table and return its row id.
    pub fn record_mcp_audit(
        &self,
        tool_name: &str,
        args_json: &str,
        outcome: &str,
        actor: Option<&str>,
    ) -> Result<i64, String> {
        let valid_outcome = validate_mcp_audit_outcome(outcome)?;
        let actor = actor.map(str::trim).filter(|s| !s.is_empty());
        self.conn
            .execute(
                "INSERT INTO mcp_audit_log (tool_name, args_json, outcome, actor, created_at)
                 VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![tool_name, args_json, valid_outcome, actor],
            )
            .map_err(|err| err.to_string())?;
        Ok(self.conn.last_insert_rowid())
    }

    /// List paginated MCP audit log rows newest-first with optional `before_id`, `outcome`, and `actor` filters.
    /// `actor == Some("__shared__")` matches rows where `actor IS NULL`.
    pub fn list_mcp_audit_log(
        &self,
        limit: i64,
        before_id: Option<i64>,
        outcome: Option<&str>,
        actor: Option<&str>,
    ) -> Result<Vec<McpAuditEntry>, String> {
        let effective_limit = if limit <= 0 {
            DEFAULT_MCP_AUDIT_LIMIT
        } else {
            limit.clamp(1, MAX_MCP_AUDIT_LIMIT)
        };
        let outcome_filter = match outcome.map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) => Some(validate_mcp_audit_outcome(raw)?.to_string()),
            None => None,
        };
        let (shared_only, actor_filter) = match actor.map(str::trim).filter(|s| !s.is_empty()) {
            Some("__shared__") => (true, None),
            Some(other) => (false, Some(other.to_string())),
            None => (false, None),
        };
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, tool_name, args_json, outcome, created_at, actor
                 FROM mcp_audit_log
                 WHERE (?1 IS NULL OR id < ?1)
                   AND (?2 IS NULL OR outcome = ?2)
                   AND ((?3 = 1 AND actor IS NULL) OR (?3 = 0 AND (?4 IS NULL OR actor = ?4)))
                 ORDER BY id DESC
                 LIMIT ?5",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map(
                params![
                    before_id,
                    outcome_filter,
                    i64::from(shared_only),
                    actor_filter,
                    effective_limit,
                ],
                |row| {
                    Ok(McpAuditEntry {
                        id: row.get(0)?,
                        tool_name: row.get(1)?,
                        args_json: row.get(2)?,
                        outcome: row.get(3)?,
                        created_at: row.get(4)?,
                        actor: row.get(5)?,
                    })
                },
            )
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// List up to 100 distinct non-null actor labels recorded in `mcp_audit_log`.
    pub fn list_mcp_audit_actors(&self) -> Result<Vec<String>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT DISTINCT actor FROM mcp_audit_log
                 WHERE actor IS NOT NULL
                 ORDER BY actor
                 LIMIT 100",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Prunes `mcp_audit_log` rows older than the newest `max_rows`, enforcing a hard
    /// minimum floor of `100` rows. Short-circuits with `Ok(0)` (zero DDL and zero summary
    /// row) when `COUNT(*) <= max_rows`. When pruning runs, temporarily drops and
    /// unconditionally recreates `mcp_audit_log_no_delete` inside `BEGIN IMMEDIATE` and
    /// appends one immutable summary row (`tool_name = "mcp_audit_prune"`, `outcome = "ok"`).
    pub fn prune_mcp_audit_log_older_than(&self, max_rows: usize) -> Result<usize, String> {
        if max_rows < 100 {
            return Err("Audit log retention cap must be at least 100 rows.".to_string());
        }
        run_immediate_tx(&self.conn, || {
            let total: i64 = self
                .conn
                .query_row("SELECT COUNT(*) FROM mcp_audit_log", [], |r| r.get(0))
                .map_err(|err| err.to_string())?;
            if total <= max_rows as i64 {
                return Ok(0);
            }
            self.conn
                .execute_batch("DROP TRIGGER IF EXISTS mcp_audit_log_no_delete;")
                .map_err(|err| err.to_string())?;
            let deleted_res = self.conn.execute(
                "DELETE FROM mcp_audit_log
                 WHERE id NOT IN (
                     SELECT id FROM mcp_audit_log ORDER BY id DESC LIMIT ?1
                 )",
                params![max_rows as i64],
            );
            let recreate_res = self.conn.execute_batch(
                "CREATE TRIGGER IF NOT EXISTS mcp_audit_log_no_delete
                 BEFORE DELETE ON mcp_audit_log
                 BEGIN
                     SELECT RAISE(ABORT, 'mcp_audit_log is append-only');
                 END;",
            );
            let pruned = deleted_res.map_err(|err| err.to_string())?;
            recreate_res.map_err(|err| err.to_string())?;
            let summary_json = serde_json::json!({
                "pruned_rows": pruned,
                "retained_cap": max_rows,
            })
            .to_string();
            self.conn
                .execute(
                    "INSERT INTO mcp_audit_log (tool_name, args_json, outcome, actor, created_at)
                     VALUES ('mcp_audit_prune', ?1, 'ok', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    params![summary_json],
                )
                .map_err(|err| err.to_string())?;
            Ok(pruned)
        })
    }

    /// Append one MCP audit row and return the log, oldest first.
    pub fn append_mcp_audit(
        &self,
        tool_name: &str,
        args_json: &str,
        outcome: &str,
    ) -> Result<Vec<McpAuditEntry>, String> {
        self.append_mcp_audit_with_actor(tool_name, args_json, outcome, None)
    }

    /// Append one MCP audit row with an optional redacted caller actor label and return the log, oldest first.
    pub fn append_mcp_audit_with_actor(
        &self,
        tool_name: &str,
        args_json: &str,
        outcome: &str,
        actor: Option<&str>,
    ) -> Result<Vec<McpAuditEntry>, String> {
        let _ = self.record_mcp_audit(tool_name, args_json, outcome, actor)?;
        self.mcp_audit_entries()
    }

    /// Add prompt and completion tokens. The totals stop at the integer limits.
    pub fn add_scoped_tokens(
        &self,
        thread_id: i64,
        prompt_delta: i64,
        completion_delta: i64,
    ) -> Result<ScopedThread, String> {
        let thread = self.scoped_thread(thread_id)?;
        let prompt_tokens = thread.prompt_tokens.saturating_add(prompt_delta).max(0);
        let completion_tokens = thread
            .completion_tokens
            .saturating_add(completion_delta)
            .max(0);
        self.conn
            .execute(
                "UPDATE scoped_threads
                 SET prompt_tokens = ?1, completion_tokens = ?2
                 WHERE id = ?3",
                params![prompt_tokens, completion_tokens, thread_id],
            )
            .map_err(|err| err.to_string())?;
        self.scoped_thread(thread_id)
    }

    /// Version stamp used before a confirm-gated MCP delete.
    pub fn mcp_guard(&self, target: McpGuardTarget, id: i64) -> Result<McpGuard, String> {
        let (updated_sql, missing, child_sql): (&str, String, Option<&str>) = match target {
            McpGuardTarget::Board => (
                "SELECT updated_at FROM boards WHERE id = ?1",
                format!("No board with id {id}"),
                Some(
                    "SELECT
                        (SELECT COUNT(*) FROM board_columns WHERE board_id = ?1)
                        + (SELECT COUNT(*) FROM board_cards WHERE board_id = ?1),
                     (SELECT MAX(updated_at) FROM (
                        SELECT updated_at FROM board_columns WHERE board_id = ?1
                        UNION ALL
                        SELECT updated_at FROM board_cards WHERE board_id = ?1
                     ) AS child_times)",
                ),
            ),
            McpGuardTarget::BoardGroup => (
                "SELECT updated_at FROM board_groups WHERE id = ?1",
                format!("No group with id {id}"),
                Some("SELECT COUNT(*), MAX(updated_at) FROM boards WHERE group_id = ?1"),
            ),
            McpGuardTarget::BoardTemplate => (
                "SELECT updated_at FROM board_templates WHERE id = ?1 AND deleted_at IS NULL",
                format!("No board template with id {id}"),
                None,
            ),
            McpGuardTarget::BoardAssignee => (
                "SELECT updated_at FROM board_assignees WHERE id = ?1 AND deleted_at IS NULL",
                format!("No board assignee with id {id}"),
                None,
            ),
            McpGuardTarget::Column => (
                "SELECT updated_at FROM board_columns WHERE id = ?1",
                format!("No column with id {id}"),
                Some("SELECT COUNT(*), MAX(updated_at) FROM board_cards WHERE column_id = ?1"),
            ),
            McpGuardTarget::BoardCard => (
                "SELECT updated_at FROM board_cards WHERE id = ?1",
                format!("No board card with id {id}"),
                None,
            ),
            McpGuardTarget::CalendarEvent => (
                "SELECT updated_at FROM calendar_events WHERE id = ?1",
                format!("No calendar entry with id {id}"),
                None,
            ),
            McpGuardTarget::FocusLine => (
                "SELECT updated_at FROM focus_lines WHERE id = ?1 AND deleted_at IS NULL",
                format!("No focus line with id {id}"),
                None,
            ),
            McpGuardTarget::FocusSitting => (
                "SELECT updated_at FROM focus_sittings WHERE id = ?1",
                format!("No focus sitting with id {id}"),
                None,
            ),
            McpGuardTarget::MasteryItem => (
                "SELECT updated_at FROM mastery_items WHERE id = ?1 AND deleted_at IS NULL",
                format!("No mastery item with id {id}"),
                None,
            ),
            McpGuardTarget::Room => (
                "SELECT updated_at FROM rooms WHERE id = ?1",
                format!("No room with id {id}"),
                Some(
                    "SELECT
                        (SELECT COUNT(*) FROM room_messages WHERE room_id = ?1)
                        + (SELECT COUNT(*) FROM room_agents WHERE room_id = ?1),
                     (SELECT MAX(created_at) FROM room_messages WHERE room_id = ?1)",
                ),
            ),
            McpGuardTarget::Agent => (
                "SELECT COALESCE(last_active, '') FROM agents WHERE id = ?1",
                format!("No agent with id {id}"),
                Some("SELECT COUNT(*), MAX(created_at) FROM agent_messages WHERE agent_id = ?1"),
            ),
            McpGuardTarget::ScopedThread => (
                "SELECT updated_at FROM scoped_threads WHERE id = ?1",
                format!("No scoped thread with id {id}"),
                Some("SELECT COUNT(*), MAX(created_at) FROM scoped_messages WHERE thread_id = ?1"),
            ),
            McpGuardTarget::Draft => (
                "SELECT updated_at FROM drafts WHERE id = ?1",
                format!("No draft with id {id}"),
                None,
            ),
            McpGuardTarget::Book => (
                "SELECT updated_at FROM books WHERE id = ?1",
                format!("No book with id {id}"),
                Some(
                    "SELECT
                        (SELECT COUNT(*) FROM notes WHERE book_id = ?1)
                        + (SELECT COUNT(*) FROM highlights WHERE book_id = ?1),
                     (SELECT MAX(updated_at) FROM (
                        SELECT updated_at FROM notes WHERE book_id = ?1
                        UNION ALL
                        SELECT COALESCE(updated_at, created_at) AS updated_at FROM highlights WHERE book_id = ?1
                     ) AS child_times)",
                ),
            ),
            McpGuardTarget::BookNote => (
                "SELECT updated_at FROM notes WHERE id = ?1",
                format!("No note with id {id}"),
                None,
            ),
            McpGuardTarget::BookHighlight => (
                "SELECT COALESCE(updated_at, created_at) FROM highlights WHERE id = ?1",
                format!("No highlight with id {id}"),
                None,
            ),
        };
        let updated_at = self.guard_updated_at(updated_sql, id, &missing)?;
        let (child_count, max_child_updated_at) = match child_sql {
            Some(sql) => self.guard_children(sql, id)?,
            None => (0, None),
        };
        Ok(McpGuard {
            updated_at,
            child_count,
            max_child_updated_at,
        })
    }

    fn guard_updated_at(&self, sql: &str, id: i64, missing: &str) -> Result<String, String> {
        match self.conn.query_row(sql, [id], |row| row.get(0)) {
            Ok(value) => Ok(value),
            Err(rusqlite::Error::QueryReturnedNoRows) => Err(missing.to_string()),
            Err(err) => Err(err.to_string()),
        }
    }

    fn guard_children(&self, sql: &str, id: i64) -> Result<(i64, Option<String>), String> {
        self.conn
            .query_row(sql, [id], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|err| err.to_string())
    }

    fn mcp_audit_entries(&self) -> Result<Vec<McpAuditEntry>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, tool_name, args_json, outcome, created_at, actor
                 FROM mcp_audit_log
                 ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(McpAuditEntry {
                    id: row.get(0)?,
                    tool_name: row.get(1)?,
                    args_json: row.get(2)?,
                    outcome: row.get(3)?,
                    created_at: row.get(4)?,
                    actor: row.get(5)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    fn agent_exists(&self, agent_id: i64) -> Result<bool, String> {
        let count: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM agents WHERE id = ?1",
                [agent_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        Ok(count > 0)
    }

    fn find_scoped_thread(
        &self,
        scope_type: &str,
        scope_id: &str,
        agent_id: i64,
    ) -> Result<Option<ScopedThread>, String> {
        match self.conn.query_row(
            "SELECT id, scope_type, scope_id, agent_id, hermes_session_id, model,
                    prompt_tokens, completion_tokens, updated_at
             FROM scoped_threads
             WHERE scope_type = ?1 AND scope_id = ?2 AND agent_id = ?3",
            params![scope_type, scope_id, agent_id],
            read_scoped_thread,
        ) {
            Ok(thread) => Ok(Some(thread)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(err) => Err(err.to_string()),
        }
    }

    /// Load one drawer thread by id.
    pub fn scoped_thread(&self, id: i64) -> Result<ScopedThread, String> {
        match self.conn.query_row(
            "SELECT id, scope_type, scope_id, agent_id, hermes_session_id, model,
                    prompt_tokens, completion_tokens, updated_at
             FROM scoped_threads
             WHERE id = ?1",
            [id],
            read_scoped_thread,
        ) {
            Ok(thread) => Ok(thread),
            Err(rusqlite::Error::QueryReturnedNoRows) => {
                Err(format!("No scoped thread with id {id}"))
            }
            Err(err) => Err(err.to_string()),
        }
    }
}

/// `None` and blank text clear the bind. Anything else must be inside the RFC 6598 mesh VPN range.
fn netbird_bind(value: Option<&str>) -> Result<Option<String>, String> {
    let Some(text) = value.map(str::trim).filter(|text| !text.is_empty()) else {
        return Ok(None);
    };
    if !is_netbird_cgnat(text) {
        return Err("Mesh VPN bind address must be inside the RFC 6598 range (Tailscale / NetBird).".to_string());
    }
    Ok(Some(text.to_string()))
}

fn read_scoped_thread(row: &rusqlite::Row<'_>) -> rusqlite::Result<ScopedThread> {
    Ok(ScopedThread {
        id: row.get(0)?,
        scope_type: row.get(1)?,
        scope_id: row.get(2)?,
        agent_id: row.get(3)?,
        hermes_session_id: row.get(4)?,
        model: row.get(5)?,
        prompt_tokens: row.get(6)?,
        completion_tokens: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn is_netbird_cgnat(text: &str) -> bool {
    let Ok(addr) = text.parse::<std::net::Ipv4Addr>() else {
        return false;
    };
    let [first, second, _, _] = addr.octets();
    first == 100 && (64..128).contains(&second)
}

#[cfg(test)]
mod audit_prune_tests {
    use super::*;

    #[test]
    fn prune_mcp_audit_log_enforces_floor_noop_and_restores_trigger() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-audit-prune-{}-{}.db",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open");

        // Floor < 100 rejected fail-closed.
        assert!(store.prune_mcp_audit_log_older_than(99).is_err());

        // Seed 50 rows: within cap 100 -> strict no-op (0 deleted, no summary row).
        for i in 0..50 {
            store
                .record_mcp_audit("test_tool", &format!(r#"{{"i":{i}}}"#), "ok", None)
                .expect("seed 50");
        }
        assert_eq!(store.prune_mcp_audit_log_older_than(100).expect("noop"), 0);
        let count_after_noop: i64 = store
            .conn
            .query_row("SELECT COUNT(*) FROM mcp_audit_log", [], |r| r.get(0))
            .expect("count");
        assert_eq!(count_after_noop, 50);

        // Seed 75 more (total 125) -> prune to 100 deletes 25 and appends 1 summary row.
        for i in 50..125 {
            store
                .record_mcp_audit("test_tool", &format!(r#"{{"i":{i}}}"#), "ok", None)
                .expect("seed 75");
        }
        assert_eq!(store.prune_mcp_audit_log_older_than(100).expect("prune"), 25);
        let rows = store
            .list_mcp_audit_log(5, None, None, None)
            .expect("list latest");
        assert_eq!(rows[0].tool_name, "mcp_audit_prune");
        assert_eq!(rows[0].outcome, "ok");
        assert!(rows[0].actor.is_none());
        let parsed: serde_json::Value =
            serde_json::from_str(&rows[0].args_json).expect("summary json");
        assert_eq!(parsed["pruned_rows"], 25);
        assert_eq!(parsed["retained_cap"], 100);

        // Append-only DELETE trigger must be restored unconditionally.
        assert!(store.conn.execute("DELETE FROM mcp_audit_log", []).is_err());

        let _ = std::fs::remove_file(&path);
    }
}
