use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[cfg(target_os = "linux")]
use std::collections::HashMap;
use std::collections::VecDeque;
use std::fs::{self, File};
use std::io::Read;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MediaPlayerInfo {
    pub bus_name: String,
    pub name: String,
    pub status: String,
    pub title: String,
    pub artist: String,
    pub length_us: Option<u64>,
    pub position_us: Option<u64>,
    pub art_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MediaStatusSnapshot {
    pub supported: bool,
    pub active_bus: Option<String>,
    pub players: Vec<MediaPlayerInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SystemVolumeSnapshot {
    pub supported: bool,
    pub volume: f64,
    pub muted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AudioDeviceInfo {
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AudioDevicesSnapshot {
    pub supported: bool,
    pub devices: Vec<AudioDeviceInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedMprisProps {
    pub status: String,
    pub title: String,
    pub artist: String,
    pub length_us: Option<u64>,
    pub position_us: Option<u64>,
    pub raw_art_url: Option<String>,
}

const MPRIS_PREFIX: &str = "org.mpris.MediaPlayer2.";
#[cfg(target_os = "linux")]
const MAX_MPRIS_PLAYERS: usize = 16;
const MAX_ART_BYTES: usize = 2 * 1024 * 1024;
const ART_CACHE_CAPACITY: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
struct ArtCacheKey {
    canonical_path: PathBuf,
    mtime_secs: u64,
    mtime_nanos: u32,
    len: u64,
}

fn art_cache() -> &'static Mutex<VecDeque<(ArtCacheKey, String)>> {
    static CACHE: OnceLock<Mutex<VecDeque<(ArtCacheKey, String)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(VecDeque::with_capacity(ART_CACHE_CAPACITY)))
}

fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("image/png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    None
}

/// Validates and base64-encodes a local `file://` `mpris:artUrl` image (`<= 2 MiB`,
/// non-symlink regular file, PNG/JPEG/WebP magic bytes) with a bounded 16-entry cache.
pub fn load_local_art_data_url(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    if parsed.scheme() != "file" {
        return None;
    }
    let path = parsed.to_file_path().ok()?;

    let raw_meta = fs::symlink_metadata(&path).ok()?;
    if raw_meta.file_type().is_symlink() || !raw_meta.is_file() {
        return None;
    }
    let canonical = fs::canonicalize(&path).ok()?;
    let meta = fs::symlink_metadata(&canonical).ok()?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return None;
    }
    let len = meta.len();
    if len == 0 || len > (MAX_ART_BYTES as u64) {
        return None;
    }
    let (mtime_secs, mtime_nanos) = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| (d.as_secs(), d.subsec_nanos()))
        .unwrap_or((0, 0));

    let key = ArtCacheKey {
        canonical_path: canonical.clone(),
        mtime_secs,
        mtime_nanos,
        len,
    };

    {
        let cache = art_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some((_, cached)) = cache.iter().find(|(k, _)| k == &key) {
            return Some(cached.clone());
        }
    }

    let file = File::open(&canonical).ok()?;
    let mut bytes = Vec::with_capacity(usize::try_from(len).unwrap_or(0).min(MAX_ART_BYTES));
    file.take((MAX_ART_BYTES as u64) + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.is_empty() || bytes.len() > MAX_ART_BYTES {
        return None;
    }
    let mime = detect_image_mime(&bytes)?;
    let encoded = BASE64_STANDARD.encode(&bytes);
    let data_url = format!("data:{mime};base64,{encoded}");

    {
        let mut cache = art_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(pos) = cache.iter().position(|(k, _)| k.canonical_path == key.canonical_path) {
            cache.remove(pos);
        }
        while cache.len() >= ART_CACHE_CAPACITY {
            cache.pop_front();
        }
        cache.push_back((key, data_url.clone()));
    }

    Some(data_url)
}

pub fn is_valid_mpris_bus(bus: &str) -> bool {
    if bus.len() > 255 || !bus.starts_with(MPRIS_PREFIX) {
        return false;
    }
    let suffix = &bus[MPRIS_PREFIX.len()..];
    if suffix.is_empty() || suffix.ends_with('.') || suffix.starts_with('.') || suffix.contains("..") {
        return false;
    }
    bus.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
}

pub fn mpris_method_for_action(action: &str) -> Option<&'static str> {
    match action {
        "play-pause" => Some("PlayPause"),
        "pause" => Some("Pause"),
        "next" => Some("Next"),
        "previous" => Some("Previous"),
        _ => None,
    }
}

pub fn format_bus_fallback_name(bus: &str) -> String {
    let raw = bus
        .strip_prefix(MPRIS_PREFIX)
        .unwrap_or(bus)
        .split('.')
        .next()
        .unwrap_or(bus)
        .replace(['_', '-'], " ");
    let mut chars = raw.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => "Player".to_string(),
    }
}

