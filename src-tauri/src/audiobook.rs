//! Local Audiobook source scanning, Ambient Loop listing, and custom `desk-audio://`
//! byte-range streaming protocol with strict webview, origin, lock, and symlink isolation.

use std::cmp::Ordering;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::http::{header, Method, Request, Response, StatusCode};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

use crate::auth::AppLockState;
use crate::library_adler::{AudiobookTrack, BookAudiobookState, LibraryAdlerStore};

pub const MAX_SCAN_ENTRIES: usize = 2_000;
pub const MAX_AUDIOBOOK_TRACKS: usize = 200;
pub const MAX_AUDIOBOOK_FILE_BYTES: u64 = 4 * 1024 * 1024 * 1024; // 4 GiB
pub const MAX_AMBIENT_FILES: usize = 24;
pub const MAX_AMBIENT_FILE_BYTES: u64 = 25 * 1024 * 1024; // 25 MiB
pub const MAX_RANGE_CHUNK: u64 = 1024 * 1024; // 1 MiB

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AmbientLoopEntry {
    pub filename: String,
    pub label: String,
    pub size_bytes: u64,
}

/// Maps allowed audio file extensions (case-insensitive) to their MIME type.
pub fn audio_mime_for_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "m4b" => Some("audio/mp4"),
        "mp3" => Some("audio/mpeg"),
        "ogg" => Some("audio/ogg"),
        "opus" => Some("audio/opus"),
        "flac" => Some("audio/flac"),
        "wav" => Some("audio/wav"),
        _ => None,
    }
}

/// Natural sort comparison (`01` < `02` < `10`, case-insensitive on ASCII letters).
pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let mut i = 0;
    let mut j = 0;

    while i < ab.len() && j < bb.len() {
        let a_digit = ab[i].is_ascii_digit();
        let b_digit = bb[j].is_ascii_digit();

        if a_digit && b_digit {
            let a_start = i;
            while i < ab.len() && ab[i].is_ascii_digit() {
                i += 1;
            }
            let b_start = j;
            while j < bb.len() && bb[j].is_ascii_digit() {
                j += 1;
            }
            let a_run = &ab[a_start..i];
            let b_run = &bb[b_start..j];

            let a_trim = trim_leading_zeros(a_run);
            let b_trim = trim_leading_zeros(b_run);

            match a_trim.len().cmp(&b_trim.len()) {
                Ordering::Equal => match a_trim.cmp(b_trim) {
                    Ordering::Equal => {
                        // Shorter leading-zero prefix sorts first only if we need deterministic tiebreak later
                        if a_run.len() != b_run.len() {
                            return a_run.len().cmp(&b_run.len());
                        }
                    }
                    ord => return ord,
                },
                ord => return ord,
            }
        } else {
            let ac = ab[i].to_ascii_lowercase();
            let bc = bb[j].to_ascii_lowercase();
            if ac != bc {
                return ac.cmp(&bc);
            }
            i += 1;
            j += 1;
        }
    }

    ab.len().cmp(&bb.len()).then_with(|| a.cmp(b))
}

fn trim_leading_zeros(digits: &[u8]) -> &[u8] {
    let first_non_zero = digits.iter().position(|&b| b != b'0');
    match first_non_zero {
        Some(idx) => &digits[idx..],
        None => b"0",
    }
}

fn has_hidden_segment(path: &Path) -> bool {
    path.components().any(|comp| match comp {
        Component::Normal(seg) => seg.to_str().is_none_or(|s| s.starts_with('.')),
        _ => false,
    })
}

fn is_inside_app_data(canonical_target: &Path, app_data_dir: Option<&Path>) -> bool {
    let Some(app_dir) = app_data_dir else {
        return false;
    };
    if let Ok(canonical_app) = fs::canonicalize(app_dir) {
        if canonical_target.starts_with(&canonical_app) {
            return true;
        }
    }
    canonical_target.starts_with(app_dir)
}

fn is_safe_single_filename(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && !name.contains('\0')
}

fn format_track_title(path: &Path, fallback: &str) -> String {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    stem.unwrap_or(fallback).to_string()
}

