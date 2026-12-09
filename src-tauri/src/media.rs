use serde::{Deserialize, Serialize};
use serde_json::Value;
#[cfg(target_os = "linux")]
use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MediaPlayerInfo {
    pub bus_name: String,
    pub name: String,
    pub status: String,
    pub title: String,
    pub artist: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MediaStatusSnapshot {
    pub supported: bool,
    pub active_bus: Option<String>,
    pub players: Vec<MediaPlayerInfo>,
}

const MPRIS_PREFIX: &str = "org.mpris.MediaPlayer2.";
#[cfg(target_os = "linux")]
const MAX_MPRIS_PLAYERS: usize = 16;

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

fn extract_title_artist(map: &serde_json::Map<String, Value>) -> (String, String) {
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

    (title, artist)
}

pub fn parse_mpris_player_props_json(stdout: &str) -> (String, String, String) {
    let Ok(parsed) = serde_json::from_str::<Value>(stdout) else {
        return ("Stopped".to_string(), String::new(), String::new());
    };
    let Some(props) = parsed
        .get("data")
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(Value::as_object)
    else {
        return ("Stopped".to_string(), String::new(), String::new());
    };

    let status = props
        .get("PlaybackStatus")
        .and_then(|entry| entry.get("data"))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Stopped")
        .to_string();

    let (title, artist) = props
        .get("Metadata")
        .and_then(|entry| entry.get("data"))
        .and_then(Value::as_object)
        .map(extract_title_artist)
        .unwrap_or_default();

    (status, title, artist)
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
        let (status, title, artist) = parse_mpris_player_props_json(&props_out);
        let name = resolve_player_identity(&bus);

        players.push(MediaPlayerInfo {
            bus_name: bus,
            name,
            status,
            title,
            artist,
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
        format_bus_fallback_name, is_valid_mpris_bus, mpris_method_for_action,
        parse_busctl_player_list, parse_mpris_json_string, parse_mpris_player_props_json,
        pick_active_bus, MediaPlayerInfo,
    };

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
        assert_eq!(mpris_method_for_action("next"), Some("Next"));
        assert_eq!(mpris_method_for_action("previous"), Some("Previous"));
        assert_eq!(mpris_method_for_action("stop"), None);
    }

    #[test]
    fn parses_mpris_json_string_and_get_all_props_with_escaped_quotes_and_multi_artists() {
        assert_eq!(
            parse_mpris_json_string(r#"{"type":"s","data":"Playing"}"#),
            Some("Playing".to_string())
        );
        let props = r#"{"type":"a{sv}","data":[{"PlaybackStatus":{"type":"s","data":"Playing"},"Metadata":{"type":"a{sv}","data":{"xesam:title":{"type":"s","data":"\"Golden\" Throne"},"xesam:artist":{"type":"as","data":["Mechanicus","Custodes"]}}}}]}"#;
        assert_eq!(
            parse_mpris_player_props_json(props),
            (
                "Playing".to_string(),
                "\"Golden\" Throne".to_string(),
                "Mechanicus, Custodes".to_string()
            )
        );
        let string_artist = r#"{"type":"a{sv}","data":[{"Metadata":{"type":"a{sv}","data":{"xesam:title":{"type":"s","data":"Vigil"},"xesam:artist":{"type":"s","data":"Solo"}}}}]}"#;
        assert_eq!(
            parse_mpris_player_props_json(string_artist),
            ("Stopped".to_string(), "Vigil".to_string(), "Solo".to_string())
        );
        assert_eq!(
            parse_mpris_player_props_json("not json"),
            ("Stopped".to_string(), String::new(), String::new())
        );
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
            },
            MediaPlayerInfo {
                bus_name: "org.mpris.MediaPlayer2.b".to_string(),
                name: "B".to_string(),
                status: "Playing".to_string(),
                title: String::new(),
                artist: String::new(),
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