pub fn parse_busctl_player_list(stdout: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in stdout.lines() {
        let Some(bus) = line.split_whitespace().next() else {
            continue;
        };
        if is_valid_mpris_bus(bus) && !out.iter().any(|existing| existing == bus) {
            out.push(bus.to_string());
        }
    }
    out
}

pub fn parse_mpris_json_string(stdout: &str) -> Option<String> {
    let parsed: Value = serde_json::from_str(stdout).ok()?;
    parsed.get("data")?.as_str().map(str::to_string)
}

fn parse_non_negative_u64(val: &Value) -> Option<u64> {
    val.as_u64()
        .or_else(|| val.as_i64().filter(|&n| n >= 0).map(|n| n as u64))
}

fn extract_metadata(
    map: &serde_json::Map<String, Value>,
) -> (String, String, Option<u64>, Option<String>) {
    let title = map
        .get("xesam:title")
        .and_then(|entry| entry.get("data"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_string();

    let artist = match map.get("xesam:artist").and_then(|entry| entry.get("data")) {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        Some(Value::String(single)) => single.trim().to_string(),
        _ => String::new(),
    };

    let length_us = map
        .get("mpris:length")
        .and_then(|entry| entry.get("data"))
        .and_then(parse_non_negative_u64);

    let raw_art_url = map
        .get("mpris:artUrl")
        .and_then(|entry| entry.get("data"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    (title, artist, length_us, raw_art_url)
}

pub fn parse_mpris_player_props_json(stdout: &str) -> ParsedMprisProps {
    let fallback = ParsedMprisProps {
        status: "Stopped".to_string(),
        title: String::new(),
        artist: String::new(),
        length_us: None,
        position_us: None,
        raw_art_url: None,
    };
    let Ok(parsed) = serde_json::from_str::<Value>(stdout) else {
        return fallback;
    };
    let Some(props) = parsed
        .get("data")
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(Value::as_object)
    else {
        return fallback;
    };

    let status = props
        .get("PlaybackStatus")
        .and_then(|entry| entry.get("data"))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Stopped")
        .to_string();

    let position_us = props
        .get("Position")
        .and_then(|entry| entry.get("data"))
        .and_then(parse_non_negative_u64);

    let (title, artist, length_us, raw_art_url) = props
        .get("Metadata")
        .and_then(|entry| entry.get("data"))
        .and_then(Value::as_object)
        .map(extract_metadata)
        .unwrap_or_default();

    ParsedMprisProps {
        status,
        title,
        artist,
        length_us,
        position_us,
        raw_art_url,
    }
}

fn pick_active_bus(players: &[MediaPlayerInfo], preferred_bus: Option<&str>) -> Option<String> {
    if let Some(pref) = preferred_bus {
        if players.iter().any(|p| p.bus_name == pref) {
            return Some(pref.to_string());
        }
    }
    if let Some(playing) = players.iter().find(|p| p.status == "Playing") {
        return Some(playing.bus_name.clone());
    }
    players.first().map(|p| p.bus_name.clone())
}

pub const DEFAULT_AUDIO_SINK: &str = "@DEFAULT_AUDIO_SINK@";
const MAX_AUDIO_DEVICES: usize = 64;
const MAX_AUDIO_DEVICE_NAME_CHARS: usize = 128;
#[cfg(target_os = "linux")]
const MAX_WPCTL_STDOUT_BYTES: u64 = 256 * 1024;
#[cfg(target_os = "linux")]
const WPCTL_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(2);

pub fn validate_wpctl_target(target: Option<&str>) -> Result<String, String> {
    let Some(raw) = target.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(DEFAULT_AUDIO_SINK.to_string());
    };
    if raw == DEFAULT_AUDIO_SINK {
        return Ok(DEFAULT_AUDIO_SINK.to_string());
    }
    if (1..=6).contains(&raw.len()) && raw.bytes().all(|b| b.is_ascii_digit()) {
        if let Ok(id) = raw.parse::<u32>() {
            if (1..=999_999).contains(&id) {
                return Ok(id.to_string());
            }
        }
    }
    Err("Invalid audio sink target.".to_string())
}

fn is_bidi_or_control(ch: char) -> bool {
    ch.is_control()
        || matches!(
            ch,
            '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
        )
}

fn sanitize_audio_device_name(raw: &str) -> String {
    raw.chars()
        .filter(|ch| !is_bidi_or_control(*ch))
        .collect::<String>()
        .trim()
        .chars()
        .take(MAX_AUDIO_DEVICE_NAME_CHARS)
        .collect()
}

fn is_internal_audio_helper_node(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".split")
        || lower.contains(".split ")
        || lower == "superwhisper_muffle"
        || lower.starts_with("superwhisper_muffle")
}

fn strip_trailing_vol_tag(raw: &str) -> &str {
    let trimmed = raw.trim_end();
    if let Some(open) = trimmed.rfind('[') {
        if trimmed.ends_with(']') {
            let inside = &trimmed[open + 1..trimmed.len() - 1];
            if inside.trim_start().starts_with("vol:") {
                return trimmed[..open].trim_end();
            }
        }
    }
    trimmed
}

fn split_trailing_bracket_tag(raw: &str) -> Option<(&str, &str)> {
    let trimmed = raw.trim_end();
    if !trimmed.ends_with(']') {
        return None;
    }
    let open = trimmed.rfind('[')?;
    let tag = trimmed[open + 1..trimmed.len() - 1].trim();
    let head = trimmed[..open].trim_end();
    Some((head, tag))
}

pub fn parse_wpctl_audio_devices(stdout: &str) -> Vec<AudioDeviceInfo> {
    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Section {
        None,
        Sinks,
        Sources,
        Filters,
        Other,
    }

    let mut in_audio = false;
    let mut section = Section::None;
    let mut devices: Vec<AudioDeviceInfo> = Vec::new();

    for raw_line in stdout.lines() {
        let trimmed_end = raw_line.trim_end();
        if trimmed_end.is_empty() {
            continue;
        }
        // Top-level domain headers start at column 0 without tree glyphs
        let first_char = trimmed_end.chars().next();
        if first_char.is_some_and(|c| c.is_ascii_alphabetic()) {
            in_audio = trimmed_end == "Audio";
            section = Section::None;
            continue;
        }
        if !in_audio {
            continue;
        }

        let stripped = trimmed_end.trim_start_matches(|c: char| {
            c.is_whitespace() || matches!(c, '│' | '├' | '└' | '─' | '|')
        });

        if stripped.eq_ignore_ascii_case("Sinks:") {
            section = Section::Sinks;
            continue;
        }
        if stripped.eq_ignore_ascii_case("Sources:") {
            section = Section::Sources;
            continue;
        }
        if stripped.eq_ignore_ascii_case("Filters:") {
            section = Section::Filters;
            continue;
        }
        if stripped.ends_with(':')
            && stripped
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphabetic())
        {
            section = Section::Other;
            continue;
        }

        if !matches!(section, Section::Sinks | Section::Sources | Section::Filters) {
            continue;
        }

        let (is_default, after_star) = match stripped.strip_prefix('*') {
            Some(rest) => (true, rest.trim_start()),
            None => (false, stripped),
        };

        let Some((id_str, rest)) = after_star.split_once('.') else {
            continue;
        };
        let id_str = id_str.trim();
        if !(1..=6).contains(&id_str.len()) || !id_str.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        let Ok(id) = id_str.parse::<u32>() else {
            continue;
        };
        if id == 0 || id > 999_999 {
            continue;
        }

        let (raw_name, kind) = match section {
            Section::Sinks => (strip_trailing_vol_tag(rest), "sink"),
            Section::Sources => (strip_trailing_vol_tag(rest), "source"),
            Section::Filters => {
                let Some((head, tag)) = split_trailing_bracket_tag(rest) else {
                    continue;
                };
                if tag == "Audio/Sink" || tag.starts_with("Audio/Sink/") {
                    (head, "sink")
                } else if tag == "Audio/Source" || tag.starts_with("Audio/Source/") {
                    (head, "source")
                } else {
                    continue;
                }
            }
            _ => continue,
        };

        let name = sanitize_audio_device_name(raw_name);
        if name.is_empty() || is_internal_audio_helper_node(&name) {
            continue;
        }
        if devices.iter().any(|existing| existing.id == id) {
            continue;
        }
        devices.push(AudioDeviceInfo {
            id,
            name,
            kind: kind.to_string(),
            is_default,
        });
        if devices.len() >= MAX_AUDIO_DEVICES {
            break;
        }
    }

    devices
}

#[cfg(target_os = "linux")]
pub(crate) fn run_wpctl(args: &[&str]) -> Result<String, String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    let mut child = Command::new("wpctl")
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "wpctl is unavailable.".to_string())?;

    let reader_handle = child.stdout.take().map(|stdout| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stdout.take(MAX_WPCTL_STDOUT_BYTES).read_to_end(&mut buf);
            buf
        })
    });

    let deadline = Instant::now() + WPCTL_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    if let Some(handle) = reader_handle {
                        let _ = handle.join();
                    }
                    return Err("wpctl timed out.".to_string());
                }
                std::thread::sleep(Duration::from_millis(15));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                if let Some(handle) = reader_handle {
                    let _ = handle.join();
                }
                return Err("wpctl failed.".to_string());
            }
        }
    };

    let bytes = match reader_handle {
        Some(handle) => handle.join().unwrap_or_default(),
        None => Vec::new(),
    };

    if !status.success() {
        return Err("wpctl exited with a non-zero status.".to_string());
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(target_os = "linux")]
pub fn list_audio_devices() -> AudioDevicesSnapshot {
    match run_wpctl(&["status"]) {
        Ok(stdout) => AudioDevicesSnapshot {
            supported: true,
            devices: parse_wpctl_audio_devices(&stdout),
        },
        Err(_) => AudioDevicesSnapshot {
            supported: false,
            devices: Vec::new(),
        },
    }
}

