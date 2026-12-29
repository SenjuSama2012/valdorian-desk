use std::sync::Arc;
use tauri::Emitter;
use crate::{HermesState, HostState, coordinator, hermes, turn_engine};

#[tauri::command]
pub(crate) async fn list_chat_threads(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::ChatThread>, String> {
    state
        .with_store_read_async(|store| store.list_chat_threads())
        .await
}

#[tauri::command]
pub(crate) async fn create_chat_thread(
    state: tauri::State<'_, HostState>,
) -> Result<focus_core::ChatThread, String> {
    state
        .with_store_async(|store| store.create_chat_thread())
        .await
}

#[tauri::command]
pub(crate) async fn chat_lines(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
) -> Result<Vec<focus_core::ChatLine>, String> {
    state
        .with_store_read_async(move |store| store.chat_lines(thread_id))
        .await
}

#[tauri::command]
pub(crate) async fn send_chat(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
    content: String,
) -> Result<Vec<focus_core::ChatLine>, String> {
    state
        .with_store_async(move |store| store.send_chat(thread_id, &content))
        .await
}

#[tauri::command]
pub(crate) async fn reorder_room_agents(
    state: tauri::State<'_, HostState>,
    room_id: i64,
    agent_ids: Vec<i64>,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.reorder_room_agents(room_id, &agent_ids))
        .await
}


#[tauri::command]
pub(crate) async fn list_rooms(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::RoomSummary>, String> {
    state.with_store_read_async(|store| store.list_rooms()).await
}

#[tauri::command]
pub(crate) async fn create_room(
    state: tauri::State<'_, HostState>,
    name: String,
    description: String,
) -> Result<focus_core::RoomSummary, String> {
    state
        .with_store_async(move |store| store.create_room(&name, &description))
        .await
}

#[tauri::command]
pub(crate) async fn room_agent_ids(
    state: tauri::State<'_, HostState>,
    room_id: i64,
) -> Result<Vec<i64>, String> {
    state
        .with_store_read_async(move |store| store.room_agent_ids(room_id))
        .await
}

#[tauri::command]
pub(crate) async fn add_room_agent(
    state: tauri::State<'_, HostState>,
    room_id: i64,
    agent_id: i64,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.add_room_agent(room_id, agent_id))
        .await
}

