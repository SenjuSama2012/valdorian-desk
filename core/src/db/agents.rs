use std::collections::HashSet;

use rusqlite::params;

use super::*;

pub(super) fn profile_api_base(host_base: &str, profile: Option<&str>) -> String {
    let host = host_base.trim_end_matches('/');
    match profile.filter(|p| !p.is_empty() && *p != "default") {
        Some(slug) => format!("{host}/p/{slug}/v1"),
        None => format!("{host}/v1"),
    }
}

/// Parses an endpoint path matching exact `/p/<slug>/v1` (with optional single trailing `/`).
/// Rejects empty interior segments (e.g. `//p//slug//v1`) and preserves original slug casing.
pub fn parse_profile_endpoint_path(raw_path: &str) -> Option<&str> {
    let trimmed = raw_path.strip_suffix('/').unwrap_or(raw_path);
    let mut parts = trimmed.split('/');
    match (parts.next(), parts.next(), parts.next(), parts.next(), parts.next()) {
        (Some(""), Some("p"), Some(slug), Some("v1"), None) if !slug.is_empty() => Some(slug),
        _ => None,
    }
}

/// Extracts the lowercase `<slug>` from a `/p/<slug>/v1` endpoint URL.
/// Returns `None` if the URL is invalid or does not match the exact `/p/<slug>/v1` path shape.
pub fn extract_profile_slug_from_url(endpoint: &str) -> Option<String> {
    let parsed = url::Url::parse(endpoint.trim()).ok()?;
    let slug = parse_profile_endpoint_path(parsed.path())?
        .trim()
        .to_ascii_lowercase();
    if slug.is_empty() {
        None
    } else {
        Some(slug)
    }
}

/// Canonical `(origin, profile)` identity helper shared with `src-tauri`.
/// Returns bare lowercase `scheme://host:port` and normalized profile slug
/// (`/p/<slug>/v1` in the URL path takes precedence over `profile`; `"default"` maps to `""`).
pub fn normalize_agent_identity(
    endpoint: Option<&str>,
    profile: Option<&str>,
) -> Option<(String, String)> {
    let raw = endpoint?.trim();
    if raw.is_empty() {
        return None;
    }
    let parsed = url::Url::parse(raw).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    let port = parsed.port_or_known_default()?;
    let origin = format!("{}://{host}:{port}", parsed.scheme().to_ascii_lowercase());

    let path_slug = extract_profile_slug_from_url(raw);

    let raw_profile = path_slug.unwrap_or_else(|| {
        profile
            .map(str::trim)
            .unwrap_or("")
            .to_ascii_lowercase()
    });
    let normalized_profile = if raw_profile == "default" {
        String::new()
    } else {
        raw_profile
    };
    Some((origin, normalized_profile))
}