#[cfg(not(target_os = "linux"))]
pub fn list_audio_devices() -> AudioDevicesSnapshot {
    AudioDevicesSnapshot {
        supported: false,
        devices: Vec::new(),
    }
}

pub fn clamp_volume_ratio(volume: f64) -> Result<f64, String> {
    if !volume.is_finite() {
        return Err("Volume must be a finite number.".to_string());
    }
    Ok(volume.clamp(0.0, 1.0))
}

pub fn parse_wpctl_volume_output(stdout: &str) -> Option<(f64, bool)> {
    let trimmed = stdout.trim();
    let rest = trimmed.strip_prefix("Volume:")?.trim();
    let mut parts = rest.split_whitespace();
    let num_str = parts.next()?;
    let raw: f64 = num_str.parse().ok()?;
    if !raw.is_finite() {
        return None;
    }
    let muted = trimmed.contains("[MUTED]");
    Some((raw.clamp(0.0, 1.0), muted))
}

#[cfg(target_os = "linux")]
pub fn system_volume_get(target_sink: Option<&str>) -> Result<SystemVolumeSnapshot, String> {
    let target = validate_wpctl_target(target_sink)?;
    let Ok(stdout) = run_wpctl(&["get-volume", &target]) else {
        return Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        });
    };
    match parse_wpctl_volume_output(&stdout) {
        Some((volume, muted)) => Ok(SystemVolumeSnapshot {
            supported: true,
            volume,
            muted,
        }),
        None => Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        }),
    }
}

