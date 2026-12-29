use focus_core::Store;
use serde_json::{Value, json};

use super::*;

const TOOLS: &[&str] = &["list_agents", "agent_thread", "list_rooms", "room", "room_agent_ids", "room_thread", "scoped_messages", "desk_settings", "append_room_message", "append_agent_message", "open_scoped_thread", "append_scoped_message", "create_room", "rename_room", "list_room_seats", "add_room_agent", "remove_room_agent", "reorder_room_agents", "get_scoped_thread", "agent_telemetry_summary", "list_offline_outbox"];

pub(super) fn handle(
    store: &Store,
    name: &str,
    args: &Value,
) -> Option<Result<(WriteDone, Option<String>), String>> {
    if !TOOLS.contains(&name) {
        return None;
    }
    Some(handle_inner(store, name, args))
}

fn handle_inner(
    store: &Store,
    name: &str,
    args: &Value,
) -> Result<(WriteDone, Option<String>), String> {
    match name {
        "list_agents" => {
            let agents: Vec<McpAgentSummary> = store
                .list_agents()?
                .into_iter()
                .map(McpAgentSummary::from)
                .collect();
            finish_read(&agents)
        }
        "agent_thread" => {
            let limit = parse_limit(opt_i64(args, "limit")?, 100, 500)?;
            let lines = newest_chronological(store.agent_thread(req_i64(args, "agent_id")?)?, limit);
            finish_read(&lines)
        }
        "list_rooms" => finish_read(&store.list_rooms()?),
        "room" => finish_read(&store.room(req_i64(args, "id")?)?),
        "room_agent_ids" => finish_read(&store.room_agent_ids(req_i64(args, "room_id")?)?),
        "room_thread" => {
            let limit = parse_limit(opt_i64(args, "limit")?, 100, 500)?;
            let lines = newest_chronological(store.room_thread(req_i64(args, "room_id")?)?, limit);
            finish_read(&lines)
        }
        "scoped_messages" => {
            let limit = parse_limit(opt_i64(args, "limit")?, 100, 500)?;
            let lines = newest_chronological(store.scoped_messages(req_i64(args, "thread_id")?)?, limit);
            finish_read(&lines)
        }
        "desk_settings" => finish_read(&McpDeskSettings::from(store.desk_settings()?)),
        "append_room_message" => {
            let room_id = req_i64(args, "room_id")?;
            let role = req_str(args, "role")?;
            let lines = store.append_room_message(
                room_id,
                role,
                req_str(args, "speaker")?,
                req_str(args, "content")?,
            )?;
            let summary = json!({ "room_id": room_id, "role": role }).to_string();
            finish_mutation(store, name, &summary, "rooms", "room", room_id, &lines)
        }
        "append_agent_message" => {
            let agent_id = req_i64(args, "agent_id")?;
            let role = req_str(args, "role")?;
            store.append_agent_message(agent_id, role, req_str(args, "content")?)?;
            let summary = json!({ "agent_id": agent_id, "role": role }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "agents",
                "agent",
                agent_id,
                &json!({"ok": true}),
            )
        }
        "open_scoped_thread" => {
            let scope_type = req_str(args, "scope_type")?;
            let agent_id = req_i64(args, "agent_id")?;
            let thread = store.open_scoped_thread(
                scope_type,
                req_str(args, "scope_id")?,
                agent_id,
            )?;
            let summary = json!({
                "thread_id": thread.id,
                "scope_type": scope_type,
                "agent_id": agent_id,
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "scoped",
                "scoped_thread",
                thread.id,
                &thread,
            )
        }
        "append_scoped_message" => {
            let thread_id = req_i64(args, "thread_id")?;
            let role = req_str(args, "role")?;
            store.append_scoped_message(thread_id, role, req_str(args, "content")?)?;
            let summary = json!({ "thread_id": thread_id, "role": role }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "scoped",
                "scoped_thread",
                thread_id,
                &json!({"ok": true}),
            )
        }
        "create_room" => {
            let room = store.create_room(
                req_str(args, "name")?,
                opt_str(args, "description")?.unwrap_or(""),
            )?;
            let summary = json!({ "room_id": room.id }).to_string();
            finish_mutation(store, name, &summary, "rooms", "room", room.id, &room)
        }
        "rename_room" => {
            let room = store.rename_room(req_i64(args, "room_id")?, req_str(args, "name")?)?;
            let summary = json!({ "room_id": room.id }).to_string();
            finish_mutation(store, name, &summary, "rooms", "room", room.id, &room)
        }
        "list_room_seats" => {
            let mut seats = store.room_seats(req_i64(args, "room_id")?)?;
            seats.truncate(64);
            finish_read(&seats)
        }
        "add_room_agent" => {
            let room_id = req_i64(args, "room_id")?;
            let agent_id = req_i64(args, "agent_id")?;
            store.add_room_agent(room_id, agent_id)?;
            let summary = json!({ "room_id": room_id, "agent_id": agent_id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "rooms",
                "room",
                room_id,
                &json!({"ok": true}),
            )
        }
        "remove_room_agent" => {
            let room_id = req_i64(args, "room_id")?;
            let agent_id = req_i64(args, "agent_id")?;
            store.remove_room_agent(room_id, agent_id)?;
            let summary = json!({ "room_id": room_id, "agent_id": agent_id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "rooms",
                "room",
                room_id,
                &json!({"ok": true}),
            )
        }
        "reorder_room_agents" => {
            let room_id = req_i64(args, "room_id")?;
            let agent_ids = req_i64_list(args, "agent_ids")?;
            store.reorder_room_agents(room_id, &agent_ids)?;
            let summary = json!({ "room_id": room_id, "count": agent_ids.len() }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "rooms",
                "room",
                room_id,
                &json!({"ok": true}),
            )
        }
        "get_scoped_thread" => finish_read(&store.scoped_thread(req_i64(args, "thread_id")?)?),
        "agent_telemetry_summary" => finish_read(&store.agent_telemetry_summary()?),
        "list_offline_outbox" => {
            let redacted: Vec<McpOfflineOutboxItem> = store
                .list_offline_outbox()?
                .into_iter()
                .map(McpOfflineOutboxItem::from)
                .collect();
            finish_read(&redacted)
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}
