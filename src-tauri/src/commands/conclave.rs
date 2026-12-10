use std::sync::Arc;
use tauri::Emitter;
use crate::{coordinator, hermes, HermesState, HostState};

#[tauri::command]
pub(crate) fn list_chat_threads(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::ChatThread>, String> {
    state.with_store(|store| store.list_chat_threads())
}

#[tauri::command]
pub(crate) fn create_chat_thread(
    state: tauri::State<'_, HostState>,
) -> Result<focus_core::ChatThread, String> {
    state.with_store(|store| store.create_chat_thread())
}

#[tauri::command]
pub(crate) fn chat_lines(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
) -> Result<Vec<focus_core::ChatLine>, String> {
    state.with_store(|store| store.chat_lines(thread_id))
}

#[tauri::command]
pub(crate) fn send_chat(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
    content: String,
) -> Result<Vec<focus_core::ChatLine>, String> {
    state.with_store(|store| store.send_chat(thread_id, &content))
}

#[tauri::command]
pub(crate) fn reorder_room_agents(
    state: tauri::State<'_, HostState>,
    room_id: i64,
    agent_ids: Vec<i64>,
) -> Result<(), String> {
    state.with_store(|store| store.reorder_room_agents(room_id, &agent_ids))
}


#[tauri::command]
pub(crate) fn list_rooms(state: tauri::State<'_, HostState>) -> Result<Vec<focus_core::RoomSummary>, String> {
    state.with_store(|store| store.list_rooms())
}

#[tauri::command]
pub(crate) fn create_room(
    state: tauri::State<'_, HostState>,
    name: String,
    description: String,
) -> Result<focus_core::RoomSummary, String> {
    state.with_store(|store| store.create_room(&name, &description))
}

#[tauri::command]
pub(crate) fn room_agent_ids(
    state: tauri::State<'_, HostState>,
    room_id: i64,
) -> Result<Vec<i64>, String> {
    state.with_store(|store| store.room_agent_ids(room_id))
}

#[tauri::command]
pub(crate) fn add_room_agent(
    state: tauri::State<'_, HostState>,
    room_id: i64,
    agent_id: i64,
) -> Result<(), String> {
    state.with_store(|store| store.add_room_agent(room_id, agent_id))
}

#[tauri::command]
pub(crate) fn remove_room_agent(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    room_id: i64,
    agent_id: i64,
) -> Result<(), String> {
    let result = state.with_store(|store| store.remove_room_agent(room_id, agent_id));
    if result.is_ok() {
        let targets = state
            .active_runs()
            .cancel_runs_for_target(&format!("room:{room_id}"));
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[tauri::command]
pub(crate) fn room_thread(
    state: tauri::State<'_, HostState>,
    room_id: i64,
) -> Result<Vec<focus_core::RoomMessage>, String> {
    state.with_store(|store| store.room_thread(room_id))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn room_say(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    room_id: i64,
    content: String,
    agent_ids: Option<Vec<i64>>,
    from_agent_id: Option<i64>,
    skip_user_append: Option<bool>,
    turn_id: String,
    on_event: tauri::ipc::Channel<hermes::AgentStreamPayload>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<coordinator::RoomSayOutcome, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    let target_key = format!("room:{room_id}");
    let registry = state.active_runs();
    let (guard, cancel, approval_wakeup) = registry.begin_turn(
        &turn_id,
        &target_key,
        0,
        String::new(),
        String::new(),
        None,
        None,
    )?;
    let publish = stream_publisher(
        app.clone(),
        on_event,
        turn_id.clone(),
        target_key.clone(),
        Arc::clone(&registry),
        Arc::clone(&app_lock),
    );
    let turn_ctx = hermes::StreamTurnContext {
        turn_id: turn_id.clone(),
        registry: Arc::clone(&registry),
        approval_wakeup,
    };
    let result = coordinator::room_say(
        &state,
        port,
        room_id,
        content,
        agent_ids,
        from_agent_id,
        skip_user_append.unwrap_or(false),
        publish,
        cancel,
        Some(turn_ctx),
    )
    .await;
    // Drop guard strictly BEFORE emitting terminal done/error so queued auto-dispatch never races.
    drop(guard);
    match &result {
        Ok(outcome) => {
            if let Some(ref err) = outcome.error {
                emit_terminal_event(
                    &app,
                    &app_lock,
                    &turn_id,
                    &target_key,
                    hermes::StreamEvent::error(err.clone()),
                );
            } else {
                emit_terminal_event(
                    &app,
                    &app_lock,
                    &turn_id,
                    &target_key,
                    hermes::StreamEvent::done(outcome.stopped),
                );
            }
        }
        Err(err) => {
            emit_terminal_event(
                &app,
                &app_lock,
                &turn_id,
                &target_key,
                hermes::StreamEvent::error(err.clone()),
            );
        }
    }
    result
}

#[tauri::command]
pub(crate) fn list_agents(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::AgentSummary>, String> {
    state.with_store(|store| store.list_agents())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn update_agent(
    state: tauri::State<'_, HostState>,
    id: i64,
    name: String,
    role: String,
    endpoint: Option<String>,
    port: Option<i64>,
    model: Option<String>,
    profile: Option<String>,
    env_path: Option<String>,
    api_key: Option<String>,
) -> Result<focus_core::AgentSummary, String> {
    state.require_unlocked()?;
    let validated_endpoint = match endpoint.as_deref().map(str::trim).filter(|e| !e.is_empty()) {
        Some(raw) => Some(hermes::validate_agent_endpoint_strict(raw)?),
        None => None,
    };
    let stored_path = match api_key.as_deref().map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => Some(save_peer_env_file(&name, key, validated_endpoint.as_deref())?),
        None => env_path,
    };
    state.with_store(|store| {
        store.update_agent(
            id,
            &name,
            &role,
            validated_endpoint.as_deref(),
            port,
            model.as_deref(),
            profile.as_deref(),
            stored_path.as_deref(),
        )
    })
}

#[tauri::command]
pub(crate) fn delete_agent(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    id: i64,
) -> Result<(), String> {
    let result = state.with_store(|store| store.delete_agent(id));
    if result.is_ok() {
        let targets = state.active_runs().cancel_runs_for_agent(id);
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[tauri::command]
pub(crate) async fn probe_hermes_gateway(
    endpoint: String,
    env_path: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<hermes::HermesGatewayProbe, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(move || {
        hermes::probe_gateway(&endpoint, env_path.as_deref())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn probe_hermes_profile(
    endpoint: String,
    slug: String,
    env_path: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<hermes::HermesProfileProbe, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(move || {
        hermes::probe_profile(&endpoint, &slug, env_path.as_deref())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn add_agent(
    state: tauri::State<'_, HostState>,
    name: String,
    role: String,
    endpoint: Option<String>,
    port: Option<i64>,
    model: Option<String>,
    profile: Option<String>,
    env_path: Option<String>,
    api_key: Option<String>,
) -> Result<focus_core::AgentSummary, String> {
    state.require_unlocked()?;
    let validated_endpoint = match endpoint.as_deref().map(str::trim).filter(|e| !e.is_empty()) {
        Some(raw) => Some(hermes::validate_agent_endpoint_strict(raw)?),
        None => None,
    };
    let stored_path = match api_key.as_deref().map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => Some(save_peer_env_file(&name, key, validated_endpoint.as_deref())?),
        None => env_path,
    };
    state.with_store(|store| {
        store.insert_agent(
            &name,
            &role,
            validated_endpoint.as_deref(),
            port,
            model.as_deref(),
            profile.as_deref(),
            stored_path.as_deref(),
        )
    })
}

#[tauri::command]
pub(crate) fn save_gateway_api_key(
    label: String,
    api_key: String,
    host_url: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    save_peer_env_file(&label, &api_key, host_url.as_deref())
}

fn save_peer_env_file(
    label: &str,
    api_key: &str,
    host_url: Option<&str>,
) -> Result<String, String> {
    let home = hermes::hermes_home()?;
    save_peer_env_file_in(&home, label, api_key, host_url)
}

fn origin_hash_suffix(host_url: Option<&str>) -> Option<String> {
    let raw = host_url.map(str::trim).filter(|s| !s.is_empty())?;
    let key = match url::Url::parse(raw) {
        Ok(parsed) => {
            let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
            let port = parsed.port_or_known_default().unwrap_or(0);
            format!("{}://{host}:{port}", parsed.scheme().to_ascii_lowercase())
        }
        Err(_) => raw.to_ascii_lowercase(),
    };
    let mut hash: u32 = 0x811c_9dc5;
    for byte in key.as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    Some(format!("{hash:08x}"))
}

fn sanitize_peer_slug(label: &str) -> Result<String, String> {
    let mut slug = String::new();
    let mut last_dash = false;
    for ch in label.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !slug.is_empty() {
            slug.push('-');
            last_dash = true;
        }
        if slug.len() >= 64 {
            break;
        }
    }
    let clean = slug.trim_matches('-').to_string();
    if clean.is_empty() {
        return Err("Name needs a letter or number so the key file can be named.".to_string());
    }
    Ok(clean)
}

fn validate_api_key(api_key: &str) -> Result<&str, String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Err("API key cannot be empty.".to_string());
    }
    if trimmed.len() > 4096 {
        return Err("API key exceeds maximum allowed length.".to_string());
    }
    if trimmed.chars().any(|ch| ch.is_control() || ch.is_whitespace()) {
        return Err("API key must be a single line without whitespace or control characters.".to_string());
    }
    Ok(trimmed)
}

fn reject_symlink(path: &std::path::Path, label: &str) -> Result<(), String> {
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err(format!("Refusing to write through symlinked {label}."))
        }
        Ok(_) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

fn save_peer_env_file_in(
    home: &std::path::Path,
    label: &str,
    api_key: &str,
    host_url: Option<&str>,
) -> Result<String, String> {
    let key = validate_api_key(api_key)?;
    let base_slug = sanitize_peer_slug(label)?;
    let slug = match origin_hash_suffix(host_url) {
        Some(hash) => {
            let prefix: String = base_slug.chars().take(55).collect();
            let prefix = prefix.trim_end_matches('-');
            format!("{prefix}-{hash}")
        }
        None => base_slug,
    };
    reject_symlink(home, "Hermes home directory")?;
    let dir = home.join("peers");
    reject_symlink(&dir, "peers directory")?;
    std::fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700))
            .map_err(|err| err.to_string())?;
    }
    let path = dir.join(format!("{slug}.env"));
    reject_symlink(&path, "peer env file")?;

    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = dir.join(format!(".{slug}.{}.{nonce}.tmp", std::process::id()));
    let write_result = (|| -> Result<(), String> {
        use std::io::Write;
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts.open(&tmp_path).map_err(|err| err.to_string())?;
        file.write_all(format!("API_SERVER_KEY={key}\n").as_bytes())
            .map_err(|err| err.to_string())?;
        file.sync_all().map_err(|err| err.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600))
                .map_err(|err| err.to_string())?;
        }
        std::fs::rename(&tmp_path, &path).map_err(|err| err.to_string())?;
        Ok(())
    })();
    if let Err(err) = write_result {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(err);
    }
    Ok(format!("peers/{slug}.env"))
}

#[tauri::command]
pub(crate) async fn hermes_list_agents(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<hermes::HermesAgentListing, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    coordinator::list_agents(&state, port).await
}

#[tauri::command]
pub(crate) fn agent_thread(
    state: tauri::State<'_, HostState>,
    agent_id: i64,
) -> Result<Vec<focus_core::AgentMessage>, String> {
    state.with_store(|store| store.agent_thread(agent_id))
}

#[tauri::command]
pub(crate) async fn agent_chat(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    agent_id: i64,
    content: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<focus_core::AgentMessage>, String> {
    app_lock.require_unlocked()?;
    let port = hermes.maybe_port()?;
    coordinator::agent_chat(&state, port, agent_id, content).await
}


#[tauri::command]
pub(crate) async fn hermes_send_message(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    profile: String,
    message: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    coordinator::send_message(&state, port, profile, message).await
}

#[tauri::command]
pub(crate) async fn hermes_dry_run(hermes: tauri::State<'_, HermesState>, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<String, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    coordinator::dry_run(port).await
}

fn stream_publisher(
    app: tauri::AppHandle,
    on_event: tauri::ipc::Channel<hermes::AgentStreamPayload>,
    turn_id: String,
    target_key: String,
    registry: Arc<crate::turn_registry::ActiveRunRegistry>,
    app_lock: Arc<crate::auth::AppLockState>,
) -> Arc<dyn Fn(hermes::StreamEvent) + Send + Sync> {
    let seq = std::sync::atomic::AtomicU64::new(1);
    Arc::new(move |event| {
        // Terminal Done/Error events are emitted exclusively by `emit_terminal_event`
        // strictly AFTER `ActiveTurnGuard` (and `RoomChainGuard`) drop.
        if matches!(event.kind, hermes::StreamKind::Done | hermes::StreamKind::Error) {
            return;
        }
        registry.record_live_event(&turn_id, &event);
        if app_lock.is_locked() {
            return;
        }
        let mut payload = hermes::AgentStreamPayload::from_event(&turn_id, &target_key, &event);
        payload.seq = Some(seq.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
        let _ = on_event.send(payload.clone());
        let _ = app.emit("desk://agent-stream", payload);
    })
}

fn emit_terminal_event(
    app: &tauri::AppHandle,
    app_lock: &crate::auth::AppLockState,
    turn_id: &str,
    target_key: &str,
    mut event: hermes::StreamEvent,
) {
    if app_lock.is_locked() {
        return;
    }
    if event.kind == hermes::StreamKind::Error {
        event.text = crate::diagnostics::redact_secrets(&event.text);
    }
    let payload = hermes::AgentStreamPayload::from_event(turn_id, target_key, &event);
    let _ = app.emit("desk://agent-stream", payload);
}

fn spawn_best_effort_stops(
    hermes: &HermesState,
    targets: Vec<crate::turn_registry::StopTarget>,
) {
    if targets.is_empty() {
        return;
    }
    let Ok(Some(port)) = hermes.maybe_port() else {
        return;
    };
    for target in targets {
        let port_clone = Arc::clone(&port);
        tauri::async_runtime::spawn_blocking(move || {
            port_clone.stop_run(
                &target.endpoint,
                target.profile.as_deref(),
                target.env_path.as_deref(),
                &target.run_id,
            );
        });
    }
}

#[tauri::command]
pub(crate) fn open_scoped_thread(
    state: tauri::State<'_, HostState>,
    scope_type: String,
    scope_id: String,
    agent_id: i64,
) -> Result<focus_core::ScopedThread, String> {
    state.with_store(|store| store.open_scoped_thread(&scope_type, &scope_id, agent_id))
}

#[tauri::command]
pub(crate) fn scoped_thread(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
) -> Result<focus_core::ScopedThread, String> {
    state.with_store(|store| store.scoped_thread(thread_id))
}

#[tauri::command]
pub(crate) fn scoped_messages(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    state.with_store(|store| store.scoped_messages(thread_id))
}

#[tauri::command]
pub(crate) fn set_scoped_session(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    thread_id: i64,
    session_id: String,
) -> Result<focus_core::ScopedThread, String> {
    let result = state.with_store(|store| store.set_scoped_session(thread_id, &session_id));
    if result.is_ok() {
        let targets = state
            .active_runs()
            .cancel_runs_for_target(&format!("drawer:{thread_id}"));
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn stream_scoped_turn(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    thread_id: i64,
    content: String,
    turn_id: String,
    midnight_opt_in: bool,
    tz_offset_seconds: i32,
    skip_user_append: Option<bool>,
    on_event: tauri::ipc::Channel<hermes::AgentStreamPayload>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    app_lock.require_unlocked()?;
    let port = hermes.maybe_port()?;
    let target_key = format!("drawer:{thread_id}");
    let agent = state.with_store(|store| {
        let thread = store.scoped_thread(thread_id)?;
        store
            .list_agents()?
            .into_iter()
            .find(|a| a.id == thread.agent_id)
            .ok_or_else(|| format!("No agent with id {}", thread.agent_id))
    })?;
    let registry = state.active_runs();
    let (guard, cancel, approval_wakeup) = registry.begin_turn(
        &turn_id,
        &target_key,
        agent.id,
        agent.name.clone(),
        agent.endpoint.clone().unwrap_or_default(),
        agent.profile.clone(),
        agent.env_path.clone(),
    )?;
    let publish = stream_publisher(
        app.clone(),
        on_event,
        turn_id.clone(),
        target_key.clone(),
        Arc::clone(&registry),
        Arc::clone(&app_lock),
    );
    let turn_ctx = hermes::StreamTurnContext {
        turn_id: turn_id.clone(),
        registry: Arc::clone(&registry),
        approval_wakeup,
    };
    let result = coordinator::stream_scoped_turn(
        &state,
        port,
        thread_id,
        content,
        skip_user_append.unwrap_or(false),
        publish,
        cancel,
        coordinator::TalkMidnight {
            opt_in: midnight_opt_in,
            now_unix_seconds: coordinator::unix_now(),
            offset_east_seconds: tz_offset_seconds,
        },
        Some(turn_ctx),
    )
    .await;
    drop(guard);
    match result {
        Ok((messages, stopped)) => {
            emit_terminal_event(
                &app,
                &app_lock,
                &turn_id,
                &target_key,
                hermes::StreamEvent::done(stopped),
            );
            Ok(messages)
        }
        Err(err) => {
            emit_terminal_event(
                &app,
                &app_lock,
                &turn_id,
                &target_key,
                hermes::StreamEvent::error(err.clone()),
            );
            Err(err)
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn stream_agent_chat(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    agent_id: i64,
    content: String,
    turn_id: String,
    skip_user_append: Option<bool>,
    on_event: tauri::ipc::Channel<hermes::AgentStreamPayload>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<focus_core::AgentMessage>, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    let target_key = format!("agent:{agent_id}");
    let agent = state.with_store(|store| {
        store
            .list_agents()?
            .into_iter()
            .find(|a| a.id == agent_id)
            .ok_or_else(|| format!("No agent with id {agent_id}"))
    })?;
    let registry = state.active_runs();
    let (guard, cancel, approval_wakeup) = registry.begin_turn(
        &turn_id,
        &target_key,
        agent.id,
        agent.name.clone(),
        agent.endpoint.clone().unwrap_or_default(),
        agent.profile.clone(),
        agent.env_path.clone(),
    )?;
    let publish = stream_publisher(
        app.clone(),
        on_event,
        turn_id.clone(),
        target_key.clone(),
        Arc::clone(&registry),
        Arc::clone(&app_lock),
    );
    let turn_ctx = hermes::StreamTurnContext {
        turn_id: turn_id.clone(),
        registry: Arc::clone(&registry),
        approval_wakeup,
    };
    let result = coordinator::stream_agent_chat(
        &state,
        port,
        agent_id,
        content,
        skip_user_append.unwrap_or(false),
        publish,
        cancel,
        Some(turn_ctx),
    )
    .await;
    drop(guard);
    match result {
        Ok((messages, stopped)) => {
            emit_terminal_event(
                &app,
                &app_lock,
                &turn_id,
                &target_key,
                hermes::StreamEvent::done(stopped),
            );
            Ok(messages)
        }
        Err(err) => {
            emit_terminal_event(
                &app,
                &app_lock,
                &turn_id,
                &target_key,
                hermes::StreamEvent::error(err.clone()),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub(crate) fn cancel_agent_turn(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    turn_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    if let Some(target) = state.active_runs().cancel_turn(&turn_id) {
        spawn_best_effort_stops(&hermes, vec![target]);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn hermes_respond_approval(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    turn_id: String,
    run_id: String,
    approval_id: String,
    decision: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<hermes::ApprovalDecisionResult, String> {
    app_lock.require_unlocked()?;
    if decision != "once" && decision != "deny" {
        return Err("Invalid approval decision".to_string());
    }
    let clean_run_id = hermes::validate_run_id(&run_id)?;
    let port = hermes.port()?;
    let registry = state.active_runs();
    let now_ms = crate::turn_registry::now_unix_ms();
    let start = registry.begin_approval_response(&turn_id, &clean_run_id, &approval_id, now_ms)?;
    let (endpoint, profile, env_path, target_key, hermes_request_id, execution_generation) =
        match start {
            crate::turn_registry::ApprovalResponseStart::Expired {
                target_key,
                approval_id: expired_id,
            } => {
                emit_terminal_event(
                    &app,
                    &app_lock,
                    &turn_id,
                    &target_key,
                    hermes::StreamEvent::approval_resolved(expired_id, "expired".to_string()),
                );
                return Ok(hermes::ApprovalDecisionResult {
                    status: "expired".to_string(),
                    choice: "expired".to_string(),
                    message: Some("Approval expired before it was sent.".to_string()),
                });
            }
            crate::turn_registry::ApprovalResponseStart::Ready {
                endpoint,
                profile,
                env_path,
                target_key,
                hermes_request_id,
                execution_generation,
            } => (
                endpoint,
                profile,
                env_path,
                target_key,
                hermes_request_id,
                execution_generation,
            ),
        };

    let run_id_owned = clean_run_id.clone();
    let decision_owned = decision.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        port.respond_approval(
            &endpoint,
            profile.as_deref(),
            env_path.as_deref(),
            &run_id_owned,
            &decision_owned,
            hermes_request_id.as_deref(),
            execution_generation,
        )
    })
    .await;

    let outcome = match joined {
        Ok(res) => res,
        Err(join_err) => {
            registry.finish_approval_response(&turn_id, &approval_id, false);
            return Err(join_err.to_string());
        }
    };

    match outcome {
        Ok(res) => {
            registry.finish_approval_response(&turn_id, &approval_id, true);
            emit_terminal_event(
                &app,
                &app_lock,
                &turn_id,
                &target_key,
                hermes::StreamEvent::approval_resolved(approval_id, res.choice.clone()),
            );
            Ok(res)
        }
        Err(err) => {
            registry.finish_approval_response(&turn_id, &approval_id, false);
            Err(err)
        }
    }
}

#[tauri::command]
pub(crate) fn list_active_turns(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<hermes::ActiveTurnSnapshot>, String> {
    app_lock.require_unlocked()?;
    Ok(state.active_runs().list_snapshots())
}

#[tauri::command]
pub(crate) fn clear_scoped_messages(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    if state
        .active_runs()
        .is_target_active(&format!("drawer:{thread_id}"))
    {
        return Err("Stop the active turn before clearing.".to_string());
    }
    state.with_store(|store| store.clear_scoped_thread_messages(thread_id))
}

#[tauri::command]
pub(crate) fn clear_agent_messages(
    state: tauri::State<'_, HostState>,
    agent_id: i64,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    if state
        .active_runs()
        .is_target_active(&format!("agent:{agent_id}"))
    {
        return Err("Stop the active turn before clearing.".to_string());
    }
    state.with_store(|store| store.clear_agent_messages(agent_id))
}

#[tauri::command]
pub(crate) fn clear_room_messages(
    state: tauri::State<'_, HostState>,
    room_id: i64,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    if state
        .active_runs()
        .is_target_active(&format!("room:{room_id}"))
    {
        return Err("Stop the active turn before clearing.".to_string());
    }
    state.with_store(|store| store.clear_room_messages(room_id))
}

#[tauri::command]
pub(crate) fn rename_room(
    state: tauri::State<'_, HostState>,
    room_id: i64,
    name: String,
) -> Result<focus_core::RoomSummary, String> {
    state.with_store(|store| store.rename_room(room_id, &name))
}

#[tauri::command]
pub(crate) fn delete_room(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    room_id: i64,
) -> Result<(), String> {
    let result = state.with_store(|store| store.delete_room(room_id));
    if result.is_ok() {
        let targets = state
            .active_runs()
            .cancel_runs_for_target(&format!("room:{room_id}"));
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[tauri::command]
pub(crate) fn set_room_agent_session(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    room_id: i64,
    agent_id: i64,
    session_id: String,
) -> Result<(), String> {
    let result =
        state.with_store(|store| store.set_room_agent_session(room_id, agent_id, &session_id));
    if result.is_ok() {
        let targets = state
            .active_runs()
            .cancel_runs_for_target(&format!("room:{room_id}"));
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[tauri::command]
pub(crate) fn list_room_seats(
    state: tauri::State<'_, HostState>,
    room_id: i64,
) -> Result<Vec<focus_core::RoomSeat>, String> {
    state.with_store(|store| store.room_seats(room_id))
}

#[tauri::command]
pub(crate) fn set_agent_session(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    agent_id: i64,
    session_id: String,
) -> Result<focus_core::AgentSummary, String> {
    let result = state.with_store(|store| store.set_agent_session(agent_id, &session_id));
    if result.is_ok() {
        let targets = state
            .active_runs()
            .cancel_runs_for_target(&format!("agent:{agent_id}"));
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::save_peer_env_file_in;

    #[test]
    fn save_peer_env_writes_atomic_0600_relative_path_and_blocks_bad_inputs() {
        let dir = std::env::temp_dir().join(format!(
            "focus-peer-env-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");

        let rel = save_peer_env_file_in(&dir, "OptiPlex Homelab!", "  sk-test-12345  ", None)
            .expect("save key");
        assert_eq!(rel, "peers/optiplex-homelab.env");

        let rel_a = save_peer_env_file_in(
            &dir,
            "OptiPlex",
            "sk-host-a",
            Some("http://192.0.2.10:8642"),
        )
        .expect("save host a");
        let rel_b = save_peer_env_file_in(
            &dir,
            "optiplex!",
            "sk-host-b",
            Some("http://192.0.2.11:8642"),
        )
        .expect("save host b");
        assert_ne!(rel_a, rel_b);
        assert!(rel_a.starts_with("peers/optiplex-"));
        assert!(rel_b.starts_with("peers/optiplex-"));

        let written = std::fs::read_to_string(dir.join(&rel)).expect("read");
        assert_eq!(written, "API_SERVER_KEY=sk-test-12345\n");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join(&rel))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        assert!(save_peer_env_file_in(&dir, "optiplex", "", None).is_err());
        assert!(save_peer_env_file_in(&dir, "optiplex", "line1\nline2", None).is_err());
        assert!(save_peer_env_file_in(&dir, "optiplex", "has space", None).is_err());
        assert!(save_peer_env_file_in(&dir, "optiplex", "has\0nul", None).is_err());
        assert!(save_peer_env_file_in(&dir, "optiplex", &"a".repeat(5000), None).is_err());
        assert!(save_peer_env_file_in(&dir, "!!!", "sk-valid", None).is_err());

        #[cfg(unix)]
        {
            let target = dir.join("outside.env");
            std::fs::write(&target, "secret").expect("outside");
            let link = dir.join("peers").join("linked.env");
            std::os::unix::fs::symlink(&target, &link).expect("symlink");
            assert!(save_peer_env_file_in(&dir, "linked", "sk-valid", None).is_err());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }
}

