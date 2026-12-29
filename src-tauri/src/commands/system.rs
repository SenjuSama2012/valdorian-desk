use std::fs::OpenOptions;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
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



#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum UpdateChannel {
    Stable,
    Nightly,
}

#[derive(Debug, Serialize, Deserialize)]
struct UpdateChannelFile {
    channel: UpdateChannel,
}

const UPDATE_CHANNEL_FILENAME: &str = "update_channel.json";
const MAX_UPDATE_CHANNEL_BYTES: usize = 1024;
const MAX_FORGEJO_API_BYTES: usize = 256 * 1024;
const FORGEJO_API_TIMEOUT_SECS: u64 = 15;

pub(crate) fn read_update_channel(app_data_dir: &Path) -> Result<UpdateChannel, String> {
    match std::fs::symlink_metadata(app_data_dir) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(UpdateChannel::Stable),
        _ => return Err("Refusing to read update channel from symlinked directory.".to_string()),
    }
    let path = app_data_dir.join(UPDATE_CHANNEL_FILENAME);
    #[cfg(not(unix))]
    {
        match std::fs::symlink_metadata(&path) {
            Ok(meta) if !meta.file_type().is_symlink() && meta.is_file() => {}
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(UpdateChannel::Stable),
            _ => return Err("Refusing to read symlinked update channel.".to_string()),
        }
    }
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let flag = crate::mcp::trust::unix_o_nofollow_flag();
        if flag != 0 {
            opts.custom_flags(flag);
        }
    }
    let file = match opts.open(&path) {
        Ok(file) => file,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(UpdateChannel::Stable),
        Err(_) => return Err("Refusing to read symlinked or inaccessible update channel.".to_string()),
    };
    let meta = file
        .metadata()
        .map_err(|_| "Could not inspect update channel file.".to_string())?;
    if !meta.is_file() {
        return Err("Refusing to read non-regular update channel file.".to_string());
    }
    let mut buf = Vec::new();
    file.take((MAX_UPDATE_CHANNEL_BYTES as u64) + 1)
        .read_to_end(&mut buf)
        .map_err(|_| "Could not read update channel file.".to_string())?;
    if buf.len() > MAX_UPDATE_CHANNEL_BYTES {
        return Err("Update channel file exceeds maximum size.".to_string());
    }
    match serde_json::from_slice::<UpdateChannelFile>(&buf) {
        Ok(parsed) => Ok(parsed.channel),
        Err(_) => Ok(UpdateChannel::Stable),
    }
}