#[cfg(target_os = "linux")]
pub fn system_volume_set(
    volume: f64,
    target_sink: Option<&str>,
) -> Result<SystemVolumeSnapshot, String> {
    let clamped = clamp_volume_ratio(volume)?;
    let target = validate_wpctl_target(target_sink)?;
    let formatted = format!("{clamped:.2}");
    if run_wpctl(&["set-volume", &target, &formatted]).is_err() {
        return Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        });
    }
    system_volume_get(Some(&target))
}

#[cfg(target_os = "linux")]
pub fn system_volume_toggle_mute(
    target_sink: Option<&str>,
) -> Result<SystemVolumeSnapshot, String> {
    let target = validate_wpctl_target(target_sink)?;
    if run_wpctl(&["set-mute", &target, "toggle"]).is_err() {
        return Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        });
    }
    system_volume_get(Some(&target))
}

#[cfg(not(target_os = "linux"))]
pub fn system_volume_get(target_sink: Option<&str>) -> Result<SystemVolumeSnapshot, String> {
    let _ = validate_wpctl_target(target_sink)?;
    Ok(SystemVolumeSnapshot {
        supported: false,
        volume: 0.0,
        muted: false,
    })
}

#[cfg(not(target_os = "linux"))]
pub fn system_volume_set(
    volume: f64,
    target_sink: Option<&str>,
) -> Result<SystemVolumeSnapshot, String> {
    let _ = clamp_volume_ratio(volume)?;
    let _ = validate_wpctl_target(target_sink)?;
    Ok(SystemVolumeSnapshot {
        supported: false,
        volume: 0.0,
        muted: false,
    })
}