#[tauri::command]
pub(crate) async fn remove_room_agent(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    room_id: i64,
    agent_id: i64,
) -> Result<(), String> {
    let result = state
        .with_store_async(move |store| store.remove_room_agent(room_id, agent_id))
        .await;
    if result.is_ok() {
        let targets = state
            .active_runs()
            .cancel_runs_for_target(&format!("room:{room_id}"));
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[tauri::command]
pub(crate) async fn room_thread(
    state: tauri::State<'_, HostState>,
    room_id: i64,
) -> Result<Vec<focus_core::RoomMessage>, String> {
    state
        .with_store_read_async(move |store| store.room_thread(room_id))
        .await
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
) -> Result<turn_engine::RoomSayOutcome, String> {
    state.require_unlocked()?;
    let gateway = hermes.port()?;
    let sink: Arc<dyn turn_engine::StreamSink> = Arc::new(turn_engine::TauriStreamSink::new(
        app,
        on_event,
        Arc::clone(state.app_lock()),
    ));
    turn_engine::run_room_turn(
        &state,
        gateway,
        room_id,
        content,
        agent_ids,
        from_agent_id,
        skip_user_append.unwrap_or(false),
        turn_id,
        sink,
    )
    .await
}

#[tauri::command]
pub(crate) async fn list_agents(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::AgentSummary>, String> {
    state
        .with_store_read_async(|store| store.list_agents())
        .await
}

#[tauri::command]
pub(crate) async fn agent_telemetry_summary(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, Arc<crate::auth::AppLockState>>,
) -> Result<Vec<focus_core::AgentTelemetryRow>, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_read_async(|store| store.agent_telemetry_summary())
        .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn stream_council_turn(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    app_lock: tauri::State<'_, Arc<crate::auth::AppLockState>>,
    turn_id: String,
    session_id: String,
    agent_id: i64,
    role_lens: String,
    prompt: String,
    on_event: tauri::ipc::Channel<hermes::AgentStreamPayload>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let gateway = hermes.port()?;
    let sink: Arc<dyn turn_engine::StreamSink> = Arc::new(turn_engine::TauriStreamSink::new(
        app,
        on_event,
        Arc::clone(app_lock.inner()),
    ));
    turn_engine::run_council_turn(
        &state,
        gateway,
        turn_id,
        session_id,
        agent_id,
        role_lens,
        prompt,
        sink,
    )
    .await
}

fn resolve_checked_agent_identity(
    validated_endpoint: Option<&str>,
    profile: Option<&str>,
) -> Result<Option<(String, String)>, String> {
    let Some(endpoint) = validated_endpoint else {
        return Ok(None);
    };
    let _parsed = url::Url::parse(endpoint)
        .map_err(|_| "Endpoint must be a valid http:// or https:// URL on port 8642.".to_string())?;
    let url_slug = focus_core::extract_profile_slug_from_url(endpoint);
    if let (Some(path_slug), Some(explicit_profile)) = (
        &url_slug,
        profile.map(str::trim).filter(|p| !p.is_empty()),
    ) {
        if !explicit_profile.eq_ignore_ascii_case(path_slug) {
            return Err(
                "Profile conflicts with the /p/<slug>/v1 path in the endpoint URL.".to_string(),
            );
        }
    }
    Ok(focus_core::normalize_agent_identity(Some(endpoint), profile))
}

fn duplicate_agent_error(existing: &focus_core::AgentSummary) -> String {
    let sanitized_name = existing.name.replace(['\r', '\n'], " ");
    format!("DUPLICATE_AGENT:{}:{sanitized_name}", existing.id)
}

fn validate_gateway_env_path_in(home: &std::path::Path, env_path: &str) -> Result<String, String> {
    let trimmed = env_path.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let Some(rest) = trimmed.strip_prefix("peers/") else {
        return Err("Gateway env_path must be empty or a peers/<name>.env file.".to_string());
    };
    if rest.is_empty()
        || !rest.ends_with(".env")
        || rest == ".env"
        || rest.contains('/')
        || rest.contains('\\')
        || rest.contains("..")
    {
        return Err("Gateway env_path must be a single .env file under peers/.".to_string());
    }
    hermes::auth::safe_env_path(home, trimmed)?;
    Ok(trimmed.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn update_agent(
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
    let identity = resolve_checked_agent_identity(validated_endpoint.as_deref(), profile.as_deref())?;
    let has_api_key = api_key
        .as_deref()
        .map(str::trim)
        .is_some_and(|key| !key.is_empty());
    if has_api_key {
        if let Some((ref origin, ref norm_profile)) = identity {
            let origin_c = origin.clone();
            let profile_c = norm_profile.clone();
            if let Some(existing) = state
                .with_store_read_async(move |store| {
                    store.find_duplicate_agent(&origin_c, &profile_c, Some(id))
                })
                .await?
            {
                return Err(duplicate_agent_error(&existing));
            }
        }
    }
    let stored_path = match api_key.as_deref().map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => Some(save_peer_env_file(&name, key, validated_endpoint.as_deref())?),
        None => env_path,
    };
    state
        .with_store_async(move |store| {
            if let Some((ref origin, ref norm_profile)) = identity {
                if let Some(existing) = store.find_duplicate_agent(origin, norm_profile, Some(id))? {
                    return Err(duplicate_agent_error(&existing));
                }
            }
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
        .await
}

#[tauri::command]
pub(crate) async fn delete_agent(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    let gateway = hermes.maybe_port()?;
    let cloned = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cloned.delete_agent(id, gateway))
        .await
        .map_err(|_| "Background workspace task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn probe_hermes_gateway(
    endpoint: String,
    env_path: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<hermes::HermesGatewayProbe, String> {
    app_lock.require_unlocked()?;
    hermes::probe_gateway(&endpoint, env_path.as_deref()).await
}

#[tauri::command]
pub(crate) async fn probe_hermes_profile(
    endpoint: String,
    slug: String,
    env_path: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<hermes::HermesProfileProbe, String> {
    app_lock.require_unlocked()?;
    hermes::probe_profile(&endpoint, &slug, env_path.as_deref()).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn add_agent(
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
    let identity = resolve_checked_agent_identity(validated_endpoint.as_deref(), profile.as_deref())?;
    if let Some((ref origin, ref norm_profile)) = identity {
        let origin_c = origin.clone();
        let profile_c = norm_profile.clone();
        if let Some(existing) = state
            .with_store_read_async(move |store| {
                store.find_duplicate_agent(&origin_c, &profile_c, None)
            })
            .await?
        {
            return Err(duplicate_agent_error(&existing));
        }
    }
    let stored_path = match api_key.as_deref().map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => Some(save_peer_env_file(&name, key, validated_endpoint.as_deref())?),
        None => env_path,
    };
    state
        .with_store_async(move |store| {
            if let Some((ref origin, ref norm_profile)) = identity {
                if let Some(existing) = store.find_duplicate_agent(origin, norm_profile, None)? {
                    return Err(duplicate_agent_error(&existing));
                }
            }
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
        .await
}

#[tauri::command]
pub(crate) async fn set_agent_model_and_effort(
    state: tauri::State<'_, HostState>,
    id: i64,
    model: Option<String>,
    reasoning_effort: Option<String>,
) -> Result<focus_core::AgentSummary, String> {
    state.require_unlocked()?;
    state
        .with_store_async(move |store| {
            store.set_agent_model_and_effort(id, model.as_deref(), reasoning_effort.as_deref())
        })
        .await
}

#[tauri::command]
pub(crate) async fn reorder_agents(
    state: tauri::State<'_, HostState>,
    ordered_ids: Vec<i64>,
) -> Result<Vec<focus_core::AgentSummary>, String> {
    state.require_unlocked()?;
    state
        .with_store_async(move |store| store.reorder_agents(&ordered_ids))
        .await
}

#[tauri::command]
pub(crate) async fn update_gateway_agents_env_path(
    state: tauri::State<'_, HostState>,
    origin: String,
    env_path: String,
) -> Result<usize, String> {
    state.require_unlocked()?;
    let validated_url = hermes::auth::validate_probe_url(&origin)?;
    let parsed = url::Url::parse(&validated_url)
        .map_err(|_| "Invalid Hermes gateway URL.".to_string())?;
    let normalized_origin = hermes::auth::probe_origin(&parsed)?;
    let home = hermes::hermes_home()?;
    let clean_env_path = validate_gateway_env_path_in(&home, &env_path)?;
    state
        .with_store_async(move |store| {
            store.set_agents_env_path_by_origin(&normalized_origin, &clean_env_path)
        })
        .await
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

fn normalize_api_key(raw: &str) -> String {
    let mut s = raw.trim();
    if let Some(prefix) = s.get(..6) {
        if prefix.eq_ignore_ascii_case("export") {
            let rest = &s[6..];
            if rest.chars().next().is_some_and(char::is_whitespace) {
                s = rest.trim();
            }
        }
    }
    if let Some(rest) = s.strip_prefix("API_SERVER_KEY=") {
        s = rest.trim();
    }
    if s.len() >= 2
        && ((s.starts_with('"') && s.ends_with('"'))
            || (s.starts_with('\'') && s.ends_with('\'')))
    {
        s = s[1..s.len() - 1].trim();
    }
    s.to_string()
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
    let normalized = normalize_api_key(api_key);
    let key = validate_api_key(&normalized)?;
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
) -> Result<hermes::HermesAgentListing, String> {
    state.require_unlocked()?;
    let port = hermes.port()?;
    coordinator::list_agents(&state, port).await
}

#[tauri::command]
pub(crate) async fn agent_thread(
    state: tauri::State<'_, HostState>,
    agent_id: i64,
) -> Result<Vec<focus_core::AgentMessage>, String> {
    state
        .with_store_read_async(move |store| store.agent_thread(agent_id))
        .await
}

#[tauri::command]
pub(crate) async fn agent_chat(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    agent_id: i64,
    content: String,
) -> Result<Vec<focus_core::AgentMessage>, String> {
    state.require_unlocked()?;
    let port = hermes.maybe_port()?;
    coordinator::agent_chat(&state, port, agent_id, content).await
}


#[tauri::command]
pub(crate) async fn hermes_send_message(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    profile: String,
    message: String,
) -> Result<String, String> {
    state.require_unlocked()?;
    let port = hermes.port()?;
    coordinator::send_message(&state, port, profile, message).await
}

#[tauri::command]
pub(crate) async fn hermes_dry_run(hermes: tauri::State<'_, HermesState>, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<String, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    coordinator::dry_run(port).await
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
    targets: Vec<turn_engine::StopTarget>,
) {
    if targets.is_empty() {
        return;
    }
    let Ok(gateway) = hermes.maybe_port() else {
        return;
    };
    turn_engine::spawn_best_effort_stops(gateway, targets);
}

#[tauri::command]
pub(crate) async fn open_scoped_thread(
    state: tauri::State<'_, HostState>,
    scope_type: String,
    scope_id: String,
    agent_id: i64,
) -> Result<focus_core::ScopedThread, String> {
    state
        .with_store_async(move |store| store.open_scoped_thread(&scope_type, &scope_id, agent_id))
        .await
}

#[tauri::command]
pub(crate) async fn scoped_thread(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
) -> Result<focus_core::ScopedThread, String> {
    state
        .with_store_read_async(move |store| store.scoped_thread(thread_id))
        .await
}

#[tauri::command]
pub(crate) async fn scoped_messages(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    state
        .with_store_read_async(move |store| store.scoped_messages(thread_id))
        .await
}

#[tauri::command]
pub(crate) async fn set_scoped_session(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    thread_id: i64,
    session_id: String,
) -> Result<focus_core::ScopedThread, String> {
    let result = state
        .with_store_async(move |store| store.set_scoped_session(thread_id, &session_id))
        .await;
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
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    state.require_unlocked()?;
    let gateway = hermes.maybe_port()?;
    let sink: Arc<dyn turn_engine::StreamSink> = Arc::new(turn_engine::TauriStreamSink::new(
        app,
        on_event,
        Arc::clone(state.app_lock()),
    ));
    turn_engine::run_drawer_turn(
        &state,
        gateway,
        thread_id,
        content,
        turn_id,
        skip_user_append.unwrap_or(false),
        turn_engine::TalkMidnight {
            opt_in: midnight_opt_in,
            now_unix_seconds: turn_engine::unix_now(),
            offset_east_seconds: tz_offset_seconds,
        },
        sink,
    )
    .await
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
) -> Result<Vec<focus_core::AgentMessage>, String> {
    state.require_unlocked()?;
    let gateway = hermes.port()?;
    let sink: Arc<dyn turn_engine::StreamSink> = Arc::new(turn_engine::TauriStreamSink::new(
        app,
        on_event,
        Arc::clone(state.app_lock()),
    ));
    turn_engine::run_agent_turn(
        &state,
        gateway,
        agent_id,
        content,
        turn_id,
        skip_user_append.unwrap_or(false),
        sink,
    )
    .await
}

#[tauri::command]
pub(crate) fn cancel_agent_turn(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    turn_id: String,
) -> Result<(), String> {
    state.require_unlocked()?;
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
) -> Result<hermes::ApprovalDecisionResult, String> {
    state.require_unlocked()?;
    let gateway = hermes.port()?;
    let app_clone = app.clone();
    let lock_clone = Arc::clone(state.app_lock());
    turn_engine::respond_approval(
        &state,
        gateway,
        &turn_id,
        &run_id,
        &approval_id,
        &decision,
        &move |tid, tkey, ev| emit_terminal_event(&app_clone, &lock_clone, tid, tkey, ev),
    )
    .await
}

#[tauri::command]
pub(crate) fn list_active_turns(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<hermes::ActiveTurnSnapshot>, String> {
    state.require_unlocked()?;
    Ok(state.active_runs().list_snapshots())
}

#[tauri::command]
pub(crate) async fn clear_scoped_messages(
    state: tauri::State<'_, HostState>,
    thread_id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    if state
        .active_runs()
        .is_target_active(&format!("drawer:{thread_id}"))
    {
        return Err("Stop the active turn before clearing.".to_string());
    }
    state
        .with_store_async(move |store| store.clear_scoped_thread_messages(thread_id))
        .await
}

#[tauri::command]
pub(crate) async fn clear_agent_messages(
    state: tauri::State<'_, HostState>,
    agent_id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    if state
        .active_runs()
        .is_target_active(&format!("agent:{agent_id}"))
    {
        return Err("Stop the active turn before clearing.".to_string());
    }
    state
        .with_store_async(move |store| store.clear_agent_messages(agent_id))
        .await
}

#[tauri::command]
pub(crate) async fn clear_room_messages(
    state: tauri::State<'_, HostState>,
    room_id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    if state
        .active_runs()
        .is_target_active(&format!("room:{room_id}"))
    {
        return Err("Stop the active turn before clearing.".to_string());
    }
    state
        .with_store_async(move |store| store.clear_room_messages(room_id))
        .await
}

#[tauri::command]
pub(crate) async fn rename_room(
    state: tauri::State<'_, HostState>,
    room_id: i64,
    name: String,
) -> Result<focus_core::RoomSummary, String> {
    state
        .with_store_async(move |store| store.rename_room(room_id, &name))
        .await
}

#[tauri::command]
pub(crate) async fn delete_room(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    room_id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    let gateway = hermes.maybe_port()?;
    let cloned = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cloned.delete_room(room_id, gateway))
        .await
        .map_err(|_| "Background workspace task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn set_room_agent_session(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    room_id: i64,
    agent_id: i64,
    session_id: String,
) -> Result<(), String> {
    let result = state
        .with_store_async(move |store| store.set_room_agent_session(room_id, agent_id, &session_id))
        .await;
    if result.is_ok() {
        let targets = state
            .active_runs()
            .cancel_runs_for_target(&format!("room:{room_id}"));
        spawn_best_effort_stops(&hermes, targets);
    }
    result
}

#[tauri::command]
pub(crate) async fn list_room_seats(
    state: tauri::State<'_, HostState>,
    room_id: i64,
) -> Result<Vec<focus_core::RoomSeat>, String> {
    state
        .with_store_read_async(move |store| store.room_seats(room_id))
        .await
}

#[tauri::command]
pub(crate) async fn set_agent_session(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    agent_id: i64,
    session_id: String,
) -> Result<focus_core::AgentSummary, String> {
    let result = state
        .with_store_async(move |store| store.set_agent_session(agent_id, &session_id))
        .await;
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
    use super::{
        duplicate_agent_error, normalize_api_key, resolve_checked_agent_identity,
        save_peer_env_file_in, validate_gateway_env_path_in,
    };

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

    #[test]
    fn normalize_api_key_strips_export_prefix_and_outer_quotes_without_echoing_bad_keys() {
        assert_eq!(normalize_api_key("  sk-plain-123  "), "sk-plain-123");
        assert_eq!(
            normalize_api_key("export API_SERVER_KEY=\"sk-quoted-1\""),
            "sk-quoted-1"
        );
        assert_eq!(
            normalize_api_key("EXPORT\tAPI_SERVER_KEY='  sk-single-2  '"),
            "sk-single-2"
        );
        assert_eq!(
            normalize_api_key("API_SERVER_KEY=sk-bare-3"),
            "sk-bare-3"
        );
        assert_eq!(normalize_api_key("\"sk-only-quoted\""), "sk-only-quoted");
        // Does not strip mismatched quotes
        assert_eq!(normalize_api_key("\"sk-mismatch'"), "\"sk-mismatch'");

        let dir = std::env::temp_dir().join(format!(
            "focus-norm-key-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");

        let rel = save_peer_env_file_in(
            &dir,
            "NormHost",
            "  export API_SERVER_KEY=\"sk-clean-999\"  ",
            None,
        )
        .expect("normalized save");
        let written = std::fs::read_to_string(dir.join(&rel)).expect("read");
        assert_eq!(written, "API_SERVER_KEY=sk-clean-999\n");

        // Secret must never be echoed in error
        let err = save_peer_env_file_in(&dir, "NormHost", "secret-token with-space", None)
            .expect_err("must reject whitespace");
        assert!(!err.contains("secret-token"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn gateway_env_path_confinement_rejects_root_env_traversal_and_symlinks() {
        let dir = std::env::temp_dir().join(format!(
            "focus-gw-env-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("peers")).expect("peers dir");

        assert_eq!(validate_gateway_env_path_in(&dir, "").expect("empty ok"), "");
        assert_eq!(
            validate_gateway_env_path_in(&dir, "  peers/optiplex-1234.env  ").expect("peer ok"),
            "peers/optiplex-1234.env"
        );
        assert!(validate_gateway_env_path_in(&dir, ".env").is_err());
        assert!(validate_gateway_env_path_in(&dir, "profiles/frey/.env").is_err());
        assert!(validate_gateway_env_path_in(&dir, "peers/sub/optiplex.env").is_err());
        assert!(validate_gateway_env_path_in(&dir, "peers/../.env").is_err());
        assert!(validate_gateway_env_path_in(&dir, "peers/optiplex.txt").is_err());
        assert!(validate_gateway_env_path_in(&dir, "peers/.env").is_err());

        #[cfg(unix)]
        {
            let outside = dir.join("outside.env");
            std::fs::write(&outside, "API_SERVER_KEY=nope").expect("outside");
            let sym = dir.join("peers").join("sym.env");
            std::os::unix::fs::symlink(&outside, &sym).expect("symlink");
            assert!(validate_gateway_env_path_in(&dir, "peers/sym.env").is_err());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn checked_agent_identity_rejects_conflicting_profile_and_sanitizes_duplicate_error() {
        assert_eq!(
            resolve_checked_agent_identity(
                Some("http://192.0.2.10:8642/p/frey/v1"),
                Some("frey"),
            )
            .expect("matching"),
            Some(("http://192.0.2.10:8642".to_string(), "frey".to_string()))
        );
        assert_eq!(
            resolve_checked_agent_identity(
                Some("http://192.0.2.10:8642/p/frey/v1"),
                None,
            )
            .expect("url slug only"),
            Some(("http://192.0.2.10:8642".to_string(), "frey".to_string()))
        );
        assert!(resolve_checked_agent_identity(
            Some("http://192.0.2.10:8642/p/frey/v1"),
            Some("gabiru"),
        )
        .is_err());
        assert!(resolve_checked_agent_identity(
            Some("http://192.0.2.10:8642/p/frey/v1"),
            Some("default"),
        )
        .is_err());

        let existing = focus_core::AgentSummary {
            id: 42,
            name: "Frey\nLine2\r".to_string(),
            role: "Scout".to_string(),
            endpoint: Some("http://192.0.2.10:8642/p/frey/v1".to_string()),
            port: Some(8642),
            model: None,
            profile: Some("frey".to_string()),
            env_path: None,
            last_active: None,
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
            reasoning_effort: None,
            position: 1,
        };
        assert_eq!(duplicate_agent_error(&existing), "DUPLICATE_AGENT:42:Frey Line2 ");
    }
}

