use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;
use valdorian_desk::{Desk, Door, Paint, Room};
use crate::{diagnostics, mcp, HermesState, HostState};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub(crate) enum GlassDoor {
    Focus,
    Boards,
    Lyceum,
    Library,
    Chat,
    Calendar,
}

impl From<GlassDoor> for Door {
    fn from(door: GlassDoor) -> Self {
        match door {
            GlassDoor::Focus => Door::Focus,
            GlassDoor::Boards => Door::Boards,
            GlassDoor::Lyceum => Door::Lyceum,
            GlassDoor::Library => Door::Library,
            GlassDoor::Chat => Door::Chat,
            GlassDoor::Calendar => Door::Calendar,
        }
    }
}

impl From<Door> for GlassDoor {
    fn from(door: Door) -> Self {
        match door {
            Door::Focus => GlassDoor::Focus,
            Door::Boards => GlassDoor::Boards,
            Door::Lyceum => GlassDoor::Lyceum,
            Door::Library => GlassDoor::Library,
            Door::Chat => GlassDoor::Chat,
            Door::Calendar => GlassDoor::Calendar,
        }
    }
}

/// One door on Home, with the name the glass shows for it.
#[derive(Debug, Serialize)]
pub(crate) struct DoorButton {
    door: GlassDoor,
    name: &'static str,
}

/// What the glass shows. It carries no id and no coat.
#[derive(Debug, Serialize)]
#[serde(tag = "room")]
pub(crate) enum View {
    Home {
        name: &'static str,
        doors: Vec<DoorButton>,
    },
    Empty {
        name: &'static str,
    },
    Calendar {
        name: &'static str,
        piles: &'static [&'static str],
    },
}

impl View {
    pub(crate) fn of(desk: &Desk) -> Self {
        let name = desk.place().shown(Paint::Quiet);

        match desk.room() {
            Room::Home => View::Home {
                name,
                doors: desk
                    .doors()
                    .iter()
                    .map(|&door| DoorButton {
                        door: door.into(),
                        name: door.place().shown(Paint::Quiet),
                    })
                    .collect(),
            },
            Room::Empty => View::Empty { name },
            Room::Calendar => View::Calendar {
                name,
                piles: desk.room().piles(),
            },
        }
    }
}

const DESK_LOST: &str = "the desk cannot be reached";