pub(crate) fn write_update_channel(
    app_data_dir: &Path,
    channel: UpdateChannel,
) -> Result<UpdateChannel, String> {
    const GENERIC_ERR: &str = "Could not save update channel.";
    if std::fs::symlink_metadata(app_data_dir).is_err() {
        std::fs::create_dir_all(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    }
    let dir_meta =
        std::fs::symlink_metadata(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err(GENERIC_ERR.to_string());
    }
    let path = app_data_dir.join(UPDATE_CHANNEL_FILENAME);
    if let Ok(meta) = std::fs::symlink_metadata(&path) {
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(GENERIC_ERR.to_string());
        }
    }
    let payload = serde_json::to_vec(&UpdateChannelFile { channel })
        .map_err(|_| GENERIC_ERR.to_string())?;
    let suffix = uuid::Uuid::new_v4().simple().to_string();
    let tmp_path = app_data_dir.join(format!(".{UPDATE_CHANNEL_FILENAME}-{suffix}.tmp"));
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&tmp_path).map_err(|_| GENERIC_ERR.to_string())?;
    let write_res = (|| -> Result<(), String> {
        file.write_all(&payload).map_err(|_| GENERIC_ERR.to_string())?;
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
    if std::fs::rename(&tmp_path, &path).is_err() {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(GENERIC_ERR.to_string());
    }
    Ok(channel)
}

#[derive(Serialize)]
pub(crate) struct UpdateOffer {
    version: String,
    notes: Option<String>,
    channel: UpdateChannel,
    is_downgrade: bool,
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

pub(crate) fn is_valid_forgejo_segment(segment: &str) -> bool {
    !segment.is_empty()
        && segment.len() <= 128
        && segment != "."
        && segment != ".."
        && segment
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub(crate) fn parse_forgejo_release_api_path(path: &str) -> Option<(String, String)> {
    if let Some((repo_prefix, asset_name)) = path.split_once("/releases/latest/download/") {
        let mut repo_parts = repo_prefix.trim_matches('/').split('/');
        let owner = repo_parts.next()?;
        let repo = repo_parts.next()?;
        if repo_parts.next().is_some() {
            return None;
        }
        if is_valid_forgejo_segment(owner)
            && is_valid_forgejo_segment(repo)
            && is_valid_forgejo_segment(asset_name)
        {
            return Some((
                format!("/api/v1/repos/{owner}/{repo}/releases/latest"),
                asset_name.to_string(),
            ));
        }
        return None;
    }

    if let Some((repo_prefix, rest)) = path.split_once("/releases/download/") {
        let (tag, asset_name) = rest.split_once('/')?;
        let mut repo_parts = repo_prefix.trim_matches('/').split('/');
        let owner = repo_parts.next()?;
        let repo = repo_parts.next()?;
        if repo_parts.next().is_some() {
            return None;
        }
        if is_valid_forgejo_segment(owner)
            && is_valid_forgejo_segment(repo)
            && is_valid_forgejo_segment(tag)
            && is_valid_forgejo_segment(asset_name)
        {
            return Some((
                format!("/api/v1/repos/{owner}/{repo}/releases/tags/{tag}"),
                asset_name.to_string(),
            ));
        }
        return None;
    }

    None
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

    // Forgejo's /releases/latest/download/<asset> and /releases/download/<tag>/<asset> web
    // redirects do not accept API tokens on private instances; resolve the asset URL via the
    // Forgejo REST API only for private hosts or when an API token is configured.
    if is_private_updater_host(&parsed) || token.is_some() {
        let path = parsed.path();
        let looks_like_release_download =
            path.contains("/releases/latest/download/") || path.contains("/releases/download/");
        if let Some((api_path, asset_name)) = parse_forgejo_release_api_path(path) {
            let mut api_url = parsed.clone();
            api_url.set_path(&api_path);
            api_url.set_query(None);
            let client = reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(std::time::Duration::from_secs(FORGEJO_API_TIMEOUT_SECS))
                .build()
                .map_err(|err| explain_update(&err.to_string()))?;
            let mut req = client.get(api_url);
            if let Some(ref tok) = token {
                req = req.header("Authorization", format!("token {tok}"));
            }
            let mut resp = req
                .send()
                .await
                .map_err(|err| explain_update(&err.to_string()))?;
            if resp.status().is_success() {
                let mut body = Vec::new();
                let mut oversized = false;
                while let Some(chunk) = resp
                    .chunk()
                    .await
                    .map_err(|err| explain_update(&err.to_string()))?
                {
                    if body.len().saturating_add(chunk.len()) > MAX_FORGEJO_API_BYTES {
                        oversized = true;
                        break;
                    }
                    body.extend_from_slice(&chunk);
                }
                if !oversized {
                    if let Ok(json) = serde_json::from_slice::<serde_json::Value>(&body) {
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
            if token.is_some() {
                return Err(
                    "Could not resolve release asset from the authenticated update server."
                        .to_string(),
                );
            }
        } else if looks_like_release_download && token.is_some() {
            return Err("Invalid release asset path in update URL.".to_string());
        }
    }

    Ok((parsed.clone(), parsed, token))
}

pub(crate) fn evaluate_channel_update(
    channel: UpdateChannel,
    current_is_pre: bool,
    release_is_pre: bool,
    ordering: std::cmp::Ordering,
) -> (bool, bool) {
    let is_downgrade = ordering == std::cmp::Ordering::Less;
    let should_update = match channel {
        UpdateChannel::Stable => {
            !release_is_pre
                && if current_is_pre {
                    ordering != std::cmp::Ordering::Equal
                } else {
                    ordering == std::cmp::Ordering::Greater
                }
        }
        UpdateChannel::Nightly => {
            release_is_pre
                && if !current_is_pre {
                    ordering != std::cmp::Ordering::Equal
                } else {
                    ordering == std::cmp::Ordering::Greater
                }
        }
    };
    (should_update, is_downgrade)
}

async fn updater_at(
    app: &tauri::AppHandle,
    url: &str,
    channel: UpdateChannel,
) -> Result<(tauri_plugin_updater::Updater, reqwest::Url, Arc<AtomicBool>), String> {
    let (origin, parsed, token) = resolve_update_endpoint(url).await?;
    let is_downgrade = Arc::new(AtomicBool::new(false));
    let downgrade_flag = Arc::clone(&is_downgrade);
    let mut builder = app
        .updater_builder()
        .endpoints(vec![parsed])
        .map_err(|err| explain_update(&err.to_string()))?
        .version_comparator(move |current, release| {
            let (should_update, downgrade) = evaluate_channel_update(
                channel,
                !current.pre.is_empty(),
                !release.version.pre.is_empty(),
                release.version.cmp(&current),
            );
            downgrade_flag.store(downgrade, Ordering::Relaxed);
            should_update
        });
    if let Some(tok) = token {
        builder = builder
            .header("Authorization", format!("token {tok}"))
            .map_err(|err| explain_update(&err.to_string()))?;
    }
    let updater = builder
        .build()
        .map_err(|err| explain_update(&err.to_string()))?;
    Ok((updater, origin, is_downgrade))
}

fn current_update_channel(app: &tauri::AppHandle) -> UpdateChannel {
    app.path()
        .app_data_dir()
        .ok()
        .and_then(|dir| read_update_channel(&dir).ok())
        .unwrap_or(UpdateChannel::Stable)
}

async fn offer_update(app: tauri::AppHandle, url: String) -> Result<Option<UpdateOffer>, String> {
    if url.trim().is_empty() {
        return Err("No update source set.".to_string());
    }
    let channel = current_update_channel(&app);
    let (updater, _origin, is_downgrade) = updater_at(&app, &url, channel).await?;
    match updater
        .check()
        .await
        .map_err(|err| explain_update(&err.to_string()))?
    {
        None => Ok(None),
        Some(update) => Ok(Some(UpdateOffer {
            version: update.version,
            notes: update.body,
            channel,
            is_downgrade: is_downgrade.load(Ordering::Relaxed),
        })),
    }
}

pub(crate) const GITHUB_STABLE_URL: &str =
    "https://github.com/SenjuSama2012/valdorian-desk/releases/latest/download/latest.json";
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) const FORGEJO_LATEST_URL: &str = GITHUB_STABLE_URL;
pub(crate) const GITHUB_NIGHTLY_URL: &str =
    "https://github.com/SenjuSama2012/valdorian-desk/releases/download/nightly/nightly.json";
const UPDATE_URL_ENV: &str = "VALDORIAN_UPDATE_URL";

pub(crate) fn resolve_default_update_url_for_channel(
    env_override: Option<&str>,
    channel: UpdateChannel,
) -> String {
    let fallback = match channel {
        UpdateChannel::Stable => GITHUB_STABLE_URL,
        UpdateChannel::Nightly => GITHUB_NIGHTLY_URL,
    };
    env_override
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(fallback)
        .to_string()
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn resolve_default_update_url(env_override: Option<&str>) -> String {
    resolve_default_update_url_for_channel(env_override, UpdateChannel::Stable)
}

#[derive(Debug, Clone, serde::Serialize)]
pub(crate) struct UpdateStatusInfo {
    version: String,
    default_url: String,
    appimage_path: Option<String>,
    rollback_available: bool,
    channel: UpdateChannel,
    stable_url: String,
    nightly_url: String,
    is_prerelease: bool,
    env_url_override: bool,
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

pub(crate) fn atomic_copy_regular_file(src: &Path, dst: &Path) -> Result<(), String> {
    use std::io::Write;
    let src_sym = std::fs::symlink_metadata(src)
        .map_err(|_| "Source image is unavailable.".to_string())?;
    if src_sym.file_type().is_symlink() || !src_sym.is_file() {
        return Err("Source image must be a regular file.".to_string());
    }
    let mut open_opts = std::fs::OpenOptions::new();
    open_opts.read(true);
    #[cfg(unix)]
    {
        use rustix::fs::OFlags;
        use std::os::unix::fs::OpenOptionsExt;
        open_opts.custom_flags((OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC).bits() as i32);
    }
    let mut src_file = open_opts
        .open(src)
        .map_err(|_| "Could not open source image.".to_string())?;
    let src_meta = src_file
        .metadata()
        .map_err(|_| "Could not inspect source image.".to_string())?;
    if !src_meta.is_file() {
        return Err("Source image must be a regular file.".to_string());
    }
    if let Ok(dst_sym) = std::fs::symlink_metadata(dst) {
        if dst_sym.file_type().is_symlink() || !dst_sym.is_file() {
            return Err("Refusing to overwrite symlink or non-regular image target.".to_string());
        }
    }
    let parent = dst
        .parent()
        .ok_or_else(|| "Destination image has no parent directory.".to_string())?;
    let file_name = dst
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("appimage");
    let tmp_path = parent.join(format!(".{file_name}.{}.tmp", uuid::Uuid::new_v4().simple()));
    let copy_res = (|| -> Result<(), String> {
        let mut tmp_opts = std::fs::OpenOptions::new();
        tmp_opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
            tmp_opts.mode(src_meta.permissions().mode() & 0o777);
        }
        let mut tmp_file = tmp_opts
            .open(&tmp_path)
            .map_err(|_| "Could not create temporary image file.".to_string())?;
        std::io::copy(&mut src_file, &mut tmp_file)
            .map_err(|_| "Could not copy image file.".to_string())?;
        tmp_file
            .flush()
            .and_then(|_| tmp_file.sync_all())
            .map_err(|_| "Could not sync temporary image file.".to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(
                &tmp_path,
                std::fs::Permissions::from_mode(src_meta.permissions().mode() & 0o777),
            );
        }
        drop(tmp_file);
        if let Ok(dst_sym) = std::fs::symlink_metadata(dst) {
            if dst_sym.file_type().is_symlink() || !dst_sym.is_file() {
                return Err("Refusing to overwrite symlink or non-regular image target.".to_string());
            }
        }
        std::fs::rename(&tmp_path, dst)
            .map_err(|_| "Could not finalize image file write.".to_string())?;
        Ok(())
    })();
    if copy_res.is_err() {
        let _ = std::fs::remove_file(&tmp_path);
    }
    copy_res
}

pub(crate) fn backup_appimage_before_update(appimage: &Path) -> Result<PathBuf, String> {
    if !appimage.exists() {
        return Err("Current AppImage was not found.".to_string());
    }
    let backup = rollback_path_for(appimage);
    atomic_copy_regular_file(appimage, &backup)
        .map_err(|_| "Could not save rollback backup.".to_string())?;
    Ok(backup)
}

pub(crate) fn restore_appimage_rollback(appimage: &Path) -> Result<(), String> {
    let backup = rollback_path_for(appimage);
    if !backup.exists() {
        return Err("No previous AppImage backup (.prev) is available for rollback.".to_string());
    }
    atomic_copy_regular_file(&backup, appimage)
        .map_err(|_| "Could not restore previous AppImage.".to_string())?;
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
    #[cfg(target_os = "linux")]
    resolve_validated_restart_target()?;
    let channel = current_update_channel(&app);
    let (updater, manifest_origin, _is_downgrade) = updater_at(&app, &url, channel).await?;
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
        let _backup = backup_appimage_before_update(&appimage)?;
        let backup_name = rollback_path_for(&appimage)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("appimage.prev")
            .to_string();
        log.record(
            "INFO",
            "updater",
            &format!("Saved rollback backup ({backup_name})"),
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
    perform_clean_restart(&app, log, "Update installed; restarting Valdorian Desk.").await
}

fn build_update_status_info(app: &tauri::AppHandle, channel: UpdateChannel) -> UpdateStatusInfo {
    let appimage = current_appimage_path();
    let rollback_available = appimage
        .as_deref()
        .map(|path| rollback_path_for(path).exists())
        .unwrap_or(false);
    let env_override = std::env::var(UPDATE_URL_ENV).ok();
    let env_url_override = env_override
        .as_deref()
        .map(str::trim)
        .is_some_and(|v| !v.is_empty());
    let pkg_version = &app.package_info().version;
    UpdateStatusInfo {
        version: pkg_version.to_string(),
        default_url: resolve_default_update_url_for_channel(env_override.as_deref(), channel),
        appimage_path: appimage.map(|path| path.display().to_string()),
        rollback_available,
        channel,
        stable_url: GITHUB_STABLE_URL.to_string(),
        nightly_url: GITHUB_NIGHTLY_URL.to_string(),
        is_prerelease: !pkg_version.pre.is_empty(),
        env_url_override,
    }
}

#[tauri::command]
pub(crate) fn update_status(
    app: tauri::AppHandle,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<UpdateStatusInfo, String> {
    app_lock.require_unlocked()?;
    let channel = current_update_channel(&app);
    Ok(build_update_status_info(&app, channel))
}

#[tauri::command]
pub(crate) fn set_update_channel(
    app: tauri::AppHandle,
    channel: UpdateChannel,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<UpdateStatusInfo, String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    let saved = write_update_channel(&app_data_dir, channel)?;
    Ok(build_update_status_info(&app, saved))
}

#[tauri::command]
pub(crate) fn get_pending_crash_report(
    app: tauri::AppHandle,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Option<diagnostics::CrashReportDto>, String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    diagnostics::read_pending_crash_report(&app_data_dir)
}

#[tauri::command]
pub(crate) fn dismiss_crash_report(
    app: tauri::AppHandle,
    id: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    diagnostics::dismiss_crash_report_file(&app_data_dir, id.as_deref())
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
pub(crate) async fn rollback_update(
    app: tauri::AppHandle,
    diag: tauri::State<'_, diagnostics::DiagnosticsLog>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let appimage = current_appimage_path()
        .ok_or_else(|| "Rollback is only available when running from an installed AppImage.".to_string())?;
    let backup = rollback_path_for(&appimage);
    if !backup.exists() {
        return Err("No previous AppImage backup (.prev) is available for rollback.".to_string());
    }
    let appimage_for_restore = appimage.clone();
    tauri::async_runtime::spawn_blocking(move || restore_appimage_rollback(&appimage_for_restore))
        .await
        .map_err(|_| "Background rollback task failed.".to_string())??;
    diag.record(
        "WARN",
        "updater",
        "Rolled back AppImage from .prev backup; restarting.",
    );
    perform_clean_restart(&app, diag.inner(), "AppImage rollback complete; restarting.").await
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
pub(crate) async fn desk_settings(
    state: tauri::State<'_, HostState>,
) -> Result<focus_core::DeskSettings, String> {
    state
        .with_store_read_async(|store| store.desk_settings())
        .await
}

#[tauri::command]
pub(crate) async fn set_desk_settings(
    state: tauri::State<'_, HostState>,
    mcp_port: i64,
    netbird_bind_ip: Option<String>,
) -> Result<focus_core::DeskSettings, String> {
    state
        .with_store_local_write_async(move |store| {
            store.set_desk_settings(mcp_port, netbird_bind_ip.as_deref())
        })
        .await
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

const SLOW_IPC_MAX_ELAPSED_MS: u64 = 3_600_000;
const SLOW_IPC_THROTTLE_SECS: u64 = 10;
const SLOW_IPC_THROTTLE_CAP: usize = 256;

static SLOW_IPC_LAST_LOGGED: std::sync::OnceLock<
    std::sync::Mutex<std::collections::HashMap<String, std::time::Instant>>,
> = std::sync::OnceLock::new();

pub(crate) fn is_valid_slow_ipc_command(name: &str) -> bool {
    let bytes = name.as_bytes();
    if bytes.is_empty() || bytes.len() > 64 {
        return false;
    }
    if !bytes[0].is_ascii_lowercase() {
        return false;
    }
    bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_')
}

pub(crate) fn should_record_slow_ipc_in_map(
    map: &mut std::collections::HashMap<String, std::time::Instant>,
    command_name: &str,
    now: std::time::Instant,
) -> bool {
    let window = std::time::Duration::from_secs(SLOW_IPC_THROTTLE_SECS);
    if let Some(prev) = map.get(command_name) {
        if now.saturating_duration_since(*prev) < window {
            return false;
        }
    }
    if map.len() >= SLOW_IPC_THROTTLE_CAP && !map.contains_key(command_name) {
        map.retain(|_, ts| now.saturating_duration_since(*ts) < window);
        if map.len() >= SLOW_IPC_THROTTLE_CAP {
            return false;
        }
    }
    map.insert(command_name.to_string(), now);
    true
}

#[tauri::command]
pub(crate) async fn log_slow_ipc(
    log: tauri::State<'_, diagnostics::DiagnosticsLog>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    command_name: String,
    elapsed_ms: u64,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    if !is_valid_slow_ipc_command(&command_name) {
        return Err("Invalid command name.".to_string());
    }
    if elapsed_ms > SLOW_IPC_MAX_ELAPSED_MS {
        return Err("Elapsed time exceeds maximum bound.".to_string());
    }
    let cmd_clone = command_name.clone();
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    let should_log = tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        let map_mutex = SLOW_IPC_LAST_LOGGED
            .get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
        let mut map = map_mutex
            .lock()
            .map_err(|_| "Slow IPC throttle lock error.".to_string())?;
        Ok::<bool, String>(should_record_slow_ipc_in_map(
            &mut map,
            &cmd_clone,
            std::time::Instant::now(),
        ))
    })
    .await
    .map_err(|_| "Background diagnostics task failed.".to_string())??;
    if should_log {
        app_lock.require_unlocked()?;
        log.record(
            "WARN",
            "ipc:slow",
            &format!("op={command_name} elapsed_ms={elapsed_ms}"),
        );
    }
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
    let exists = state.with_store_read(|store| {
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

#[tauri::command]
pub(crate) fn mcp_trust_create_external_token(
    trust: tauri::State<'_, std::sync::Arc<mcp::McpTrustStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    label: String,
    tier: Option<mcp::McpTrustTier>,
) -> Result<mcp::CreatedExternalToken, String> {
    app_lock.require_unlocked()?;
    trust.create_external_token(&label, tier)
}

#[tauri::command]
pub(crate) fn mcp_trust_revoke_external_token(
    trust: tauri::State<'_, std::sync::Arc<mcp::McpTrustStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    id: String,
) -> Result<bool, String> {
    app_lock.require_unlocked()?;
    trust.revoke_external_token(&id)
}

#[tauri::command]
pub(crate) fn mcp_trust_set_allow_vault_read(
    trust: tauri::State<'_, std::sync::Arc<mcp::McpTrustStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    enabled: bool,
) -> Result<mcp::McpTrustPolicyView, String> {
    app_lock.require_unlocked()?;
    trust.set_allow_vault_read(enabled)
}

#[tauri::command]
pub(crate) fn list_pending_mcp_proposals(
    proposals: tauri::State<'_, mcp::ProposalEngine>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<mcp::PendingProposalView>, String> {
    app_lock.require_unlocked()?;
    proposals.list_pending()
}

pub(crate) fn scrub_audit_args_preview(raw: &str) -> String {
    diagnostics::redact_secrets(raw)
        .chars()
        .take(240)
        .collect()
}

#[tauri::command]
pub(crate) async fn list_mcp_audit_log(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    limit: Option<i64>,
    before_id: Option<i64>,
    outcome: Option<String>,
    actor: Option<String>,
) -> Result<Vec<focus_core::McpAuditEntry>, String> {
    app_lock.require_unlocked()?;
    let mut rows = state
        .with_store_read_async(move |store| {
            store.list_mcp_audit_log(
                limit.unwrap_or(25),
                before_id,
                outcome.as_deref(),
                actor.as_deref(),
            )
        })
        .await?;
    for entry in &mut rows {
        entry.args_json = scrub_audit_args_preview(&entry.args_json);
    }
    Ok(rows)
}

#[tauri::command]
pub(crate) async fn list_mcp_audit_actors(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<String>, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_read_async(|store| store.list_mcp_audit_actors())
        .await
}

#[tauri::command]
pub(crate) fn get_forgejo_badge_config(
    forgejo: tauri::State<'_, std::sync::Arc<crate::forgejo::ForgejoBadgeState>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<crate::forgejo::ForgejoBadgeConfigView, String> {
    app_lock.require_unlocked()?;
    forgejo.get_config_view()
}

#[tauri::command]
pub(crate) fn set_forgejo_badge_config(
    forgejo: tauri::State<'_, std::sync::Arc<crate::forgejo::ForgejoBadgeState>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    base_url: String,
    token: String,
    allow_local_http: bool,
) -> Result<crate::forgejo::ForgejoBadgeConfigView, String> {
    app_lock.require_unlocked()?;
    forgejo.set_config(&base_url, &token, allow_local_http)
}

#[tauri::command]
pub(crate) fn clear_forgejo_badge_config(
    forgejo: tauri::State<'_, std::sync::Arc<crate::forgejo::ForgejoBadgeState>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    forgejo.clear_config()
}

#[tauri::command]
pub(crate) async fn fetch_forgejo_ref_status(
    forgejo: tauri::State<'_, std::sync::Arc<crate::forgejo::ForgejoBadgeState>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    forgejo_ref: String,
) -> Result<crate::forgejo::ForgejoRefStatus, String> {
    app_lock.require_unlocked()?;
    forgejo.fetch_ref_status(&forgejo_ref).await
}

#[tauri::command]
pub(crate) async fn set_board_card_forgejo_ref(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    card_id: i64,
    forgejo_ref: Option<String>,
) -> Result<focus_core::BoardCard, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_async(move |store| {
            store.set_board_card_forgejo_ref(card_id, forgejo_ref.as_deref())
        })
        .await
}

#[tauri::command]
pub(crate) async fn enqueue_offline_turn(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    agent_id: i64,
    scope_kind: String,
    scope_id: Option<String>,
    prompt: String,
) -> Result<focus_core::OfflineOutboxItem, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_local_write_async(move |store| {
            store.enqueue_offline_turn(agent_id, &scope_kind, scope_id.as_deref(), &prompt)
        })
        .await
}

#[tauri::command]
pub(crate) async fn list_offline_outbox(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<focus_core::OfflineOutboxItem>, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_read_async(|store| store.list_offline_outbox())
        .await
}

#[tauri::command]
pub(crate) async fn update_offline_outbox_prompt(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    id: i64,
    prompt: String,
) -> Result<focus_core::OfflineOutboxItem, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_local_write_async(move |store| store.update_offline_outbox_prompt(id, &prompt))
        .await
}

#[tauri::command]
pub(crate) async fn claim_next_offline_outbox_item(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    gateway_origin: String,
) -> Result<Option<focus_core::OfflineOutboxItem>, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_local_write_async(move |store| {
            store.claim_next_offline_outbox_item(&gateway_origin)
        })
        .await
}

#[tauri::command]
pub(crate) async fn update_offline_outbox_status(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    id: i64,
    status: String,
    last_error: Option<String>,
) -> Result<focus_core::OfflineOutboxItem, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_local_write_async(move |store| {
            store.update_offline_outbox_status(id, &status, last_error.as_deref())
        })
        .await
}

#[tauri::command]
pub(crate) async fn delete_offline_outbox_item(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    id: i64,
) -> Result<bool, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_local_write_async(move |store| store.delete_offline_outbox_item(id))
        .await
}

#[tauri::command]
pub(crate) fn open_docked_slot_external(
    app: tauri::AppHandle,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    slot: String,
    url: String,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let validated = crate::docked_webview::validate_docked_external_url(&slot, &url)?;
    tauri_plugin_opener::OpenerExt::opener(&app)
        .open_url(validated, None::<&str>)
        .map_err(|err| format!("Could not open external browser: {err}"))
}

const DICTATION_CANDIDATES: &[&str] = &["superwhisper", "voxtype"];
const MAX_DICTATION_PATH_DIRS: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct DictationStatusDto {
    pub(crate) detected_tool: Option<&'static str>,
    pub(crate) candidates_checked: Vec<&'static str>,
}

/// Picks a safe existing non-symlink directory to chdir into before `app.restart()`,
/// preventing a restarted AppImage from pinning the previous `/tmp/.mount_...` FUSE mount.
pub(crate) fn choose_safe_restart_dir(
    home_dir: Option<&Path>,
    app_data_dir: Option<&Path>,
) -> Option<PathBuf> {
    let is_safe_dir = |candidate: &Path| -> bool {
        if !candidate.is_absolute() {
            return false;
        }
        matches!(
            std::fs::symlink_metadata(candidate),
            Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir()
        )
    };
    if let Some(home) = home_dir.filter(|p| is_safe_dir(p)) {
        return Some(home.to_path_buf());
    }
    if let Some(data) = app_data_dir.filter(|p| is_safe_dir(p)) {
        return Some(data.to_path_buf());
    }
    #[cfg(unix)]
    {
        let root = Path::new("/");
        if is_safe_dir(root) {
            return Some(root.to_path_buf());
        }
    }
    None
}

pub(crate) fn prepare_safe_restart_cwd(app: &tauri::AppHandle) {
    let home_dir = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|v| !v.is_empty())
        .map(PathBuf::from);
    let app_data_dir = app.path().app_data_dir().ok();
    if let Some(dir) = choose_safe_restart_dir(home_dir.as_deref(), app_data_dir.as_deref()) {
        let _ = std::env::set_current_dir(&dir);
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

/// Explicitly allowed before Local App Lock unlock (alongside `tray::quit_app`) so Linux
/// software-mode users receive `data-perf="compat"` immediately on loading/locked screens.
/// Returns sanitized non-workspace graphics flags only; `set_linux_graphics_mode` remains locked.
#[tauri::command]
pub(crate) fn get_linux_graphics_mode(
    app: tauri::AppHandle,
) -> Result<crate::linux_graphics::LinuxGraphicsModeStatusDto, String> {
    #[cfg(target_os = "linux")]
    {
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|_| "Could not resolve app data directory.".to_string())?;
        let persisted = crate::linux_graphics::read_persisted_mode(&app_data_dir)?;
        let startup = crate::linux_graphics::startup_state();
        Ok(crate::linux_graphics::build_status_dto(
            persisted, &startup, true,
        ))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        let startup = crate::linux_graphics::StartupGraphicsState::default();
        Ok(crate::linux_graphics::build_status_dto(
            crate::linux_graphics::LinuxGraphicsMode::Auto,
            &startup,
            false,
        ))
    }
}

#[tauri::command]
pub(crate) fn set_linux_graphics_mode(
    app: tauri::AppHandle,
    mode: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<crate::linux_graphics::LinuxGraphicsModeStatusDto, String> {
    app_lock.require_unlocked()?;
    let parsed = crate::linux_graphics::LinuxGraphicsMode::parse_strict(&mode)?;
    #[cfg(target_os = "linux")]
    {
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|_| "Could not resolve app data directory.".to_string())?;
        let saved = crate::linux_graphics::write_persisted_mode(&app_data_dir, parsed)?;
        if let Some(tray_state) = app.try_state::<std::sync::Arc<crate::tray::TrayState>>() {
            tray_state.sync_linux_graphics_mode_checks(saved);
        }
        let startup = crate::linux_graphics::startup_state();
        Ok(crate::linux_graphics::build_status_dto(
            saved, &startup, true,
        ))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        let startup = crate::linux_graphics::StartupGraphicsState::default();
        Ok(crate::linux_graphics::build_status_dto(
            parsed, &startup, false,
        ))
    }
}

static RESTART_IN_PROGRESS: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

const FUSE_ENV_KEYS_TO_SCRUB: &[&str] = &[
    "APPDIR",
    "APPIMAGE",
    "LD_LIBRARY_PATH",
    "GST_PLUGIN_PATH",
    "GST_PLUGIN_SYSTEM_PATH",
    "GST_PLUGIN_SCANNER",
    "GTK_PATH",
];

/// Scrubs stale AppImage FUSE environment variables before relaunching the executable.
pub(crate) fn scrub_appimage_env_vars(
    env_vars: &[(std::ffi::OsString, std::ffi::OsString)],
) -> Vec<(std::ffi::OsString, std::ffi::OsString)> {
    let mut out = Vec::with_capacity(env_vars.len());
    for (k, v) in env_vars {
        let key_str = k.to_string_lossy();
        if FUSE_ENV_KEYS_TO_SCRUB.iter().any(|drop_key| key_str == *drop_key) {
            continue;
        }
        if key_str == "XDG_DATA_DIRS" {
            let filtered: Vec<std::path::PathBuf> = std::env::split_paths(v)
                .filter(|seg| !seg.to_string_lossy().starts_with("/tmp/.mount_"))
                .collect();
            if filtered.is_empty() {
                continue;
            }
            if let Ok(joined) = std::env::join_paths(filtered) {
                out.push((k.clone(), joined));
            }
            continue;
        }
        out.push((k.clone(), v.clone()));
    }
    out
}

/// Validates a relaunch executable path before teardown or spawn.
/// Requires absolute path, zero `..` segments, non-symlink leaf, canonical regular executable,
/// non-world-writable binary, and non-world-writable or sticky-bit-protected parent directory.
pub(crate) fn validate_restart_executable_path(candidate: &Path) -> Result<PathBuf, String> {
    if !candidate.is_absolute() {
        return Err("Relaunch target must be an absolute path.".to_string());
    }
    if candidate
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("Relaunch target must not contain parent directory segments.".to_string());
    }
    let sym_meta = std::fs::symlink_metadata(candidate)
        .map_err(|_| "Relaunch target is unavailable.".to_string())?;
    if sym_meta.file_type().is_symlink() || !sym_meta.is_file() {
        return Err("Relaunch target must be a regular non-symlink file.".to_string());
    }
    if !is_executable_regular_file(candidate) {
        return Err("Relaunch target is not an executable regular file.".to_string());
    }
    let canonical = std::fs::canonicalize(candidate)
        .map_err(|_| "Could not resolve relaunch target.".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let meta = std::fs::metadata(&canonical)
            .map_err(|_| "Could not inspect relaunch target.".to_string())?;
        let mode = meta.permissions().mode();
        if (mode & 0o111) == 0 {
            return Err("Relaunch target is missing execute permission.".to_string());
        }
        if (mode & 0o002) != 0 {
            return Err("Relaunch target must not be world-writable.".to_string());
        }
        if let Some(parent) = canonical.parent() {
            let pmeta = std::fs::metadata(parent)
                .map_err(|_| "Could not inspect relaunch parent directory.".to_string())?;
            let pmode = pmeta.permissions().mode();
            let world_writable = (pmode & 0o002) != 0;
            let sticky = (pmode & 0o1000) != 0;
            if world_writable && !sticky {
                return Err("Relaunch target resides in an unsafe world-writable directory.".to_string());
            }
        }
    }
    Ok(canonical)
}

pub(crate) fn resolve_validated_restart_target() -> Result<PathBuf, String> {
    if let Some(appimage) = current_appimage_path() {
        return validate_restart_executable_path(&appimage);
    }
    let exe = std::env::current_exe()
        .map_err(|_| "Could not locate current executable for restart.".to_string())?;
    validate_restart_executable_path(&exe)
}

pub(crate) async fn perform_clean_restart(
    app: &tauri::AppHandle,
    diag: &diagnostics::DiagnosticsLog,
    reason: &str,
) -> Result<(), String> {
    if RESTART_IN_PROGRESS
        .compare_exchange(
            false,
            true,
            std::sync::atomic::Ordering::AcqRel,
            std::sync::atomic::Ordering::Acquire,
        )
        .is_err()
    {
        return Err("A restart is already in progress.".to_string());
    }

    // 1. Validate & resolve relaunch target BEFORE any teardown.
    let target = match resolve_validated_restart_target() {
        Ok(t) => t,
        Err(err) => {
            RESTART_IN_PROGRESS.store(false, std::sync::atomic::Ordering::Release);
            return Err(err);
        }
    };

    // 2. Mark exiting & allow tray exit.
    diag.record("INFO", "system", reason);
    crate::docked_webview::set_app_exiting(true);
    if let Some(tray) = app.try_state::<std::sync::Arc<crate::tray::TrayState>>() {
        tray.set_allow_exit(true);
    }

    // 3. Stop active listeners & background writers FIRST (release MCP port before respawn).
    if let Some(mcp_runtime) = app.try_state::<mcp::McpRuntime>() {
        mcp_runtime.stop_and_await().await;
    }
    if let Some(host) = app.try_state::<HostState>() {
        let _ = host.active_runs().cancel_all_runs();
    }
    if let Some(watcher) = app.try_state::<crate::vault_watcher::VaultWatcherState>() {
        watcher.stop();
    }
    if let Some(adler) = app.try_state::<std::sync::Arc<crate::library_adler::LibraryAdlerStore>>() {
        adler.set_shutting_down(true);
    }

    // 4. Close docked child webviews cleanly before window hide/exit.
    let _ = crate::research_browser::close_research_browser(app);
    let _ = crate::calibre_browser::close_calibre_browser(app);

    // 5. Persist sidecar & checkpoint WAL passively off the executor thread.
    if let Some(adler) = app.try_state::<std::sync::Arc<crate::library_adler::LibraryAdlerStore>>() {
        let _ = adler.inner().persist_async().await;
    }
    if let Some(host) = app.try_state::<HostState>() {
        let host_clone = host.inner().clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let _ = host_clone.with_store_bypass_lock(|store| store.checkpoint_wal_passive());
        })
        .await;
    }

    // 6. Move cwd out of any FUSE mount.
    prepare_safe_restart_cwd(app);

    // 7. Relaunch cleanly.
    #[cfg(target_os = "linux")]
    {
        let app_hide = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(main_win) = app_hide.get_webview_window("main") {
                let _ = main_win.hide();
            }
        });
        tokio::time::sleep(std::time::Duration::from_millis(150)).await;

        let current_env: Vec<(std::ffi::OsString, std::ffi::OsString)> = std::env::vars_os().collect();
        let clean_env = scrub_appimage_env_vars(&current_env);
        let mut cmd = std::process::Command::new(&target);
        cmd.env_clear();
        for (k, v) in clean_env {
            cmd.env(k, v);
        }
        if cmd.spawn().is_err() {
            crate::docked_webview::set_app_exiting(false);
            if let Some(tray) = app.try_state::<std::sync::Arc<crate::tray::TrayState>>() {
                tray.set_allow_exit(false);
            }
            if let Some(adler) = app.try_state::<std::sync::Arc<crate::library_adler::LibraryAdlerStore>>() {
                adler.set_shutting_down(false);
            }
            let app_show = app.clone();
            let _ = app.run_on_main_thread(move || {
                if let Some(main_win) = app_show.get_webview_window("main") {
                    let _ = main_win.show();
                }
            });
            RESTART_IN_PROGRESS.store(false, std::sync::atomic::Ordering::Release);
            return Err("Could not relaunch Valdorian Desk.".to_string());
        }
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = target;
        app.restart();
    }
}

#[tauri::command]
pub(crate) async fn restart_desk_app(
    app: tauri::AppHandle,
    diag: tauri::State<'_, diagnostics::DiagnosticsLog>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    perform_clean_restart(&app, diag.inner(), "Restarting Valdorian Desk from Settings.").await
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
    fn choose_safe_restart_dir_prefers_home_rejects_symlinks_and_falls_back() {
        use std::path::{Path, PathBuf};

        let base = std::env::temp_dir().join(format!(
            "valdorian-restart-cwd-{}",
            uuid::Uuid::new_v4()
        ));
        let home = base.join("home");
        let data = base.join("data");
        std::fs::create_dir_all(&home).expect("home");
        std::fs::create_dir_all(&data).expect("data");

        assert_eq!(
            super::choose_safe_restart_dir(Some(&home), Some(&data)),
            Some(home.clone())
        );
        assert_eq!(
            super::choose_safe_restart_dir(Some(Path::new("relative/home")), Some(&data)),
            Some(data.clone())
        );

        #[cfg(unix)]
        {
            let sym_home = base.join("sym_home");
            std::os::unix::fs::symlink(&home, &sym_home).expect("symlink home");
            assert_eq!(
                super::choose_safe_restart_dir(Some(&sym_home), Some(&data)),
                Some(data.clone())
            );
            let missing = base.join("missing");
            assert_eq!(
                super::choose_safe_restart_dir(Some(&sym_home), Some(&missing)),
                Some(PathBuf::from("/"))
            );
        }

        let _ = std::fs::remove_dir_all(&base);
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

    #[test]
    fn update_channel_file_roundtrip_corrupt_oversize_and_symlink_rejection() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-update-channel-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).expect("mkdir");

        // Missing defaults to Stable
        assert_eq!(
            super::read_update_channel(&dir).expect("default"),
            super::UpdateChannel::Stable
        );

        // Write Nightly atomically with 0o600
        assert_eq!(
            super::write_update_channel(&dir, super::UpdateChannel::Nightly).expect("write nightly"),
            super::UpdateChannel::Nightly
        );
        assert_eq!(
            super::read_update_channel(&dir).expect("read nightly"),
            super::UpdateChannel::Nightly
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join(super::UPDATE_CHANNEL_FILENAME))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        // Corrupt JSON defaults to Stable
        std::fs::write(dir.join(super::UPDATE_CHANNEL_FILENAME), b"{bad json").expect("corrupt");
        assert_eq!(
            super::read_update_channel(&dir).expect("corrupt fallback"),
            super::UpdateChannel::Stable
        );

        // Oversize (> 1024 bytes) is rejected
        std::fs::write(
            dir.join(super::UPDATE_CHANNEL_FILENAME),
            vec![b' '; super::MAX_UPDATE_CHANNEL_BYTES + 8],
        )
        .expect("oversize");
        assert!(super::read_update_channel(&dir).is_err());

        // Symlink is rejected fail-closed on both read and write
        #[cfg(unix)]
        {
            let decoy = dir.join("decoy.json");
            std::fs::write(&decoy, br#"{"channel":"nightly"}"#).expect("decoy");
            let _ = std::fs::remove_file(dir.join(super::UPDATE_CHANNEL_FILENAME));
            std::os::unix::fs::symlink(&decoy, dir.join(super::UPDATE_CHANNEL_FILENAME))
                .expect("symlink");
            assert!(super::read_update_channel(&dir).is_err());
            assert!(super::write_update_channel(&dir, super::UpdateChannel::Stable).is_err());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn forgejo_release_api_path_enforces_strict_segment_allowlist() {
        assert_eq!(
            super::parse_forgejo_release_api_path(
                "/owner/valdorian-desk/releases/latest/download/latest.json"
            ),
            Some((
                "/api/v1/repos/owner/valdorian-desk/releases/latest".to_string(),
                "latest.json".to_string()
            ))
        );
        assert_eq!(
            super::parse_forgejo_release_api_path(
                "/owner/valdorian-desk/releases/download/nightly/nightly.json"
            ),
            Some((
                "/api/v1/repos/owner/valdorian-desk/releases/tags/nightly".to_string(),
                "nightly.json".to_string()
            ))
        );
        // Reject traversal, percent-encoding, whitespace, extra segments, and >128 char segments
        assert!(super::parse_forgejo_release_api_path(
            "/owner/repo/releases/download/../nightly.json"
        )
        .is_none());
        assert!(super::parse_forgejo_release_api_path(
            "/owner/repo/releases/download/./nightly.json"
        )
        .is_none());
        assert!(super::parse_forgejo_release_api_path(
            "/owner/repo/releases/download/tag%2fbad/nightly.json"
        )
        .is_none());
        assert!(super::parse_forgejo_release_api_path(
            "/owner/repo/releases/download/nightly/sub/nightly.json"
        )
        .is_none());
        assert!(super::parse_forgejo_release_api_path(
            "/extra/owner/repo/releases/latest/download/latest.json"
        )
        .is_none());
        let long_seg = "a".repeat(129);
        assert!(!super::is_valid_forgejo_segment(&long_seg));
        assert!(super::is_valid_forgejo_segment(&"a".repeat(128)));
    }

    #[test]
    fn channel_comparator_enforces_prerelease_parity_and_flags_downgrades() {
        use std::cmp::Ordering;
        use super::{evaluate_channel_update, UpdateChannel};

        // Stable -> Stable: only strictly newer stable releases accepted
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Stable, false, false, Ordering::Greater),
            (true, false)
        );
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Stable, false, false, Ordering::Equal),
            (false, false)
        );
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Stable, false, false, Ordering::Less),
            (false, true)
        );
        // Stable channel rejects prerelease manifests
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Stable, false, true, Ordering::Greater),
            (false, false)
        );
        // Nightly -> Stable switch (downgrade allowed & flagged)
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Stable, true, false, Ordering::Less),
            (true, true)
        );

        // Nightly -> Nightly: only strictly newer prereleases accepted
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Nightly, true, true, Ordering::Greater),
            (true, false)
        );
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Nightly, true, true, Ordering::Less),
            (false, true)
        );
        // Nightly channel rejects stable manifests
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Nightly, true, false, Ordering::Greater),
            (false, false)
        );
        // Stable -> Nightly switch (allowed even if older, flagged as downgrade when Less)
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Nightly, false, true, Ordering::Greater),
            (true, false)
        );
        assert_eq!(
            evaluate_channel_update(UpdateChannel::Nightly, false, true, Ordering::Less),
            (true, true)
        );

        // Channel default URL resolution
        assert_eq!(
            super::resolve_default_update_url_for_channel(None, UpdateChannel::Stable),
            super::GITHUB_STABLE_URL
        );
        assert_eq!(
            super::resolve_default_update_url_for_channel(None, UpdateChannel::Nightly),
            super::GITHUB_NIGHTLY_URL
        );
        assert_eq!(
            super::resolve_default_update_url_for_channel(
                Some("https://updates.example.test/custom.json"),
                UpdateChannel::Nightly
            ),
            "https://updates.example.test/custom.json"
        );
    }

    #[test]
    fn restart_target_validation_enforces_safety_and_tolerates_ancestor_symlinks() {
        let root = std::env::temp_dir().join(format!(
            "valdorian-restart-target-{}",
            uuid::Uuid::new_v4()
        ));
        let real_dir = root.join("real");
        std::fs::create_dir_all(&real_dir).expect("mkdir");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&real_dir, std::fs::Permissions::from_mode(0o755))
                .expect("chmod dir");
        }
        let bin = real_dir.join("desk.AppImage");
        std::fs::write(&bin, b"#!/bin/sh\n").expect("write bin");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755))
                .expect("chmod bin");
        }

        // Valid regular executable passes.
        assert!(super::validate_restart_executable_path(&bin).is_ok());
        // Relative path rejected.
        assert!(super::validate_restart_executable_path(std::path::Path::new("desk.AppImage")).is_err());
        // Parent segment rejected.
        assert!(super::validate_restart_executable_path(&real_dir.join("../real/desk.AppImage")).is_err());

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            // Symlink leaf rejected.
            let leaf_link = real_dir.join("link.AppImage");
            std::os::unix::fs::symlink(&bin, &leaf_link).expect("leaf symlink");
            assert!(super::validate_restart_executable_path(&leaf_link).is_err());

            // Ancestor directory symlink (like /home -> /var/home on ostree distros) tolerated.
            let ancestor_link = root.join("var_real");
            std::os::unix::fs::symlink(&real_dir, &ancestor_link).expect("ancestor symlink");
            assert!(super::validate_restart_executable_path(&ancestor_link.join("desk.AppImage")).is_ok());

            // World-writable binary rejected.
            std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o777))
                .expect("chmod 777");
            assert!(super::validate_restart_executable_path(&bin).is_err());
            std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755))
                .expect("restore 755");

            // World-writable non-sticky parent directory rejected.
            let unsafe_dir = root.join("unsafe");
            std::fs::create_dir_all(&unsafe_dir).expect("unsafe mkdir");
            std::fs::set_permissions(&unsafe_dir, std::fs::Permissions::from_mode(0o777))
                .expect("chmod unsafe dir");
            let unsafe_bin = unsafe_dir.join("desk.AppImage");
            std::fs::write(&unsafe_bin, b"#!/bin/sh\n").expect("write unsafe bin");
            std::fs::set_permissions(&unsafe_bin, std::fs::Permissions::from_mode(0o755))
                .expect("chmod unsafe bin");
            assert!(super::validate_restart_executable_path(&unsafe_bin).is_err());
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn scrub_appimage_env_vars_removes_fuse_vars_and_mount_segments() {
        use std::ffi::OsString;
        let input = vec![
            (OsString::from("HOME"), OsString::from("/var/empty")),
            (OsString::from("APPDIR"), OsString::from("/tmp/.mount_old123")),
            (OsString::from("APPIMAGE"), OsString::from("/opt/desk.AppImage")),
            (OsString::from("LD_LIBRARY_PATH"), OsString::from("/tmp/.mount_old123/usr/lib")),
            (OsString::from("GST_PLUGIN_PATH"), OsString::from("/tmp/.mount_old123/gst")),
            (
                OsString::from("XDG_DATA_DIRS"),
                OsString::from("/tmp/.mount_old123/usr/share:/usr/share"),
            ),
        ];
        let cleaned = super::scrub_appimage_env_vars(&input);
        let keys: Vec<String> = cleaned.iter().map(|(k, _)| k.to_string_lossy().into_owned()).collect();
        assert!(keys.contains(&"HOME".to_string()));
        assert!(!keys.contains(&"APPDIR".to_string()));
        assert!(!keys.contains(&"APPIMAGE".to_string()));
        assert!(!keys.contains(&"LD_LIBRARY_PATH".to_string()));
        assert!(!keys.contains(&"GST_PLUGIN_PATH".to_string()));
        let xdg = cleaned
            .iter()
            .find(|(k, _)| k == "XDG_DATA_DIRS")
            .expect("xdg kept")
            .1
            .to_string_lossy();
        assert_eq!(xdg, "/usr/share");
    }

    #[test]
    fn atomic_appimage_backup_and_rollback_preserve_bytes_and_refuse_symlinks() {
        let root = std::env::temp_dir().join(format!(
            "valdorian-appimage-backup-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&root).expect("mkdir");
        let appimage = root.join("desk.AppImage");
        std::fs::write(&appimage, b"v1-bytes").expect("write v1");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&appimage, std::fs::Permissions::from_mode(0o755))
                .expect("chmod 755");
        }
        let backup = super::backup_appimage_before_update(&appimage).expect("backup");
        assert_eq!(std::fs::read(&backup).expect("read backup"), b"v1-bytes");

        std::fs::write(&appimage, b"v2-bytes").expect("overwrite v2");
        super::restore_appimage_rollback(&appimage).expect("rollback");
        assert_eq!(std::fs::read(&appimage).expect("read v1"), b"v1-bytes");

        #[cfg(unix)]
        {
            let decoy = root.join("decoy");
            std::fs::write(&decoy, b"nope").expect("decoy");
            std::fs::remove_file(&backup).expect("rm backup");
            std::os::unix::fs::symlink(&decoy, &backup).expect("symlink backup");
            assert!(super::backup_appimage_before_update(&appimage).is_err());
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn slow_ipc_validation_and_bounded_throttle_enforce_fail_closed_limits() {
        use std::collections::HashMap;
        use std::time::{Duration, Instant};

        assert!(super::is_valid_slow_ipc_command("list_board_cards"));
        assert!(super::is_valid_slow_ipc_command("a"));
        assert!(!super::is_valid_slow_ipc_command(""));
        assert!(!super::is_valid_slow_ipc_command("ListBoards"));
        assert!(!super::is_valid_slow_ipc_command("1bad"));
        assert!(!super::is_valid_slow_ipc_command("bad command"));
        assert!(!super::is_valid_slow_ipc_command("bad-cmd"));
        assert!(!super::is_valid_slow_ipc_command(&"a".repeat(65)));
        assert!(super::is_valid_slow_ipc_command(&"a".repeat(64)));

        let mut map: HashMap<String, Instant> = HashMap::new();
        let t0 = Instant::now();
        assert!(super::should_record_slow_ipc_in_map(&mut map, "cmd_0", t0));
        // Throttled inside 10s window.
        assert!(!super::should_record_slow_ipc_in_map(
            &mut map,
            "cmd_0",
            t0 + Duration::from_secs(5)
        ));
        // Allowed once window expires.
        assert!(super::should_record_slow_ipc_in_map(
            &mut map,
            "cmd_0",
            t0 + Duration::from_secs(11)
        ));

        // Fill map to 256 active entries.
        for i in 1..super::SLOW_IPC_THROTTLE_CAP {
            assert!(super::should_record_slow_ipc_in_map(
                &mut map,
                &format!("cmd_{i}"),
                t0 + Duration::from_secs(11)
            ));
        }
        assert_eq!(map.len(), super::SLOW_IPC_THROTTLE_CAP);
        // New key dropped fail-closed when full and nothing is expired.
        assert!(!super::should_record_slow_ipc_in_map(
            &mut map,
            "cmd_overflow",
            t0 + Duration::from_secs(12)
        ));
        // After expiry window, sweep frees slots and accepts new key.
        assert!(super::should_record_slow_ipc_in_map(
            &mut map,
            "cmd_overflow",
            t0 + Duration::from_secs(25)
        ));
    }
}