fn format_ambient_label(filename: &str) -> String {
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(filename);
    let cleaned = stem.replace(['_', '-'], " ");
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        filename.to_string()
    } else {
        collapsed
    }
}

/// Scans a user-selected single audio file or folder of chapter audio files.
/// Enforces non-symlink checks, audio extension allowlist, natural sorting,
/// `<app_data_dir>` exclusion, hidden-segment rejection, and size/count caps.
pub fn scan_audiobook_source(
    raw_path: &str,
    app_data_dir: Option<&Path>,
) -> Result<BookAudiobookState, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Choose an audiobook file or folder first.".to_string());
    }
    let raw = Path::new(trimmed);
    let meta = fs::symlink_metadata(raw)
        .map_err(|_| "Selected audiobook file or folder does not exist.".to_string())?;
    if meta.file_type().is_symlink() {
        return Err("Symlinks are not permitted for audiobook sources.".to_string());
    }
    let canonical = fs::canonicalize(raw)
        .map_err(|_| "Could not resolve audiobook path.".to_string())?;

    if has_hidden_segment(&canonical) {
        return Err("Hidden files and folders are not permitted for audiobook sources.".to_string());
    }
    if is_inside_app_data(&canonical, app_data_dir) {
        return Err("Audiobook sources cannot reside inside Valdorian Desk app data.".to_string());
    }

    if meta.is_file() {
        if audio_mime_for_path(&canonical).is_none() {
            return Err(
                "Unsupported audio format. Supported: .m4b, .mp3, .ogg, .opus, .flac, .wav."
                    .to_string(),
            );
        }
        let size = meta.len();
        if size == 0 || size > MAX_AUDIOBOOK_FILE_BYTES {
            return Err("Audiobook file must be non-empty and under 4 GiB.".to_string());
        }
        let rel_name = canonical
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| is_safe_single_filename(s))
            .ok_or_else(|| "Audiobook filename is not valid UTF-8.".to_string())?
            .to_string();
        let title = format_track_title(&canonical, &rel_name);
        return Ok(BookAudiobookState {
            source_kind: "file".to_string(),
            source_path: canonical.to_string_lossy().to_string(),
            tracks: vec![AudiobookTrack {
                index: 0,
                title,
                rel_name,
                size_bytes: size,
            }],
            track_index: 0,
            position_seconds: 0.0,
            playback_rate: 1.0,
            audio_bookmarks: Vec::new(),
        });
    }

    if !meta.is_dir() {
        return Err("Selected audiobook path must be a regular file or folder.".to_string());
    }

    let entries = fs::read_dir(&canonical)
        .map_err(|_| "Could not read audiobook folder.".to_string())?;
    let mut found: Vec<(String, String, u64)> = Vec::new();
    let mut scanned = 0usize;

    for entry_res in entries {
        scanned += 1;
        if scanned > MAX_SCAN_ENTRIES {
            break;
        }
        let Ok(entry) = entry_res else {
            continue;
        };
        let os_name = entry.file_name();
        let Some(rel_name) = os_name.to_str() else {
            continue;
        };
        if !is_safe_single_filename(rel_name) {
            continue;
        }
        let entry_path = entry.path();
        let Ok(entry_meta) = fs::symlink_metadata(&entry_path) else {
            continue;
        };
        if entry_meta.file_type().is_symlink() || !entry_meta.is_file() {
            continue;
        }
        if audio_mime_for_path(&entry_path).is_none() {
            continue;
        }
        let size = entry_meta.len();
        if size == 0 || size > MAX_AUDIOBOOK_FILE_BYTES {
            continue;
        }
        let Ok(canon_entry) = fs::canonicalize(&entry_path) else {
            continue;
        };
        if !canon_entry.starts_with(&canonical) || canon_entry.parent() != Some(canonical.as_path()) {
            continue;
        }
        let title = format_track_title(&canon_entry, rel_name);
        found.push((rel_name.to_string(), title, size));
    }

    found.sort_by(|a, b| natural_cmp(&a.0, &b.0));
    found.truncate(MAX_AUDIOBOOK_TRACKS);

    if found.is_empty() {
        return Err(
            "No supported audio files (.m4b, .mp3, .ogg, .opus, .flac, .wav) found in folder."
                .to_string(),
        );
    }

    let tracks = found
        .into_iter()
        .enumerate()
        .map(|(index, (rel_name, title, size_bytes))| AudiobookTrack {
            index,
            title,
            rel_name,
            size_bytes,
        })
        .collect();

    Ok(BookAudiobookState {
        source_kind: "folder".to_string(),
        source_path: canonical.to_string_lossy().to_string(),
        tracks,
        track_index: 0,
        position_seconds: 0.0,
        playback_rate: 1.0,
        audio_bookmarks: Vec::new(),
    })
}