fn normalize_origin_key(origin: &str) -> Option<String> {
    if let Some((norm_origin, _)) = normalize_agent_identity(Some(origin), None) {
        return Some(norm_origin);
    }
    let trimmed = origin.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

fn normalize_profile_key(profile: &str) -> String {
    let lower = profile.trim().to_ascii_lowercase();
    if lower == "default" {
        String::new()
    } else {
        lower
    }
}

fn validate_agent_model(model: Option<&str>) -> Result<Option<String>, String> {
    let Some(trimmed) = model.map(str::trim).filter(|m| !m.is_empty()) else {
        return Ok(None);
    };
    if trimmed.chars().count() > 128 {
        return Err("Model ID must be 128 characters or fewer.".to_string());
    }
    if trimmed.chars().any(char::is_control) {
        return Err("Model ID cannot contain control characters.".to_string());
    }
    Ok(Some(trimmed.to_string()))
}

fn validate_reasoning_effort(effort: Option<&str>) -> Result<Option<String>, String> {
    let Some(trimmed) = effort.map(str::trim).filter(|e| !e.is_empty()) else {
        return Ok(None);
    };
    let lower = trimmed.to_ascii_lowercase();
    match lower.as_str() {
        "low" | "medium" | "high" | "xhigh" => Ok(Some(lower)),
        _ => Err("Reasoning effort must be low, medium, high, or xhigh.".to_string()),
    }
}


impl Store {
    pub fn list_agents(&self) -> Result<Vec<AgentSummary>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, name, role, endpoint, port, model, profile, env_path, last_active,
                        hermes_session_id, prompt_tokens, completion_tokens,
                        reasoning_effort, position
                 FROM agents ORDER BY position ASC, id ASC",
            )
            .map_err(|err| err.to_string())?;

        let rows = statement
            .query_map([], |row| {
                Ok(AgentSummary {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    role: row.get(2)?,
                    endpoint: row.get(3)?,
                    port: row.get(4)?,
                    model: row.get(5)?,
                    profile: row.get(6)?,
                    env_path: row.get(7)?,
                    last_active: row.get(8)?,
                    hermes_session_id: row.get(9)?,
                    prompt_tokens: row.get(10)?,
                    completion_tokens: row.get(11)?,
                    reasoning_effort: row.get(12)?,
                    position: row.get(13)?,
                })
            })
            .map_err(|err| err.to_string())?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Resolve API base URL for a desk agent by name or Hermes profile slug.
    pub fn agent_api_base(&self, name_or_profile: &str) -> Result<String, String> {
        if let Ok(endpoint) = self.conn.query_row(
            "SELECT endpoint FROM agents WHERE name = ?1",
            [name_or_profile],
            |row| row.get::<_, Option<String>>(0),
        ) {
            if let Some(endpoint) = endpoint.filter(|e| !e.is_empty()) {
                return Ok(endpoint);
            }
        }
        if let Ok(endpoint) = self.conn.query_row(
            "SELECT endpoint FROM agents WHERE profile = ?1",
            [name_or_profile],
            |row| row.get::<_, Option<String>>(0),
        ) {
            if let Some(endpoint) = endpoint.filter(|e| !e.is_empty()) {
                return Ok(endpoint);
            }
        }

        let profile = if name_or_profile.is_empty() || name_or_profile == "default" {
            None
        } else {
            Some(name_or_profile)
        };
        Ok(profile_api_base(DEFAULT_MAINRIG_BASE, profile))
    }

    /// MainRig rows that still have no model. Endpoint is the `/v1` base.
    pub fn agents_missing_model(&self) -> Result<Vec<AgentSummary>, String> {
        Ok(self
            .list_agents()?
            .into_iter()
            .filter(|agent| {
                matches!(
                    agent.model.as_deref().unwrap_or("").trim(),
                    "" | "not stored"
                )
            })
            .filter(|agent| {
                agent
                    .endpoint
                    .as_deref()
                    .is_some_and(|endpoint| endpoint.starts_with(super::DEFAULT_MAINRIG_BASE))
            })
            .collect())
    }

    /// Messages for one agent row, oldest first. The key is `agents.id`.
    pub fn agent_thread(&self, agent_id: i64) -> Result<Vec<AgentMessage>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, agent_id, role, content, created_at,
                        reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped
                 FROM agent_messages
                 WHERE agent_id = ?1
                 ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([agent_id], |row| {
                let raw_tools: Option<String> = row.get(6)?;
                let stopped: i64 = row.get(10)?;
                Ok(AgentMessage {
                    id: row.get(0)?,
                    agent_id: row.get(1)?,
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

    pub fn append_agent_message(
        &self,
        agent_id: i64,
        role: &str,
        content: &str,
    ) -> Result<(), String> {
        self.append_agent_message_with_meta(agent_id, role, content, &super::TurnMetadata::default())
    }

    fn ensure_agent_exists(&self, agent_id: i64) -> Result<(), String> {
        let exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM agents WHERE id = ?1",
                [agent_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        if exists == 0 {
            return Err(format!("No agent with id {agent_id}"));
        }
        Ok(())
    }

    pub fn append_agent_message_with_meta(
        &self,
        agent_id: i64,
        role: &str,
        content: &str,
        meta: &super::TurnMetadata,
    ) -> Result<(), String> {
        super::validate_message_role(role)?;
        super::validate_message_content(role, content, meta)?;
        self.ensure_agent_exists(agent_id)?;
        let (reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped) =
            super::normalize_turn_metadata(meta);
        self.conn
            .execute(
                "INSERT INTO agent_messages (
                    agent_id, role, content, created_at,
                    reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped
                 )
                 VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    agent_id,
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
        Ok(())
    }

    /// Clear local direct-chat history for one agent while preserving its Hermes session id.
    pub fn clear_agent_messages(&self, agent_id: i64) -> Result<(), String> {
        self.ensure_agent_exists(agent_id)?;
        self.conn
            .execute("DELETE FROM agent_messages WHERE agent_id = ?1", [agent_id])
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Aggregates assistant turn counts, token totals, and average elapsed ms per agent directly in SQL.
    pub fn agent_telemetry_summary(&self) -> Result<Vec<super::AgentTelemetryRow>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT
                    agent_id,
                    COUNT(*) AS turn_count,
                    COALESCE(SUM(COALESCE(prompt_tokens, 0)), 0) AS total_prompt_tokens,
                    COALESCE(SUM(COALESCE(completion_tokens, 0)), 0) AS total_completion_tokens,
                    CAST(COALESCE(ROUND(AVG(elapsed_ms)), 0) AS INTEGER) AS avg_elapsed_ms
                 FROM agent_messages
                 WHERE role = 'assistant'
                 GROUP BY agent_id
                 ORDER BY agent_id ASC",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(super::AgentTelemetryRow {
                    agent_id: row.get(0)?,
                    turn_count: row.get(1)?,
                    total_prompt_tokens: row.get(2)?,
                    total_completion_tokens: row.get(3)?,
                    avg_elapsed_ms: row.get(4)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Write the editable card fields. Name and role are required. Endpoint and port must stay on MainRig port 8642.
    pub fn update_agent(
        &self,
        id: i64,
        name: &str,
        role: &str,
        endpoint: Option<&str>,
        port: Option<i64>,
        model: Option<&str>,
        profile: Option<&str>,
        env_path: Option<&str>,
    ) -> Result<AgentSummary, String> {
        let name = name.trim();
        let role = role.trim();
        if name.is_empty() || role.is_empty() {
            return Err("Name and role are required.".to_string());
        }
        let endpoint = blank(endpoint);
        if let Some(endpoint) = endpoint.as_deref() {
            if !endpoint.contains(":8642") {
                return Err("Endpoint must include port 8642.".to_string());
            }
        }
        if let Some(port) = port {
            if port != 8642 {
                return Err("Port stays 8642.".to_string());
            }
        }
        let changed = self
            .conn
            .execute(
                "UPDATE agents
                 SET name = ?1, role = ?2, endpoint = ?3, port = ?4, model = ?5, profile = ?6,
                     env_path = ?7
                 WHERE id = ?8",
                params![
                    name,
                    role,
                    endpoint,
                    port,
                    blank(model),
                    blank(profile),
                    blank(env_path),
                    id
                ],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No agent with id {id}"));
        }
        self.list_agents()?
            .into_iter()
            .find(|agent| agent.id == id)
            .ok_or_else(|| format!("No agent with id {id}"))
    }

    /// Register a new agent row. A pasted key is not stored here; the caller saves it in an env file and passes that path.
    pub fn insert_agent(
        &self,
        name: &str,
        role: &str,
        endpoint: Option<&str>,
        port: Option<i64>,
        model: Option<&str>,
        profile: Option<&str>,
        env_path: Option<&str>,
    ) -> Result<AgentSummary, String> {
        let name = name.trim();
        let role = role.trim();
        if name.is_empty() || role.is_empty() {
            return Err("Name and role are required.".to_string());
        }
        let endpoint = blank(endpoint);
        if let Some(endpoint) = endpoint.as_deref() {
            if !endpoint.contains(":8642") {
                return Err("Endpoint must include port 8642.".to_string());
            }
        }
        let port = port.unwrap_or(8642);
        if port != 8642 {
            return Err("Port stays 8642.".to_string());
        }
        self.conn
            .execute(
                "INSERT INTO agents (name, role, endpoint, port, model, profile, env_path, last_active, position)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, COALESCE((SELECT MAX(position) FROM agents), 0) + 1)",
                params![
                    name,
                    role,
                    endpoint,
                    port,
                    blank(model),
                    blank(profile),
                    blank(env_path)
                ],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.list_agents()?
            .into_iter()
            .find(|agent| agent.id == id)
            .ok_or_else(|| format!("No agent with id {id}"))
    }

    /// Delete any Desk agent by id and cascade-delete its local offline outbox rows.
    pub fn delete_agent(&self, agent_id: i64) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        let changed = tx
            .execute("DELETE FROM agents WHERE id = ?1", [agent_id])
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No agent with id {agent_id}"));
        }
        tx.execute(
            "DELETE FROM hermes_offline_outbox WHERE agent_id = ?1",
            [agent_id],
        )
        .map_err(|err| err.to_string())?;
        tx.commit().map_err(|err| err.to_string())?;
        Ok(())
    }

    pub fn create_room(&self, name: &str, description: &str) -> Result<RoomSummary, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("Room name is required.".to_string());
        }
        self.conn
            .execute(
                "INSERT INTO rooms (name, description, created_at, updated_at)
                 VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![name, description.trim()],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.room(id)
    }

    pub fn list_rooms(&self) -> Result<Vec<RoomSummary>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, name, description, created_at, updated_at
                 FROM rooms ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(RoomSummary {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn room(&self, id: i64) -> Result<RoomSummary, String> {
        self.list_rooms()?
            .into_iter()
            .find(|room| room.id == id)
            .ok_or_else(|| format!("No room with id {id}"))
    }

    pub fn rename_room(&self, room_id: i64, name: &str) -> Result<RoomSummary, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("Room name is required.".to_string());
        }
        let changed = self
            .conn
            .execute(
                "UPDATE rooms
                 SET name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?2",
                params![name, room_id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No room with id {room_id}"));
        }
        self.room(room_id)
    }

    /// Delete a room. Seated agents, messages, and matching offline outbox rows go with it.
    pub fn delete_room(&self, room_id: i64) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        let changed = tx
            .execute("DELETE FROM rooms WHERE id = ?1", [room_id])
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No room with id {room_id}"));
        }
        let room_id_str = room_id.to_string();
        tx.execute(
            "DELETE FROM hermes_offline_outbox WHERE scope_kind = 'room' AND scope_id = ?1",
            [room_id_str],
        )
        .map_err(|err| err.to_string())?;
        tx.commit().map_err(|err| err.to_string())?;
        Ok(())
    }

    pub fn add_room_agent(&self, room_id: i64, agent_id: i64) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO room_agents (room_id, agent_id, position)
                 VALUES (
                    ?1,
                    ?2,
                    COALESCE((SELECT MAX(position) FROM room_agents WHERE room_id = ?1), -1) + 1
                 )
                 ON CONFLICT (room_id, agent_id) DO NOTHING",
                params![room_id, agent_id],
            )
            .map_err(|err| err.to_string())?;
        self.touch_room(room_id)
    }

    pub fn remove_room_agent(&self, room_id: i64, agent_id: i64) -> Result<(), String> {
        self.conn
            .execute(
                "DELETE FROM room_agents WHERE room_id = ?1 AND agent_id = ?2",
                params![room_id, agent_id],
            )
            .map_err(|err| err.to_string())?;
        self.touch_room(room_id)
    }

    pub fn room_agent_ids(&self, room_id: i64) -> Result<Vec<i64>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT agent_id FROM room_agents WHERE room_id = ?1 ORDER BY position, agent_id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([room_id], |row| row.get(0))
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Seat order is the index in `ordered`. The list must be each seated agent once.
    pub fn reorder_room_agents(&self, room_id: i64, ordered: &[i64]) -> Result<(), String> {
        self.room(room_id)?;
        let seated = self.room_agent_ids(room_id)?;
        let mut seen = Vec::new();
        for agent_id in ordered {
            if seen.contains(agent_id) {
                return Err(format!("Reorder lists agent {agent_id} more than once."));
            }
            if !seated.contains(agent_id) {
                return Err(format!("Agent {agent_id} is not seated in this room."));
            }
            seen.push(*agent_id);
        }
        if seen.len() != seated.len() {
            return Err("Reorder must list each seated agent once.".to_string());
        }
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        for (index, agent_id) in ordered.iter().enumerate() {
            let position = i64::try_from(index).map_err(|_| "Reorder is too long.".to_string())?;
            tx.execute(
                "UPDATE room_agents SET position = ?1 WHERE room_id = ?2 AND agent_id = ?3",
                params![position, room_id, agent_id],
            )
            .map_err(|err| err.to_string())?;
        }
        tx.commit().map_err(|err| err.to_string())?;
        Ok(())
    }

    pub fn room_thread(&self, room_id: i64) -> Result<Vec<RoomMessage>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, room_id, role, speaker, content, created_at,
                        reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped
                 FROM room_messages WHERE room_id = ?1 ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([room_id], |row| {
                let raw_tools: Option<String> = row.get(7)?;
                let stopped: i64 = row.get(11)?;
                Ok(RoomMessage {
                    id: row.get(0)?,
                    room_id: row.get(1)?,
                    role: row.get(2)?,
                    speaker: row.get(3)?,
                    content: row.get(4)?,
                    created_at: row.get(5)?,
                    reasoning: row.get(6)?,
                    tool_calls: super::parse_tool_calls_json(raw_tools),
                    prompt_tokens: row.get(8)?,
                    completion_tokens: row.get(9)?,
                    elapsed_ms: row.get(10)?,
                    stopped: stopped != 0,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Store a line on the room. `speaker` is who it is attributed to.
    pub fn append_room_message(
        &self,
        room_id: i64,
        role: &str,
        speaker: &str,
        content: &str,
    ) -> Result<Vec<RoomMessage>, String> {
        self.append_room_message_with_meta(
            room_id,
            role,
            speaker,
            content,
            &super::TurnMetadata::default(),
        )
    }

    /// Store a room message along with its Turn Record metadata.
    pub fn append_room_message_with_meta(
        &self,
        room_id: i64,
        role: &str,
        speaker: &str,
        content: &str,
        meta: &super::TurnMetadata,
    ) -> Result<Vec<RoomMessage>, String> {
        super::validate_message_role(role)?;
        super::validate_message_content(role, content, meta)?;
        self.room(room_id)?;
        let (reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped) =
            super::normalize_turn_metadata(meta);
        self.conn
            .execute(
                "INSERT INTO room_messages (
                    room_id, role, speaker, content, created_at,
                    reasoning, tool_calls_json, prompt_tokens, completion_tokens, elapsed_ms, stopped
                 )
                 VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    room_id,
                    role,
                    speaker,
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
        self.touch_room(room_id)?;
        self.room_thread(room_id)
    }

    /// Clear local room transcript messages while preserving seated agents and Hermes sessions.
    pub fn clear_room_messages(&self, room_id: i64) -> Result<(), String> {
        self.room(room_id)?;
        self.conn
            .execute("DELETE FROM room_messages WHERE room_id = ?1", [room_id])
            .map_err(|err| err.to_string())?;
        self.touch_room(room_id)?;
        Ok(())
    }

    fn touch_room(&self, room_id: i64) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE rooms SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1",
                [room_id],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }


    pub fn list_chat_threads(&self) -> Result<Vec<ChatThread>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, title, updated_at FROM chat_threads ORDER BY updated_at DESC, id DESC",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(ChatThread {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    updated_at: row.get(2)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn create_chat_thread(&self) -> Result<ChatThread, String> {
        self.conn
            .execute(
                "INSERT INTO chat_threads (title, created_at, updated_at)
                 VALUES ('New chat', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                [],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.chat_thread(id)
    }

    pub fn chat_lines(&self, thread_id: i64) -> Result<Vec<ChatLine>, String> {
        let _thread = self.chat_thread(thread_id)?;
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, thread_id, role, content
                 FROM chat_messages WHERE thread_id = ?1 ORDER BY id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([thread_id], |row| {
                Ok(ChatLine {
                    id: row.get(0)?,
                    thread_id: row.get(1)?,
                    role: row.get(2)?,
                    content: row.get(3)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Archived chat threads are read-only. This does not append a line.
    pub fn send_chat(&self, thread_id: i64, _content: &str) -> Result<Vec<ChatLine>, String> {
        self.chat_thread(thread_id)?;
        Err("This chat thread is read-only.".to_string())
    }

    fn chat_thread(&self, id: i64) -> Result<ChatThread, String> {
        self.list_chat_threads()?
            .into_iter()
            .find(|thread| thread.id == id)
            .ok_or_else(|| format!("No chat with id {id}"))
    }


    /// Store the Hermes session id for a direct chat. Blank clears it.
    pub fn set_agent_session(&self, agent_id: i64, session_id: &str) -> Result<AgentSummary, String> {
        let changed = self
            .conn
            .execute(
                "UPDATE agents SET hermes_session_id = ?1 WHERE id = ?2",
                params![blank(Some(session_id)), agent_id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No agent with id {agent_id}"));
        }
        self.agent_summary(agent_id)
    }

    /// Add prompt and completion tokens on a direct chat. The totals stop at the integer limits.
    pub fn add_agent_tokens(
        &self,
        agent_id: i64,
        prompt_delta: i64,
        completion_delta: i64,
    ) -> Result<AgentSummary, String> {
        let agent = self.agent_summary(agent_id)?;
        let prompt_tokens = agent.prompt_tokens.saturating_add(prompt_delta).max(0);
        let completion_tokens = agent.completion_tokens.saturating_add(completion_delta).max(0);
        self.conn
            .execute(
                "UPDATE agents SET prompt_tokens = ?1, completion_tokens = ?2 WHERE id = ?3",
                params![prompt_tokens, completion_tokens, agent_id],
            )
            .map_err(|err| err.to_string())?;
        self.agent_summary(agent_id)
    }

    fn agent_summary(&self, agent_id: i64) -> Result<AgentSummary, String> {
        self.list_agents()?
            .into_iter()
            .find(|agent| agent.id == agent_id)
            .ok_or_else(|| format!("No agent with id {agent_id}"))
    }

    /// Seated agents in position order, with the Hermes session and token totals.
    pub fn room_seats(&self, room_id: i64) -> Result<Vec<RoomSeat>, String> {
        self.room(room_id)?;
        let mut statement = self
            .conn
            .prepare(
                "SELECT room_id, agent_id, position, hermes_session_id, prompt_tokens, completion_tokens
                 FROM room_agents
                 WHERE room_id = ?1
                 ORDER BY position, agent_id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([room_id], |row| {
                Ok(RoomSeat {
                    room_id: row.get(0)?,
                    agent_id: row.get(1)?,
                    position: row.get(2)?,
                    hermes_session_id: row.get(3)?,
                    prompt_tokens: row.get(4)?,
                    completion_tokens: row.get(5)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Store the Hermes session id for one seated agent. Blank clears it.
    pub fn set_room_agent_session(
        &self,
        room_id: i64,
        agent_id: i64,
        session_id: &str,
    ) -> Result<(), String> {
        let changed = self
            .conn
            .execute(
                "UPDATE room_agents SET hermes_session_id = ?1 WHERE room_id = ?2 AND agent_id = ?3",
                params![blank(Some(session_id)), room_id, agent_id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err("That agent is not seated in this room.".to_string());
        }
        Ok(())
    }

    /// Add prompt and completion tokens for one seated agent.
    pub fn add_room_agent_tokens(
        &self,
        room_id: i64,
        agent_id: i64,
        prompt_delta: i64,
        completion_delta: i64,
    ) -> Result<RoomSeat, String> {
        let seat = self
            .room_seats(room_id)?
            .into_iter()
            .find(|seat| seat.agent_id == agent_id)
            .ok_or_else(|| "That agent is not seated in this room.".to_string())?;
        let prompt_tokens = seat.prompt_tokens.saturating_add(prompt_delta).max(0);
        let completion_tokens = seat.completion_tokens.saturating_add(completion_delta).max(0);
        self.conn
            .execute(
                "UPDATE room_agents
                 SET prompt_tokens = ?1, completion_tokens = ?2
                 WHERE room_id = ?3 AND agent_id = ?4",
                params![prompt_tokens, completion_tokens, room_id, agent_id],
            )
            .map_err(|err| err.to_string())?;
        self.room_seats(room_id)?
            .into_iter()
            .find(|seat| seat.agent_id == agent_id)
            .ok_or_else(|| "That agent is not seated in this room.".to_string())
    }

    pub fn set_agent_model(&self, id: i64, model: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE agents SET model = ?1 WHERE id = ?2",
                params![model, id],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Find the first existing agent matching the canonical `(origin, profile)` identity,
    /// optionally excluding `exclude_id`.
    pub fn find_duplicate_agent(
        &self,
        origin: &str,
        profile: &str,
        exclude_id: Option<i64>,
    ) -> Result<Option<AgentSummary>, String> {
        let Some(target_origin) = normalize_origin_key(origin) else {
            return Ok(None);
        };
        let target_profile = normalize_profile_key(profile);
        let agents = self.list_agents()?;
        Ok(agents.into_iter().find(|agent| {
            if Some(agent.id) == exclude_id {
                return false;
            }
            normalize_agent_identity(agent.endpoint.as_deref(), agent.profile.as_deref())
                .is_some_and(|(o, p)| o == target_origin && p == target_profile)
        }))
    }

    /// Full-replacement update for an agent's model and reasoning effort.
    pub fn set_agent_model_and_effort(
        &self,
        id: i64,
        model: Option<&str>,
        reasoning_effort: Option<&str>,
    ) -> Result<AgentSummary, String> {
        let clean_model = validate_agent_model(model)?;
        let clean_effort = validate_reasoning_effort(reasoning_effort)?;
        let changed = self
            .conn
            .execute(
                "UPDATE agents SET model = ?1, reasoning_effort = ?2 WHERE id = ?3",
                params![clean_model, clean_effort, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No agent with id {id}"));
        }
        self.agent_summary(id)
    }

    /// Reorder all Desk agents in one transaction. `ordered_ids` must contain the exact set of
    /// existing `agents.id` values with no duplicates, missing IDs, or extra IDs.
    pub fn reorder_agents(&self, ordered_ids: &[i64]) -> Result<Vec<AgentSummary>, String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        let existing: HashSet<i64> = {
            let mut stmt = tx
                .prepare("SELECT id FROM agents")
                .map_err(|err| err.to_string())?;
            let rows = stmt
                .query_map([], |row| row.get::<_, i64>(0))
                .map_err(|err| err.to_string())?;
            rows.collect::<Result<HashSet<_>, _>>()
                .map_err(|err| err.to_string())?
        };
        let mut seen = HashSet::with_capacity(ordered_ids.len());
        for &agent_id in ordered_ids {
            if !seen.insert(agent_id) {
                return Err(format!("Reorder lists agent {agent_id} more than once."));
            }
            if !existing.contains(&agent_id) {
                return Err(format!("No agent with id {agent_id}"));
            }
        }
        if seen.len() != existing.len() {
            return Err("Reorder must include every agent exactly once.".to_string());
        }
        for (idx, &agent_id) in ordered_ids.iter().enumerate() {
            let position = i64::try_from(idx + 1).map_err(|_| "Reorder is too long.".to_string())?;
            tx.execute(
                "UPDATE agents SET position = ?1 WHERE id = ?2",
                params![position, agent_id],
            )
            .map_err(|err| err.to_string())?;
        }
        tx.commit().map_err(|err| err.to_string())?;
        self.list_agents()
    }

    /// Update `env_path` (`NULL` if empty, else `Some(trimmed)`) for every agent whose normalized
    /// endpoint origin matches `origin`, returning the number of updated rows.
    pub fn set_agents_env_path_by_origin(
        &self,
        origin: &str,
        env_path: &str,
    ) -> Result<usize, String> {
        let Some(target_origin) = normalize_origin_key(origin) else {
            return Err("Origin is required.".to_string());
        };
        let env_value = blank(Some(env_path));
        let matching_ids: Vec<i64> = self
            .list_agents()?
            .into_iter()
            .filter(|agent| {
                normalize_agent_identity(agent.endpoint.as_deref(), agent.profile.as_deref())
                    .is_some_and(|(o, _)| o == target_origin)
            })
            .map(|agent| agent.id)
            .collect();
        if matching_ids.is_empty() {
            return Ok(0);
        }
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        let mut updated = 0usize;
        for agent_id in matching_ids {
            let changed = tx
                .execute(
                    "UPDATE agents SET env_path = ?1 WHERE id = ?2",
                    params![env_value, agent_id],
                )
                .map_err(|err| err.to_string())?;
            updated = updated.saturating_add(changed);
        }
        tx.commit().map_err(|err| err.to_string())?;
        Ok(updated)
    }
}

pub(super) fn blank(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

pub(super) fn port_from_endpoint(endpoint: &str) -> Option<i64> {
    let after_scheme = endpoint.split_once("://")?.1;
    let host = after_scheme.split('/').next()?;
    let port = host.rsplit_once(':')?.1;
    port.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_profile_slug_from_url_handles_valid_and_invalid_shapes() {
        assert_eq!(
            extract_profile_slug_from_url("http://192.0.2.10:8642/p/Rimuru/v1"),
            Some("rimuru".to_string())
        );
        assert_eq!(
            extract_profile_slug_from_url("  https://gateway.example.test/p/veldora-ops/v1/  "),
            Some("veldora-ops".to_string())
        );
        assert_eq!(
            extract_profile_slug_from_url("http://198.51.100.5:8642/v1"),
            None
        );
        assert_eq!(
            extract_profile_slug_from_url("http://203.0.113.8:8642/p/rimuru/v2"),
            None
        );
        assert_eq!(
            extract_profile_slug_from_url("http://192.0.2.10:8642/p/rimuru/v1/extra"),
            None
        );
        assert_eq!(
            extract_profile_slug_from_url("http://192.0.2.10:8642//p//rimuru//v1"),
            None
        );
        assert_eq!(
            extract_profile_slug_from_url("http://192.0.2.10:8642/p/rimuru/v1//"),
            None
        );
        assert_eq!(
            extract_profile_slug_from_url("http://192.0.2.10:8642/p//v1"),
            None
        );
        assert_eq!(
            extract_profile_slug_from_url("not-a-url"),
            None
        );
        assert_eq!(parse_profile_endpoint_path("/p/Rimuru/v1/"), Some("Rimuru"));
        assert_eq!(parse_profile_endpoint_path("//p//Rimuru/v1"), None);
        assert_eq!(parse_profile_endpoint_path("/p/Rimuru/v1//"), None);
    }

    #[test]
    fn normalize_agent_identity_uses_extracted_url_slug() {
        assert_eq!(
            normalize_agent_identity(
                Some("http://192.0.2.10:8642/p/Diablo/v1"),
                Some("other")
            ),
            Some(("http://192.0.2.10:8642".to_string(), "diablo".to_string()))
        );
        assert_eq!(
            normalize_agent_identity(
                Some("http://192.0.2.10:8642/p/default/v1"),
                None
            ),
            Some(("http://192.0.2.10:8642".to_string(), String::new()))
        );
        assert_eq!(
            normalize_agent_identity(
                Some("http://198.51.100.7:8642/v1"),
                Some("Frey")
            ),
            Some(("http://198.51.100.7:8642".to_string(), "frey".to_string()))
        );
    }
}