#[cfg(not(target_os = "linux"))]
pub fn system_volume_toggle_mute(
    target_sink: Option<&str>,
) -> Result<SystemVolumeSnapshot, String> {
    let _ = validate_wpctl_target(target_sink)?;
    Ok(SystemVolumeSnapshot {
        supported: false,
        volume: 0.0,
        muted: false,
    })
}

#[cfg(target_os = "linux")]
fn run_busctl(args: &[&str]) -> Result<String, String> {
    let output = std::process::Command::new("busctl")
        .arg("--user")
        .arg("--timeout=2s")
        .args(args)
        .output()
        .map_err(|err| format!("busctl unavailable: {err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("busctl exited with status {}", output.status)
        } else {
            stderr
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

#[cfg(target_os = "linux")]
fn identity_cache() -> &'static Mutex<HashMap<String, String>> {
    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(target_os = "linux")]
fn resolve_player_identity(bus: &str) -> String {
    {
        let cache = identity_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(cached) = cache.get(bus) {
            return cached.clone();
        }
    }

    let fetched = run_busctl(&[
        "--json=short",
        "get-property",
        bus,
        "/org/mpris/MediaPlayer2",
        "org.mpris.MediaPlayer2",
        "Identity",
    ])
    .ok()
    .and_then(|out| parse_mpris_json_string(&out))
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());

    if let Some(identity) = fetched {
        let mut cache = identity_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        cache.insert(bus.to_string(), identity.clone());
        return identity;
    }

    format_bus_fallback_name(bus)
}

#[cfg(target_os = "linux")]
pub fn media_status(preferred_bus: Option<&str>) -> MediaStatusSnapshot {
    let Ok(list_out) = run_busctl(&["list", "--no-legend", "--acquired"]) else {
        return unsupported_media_status();
    };

    let mut buses = parse_busctl_player_list(&list_out);
    buses.truncate(MAX_MPRIS_PLAYERS);

    {
        let mut cache = identity_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        cache.retain(|k, _| buses.iter().any(|b| b == k));
    }

    let mut players = Vec::new();
    for bus in buses {
        let Ok(props_out) = run_busctl(&[
            "--json=short",
            "call",
            &bus,
            "/org/mpris/MediaPlayer2",
            "org.freedesktop.DBus.Properties",
            "GetAll",
            "s",
            "org.mpris.MediaPlayer2.Player",
        ]) else {
            continue;
        };
        let parsed = parse_mpris_player_props_json(&props_out);
        let name = resolve_player_identity(&bus);
        let art_url = parsed
            .raw_art_url
            .as_deref()
            .and_then(load_local_art_data_url);

        players.push(MediaPlayerInfo {
            bus_name: bus,
            name,
            status: parsed.status,
            title: parsed.title,
            artist: parsed.artist,
            length_us: parsed.length_us,
            position_us: parsed.position_us,
            art_url,
        });
    }

    let active_bus = pick_active_bus(&players, preferred_bus);
    MediaStatusSnapshot {
        supported: true,
        active_bus,
        players,
    }
}

#[cfg(target_os = "linux")]
pub fn media_control(bus_name: &str, action: &str) -> Result<MediaStatusSnapshot, String> {
    if !is_valid_mpris_bus(bus_name) {
        return Err("Invalid MPRIS media player bus name.".to_string());
    }
    let Some(method) = mpris_method_for_action(action) else {
        return Err("Unsupported media control action.".to_string());
    };
    run_busctl(&[
        "call",
        bus_name,
        "/org/mpris/MediaPlayer2",
        "org.mpris.MediaPlayer2.Player",
        method,
    ])?;
    Ok(media_status(Some(bus_name)))
}

fn unsupported_media_status() -> MediaStatusSnapshot {
    MediaStatusSnapshot {
        supported: false,
        active_bus: None,
        players: Vec::new(),
    }
}

#[cfg_attr(target_os = "linux", allow(dead_code))]
fn unsupported_media_control() -> Result<MediaStatusSnapshot, String> {
    Ok(unsupported_media_status())
}

#[cfg(not(target_os = "linux"))]
pub fn media_status(_preferred_bus: Option<&str>) -> MediaStatusSnapshot {
    unsupported_media_status()
}

#[cfg(not(target_os = "linux"))]
pub fn media_control(_bus_name: &str, _action: &str) -> Result<MediaStatusSnapshot, String> {
    unsupported_media_control()
}

#[cfg(test)]
mod tests {
    use super::{
        clamp_volume_ratio, format_bus_fallback_name, is_valid_mpris_bus, load_local_art_data_url,
        mpris_method_for_action, parse_busctl_player_list, parse_mpris_json_string,
        parse_mpris_player_props_json, parse_wpctl_audio_devices, parse_wpctl_volume_output,
        pick_active_bus, validate_wpctl_target, AudioDeviceInfo, MediaPlayerInfo, ParsedMprisProps,
    };
    use std::fs;
    use std::path::PathBuf;
    use url::Url;

    fn unique_temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-media-{name}-{}-{}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn valid_mpris_bus_validator_blocks_injection_and_malformed_names() {
        assert!(is_valid_mpris_bus("org.mpris.MediaPlayer2.spotify"));
        assert!(is_valid_mpris_bus("org.mpris.MediaPlayer2.chromium.instance1234"));
        assert!(is_valid_mpris_bus("org.mpris.MediaPlayer2.sci-sonic_1"));
        assert!(!is_valid_mpris_bus("org.mpris.MediaPlayer2."));
        assert!(!is_valid_mpris_bus("org.mpris.MediaPlayer2..spotify"));
        assert!(!is_valid_mpris_bus("org.mpris.MediaPlayer2.spotify."));
        assert!(!is_valid_mpris_bus("org.freedesktop.DBus"));
        assert!(!is_valid_mpris_bus("org.mpris.MediaPlayer2.spotify;rm -rf /"));
        let too_long = format!("org.mpris.MediaPlayer2.{}", "a".repeat(240));
        assert!(!is_valid_mpris_bus(&too_long));
    }

    #[test]
    fn parses_busctl_list_and_fallback_names() {
        let sample = "\
org.freedesktop.DBus                 - - - - - - -
org.mpris.MediaPlayer2.spotify       1234 spotify user :1.42 user@1000.service - -
org.mpris.MediaPlayer2.chromium.instance99 5678 chromium user :1.88 - - -
org.mpris.MediaPlayer2.spotify       1234 spotify user :1.42 user@1000.service - -
";
        assert_eq!(
            parse_busctl_player_list(sample),
            vec![
                "org.mpris.MediaPlayer2.spotify".to_string(),
                "org.mpris.MediaPlayer2.chromium.instance99".to_string(),
            ]
        );
        assert_eq!(
            format_bus_fallback_name("org.mpris.MediaPlayer2.spotify"),
            "Spotify"
        );
        assert_eq!(mpris_method_for_action("play-pause"), Some("PlayPause"));
        assert_eq!(mpris_method_for_action("pause"), Some("Pause"));
        assert_eq!(mpris_method_for_action("next"), Some("Next"));
        assert_eq!(mpris_method_for_action("previous"), Some("Previous"));
        assert_eq!(mpris_method_for_action("stop"), None);
    }

    #[test]
    fn parses_mpris_json_string_and_get_all_props_with_progress_and_art() {
        assert_eq!(
            parse_mpris_json_string(r#"{"type":"s","data":"Playing"}"#),
            Some("Playing".to_string())
        );
        let props = r#"{"type":"a{sv}","data":[{"PlaybackStatus":{"type":"s","data":"Playing"},"Position":{"type":"x","data":45000000},"Metadata":{"type":"a{sv}","data":{"xesam:title":{"type":"s","data":"\"Golden\" Throne"},"xesam:artist":{"type":"as","data":["Mechanicus","Custodes"]},"mpris:length":{"type":"t","data":180000000},"mpris:artUrl":{"type":"s","data":"file:///tmp/cover.png"}}}}]}"#;
        assert_eq!(
            parse_mpris_player_props_json(props),
            ParsedMprisProps {
                status: "Playing".to_string(),
                title: "\"Golden\" Throne".to_string(),
                artist: "Mechanicus, Custodes".to_string(),
                length_us: Some(180_000_000),
                position_us: Some(45_000_000),
                raw_art_url: Some("file:///tmp/cover.png".to_string()),
            }
        );
        let string_artist = r#"{"type":"a{sv}","data":[{"Metadata":{"type":"a{sv}","data":{"xesam:title":{"type":"s","data":"Vigil"},"xesam:artist":{"type":"s","data":"Solo"}}}}]}"#;
        assert_eq!(
            parse_mpris_player_props_json(string_artist),
            ParsedMprisProps {
                status: "Stopped".to_string(),
                title: "Vigil".to_string(),
                artist: "Solo".to_string(),
                length_us: None,
                position_us: None,
                raw_art_url: None,
            }
        );
        assert_eq!(
            parse_mpris_player_props_json("not json"),
            ParsedMprisProps {
                status: "Stopped".to_string(),
                title: String::new(),
                artist: String::new(),
                length_us: None,
                position_us: None,
                raw_art_url: None,
            }
        );
    }

    #[test]
    fn local_art_loader_validates_file_scheme_magic_bytes_symlinks_and_caches() {
        let dir = unique_temp_dir("art");
        let png_path = dir.join("cover.png");
        let png_bytes = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01];
        fs::write(&png_path, png_bytes).expect("write png");

        let file_url = Url::from_file_path(&png_path).expect("file url").to_string();
        let encoded1 = load_local_art_data_url(&file_url).expect("encode png");
        assert!(encoded1.starts_with("data:image/png;base64,"));
        // Second call hits cache and matches
        let encoded2 = load_local_art_data_url(&file_url).expect("cached png");
        assert_eq!(encoded1, encoded2);

        // Remote URLs rejected (zero SSRF)
        assert!(load_local_art_data_url("https://example.com/art.png").is_none());
        assert!(load_local_art_data_url("http://127.0.0.1/art.png").is_none());

        // Invalid magic bytes rejected
        let fake_path = dir.join("fake.png");
        fs::write(&fake_path, b"not a real image").expect("write fake");
        let fake_url = Url::from_file_path(&fake_path).expect("fake url").to_string();
        assert!(load_local_art_data_url(&fake_url).is_none());

        #[cfg(unix)]
        {
            let link_path = dir.join("link.png");
            std::os::unix::fs::symlink(&png_path, &link_path).expect("symlink");
            let link_url = Url::from_file_path(&link_path).expect("link url").to_string();
            assert!(load_local_art_data_url(&link_url).is_none());
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn wpctl_output_parsing_and_volume_clamping() {
        assert_eq!(parse_wpctl_volume_output("Volume: 0.65\n"), Some((0.65, false)));
        assert_eq!(
            parse_wpctl_volume_output("Volume: 0.40 [MUTED]\n"),
            Some((0.40, true))
        );
        assert_eq!(parse_wpctl_volume_output("Volume: 1.50\n"), Some((1.0, false)));
        assert_eq!(parse_wpctl_volume_output("Error: sink not found"), None);

        assert_eq!(clamp_volume_ratio(0.5), Ok(0.5));
        assert_eq!(clamp_volume_ratio(-0.2), Ok(0.0));
        assert_eq!(clamp_volume_ratio(2.5), Ok(1.0));
        assert!(clamp_volume_ratio(f64::NAN).is_err());
        assert!(clamp_volume_ratio(f64::INFINITY).is_err());
    }

    #[test]
    fn picks_preferred_then_playing_then_first() {
        let players = vec![
            MediaPlayerInfo {
                bus_name: "org.mpris.MediaPlayer2.a".to_string(),
                name: "A".to_string(),
                status: "Paused".to_string(),
                title: String::new(),
                artist: String::new(),
                length_us: None,
                position_us: None,
                art_url: None,
            },
            MediaPlayerInfo {
                bus_name: "org.mpris.MediaPlayer2.b".to_string(),
                name: "B".to_string(),
                status: "Playing".to_string(),
                title: String::new(),
                artist: String::new(),
                length_us: None,
                position_us: None,
                art_url: None,
            },
        ];
        assert_eq!(
            pick_active_bus(&players, Some("org.mpris.MediaPlayer2.a")),
            Some("org.mpris.MediaPlayer2.a".to_string())
        );
        assert_eq!(
            pick_active_bus(&players, None),
            Some("org.mpris.MediaPlayer2.b".to_string())
        );
    }

    #[test]
    fn validate_wpctl_target_allows_default_and_1_to_6_digit_ids_only() {
        assert_eq!(validate_wpctl_target(None), Ok("@DEFAULT_AUDIO_SINK@".to_string()));
        assert_eq!(validate_wpctl_target(Some("")), Ok("@DEFAULT_AUDIO_SINK@".to_string()));
        assert_eq!(
            validate_wpctl_target(Some("@DEFAULT_AUDIO_SINK@")),
            Ok("@DEFAULT_AUDIO_SINK@".to_string())
        );
        assert_eq!(validate_wpctl_target(Some("1")), Ok("1".to_string()));
        assert_eq!(validate_wpctl_target(Some("134")), Ok("134".to_string()));
        assert_eq!(validate_wpctl_target(Some("999999")), Ok("999999".to_string()));
        assert!(validate_wpctl_target(Some("0")).is_err());
        assert!(validate_wpctl_target(Some("1000000")).is_err());
        assert!(validate_wpctl_target(Some("-42")).is_err());
        assert!(validate_wpctl_target(Some("42 --option")).is_err());
        assert!(validate_wpctl_target(Some("@DEFAULT_AUDIO_SOURCE@")).is_err());
        assert!(validate_wpctl_target(Some("42;rm -rf /")).is_err());
    }

    #[test]
    fn parse_wpctl_audio_devices_parses_sinks_sources_filters_skips_helpers_and_sanitizes() {
        let sample = "\
PipeWire 'pipewire-0' [1.6.12]
 └─ Clients:
        32. WirePlumber [1.6.12]

Audio
 ├─ Devices:
 │      56. Starship Audio [alsa]
 │
 ├─ Sinks:
 │      34. GA102 HDMI [LS49AG95] [vol: 0.40]
 │  *   70. SSL 2+ Mk II\u{202E}\u{0007} 0                      [vol: 1.00]
 │
 ├─ Sources:
 │      61. Starship Mic [vol: 1.00]
 │
 ├─ Filters:
 │    - loopback-1
 │      44. alsa_output.usb-SSL.HiFi__Line2__sink [Audio/Sink]
 │      45. alsa_output.usb-SSL.HiFi__Line2__sink.split [Stream/Output/Audio/Internal]
 │      68. alsa_input.usb-SSL.HiFi__Mic1__source [Audio/Source]
 │      69. alsa_input.usb-SSL.HiFi__Mic1__source.split [Audio/Source]
 │    - superwhisper-muffle
 │     123. superwhisper_muffle [Audio/Sink]
 │    - ee_sink_group
 │  *  134. easyeffects_sink [Audio/Sink]
 │     168. ee_soe_limiter [(null)]
 │    - ee_source_group
 │     135. easyeffects_source [Audio/Source/Virtual]
 │
 └─ Streams:
       162. Antigravity

Video
 ├─ Sinks:
 │      999. Camera Sink [vol: 1.00]
";
        let devices = parse_wpctl_audio_devices(sample);
        assert_eq!(
            devices,
            vec![
                AudioDeviceInfo {
                    id: 34,
                    name: "GA102 HDMI [LS49AG95]".to_string(),
                    kind: "sink".to_string(),
                    is_default: false,
                },
                AudioDeviceInfo {
                    id: 70,
                    name: "SSL 2+ Mk II 0".to_string(),
                    kind: "sink".to_string(),
                    is_default: true,
                },
                AudioDeviceInfo {
                    id: 61,
                    name: "Starship Mic".to_string(),
                    kind: "source".to_string(),
                    is_default: false,
                },
                AudioDeviceInfo {
                    id: 44,
                    name: "alsa_output.usb-SSL.HiFi__Line2__sink".to_string(),
                    kind: "sink".to_string(),
                    is_default: false,
                },
                AudioDeviceInfo {
                    id: 68,
                    name: "alsa_input.usb-SSL.HiFi__Mic1__source".to_string(),
                    kind: "source".to_string(),
                    is_default: false,
                },
                AudioDeviceInfo {
                    id: 134,
                    name: "easyeffects_sink".to_string(),
                    kind: "sink".to_string(),
                    is_default: true,
                },
                AudioDeviceInfo {
                    id: 135,
                    name: "easyeffects_source".to_string(),
                    kind: "source".to_string(),
                    is_default: false,
                },
            ]
        );

        // Name cap <= 128 chars and list cap <= 64
        let mut huge = String::from("Audio\n ├─ Sinks:\n");
        let long_name = "A".repeat(200);
        for i in 1..=80u32 {
            huge.push_str(&format!(" │      {i}. {long_name} [vol: 0.50]\n"));
        }
        let capped = parse_wpctl_audio_devices(&huge);
        assert_eq!(capped.len(), 64);
        assert_eq!(capped[0].name.chars().count(), 128);
    }

    #[test]
    fn unsupported_media_control_returns_ok_with_supported_false() {
        let snapshot =
            super::unsupported_media_control().expect("unsupported media_control is a no-op");
        assert!(!snapshot.supported);
        assert!(snapshot.active_bus.is_none());
        assert!(snapshot.players.is_empty());

        #[cfg(not(target_os = "linux"))]
        {
            let direct = super::media_control("org.mpris.MediaPlayer2.spotify", "play-pause")
                .expect("non-linux media_control is a no-op");
            assert_eq!(direct, snapshot);
        }
    }
}