/// Lists safe local ambient loop audio files inside `<app_data_dir>/ambient/`.
pub fn list_ambient_loops(app_data_dir: &Path) -> Result<Vec<AmbientLoopEntry>, String> {
    let ambient_dir = app_data_dir.join("ambient");
    let meta = match fs::symlink_metadata(&ambient_dir) {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(_) => return Err("Could not inspect ambient loops folder.".to_string()),
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Err("Ambient loops folder is not a regular directory.".to_string());
    }
    let canonical_ambient = fs::canonicalize(&ambient_dir)
        .map_err(|_| "Could not resolve ambient loops folder.".to_string())?;

    let entries = fs::read_dir(&canonical_ambient)
        .map_err(|_| "Could not read ambient loops folder.".to_string())?;
    let mut out: Vec<AmbientLoopEntry> = Vec::new();
    let mut scanned = 0usize;

    for entry_res in entries {
        scanned += 1;
        if scanned > MAX_SCAN_ENTRIES {
            break;
        }
        let Ok(entry) = entry_res else {
            continue;
        };
        let os_name = entry.file_name();
        let Some(filename) = os_name.to_str() else {
            continue;
        };
        if !is_safe_single_filename(filename) {
            continue;
        }
        let entry_path = entry.path();
        let Ok(entry_meta) = fs::symlink_metadata(&entry_path) else {
            continue;
        };
        if entry_meta.file_type().is_symlink() || !entry_meta.is_file() {
            continue;
        }
        if audio_mime_for_path(&entry_path).is_none() {
            continue;
        }
        let size_bytes = entry_meta.len();
        if size_bytes == 0 || size_bytes > MAX_AMBIENT_FILE_BYTES {
            continue;
        }
        let Ok(canon_entry) = fs::canonicalize(&entry_path) else {
            continue;
        };
        if !canon_entry.starts_with(&canonical_ambient)
            || canon_entry.parent() != Some(canonical_ambient.as_path())
        {
            continue;
        }
        out.push(AmbientLoopEntry {
            label: format_ambient_label(filename),
            filename: filename.to_string(),
            size_bytes,
        });
    }

    out.sort_by(|a, b| natural_cmp(&a.filename, &b.filename));
    out.truncate(MAX_AMBIENT_FILES);
    Ok(out)
}

/// Ensures `<app_data_dir>/ambient/` exists (and is not a symlink) and opens it in the OS file manager.
pub fn open_ambient_loops_folder(
    app: &tauri::AppHandle,
    app_data_dir: &Path,
) -> Result<(), String> {
    let ambient_dir = app_data_dir.join("ambient");
    match fs::symlink_metadata(&ambient_dir) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err("Ambient loops folder is not a regular directory.".to_string());
            }
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir_all(&ambient_dir)
                .map_err(|_| "Could not create ambient loops folder.".to_string())?;
        }
        Err(_) => return Err("Could not inspect ambient loops folder.".to_string()),
    }
    let canonical = fs::canonicalize(&ambient_dir)
        .map_err(|_| "Could not resolve ambient loops folder.".to_string())?;
    app.opener()
        .open_path(canonical.to_string_lossy().to_string(), None::<&str>)
        .map_err(|_| "Could not open ambient loops folder.".to_string())
}

/// Opens an audio file without following symlinks (`O_NOFOLLOW` on Unix) and verifies
/// post-open `metadata().is_file()` (Forgejo #73).
pub(crate) fn open_audio_file_nofollow(path: &Path) -> Result<File, u16> {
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
    let file = opts.open(path).map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            404u16
        } else {
            403u16
        }
    })?;
    let meta = file.metadata().map_err(|_| 403u16)?;
    if !meta.is_file() {
        return Err(403u16);
    }
    Ok(file)
}

