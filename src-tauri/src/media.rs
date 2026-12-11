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
pub fn system_volume_get() -> SystemVolumeSnapshot {
    let Ok(output) = std::process::Command::new("wpctl")
        .args(["get-volume", "@DEFAULT_AUDIO_SINK@"])
        .output()
    else {
        return SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        };
    };
    if !output.status.success() {
        return SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        };
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    match parse_wpctl_volume_output(&stdout) {
        Some((volume, muted)) => SystemVolumeSnapshot {
            supported: true,
            volume,
            muted,
        },
        None => SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        },
    }
}

#[cfg(target_os = "linux")]
pub fn system_volume_set(volume: f64) -> Result<SystemVolumeSnapshot, String> {
    let clamped = clamp_volume_ratio(volume)?;
    let formatted = format!("{clamped:.2}");
    let Ok(output) = std::process::Command::new("wpctl")
        .args(["set-volume", "@DEFAULT_AUDIO_SINK@", &formatted])
        .output()
    else {
        return Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        });
    };
    if !output.status.success() {
        return Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        });
    }
    Ok(system_volume_get())
}

#[cfg(target_os = "linux")]
pub fn system_volume_toggle_mute() -> Result<SystemVolumeSnapshot, String> {
    let Ok(output) = std::process::Command::new("wpctl")
        .args(["set-mute", "@DEFAULT_AUDIO_SINK@", "toggle"])
        .output()
    else {
        return Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        });
    };
    if !output.status.success() {
        return Ok(SystemVolumeSnapshot {
            supported: false,
            volume: 0.0,
            muted: false,
        });
    }
    Ok(system_volume_get())
}

#[cfg(not(target_os = "linux"))]
pub fn system_volume_get() -> SystemVolumeSnapshot {
    SystemVolumeSnapshot {
        supported: false,
        volume: 0.0,
        muted: false,
    }
}

#[cfg(not(target_os = "linux"))]
pub fn system_volume_set(volume: f64) -> Result<SystemVolumeSnapshot, String> {
    let _ = clamp_volume_ratio(volume)?;
    Ok(SystemVolumeSnapshot {
        supported: false,
        volume: 0.0,
        muted: false,
    })
}

#[cfg(not(target_os = "linux"))]
pub fn system_volume_toggle_mute() -> Result<SystemVolumeSnapshot, String> {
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
        return MediaStatusSnapshot {
            supported: false,
            active_bus: None,
            players: Vec::new(),
        };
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

#[cfg(not(target_os = "linux"))]
pub fn media_status(_preferred_bus: Option<&str>) -> MediaStatusSnapshot {
    MediaStatusSnapshot {
        supported: false,
        active_bus: None,
        players: Vec::new(),
    }
}

#[cfg(not(target_os = "linux"))]
pub fn media_control(_bus_name: &str, _action: &str) -> Result<MediaStatusSnapshot, String> {
    Err("System media control is currently supported on Linux (MPRIS2).".to_string())
}

#[cfg(test)]
mod tests {
    use super::{
        clamp_volume_ratio, format_bus_fallback_name, is_valid_mpris_bus, load_local_art_data_url,
        mpris_method_for_action, parse_busctl_player_list, parse_mpris_json_string,
        parse_mpris_player_props_json, parse_wpctl_volume_output, pick_active_bus, MediaPlayerInfo,
        ParsedMprisProps,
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
}