/// The room that is open now.
#[tauri::command]
pub(crate) fn look(desk: tauri::State<'_, Mutex<Desk>>, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<View, &'static str> {
    app_lock.require_unlocked().map_err(|_| "App is locked")?;
    let desk = desk.lock().map_err(|_| DESK_LOST)?;
    Ok(View::of(&desk))
}

/// Clicks a door on the desk, then shows the room that opened.
#[tauri::command]
pub(crate) fn click(door: GlassDoor, desk: tauri::State<'_, Mutex<Desk>>, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<View, &'static str> {
    app_lock.require_unlocked().map_err(|_| "App is locked")?;
    let mut desk = desk.lock().map_err(|_| DESK_LOST)?;
    desk.click(door.into());
    Ok(View::of(&desk))
}

/// Returns the desk to Home, then shows it.
#[tauri::command]
pub(crate) fn home(desk: tauri::State<'_, Mutex<Desk>>, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<View, &'static str> {
    app_lock.require_unlocked().map_err(|_| "App is locked")?;
    let mut desk = desk.lock().map_err(|_| DESK_LOST)?;
    desk.home();
    Ok(View::of(&desk))
}



#[derive(Serialize)]
pub(crate) struct UpdateOffer {
    version: String,
    notes: Option<String>,
}

fn explain_update(err: &str) -> String {
    let lower = err.to_lowercase();
    if lower.contains("connection")
        || lower.contains("refused")
        || lower.contains("dns")
        || lower.contains("timed out")
        || lower.contains("network")
        || lower.contains("os error")
        || lower.contains("sending request")
        || lower.contains("failed to fetch")
    {
        return "Could not reach the update server.".to_string();
    }
    if err.chars().count() > 180 {
        return "Could not reach the update server.".to_string();
    }
    err.to_string()
}

fn is_private_updater_host(parsed: &reqwest::Url) -> bool {
    match parsed.host() {
        Some(url::Host::Domain(domain)) => {
            let lower = domain.trim_end_matches('.').to_ascii_lowercase();
            lower == "localhost"
        }
        Some(url::Host::Ipv4(v4)) => {
            let octets = v4.octets();
            let is_cgnat = octets[0] == 100 && (octets[1] & 0b1100_0000) == 64;
            v4.is_loopback() || v4.is_private() || is_cgnat
        }
        Some(url::Host::Ipv6(v6)) => v6.is_loopback(),
        None => false,
    }
}

fn read_forgejo_updater_token(parsed: &reqwest::Url) -> Option<String> {
    if !is_private_updater_host(parsed) {
        return None;
    }
    let token_path = std::env::var("FORGEJO_TOKEN_FILE")
        .ok()
        .map(PathBuf::from)
        .or_else(|| std::env::var("HOME").ok().map(|h| PathBuf::from(h).join(".config/forgejo/token")))?;
    let token = std::fs::read_to_string(token_path).ok()?;
    let trimmed = token.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Enforce strict transport policy for updater endpoints and asset download URLs:
/// public hosts MUST use `https://`; plain `http://` is permitted only for private
/// LAN (RFC 1918), Tailscale/NetBird CGNAT (RFC 6598), and loopback hosts (binaries are
/// always verified against the baked-in Ed25519 signing public key regardless).
fn validate_updater_transport(parsed: &reqwest::Url) -> Result<(), String> {
    if parsed.scheme() == "https"
        || (parsed.scheme() == "http" && is_private_updater_host(parsed))
    {
        Ok(())
    } else {
        Err("Public update addresses must use https://.".to_string())
    }
}

/// When a user fetches a self-hosted Forgejo/Gitea manifest over a mesh VPN (e.g. NetBird
/// or Tailscale `100.x.y.z`), the server's `ROOT_URL` often embeds its home LAN IP in
/// `browser_download_url` and `latest.json`'s `url` field. When both the requested manifest
/// URL and the returned private download URL are private hosts, keep the download on the
/// exact reachable origin the user configured so off-LAN mesh updates succeed cleanly.
fn rewrite_private_origin(
    manifest_origin: &reqwest::Url,
    target: &reqwest::Url,
) -> reqwest::Url {
    if !is_private_updater_host(manifest_origin) || !is_private_updater_host(target) {
        return target.clone();
    }
    let mut rewritten = target.clone();
    let _ = rewritten.set_scheme(manifest_origin.scheme());
    if let Some(host) = manifest_origin.host_str() {
        let _ = rewritten.set_host(Some(host));
    }
    let _ = rewritten.set_port(manifest_origin.port());
    rewritten
}

async fn resolve_update_endpoint(
    url: &str,
) -> Result<(reqwest::Url, reqwest::Url, Option<String>), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("No update source set.".to_string());
    }
    let parsed =
        reqwest::Url::parse(trimmed).map_err(|_| "The update address is not a URL.".to_string())?;
    validate_updater_transport(&parsed)?;
    let token = read_forgejo_updater_token(&parsed);

    // Forgejo's /releases/latest/download/<asset> web redirect does not accept API tokens on
    // private instances; resolve the latest release's asset URL via /api/v1/repos/<o>/<r>/releases/latest.
    let path = parsed.path();
    if let Some((repo_prefix, asset_name)) = path.split_once("/releases/latest/download/") {
        let repo_path = repo_prefix.trim_matches('/');
        if !repo_path.is_empty() && !asset_name.is_empty() {
            let mut api_url = parsed.clone();
            api_url.set_path(&format!("/api/v1/repos/{repo_path}/releases/latest"));
            api_url.set_query(None);
            let client = reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .map_err(|err| explain_update(&err.to_string()))?;
            let mut req = client.get(api_url);
            if let Some(ref tok) = token {
                req = req.header("Authorization", format!("token {tok}"));
            }
            let resp = req
                .send()
                .await
                .map_err(|err| explain_update(&err.to_string()))?;
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
                        if let Some(download_url) = assets.iter().find_map(|asset| {
                            let name = asset.get("name").and_then(|v| v.as_str())?;
                            if name == asset_name {
                                asset.get("browser_download_url").and_then(|v| v.as_str())
                            } else {
                                None
                            }
                        }) {
                            if let Ok(raw_resolved) = reqwest::Url::parse(download_url) {
                                let resolved = rewrite_private_origin(&parsed, &raw_resolved);
                                if validate_updater_transport(&resolved).is_ok() {
                                    let same_origin = resolved.scheme() == parsed.scheme()
                                        && resolved.host_str() == parsed.host_str()
                                        && resolved.port_or_known_default()
                                            == parsed.port_or_known_default();
                                    let resolved_token = if same_origin { token } else { None };
                                    return Ok((parsed, resolved, resolved_token));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Ok((parsed.clone(), parsed, token))
}

async fn updater_at(
    app: &tauri::AppHandle,
    url: &str,
) -> Result<(tauri_plugin_updater::Updater, reqwest::Url), String> {
    let (origin, parsed, token) = resolve_update_endpoint(url).await?;
    let mut builder = app
        .updater_builder()
        .endpoints(vec![parsed])
        .map_err(|err| explain_update(&err.to_string()))?;
    if let Some(tok) = token {
        builder = builder
            .header("Authorization", format!("token {tok}"))
            .map_err(|err| explain_update(&err.to_string()))?;
    }
    let updater = builder
        .build()
        .map_err(|err| explain_update(&err.to_string()))?;
    Ok((updater, origin))
}

async fn offer_update(app: tauri::AppHandle, url: String) -> Result<Option<UpdateOffer>, String> {
    if url.trim().is_empty() {
        return Err("No update source set.".to_string());
    }
    let (updater, _origin) = updater_at(&app, &url).await?;
    match updater
        .check()
        .await
        .map_err(|err| explain_update(&err.to_string()))?
    {
        None => Ok(None),
        Some(update) => Ok(Some(UpdateOffer {
            version: update.version,
            notes: update.body,
        })),
    }
}

pub(crate) const FORGEJO_LATEST_URL: &str =
    "https://github.com/SenjuSama2012/valdorian-desk/releases/latest/download/latest.json";
const UPDATE_URL_ENV: &str = "VALDORIAN_UPDATE_URL";

pub(crate) fn resolve_default_update_url(env_override: Option<&str>) -> String {
    env_override
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(FORGEJO_LATEST_URL)
        .to_string()
}

#[derive(Debug, Clone, serde::Serialize)]
pub(crate) struct UpdateStatusInfo {
    version: String,
    default_url: String,
    appimage_path: Option<String>,
    rollback_available: bool,
}

pub(crate) fn current_appimage_path() -> Option<PathBuf> {
    std::env::var("APPIMAGE")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

fn rollback_path_for(appimage: &Path) -> PathBuf {
    let mut name = appimage.as_os_str().to_os_string();
    name.push(".prev");
    PathBuf::from(name)
}

pub(crate) fn backup_appimage_before_update(appimage: &Path) -> Result<PathBuf, String> {
    if !appimage.exists() {
        return Err(format!("Current AppImage not found at {}", appimage.display()));
    }
    let backup = rollback_path_for(appimage);
    std::fs::copy(appimage, &backup)
        .map_err(|err| format!("Could not save rollback backup: {err}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(appimage) {
            let _ = std::fs::set_permissions(&backup, std::fs::Permissions::from_mode(meta.permissions().mode()));
        }
    }
    Ok(backup)
}

pub(crate) fn restore_appimage_rollback(appimage: &Path) -> Result<(), String> {
    let backup = rollback_path_for(appimage);
    if !backup.exists() {
        return Err("No previous AppImage backup (.prev) is available for rollback.".to_string());
    }
    let staged = appimage.with_extension("AppImage.rollback");
    std::fs::copy(&backup, &staged)
        .map_err(|err| format!("Could not stage rollback image: {err}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(&backup) {
            let _ = std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(meta.permissions().mode()));
        }
    }
    std::fs::rename(&staged, appimage)
        .map_err(|err| format!("Could not restore previous AppImage: {err}"))?;
    Ok(())
}

#[derive(Debug, Clone, serde::Serialize)]
struct UpdateProgressEvent {
    stage: String,
    downloaded: u64,
    total: Option<u64>,
}

async fn download_update(
    app: tauri::AppHandle,
    log: &diagnostics::DiagnosticsLog,
    url: String,
) -> Result<(), String> {
    let _ = app.emit(
        "desk://update-progress",
        UpdateProgressEvent {
            stage: "checking".to_string(),
            downloaded: 0,
            total: None,
        },
    );
    let (updater, manifest_origin) = updater_at(&app, &url).await?;
    let Some(mut update) = updater
        .check()
        .await
        .map_err(|err| explain_update(&err.to_string()))?
    else {
        return Err("You're on the latest version.".to_string());
    };
    update.download_url = rewrite_private_origin(&manifest_origin, &update.download_url);
    validate_updater_transport(&update.download_url)?;
    if let Some(appimage) = current_appimage_path() {
        let _ = app.emit(
            "desk://update-progress",
            UpdateProgressEvent {
                stage: "backup".to_string(),
                downloaded: 0,
                total: None,
            },
        );
        let backup = backup_appimage_before_update(&appimage)?;
        log.record(
            "INFO",
            "updater",
            &format!("Saved rollback backup to {}", backup.display()),
        );
    }
    log.record(
        "INFO",
        "updater",
        &format!("Installing Valdorian Desk {}", update.version),
    );
    let app_for_chunk = app.clone();
    let app_for_finish = app.clone();
    let downloaded_total = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let last_emitted = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let downloaded_finish = downloaded_total.clone();
    update
        .download_and_install(
            move |chunk_len, content_len| {
                let next = downloaded_total
                    .fetch_add(chunk_len as u64, std::sync::atomic::Ordering::Relaxed)
                    + chunk_len as u64;
                let prev = last_emitted.load(std::sync::atomic::Ordering::Relaxed);
                let is_done = content_len.map(|t| next >= t).unwrap_or(false);
                if next.saturating_sub(prev) >= 262_144 || prev == 0 || is_done {
                    last_emitted.store(next, std::sync::atomic::Ordering::Relaxed);
                    let _ = app_for_chunk.emit(
                        "desk://update-progress",
                        UpdateProgressEvent {
                            stage: "downloading".to_string(),
                            downloaded: next,
                            total: content_len,
                        },
                    );
                }
            },
            move || {
                let final_bytes =
                    downloaded_finish.load(std::sync::atomic::Ordering::Relaxed);
                let _ = app_for_finish.emit(
                    "desk://update-progress",
                    UpdateProgressEvent {
                        stage: "installing".to_string(),
                        downloaded: final_bytes,
                        total: Some(final_bytes),
                    },
                );
            },
        )
        .await
        .map_err(|err| {
            let msg = explain_update(&err.to_string());
            log.record("ERROR", "updater", &msg);
            msg
        })?;
    app.restart();
}

#[tauri::command]
pub(crate) fn update_status(
    app: tauri::AppHandle,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<UpdateStatusInfo, String> {
    app_lock.require_unlocked()?;
    let appimage = current_appimage_path();
    let rollback_available = appimage
        .as_deref()
        .map(|path| rollback_path_for(path).exists())
        .unwrap_or(false);
    let env_override = std::env::var(UPDATE_URL_ENV).ok();
    Ok(UpdateStatusInfo {
        version: app.package_info().version.to_string(),
        default_url: resolve_default_update_url(env_override.as_deref()),
        appimage_path: appimage.map(|path| path.display().to_string()),
        rollback_available,
    })
}

#[tauri::command]
pub(crate) async fn check_for_update(
    app: tauri::AppHandle,
    url: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Option<UpdateOffer>, String> {
    app_lock.require_unlocked()?;
    offer_update(app, url).await
}

#[tauri::command]
pub(crate) async fn install_update(
    app: tauri::AppHandle,
    diag: tauri::State<'_, diagnostics::DiagnosticsLog>,
    url: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    download_update(app, diag.inner(), url).await
}

#[tauri::command]
pub(crate) fn rollback_update(
    app: tauri::AppHandle,
    diag: tauri::State<'_, diagnostics::DiagnosticsLog>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let appimage = current_appimage_path()
        .ok_or_else(|| "Rollback is only available when running from an installed AppImage.".to_string())?;
    restore_appimage_rollback(&appimage)?;
    diag.record(
        "WARN",
        "updater",
        &format!("Rolled back {} from .prev backup; restarting", appimage.display()),
    );
    app.restart();
}


#[tauri::command]
pub(crate) async fn mcp_approve(
    proposals: tauri::State<'_, mcp::ProposalEngine>,
    hermes: tauri::State<'_, HermesState>,
    proposal_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<serde_json::Value, String> {
    app_lock.require_unlocked()?;
    let gateway = hermes.maybe_port()?;
    proposals.approve(&proposal_id, gateway).await
}

#[tauri::command]
pub(crate) fn mcp_deny(
    proposals: tauri::State<'_, mcp::ProposalEngine>,
    proposal_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<serde_json::Value, String> {
    app_lock.require_unlocked()?;
    proposals.deny(&proposal_id)
}

#[tauri::command]
pub(crate) fn desk_settings(state: tauri::State<'_, HostState>) -> Result<focus_core::DeskSettings, String> {
    state.with_store(|store| store.desk_settings())
}

#[tauri::command]
pub(crate) fn set_desk_settings(
    state: tauri::State<'_, HostState>,
    mcp_port: i64,
    netbird_bind_ip: Option<String>,
) -> Result<focus_core::DeskSettings, String> {
    state.with_store(|store| store.set_desk_settings(mcp_port, netbird_bind_ip.as_deref()))
}

#[tauri::command]
pub(crate) async fn rebind_mcp_listener(app: tauri::AppHandle, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<(), String> {
    app_lock.require_unlocked()?;
    mcp::rebind(&app).await
}

#[tauri::command]
pub(crate) fn mcp_listener_error(
    runtime: tauri::State<'_, mcp::McpRuntime>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Option<String>, String> {
    app_lock.require_unlocked()?;
    Ok(runtime.peek_error())
}

#[tauri::command]
pub(crate) fn detect_mesh_bind_ips(
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<String>, String> {
    app_lock.require_unlocked()?;
    Ok(mcp::detect_local_mesh_ips())
}

#[tauri::command]
pub(crate) fn connect_local_hermes_mcp(port: i64, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<String, String> {
    app_lock.require_unlocked()?;
    mcp::connect_local_hermes_mcp(port)
}

#[tauri::command]
pub(crate) fn read_mcp_token_for_copy(
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    mcp::read_mcp_token_for_copy()
}

#[tauri::command]
pub(crate) fn create_mcp_pairing_code(
    runtime: tauri::State<'_, mcp::McpRuntime>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<mcp::PairingCodeResponse, String> {
    app_lock.require_unlocked()?;
    Ok(runtime.issue_pairing_code())
}


#[tauri::command]
pub(crate) fn log_frontend_error(
    log: tauri::State<'_, diagnostics::DiagnosticsLog>,
    level: String,
    source: String,
    message: String,
    stack: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let combined = match stack.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(trace) => format!("{message} | stack: {}", trace.replace('\n', " ↳ ")),
        None => message,
    };
    log.record(&level, &source, &combined);
    Ok(())
}

#[tauri::command]
pub(crate) fn read_desk_logs(
    log: tauri::State<'_, diagnostics::DiagnosticsLog>,
    tail_lines: Option<usize>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<String>, String> {
    app_lock.require_unlocked()?;
    log.tail(tail_lines.unwrap_or(200))
}

#[tauri::command]
pub(crate) fn clear_desk_logs(log: tauri::State<'_, diagnostics::DiagnosticsLog>, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<(), String> {
    app_lock.require_unlocked()?;
    log.clear()
}

#[tauri::command]
pub(crate) fn desk_log_path(
    log: tauri::State<'_, diagnostics::DiagnosticsLog>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    Ok(log.path_string())
}

#[tauri::command]
pub(crate) fn mcp_trust_get_policy(
    trust: tauri::State<'_, std::sync::Arc<mcp::McpTrustStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<mcp::McpTrustPolicyView, String> {
    app_lock.require_unlocked()?;
    trust.policy_view()
}

#[tauri::command]
pub(crate) fn mcp_trust_set_global_tier(
    trust: tauri::State<'_, std::sync::Arc<mcp::McpTrustStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    tier: mcp::McpTrustTier,
) -> Result<mcp::McpTrustPolicyView, String> {
    app_lock.require_unlocked()?;
    trust.set_global_tier(tier)
}

#[tauri::command]
pub(crate) fn mcp_trust_create_agent_token(
    state: tauri::State<'_, HostState>,
    trust: tauri::State<'_, std::sync::Arc<mcp::McpTrustStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    agent_id: i64,
    tier: mcp::McpTrustTier,
) -> Result<mcp::CreatedAgentToken, String> {
    app_lock.require_unlocked()?;
    let exists = state.with_store(|store| {
        Ok(store.list_agents()?.iter().any(|agent| agent.id == agent_id))
    })?;
    if !exists {
        return Err(format!("No agent with id {agent_id}"));
    }
    trust.create_agent_token(agent_id, tier)
}

#[tauri::command]
pub(crate) fn mcp_trust_revoke_agent_token(
    trust: tauri::State<'_, std::sync::Arc<mcp::McpTrustStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    agent_id: i64,
) -> Result<bool, String> {
    app_lock.require_unlocked()?;
    trust.revoke_agent_token(agent_id)
}

const DISABLE_DMABUF_FILENAME: &str = "disable_dmabuf";
const DICTATION_CANDIDATES: &[&str] = &["superwhisper", "voxtype"];
const MAX_DICTATION_PATH_DIRS: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct DictationStatusDto {
    pub(crate) detected_tool: Option<&'static str>,
    pub(crate) candidates_checked: Vec<&'static str>,
}

pub(crate) fn read_linux_compat_mode(app_data_dir: &Path) -> Result<bool, String> {
    match std::fs::symlink_metadata(app_data_dir) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir() => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        _ => return Err("Could not read Linux compatibility mode.".to_string()),
    }
    let flag_path = app_data_dir.join(DISABLE_DMABUF_FILENAME);
    match std::fs::symlink_metadata(&flag_path) {
        Ok(meta) => Ok(!meta.file_type().is_symlink() && meta.is_file()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(_) => Err("Could not read Linux compatibility mode.".to_string()),
    }
}

pub(crate) fn write_linux_compat_mode(app_data_dir: &Path, enabled: bool) -> Result<bool, String> {
    const GENERIC_ERR: &str = "Could not update Linux compatibility mode.";
    if std::fs::symlink_metadata(app_data_dir).is_err() {
        std::fs::create_dir_all(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    }
    let dir_meta =
        std::fs::symlink_metadata(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err(GENERIC_ERR.to_string());
    }

    let flag_path = app_data_dir.join(DISABLE_DMABUF_FILENAME);
    if let Ok(meta) = std::fs::symlink_metadata(&flag_path) {
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(GENERIC_ERR.to_string());
        }
    }

    if enabled {
        let suffix = uuid::Uuid::new_v4().simple().to_string();
        let tmp_path = app_data_dir.join(format!(".{DISABLE_DMABUF_FILENAME}-{suffix}.tmp"));
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts.open(&tmp_path).map_err(|_| GENERIC_ERR.to_string())?;
        let write_res = (|| -> Result<(), String> {
            file.write_all(b"1\n").map_err(|_| GENERIC_ERR.to_string())?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                file.set_permissions(std::fs::Permissions::from_mode(0o600))
                    .map_err(|_| GENERIC_ERR.to_string())?;
            }
            file.sync_all().map_err(|_| GENERIC_ERR.to_string())?;
            Ok(())
        })();
        drop(file);
        if let Err(err) = write_res {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(err);
        }
        if std::fs::rename(&tmp_path, &flag_path).is_err() {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(GENERIC_ERR.to_string());
        }
        Ok(true)
    } else {
        match std::fs::symlink_metadata(&flag_path) {
            Ok(meta) if !meta.file_type().is_symlink() && meta.is_file() => {
                std::fs::remove_file(&flag_path).map_err(|_| GENERIC_ERR.to_string())?;
                Ok(false)
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
            _ => Err(GENERIC_ERR.to_string()),
        }
    }
}

pub(crate) fn clamp_app_zoom(factor: f64) -> Result<f64, String> {
    if !factor.is_finite() {
        return Err("Zoom factor must be a finite number.".to_string());
    }
    Ok(factor.clamp(0.80, 1.50))
}

fn is_executable_regular_file(candidate: &Path) -> bool {
    if std::fs::symlink_metadata(candidate).is_err() {
        return false;
    }
    let Ok(resolved) = std::fs::canonicalize(candidate) else {
        return false;
    };
    let Ok(meta) = std::fs::metadata(&resolved) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        (meta.permissions().mode() & 0o111) != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub(crate) fn detect_dictation_in_path(path_env: Option<&std::ffi::OsStr>) -> DictationStatusDto {
    let mut safe_dirs: Vec<PathBuf> = Vec::new();
    if let Some(raw) = path_env {
        for dir in std::env::split_paths(raw).take(MAX_DICTATION_PATH_DIRS) {
            if dir.as_os_str().is_empty()
                || !dir.is_absolute()
                || dir
                    .components()
                    .any(|comp| matches!(comp, std::path::Component::ParentDir))
            {
                continue;
            }
            safe_dirs.push(dir);
        }
    }

    let mut detected_tool: Option<&'static str> = None;
    'outer: for &tool in DICTATION_CANDIDATES {
        for dir in &safe_dirs {
            let candidate = dir.join(tool);
            if is_executable_regular_file(&candidate) {
                detected_tool = Some(tool);
                break 'outer;
            }
        }
    }

    DictationStatusDto {
        detected_tool,
        candidates_checked: DICTATION_CANDIDATES.to_vec(),
    }
}

#[tauri::command]
pub(crate) fn get_linux_compat_mode(
    app: tauri::AppHandle,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<bool, String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    read_linux_compat_mode(&app_data_dir)
}

#[tauri::command]
pub(crate) fn set_linux_compat_mode(
    app: tauri::AppHandle,
    enabled: bool,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<bool, String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    write_linux_compat_mode(&app_data_dir, enabled)
}

#[tauri::command]
pub(crate) fn set_app_zoom(
    app: tauri::AppHandle,
    factor: f64,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<f64, String> {
    app_lock.require_unlocked()?;
    let clamped = clamp_app_zoom(factor)?;
    let main_wv = app
        .get_webview("main")
        .ok_or_else(|| "Main window is unavailable.".to_string())?;
    main_wv
        .set_zoom(clamped)
        .map_err(|_| "Could not update window zoom.".to_string())?;
    Ok(clamped)
}

#[tauri::command]
pub(crate) async fn detect_dictation_companion(
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<DictationStatusDto, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(|| {
        detect_dictation_in_path(std::env::var_os("PATH").as_deref())
    })
    .await
    .map_err(|_| "Could not check dictation tools.".to_string())
}

#[cfg(test)]
mod updater_transport_tests {
    use std::net::Ipv4Addr;

    use super::{rewrite_private_origin, validate_updater_transport};

    #[test]
    fn transport_policy_requires_https_for_public_and_allows_private_http() {
        let lan_ip = Ipv4Addr::new(192, 168, 1, 50);
        let mesh_ip = Ipv4Addr::new(100, 64, 0, 10);
        let public_https = reqwest::Url::parse(
            "https://github.com/example/valdorian-desk/releases/latest/download/latest.json",
        )
        .expect("valid url");
        let public_http = reqwest::Url::parse(
            "http://example.com/valdorian-desk/releases/latest/download/latest.json",
        )
        .expect("valid url");
        let lan_http = reqwest::Url::parse(&format!(
            "http://{lan_ip}:3000/owner/valdorian-desk/releases/latest/download/latest.json"
        ))
        .expect("valid url");
        let mesh_http = reqwest::Url::parse(&format!(
            "http://{mesh_ip}:3000/owner/valdorian-desk/releases/latest/download/latest.json"
        ))
        .expect("valid url");

        assert!(validate_updater_transport(&public_https).is_ok());
        assert!(validate_updater_transport(&public_http).is_err());
        assert!(validate_updater_transport(&lan_http).is_ok());
        assert!(validate_updater_transport(&mesh_http).is_ok());
    }

    #[test]
    fn private_mesh_origin_rewrites_private_lan_asset_but_never_public_urls() {
        let lan_ip = Ipv4Addr::new(192, 168, 1, 50);
        let mesh_ip = Ipv4Addr::new(100, 64, 0, 10);
        let mesh_manifest = reqwest::Url::parse(&format!(
            "http://{mesh_ip}:3000/owner/valdorian-desk/releases/latest/download/latest.json"
        ))
        .expect("valid url");
        let lan_asset = reqwest::Url::parse(&format!(
            "http://{lan_ip}:3000/owner/valdorian-desk/releases/download/v0.3.0/app.AppImage"
        ))
        .expect("valid url");
        let rewritten = rewrite_private_origin(&mesh_manifest, &lan_asset);
        assert_eq!(
            rewritten.as_str(),
            format!(
                "http://{mesh_ip}:3000/owner/valdorian-desk/releases/download/v0.3.0/app.AppImage"
            )
        );

        let public_asset = reqwest::Url::parse(
            "https://github.com/example/valdorian-desk/releases/download/v0.3.0/app.AppImage",
        )
        .expect("valid url");
        let untouched = rewrite_private_origin(&mesh_manifest, &public_asset);
        assert_eq!(untouched.as_str(), public_asset.as_str());
    }

    #[test]
    fn linux_compat_mode_atomic_write_delete_and_symlink_rejection() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-compat-mode-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).expect("mkdir");

        assert!(!super::read_linux_compat_mode(&dir).expect("read false"));
        assert!(super::write_linux_compat_mode(&dir, true).expect("enable"));
        assert!(super::read_linux_compat_mode(&dir).expect("read true"));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join(super::DISABLE_DMABUF_FILENAME))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        assert!(!super::write_linux_compat_mode(&dir, false).expect("disable"));
        assert!(!super::read_linux_compat_mode(&dir).expect("read false again"));
        // Disabling when already absent is idempotent
        assert!(!super::write_linux_compat_mode(&dir, false).expect("disable again"));

        #[cfg(unix)]
        {
            let target = dir.join("decoy");
            std::fs::write(&target, b"1").expect("decoy");
            std::os::unix::fs::symlink(&target, dir.join(super::DISABLE_DMABUF_FILENAME))
                .expect("symlink");
            assert!(super::write_linux_compat_mode(&dir, true).is_err());
            assert!(super::write_linux_compat_mode(&dir, false).is_err());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn clamp_app_zoom_rejects_non_finite_before_clamping() {
        assert!(super::clamp_app_zoom(f64::NAN).is_err());
        assert!(super::clamp_app_zoom(f64::INFINITY).is_err());
        assert!(super::clamp_app_zoom(f64::NEG_INFINITY).is_err());
        assert_eq!(super::clamp_app_zoom(0.50).expect("min"), 0.80);
        assert_eq!(super::clamp_app_zoom(1.15).expect("mid"), 1.15);
        assert_eq!(super::clamp_app_zoom(2.25).expect("max"), 1.50);
    }

    #[test]
    fn detect_dictation_filters_relative_parent_non_exec_and_caps_64_dirs() {
        let root = std::env::temp_dir().join(format!(
            "valdorian-dictation-path-{}",
            uuid::Uuid::new_v4()
        ));
        let bin_valid = root.join("bin_valid");
        let bin_nonexec = root.join("bin_nonexec");
        let bin_late = root.join("bin_late");
        std::fs::create_dir_all(&bin_valid).expect("mkdir valid");
        std::fs::create_dir_all(&bin_nonexec).expect("mkdir nonexec");
        std::fs::create_dir_all(&bin_late).expect("mkdir late");

        // Non-executable file is ignored on Unix
        let nonexec_file = bin_nonexec.join("superwhisper");
        std::fs::write(&nonexec_file, b"#!/bin/sh\n").expect("write nonexec");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&nonexec_file, std::fs::Permissions::from_mode(0o644))
                .expect("chmod 644");
        }

        // Valid executable in bin_valid
        let exec_vox = bin_valid.join("voxtype");
        std::fs::write(&exec_vox, b"#!/bin/sh\n").expect("write voxtype");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&exec_vox, std::fs::Permissions::from_mode(0o755))
                .expect("chmod 755");
        }

        // Executable placed after 64 entries must not be scanned
        let exec_late = bin_late.join("superwhisper");
        std::fs::write(&exec_late, b"#!/bin/sh\n").expect("write late");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&exec_late, std::fs::Permissions::from_mode(0o755))
                .expect("chmod 755");
        }

        // Relative and ParentDir entries are skipped; non-exec is skipped; valid exec is detected
        let parent_dir_path = root.join("sub").join("..").join("bin_late");
        let joined = std::env::join_paths([
            std::path::PathBuf::from(""),
            std::path::PathBuf::from("relative/bin"),
            parent_dir_path,
            bin_nonexec.clone(),
            bin_valid.clone(),
        ])
        .expect("join paths");
        let status = super::detect_dictation_in_path(Some(joined.as_os_str()));
        assert_eq!(status.candidates_checked, vec!["superwhisper", "voxtype"]);
        #[cfg(unix)]
        assert_eq!(status.detected_tool, Some("voxtype"));

        // Cap at 64 PATH entries: entry #65 (bin_late) is ignored
        let mut many_dirs: Vec<std::path::PathBuf> = (0..64)
            .map(|i| root.join(format!("empty-{i}")))
            .collect();
        many_dirs.push(bin_late.clone());
        let capped_path = std::env::join_paths(many_dirs).expect("join many");
        let capped_status = super::detect_dictation_in_path(Some(capped_path.as_os_str()));
        assert_eq!(capped_status.detected_tool, None);

        let _ = std::fs::remove_dir_all(&root);
    }
}