/// Parses a single HTTP `Range: bytes=start-end` or `bytes=start-` header, rejecting
/// multi-range or out-of-bounds headers, and clamping the chunk length to `max_chunk`.
pub fn parse_byte_range(header: &str, total_len: u64, max_chunk: u64) -> Result<(u64, u64), ()> {
    if total_len == 0 || max_chunk == 0 {
        return Err(());
    }
    let trimmed = header.trim();
    let spec = trimmed.strip_prefix("bytes=").ok_or(())?.trim();
    if spec.is_empty() || spec.contains(',') {
        return Err(());
    }
    let (start_str, end_str) = spec.split_once('-').ok_or(())?;
    let start_s = start_str.trim();
    let end_s = end_str.trim();
    if start_s.is_empty() || !start_s.bytes().all(|b| b.is_ascii_digit()) {
        return Err(());
    }
    let start: u64 = start_s.parse().map_err(|_| ())?;
    if start >= total_len {
        return Err(());
    }
    let requested_end = if end_s.is_empty() {
        total_len - 1
    } else {
        if !end_s.bytes().all(|b| b.is_ascii_digit()) {
            return Err(());
        }
        let end: u64 = end_s.parse().map_err(|_| ())?;
        if end < start {
            return Err(());
        }
        end.min(total_len - 1)
    };
    let max_end = start.saturating_add(max_chunk - 1).min(total_len - 1);
    Ok((start, requested_end.min(max_end)))
}

fn decode_hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_segment(input: &str) -> Result<String, ()> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err(());
            }
            let hi = decode_hex_nibble(bytes[i + 1]).ok_or(())?;
            let lo = decode_hex_nibble(bytes[i + 2]).ok_or(())?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| ())
}

/// Resolves a percent-encoded `/ambient/<filename>` segment strictly inside canonical
/// `<app_data_dir>/ambient/`, enforcing non-symlink, audio extension allowlist, and `<= 25 MiB`.
pub fn resolve_ambient_file(
    app_data_dir: &Path,
    encoded_filename: &str,
) -> Result<(PathBuf, &'static str, u64), u16> {
    let decoded = percent_decode_segment(encoded_filename).map_err(|_| 400u16)?;
    if !is_safe_single_filename(&decoded) {
        return Err(400);
    }
    let ambient_dir = app_data_dir.join("ambient");
    let dir_meta = fs::symlink_metadata(&ambient_dir).map_err(|_| 404u16)?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err(403);
    }
    let canonical_ambient = fs::canonicalize(&ambient_dir).map_err(|_| 404u16)?;
    let candidate = canonical_ambient.join(&decoded);
    let file_meta = match fs::symlink_metadata(&candidate) {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Err(404),
        Err(_) => return Err(403),
    };
    if file_meta.file_type().is_symlink() || !file_meta.is_file() {
        return Err(403);
    }
    let mime = audio_mime_for_path(&candidate).ok_or(403u16)?;
    let len = file_meta.len();
    if len == 0 || len > MAX_AMBIENT_FILE_BYTES {
        return Err(403);
    }
    let canonical_file = fs::canonicalize(&candidate).map_err(|_| 404u16)?;
    if !canonical_file.starts_with(&canonical_ambient)
        || canonical_file.parent() != Some(canonical_ambient.as_path())
    {
        return Err(403);
    }
    Ok((canonical_file, mime, len))
}

fn resolve_audiobook_track(
    adler: &LibraryAdlerStore,
    app_data_dir: &Path,
    book_id: i64,
    track_idx: usize,
) -> Result<(PathBuf, &'static str, u64), u16> {
    let ab = adler.get_audiobook(book_id).ok_or(404u16)?;
    let track = ab.tracks.get(track_idx).ok_or(404u16)?;

    let src = Path::new(&ab.source_path);
    let src_meta = fs::symlink_metadata(src).map_err(|_| 404u16)?;
    if src_meta.file_type().is_symlink() {
        return Err(403);
    }
    let canonical_src = fs::canonicalize(src).map_err(|_| 404u16)?;
    if has_hidden_segment(&canonical_src) || is_inside_app_data(&canonical_src, Some(app_data_dir)) {
        return Err(403);
    }

    let (canonical_file, file_len) = if ab.source_kind == "file" {
        if track_idx != 0 || !src_meta.is_file() {
            return Err(403);
        }
        (canonical_src, src_meta.len())
    } else if ab.source_kind == "folder" {
        if !src_meta.is_dir() || !is_safe_single_filename(&track.rel_name) {
            return Err(403);
        }
        let candidate = canonical_src.join(&track.rel_name);
        let meta = match fs::symlink_metadata(&candidate) {
            Ok(m) => m,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Err(404),
            Err(_) => return Err(403),
        };
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(403);
        }
        let canon_track = fs::canonicalize(&candidate).map_err(|_| 404u16)?;
        if !canon_track.starts_with(&canonical_src)
            || canon_track.parent() != Some(canonical_src.as_path())
        {
            return Err(403);
        }
        (canon_track, meta.len())
    } else {
        return Err(403);
    };

    let mime = audio_mime_for_path(&canonical_file).ok_or(403u16)?;
    if file_len == 0 || file_len > MAX_AUDIOBOOK_FILE_BYTES {
        return Err(403);
    }
    Ok((canonical_file, mime, file_len))
}

pub(crate) fn is_allowed_origin(origin: &str) -> bool {
    match origin {
        "tauri://localhost" | "http://tauri.localhost" => true,
        "http://127.0.0.1:1420" | "http://localhost:1420" => cfg!(debug_assertions),
        _ => false,
    }
}

fn attach_cors_headers(
    mut builder: tauri::http::response::Builder,
    origin: Option<&str>,
) -> tauri::http::response::Builder {
    if let Some(orig) = origin {
        builder = builder
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, orig)
            .header(header::VARY, "Origin")
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "Content-Range, Content-Length, Accept-Ranges",
            );
    }
    builder
}

pub(crate) fn empty_response(status: u16, origin: Option<&str>) -> Response<Vec<u8>> {
    let status_code = StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let builder = attach_cors_headers(
        Response::builder()
            .status(status_code)
            .header(header::CACHE_CONTROL, "no-store"),
        origin,
    );
    builder.body(Vec::new()).unwrap_or_else(|_| Response::new(Vec::new()))
}

/// Shared custom-protocol security gate for `desk-audio://` and `desk-asset://`.
pub(crate) fn validate_protocol_request(
    webview_label: &str,
    request: &Request<Vec<u8>>,
    allowed_alt_host: &str,
    app_lock: &AppLockState,
) -> Result<Option<String>, Response<Vec<u8>>> {
    if webview_label != "main" {
        return Err(empty_response(403, None));
    }
    let host = request.uri().host();
    if host != Some("localhost") && host != Some(allowed_alt_host) {
        return Err(empty_response(403, None));
    }
    let origin: Option<String> = match request.headers().get(header::ORIGIN) {
        Some(val) => match val.to_str() {
            Ok(s) if is_allowed_origin(s) => Some(s.to_string()),
            _ => return Err(empty_response(403, None)),
        },
        None => None,
    };
    let origin_ref = origin.as_deref();
    if app_lock.is_locked() {
        return Err(empty_response(403, origin_ref));
    }
    let method = request.method();
    if method != Method::GET && method != Method::HEAD {
        return Err(empty_response(405, origin_ref));
    }
    Ok(origin)
}

fn range_not_satisfiable_response(total_len: u64, origin: Option<&str>) -> Response<Vec<u8>> {
    let builder = attach_cors_headers(
        Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{total_len}"))
            .header(header::CACHE_CONTROL, "no-store"),
        origin,
    );
    builder.body(Vec::new()).unwrap_or_else(|_| Response::new(Vec::new()))
}

/// Custom URI scheme handler for `desk-audio://localhost/<book_id>/<track_idx>` and
/// `desk-audio://localhost/ambient/<filename>`.
pub fn handle_desk_audio_protocol(
    ctx: tauri::UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let app = ctx.app_handle();
    let app_lock = app.state::<Arc<AppLockState>>();
    let origin = match validate_protocol_request(
        ctx.webview_label(),
        &request,
        "desk-audio.localhost",
        app_lock.inner(),
    ) {
        Ok(orig) => orig,
        Err(resp) => return resp,
    };
    let origin_ref = origin.as_deref();
    let method = request.method();

    let Ok(app_data_dir) = app.path().app_data_dir() else {
        return empty_response(500, origin_ref);
    };

    let trimmed_path = request.uri().path().trim_start_matches('/');
    let segments: Vec<&str> = trimmed_path.split('/').collect();
    if segments.len() != 2 || segments[0].is_empty() || segments[1].is_empty() {
        return empty_response(400, origin_ref);
    }

    let resolved = if segments[0] == "ambient" {
        resolve_ambient_file(&app_data_dir, segments[1])
    } else if segments[0].bytes().all(|b| b.is_ascii_digit())
        && segments[1].bytes().all(|b| b.is_ascii_digit())
    {
        let Ok(book_id) = segments[0].parse::<i64>() else {
            return empty_response(400, origin_ref);
        };
        let Ok(track_idx) = segments[1].parse::<usize>() else {
            return empty_response(400, origin_ref);
        };
        if book_id <= 0 {
            return empty_response(400, origin_ref);
        }
        let adler = app.state::<Arc<LibraryAdlerStore>>();
        resolve_audiobook_track(&adler, &app_data_dir, book_id, track_idx)
    } else {
        return empty_response(400, origin_ref);
    };

    let (file_path, mime, total_len) = match resolved {
        Ok(tuple) => tuple,
        Err(status) => return empty_response(status, origin_ref),
    };

    if method == Method::HEAD {
        let builder = attach_cors_headers(
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, total_len.to_string())
                .header(header::CACHE_CONTROL, "no-store"),
            origin_ref,
        );
        return builder.body(Vec::new()).unwrap_or_else(|_| empty_response(500, origin_ref));
    }

    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());

    let (status, start, end) = match range_header {
        Some(raw_range) => match parse_byte_range(raw_range, total_len, MAX_RANGE_CHUNK) {
            Ok((s, e)) => (StatusCode::PARTIAL_CONTENT, s, e),
            Err(()) => return range_not_satisfiable_response(total_len, origin_ref),
        },
        None => {
            if total_len <= MAX_RANGE_CHUNK {
                (StatusCode::OK, 0, total_len - 1)
            } else {
                (StatusCode::PARTIAL_CONTENT, 0, MAX_RANGE_CHUNK - 1)
            }
        }
    };

    let mut file = match open_audio_file_nofollow(&file_path) {
        Ok(f) => f,
        Err(code) => return empty_response(code, origin_ref),
    };
    if start > 0 && file.seek(SeekFrom::Start(start)).is_err() {
        return empty_response(500, origin_ref);
    }
    let chunk_len = end - start + 1;
    let mut buf = Vec::with_capacity(usize::try_from(chunk_len).unwrap_or(0));
    if file.take(chunk_len).read_to_end(&mut buf).is_err() {
        return empty_response(500, origin_ref);
    }

    let mut builder = attach_cors_headers(
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, buf.len().to_string())
            .header(header::CACHE_CONTROL, "no-store"),
        origin_ref,
    );
    if status == StatusCode::PARTIAL_CONTENT {
        let actual_end = if buf.is_empty() {
            start
        } else {
            start.saturating_add(buf.len() as u64 - 1)
        };
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{actual_end}/{total_len}"),
        );
    }
    builder.body(buf).unwrap_or_else(|_| empty_response(500, origin_ref))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-audiobook-{name}-{}-{}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn natural_sort_orders_chapters_numerically() {
        let mut names = vec![
            "Chapter 10.mp3",
            "Chapter 2.mp3",
            "Chapter 1.mp3",
            "Chapter 02.mp3",
            "Chapter 100.mp3",
        ];
        names.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(
            names,
            vec![
                "Chapter 1.mp3",
                "Chapter 2.mp3",
                "Chapter 02.mp3",
                "Chapter 10.mp3",
                "Chapter 100.mp3",
            ]
        );
    }

    #[test]
    fn audio_extension_allowlist_and_mime_mapping() {
        assert_eq!(audio_mime_for_path(Path::new("book.m4b")), Some("audio/mp4"));
        assert_eq!(audio_mime_for_path(Path::new("track.MP3")), Some("audio/mpeg"));
        assert_eq!(audio_mime_for_path(Path::new("ch.ogg")), Some("audio/ogg"));
        assert_eq!(audio_mime_for_path(Path::new("ch.opus")), Some("audio/opus"));
        assert_eq!(audio_mime_for_path(Path::new("ch.flac")), Some("audio/flac"));
        assert_eq!(audio_mime_for_path(Path::new("ch.wav")), Some("audio/wav"));
        assert_eq!(audio_mime_for_path(Path::new("notes.txt")), None);
        assert_eq!(audio_mime_for_path(Path::new("cover.png")), None);
        assert_eq!(audio_mime_for_path(Path::new("script.sh")), None);
    }

    #[test]
    fn scan_audiobook_source_scans_folder_naturally_and_blocks_app_data_and_hidden() {
        let app_dir = unique_temp_dir("app-data");
        let book_dir = unique_temp_dir("chapters");

        fs::write(book_dir.join("10_ending.mp3"), b"audio10").expect("write 10");
        fs::write(book_dir.join("2_middle.mp3"), b"audio2").expect("write 2");
        fs::write(book_dir.join("1_intro.m4b"), b"audio1").expect("write 1");
        fs::write(book_dir.join("cover.jpg"), b"not-audio").expect("write cover");
        fs::write(book_dir.join(".hidden.mp3"), b"hidden").expect("write hidden");

        let scanned = scan_audiobook_source(&book_dir.to_string_lossy(), Some(&app_dir))
            .expect("scan folder");
        assert_eq!(scanned.source_kind, "folder");
        assert_eq!(scanned.tracks.len(), 3);
        assert_eq!(scanned.tracks[0].rel_name, "1_intro.m4b");
        assert_eq!(scanned.tracks[1].rel_name, "2_middle.mp3");
        assert_eq!(scanned.tracks[2].rel_name, "10_ending.mp3");

        // Rejects paths inside app_data_dir
        let inside_app = app_dir.join("secret.mp3");
        fs::write(&inside_app, b"secret").expect("write inside app");
        assert!(scan_audiobook_source(&inside_app.to_string_lossy(), Some(&app_dir)).is_err());

        // Rejects hidden folder path
        let hidden_dir = book_dir.join(".secret");
        fs::create_dir_all(&hidden_dir).expect("hidden dir");
        let hidden_file = hidden_dir.join("track.mp3");
        fs::write(&hidden_file, b"audio").expect("write hidden track");
        assert!(scan_audiobook_source(&hidden_file.to_string_lossy(), Some(&app_dir)).is_err());

        let _ = fs::remove_dir_all(&app_dir);
        let _ = fs::remove_dir_all(&book_dir);
    }

    #[cfg(unix)]
    #[test]
    fn scan_audiobook_source_rejects_symlinks() {
        let dir = unique_temp_dir("symlinks");
        let real_file = dir.join("real.mp3");
        fs::write(&real_file, b"real-audio").expect("write real");
        let link_file = dir.join("link.mp3");
        std::os::unix::fs::symlink(&real_file, &link_file).expect("symlink file");

        // Direct symlink file rejected
        assert!(scan_audiobook_source(&link_file.to_string_lossy(), None).is_err());

        // Direct symlink folder rejected
        let folder_link = dir.join("folder_link");
        std::os::unix::fs::symlink(&dir, &folder_link).expect("symlink dir");
        assert!(scan_audiobook_source(&folder_link.to_string_lossy(), None).is_err());

        // Symlink inside folder is skipped (only real.mp3 included)
        let scanned = scan_audiobook_source(&dir.to_string_lossy(), None).expect("scan dir");
        assert_eq!(scanned.tracks.len(), 1);
        assert_eq!(scanned.tracks[0].rel_name, "real.mp3");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_byte_range_handles_valid_clamped_and_rejects_invalid_or_multi_range() {
        // Basic range
        assert_eq!(parse_byte_range("bytes=0-99", 1000, MAX_RANGE_CHUNK), Ok((0, 99)));
        // Open-ended range clamped to MAX_RANGE_CHUNK
        assert_eq!(
            parse_byte_range("bytes=0-", 5 * 1024 * 1024, MAX_RANGE_CHUNK),
            Ok((0, MAX_RANGE_CHUNK - 1))
        );
        // Large explicit range clamped to MAX_RANGE_CHUNK
        assert_eq!(
            parse_byte_range("bytes=100-4000000", 5 * 1024 * 1024, MAX_RANGE_CHUNK),
            Ok((100, 100 + MAX_RANGE_CHUNK - 1))
        );
        // End beyond total clamped to total - 1
        assert_eq!(parse_byte_range("bytes=900-2000", 1000, MAX_RANGE_CHUNK), Ok((900, 999)));
        // Out of bounds start -> Err (416)
        assert!(parse_byte_range("bytes=1000-", 1000, MAX_RANGE_CHUNK).is_err());
        // Inverted range -> Err (416)
        assert!(parse_byte_range("bytes=500-400", 1000, MAX_RANGE_CHUNK).is_err());
        // Multi-range -> Err (416)
        assert!(parse_byte_range("bytes=0-10, 20-30", 1000, MAX_RANGE_CHUNK).is_err());
        // Suffix range / non-bytes -> Err
        assert!(parse_byte_range("bytes=-500", 1000, MAX_RANGE_CHUNK).is_err());
        assert!(parse_byte_range("items=0-10", 1000, MAX_RANGE_CHUNK).is_err());
    }

    #[test]
    fn resolve_ambient_file_blocks_traversal_encoded_slashes_and_symlinks() {
        let app_dir = unique_temp_dir("ambient");
        let ambient_dir = app_dir.join("ambient");
        fs::create_dir_all(&ambient_dir).expect("ambient dir");
        let loop_file = ambient_dir.join("rain loop.ogg");
        fs::write(&loop_file, b"ogg-bytes").expect("write loop");
        let secret_file = app_dir.join("focus.db");
        fs::write(&secret_file, b"db-bytes").expect("write db");

        // Valid percent-encoded space succeeds
        let (resolved, mime, len) =
            resolve_ambient_file(&app_dir, "rain%20loop.ogg").expect("valid ambient");
        assert_eq!(mime, "audio/ogg");
        assert_eq!(len, 9);
        assert!(resolved.ends_with("rain loop.ogg"));

        // Traversal and encoded slashes rejected with 400
        assert_eq!(resolve_ambient_file(&app_dir, "..%2Ffocus.db"), Err(400));
        assert_eq!(resolve_ambient_file(&app_dir, "..%5Cfocus.db"), Err(400));
        assert_eq!(resolve_ambient_file(&app_dir, ".hidden.ogg"), Err(400));
        assert_eq!(resolve_ambient_file(&app_dir, "bad%00.ogg"), Err(400));
        assert_eq!(resolve_ambient_file(&app_dir, "a%2Fb.ogg"), Err(400));
        assert_eq!(resolve_ambient_file(&app_dir, ""), Err(400));

        // Non-audio extension rejected
        fs::write(ambient_dir.join("notes.txt"), b"hello").expect("write txt");
        assert_eq!(resolve_ambient_file(&app_dir, "notes.txt"), Err(403));

        // Missing file -> 404
        assert_eq!(resolve_ambient_file(&app_dir, "missing.mp3"), Err(404));

        // List ambient loops returns only rain loop.ogg
        let listed = list_ambient_loops(&app_dir).expect("list ambient");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].filename, "rain loop.ogg");
        assert_eq!(listed[0].label, "rain loop");

        #[cfg(unix)]
        {
            let link = ambient_dir.join("escape.mp3");
            std::os::unix::fs::symlink(&secret_file, &link).expect("symlink ambient");
            assert_eq!(resolve_ambient_file(&app_dir, "escape.mp3"), Err(403));
            // Forgejo #73: open_audio_file_nofollow rejects symlinks and directories
            assert_eq!(open_audio_file_nofollow(&link).unwrap_err(), 403);
            assert_eq!(open_audio_file_nofollow(&ambient_dir).unwrap_err(), 403);
            assert!(open_audio_file_nofollow(&ambient_dir.join("rain loop.ogg")).is_ok());
        }

        let _ = fs::remove_dir_all(&app_dir);
    }
}
