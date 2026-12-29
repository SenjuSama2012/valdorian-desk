//! Authoritative Rust sidecar for Library (`Athenaeum`) Adler study metadata,
//! Calibre-Web endpoint configuration, and safe explicit dossier folder exports.

use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use subtle::ConstantTimeEq;
use url::{Host, Url};

use crate::diagnostics::DiagnosticsLog;
use crate::vaults::VaultRegistry;

const SCHEMA_VERSION: u32 = 1;
const MAX_BOOKS: usize = 5_000;
const MAX_TERMS: usize = 500;
const MAX_ARGUMENTS: usize = 200;
const MAX_RETURN_PINS: usize = 500;
const MAX_SITTINGS: usize = 200;
const MAX_MARK_METAS: usize = 2_000;
pub const MAX_AUDIO_BOOKMARKS: usize = 500;
const MAX_AUDIO_BOOKMARK_LABEL_CHARS: usize = 240;
const DETACH_UNDO_TTL_SECS: u64 = 15;
const MAX_BOOK_BYTES: usize = 320 * 1024;
const MAX_COVER_BYTES: usize = 200 * 1024;
const MAX_STORE_BYTES: u64 = 32 * 1024 * 1024;
const MAX_EXPORT_BYTES: usize = 5 * 1024 * 1024;

pub const DEFAULT_CALIBRE_PRIMARY_URL: &str = "";
pub const DEFAULT_CALIBRE_LAN_URL: &str = "";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct CalibreConfig {
    pub primary_url: String,
    pub lan_url: String,
    pub active_endpoint: String,
}

impl Default for CalibreConfig {
    fn default() -> Self {
        Self {
            primary_url: DEFAULT_CALIBRE_PRIMARY_URL.to_string(),
            lan_url: DEFAULT_CALIBRE_LAN_URL.to_string(),
            active_endpoint: "primary".to_string(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct BookXRay {
    pub classification: String,
    pub whole_summary: String,
    pub skeleton_outline: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct FourQuestionsState {
    pub q1_whole: String,
    pub q2_detail: String,
    pub q3_truth: String,
    pub q4_significance: String,
    pub understood_claimed: bool,
    pub verdict: String,
    pub criteria: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct BookTerm {
    pub id: String,
    pub term: String,
    pub meaning: String,
    pub location: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct BookArgument {
    pub id: String,
    pub premise: String,
    pub conclusion: String,
    pub location: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct ReturnPin {
    pub id: String,
    pub label: String,
    pub location: String,
    pub resolved: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct ReadingSitting {
    pub id: String,
    pub date: String,
    pub minutes: u32,
    pub recall: String,
    pub adler_level: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct MarkMeta {
    pub ink: String,
    pub role: String,
    pub synthesis: String,
    pub topics: Vec<String>,
}

impl Default for MarkMeta {
    fn default() -> Self {
        Self {
            ink: "gold".to_string(),
            role: "quote".to_string(),
            synthesis: String::new(),
            topics: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookTrack {
    pub index: usize,
    pub title: String,
    pub rel_name: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioBookmark {
    pub id: String,
    pub track_index: usize,
    pub position_seconds: f64,
    pub label: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BookAudiobookState {
    pub source_kind: String,
    pub source_path: String,
    pub tracks: Vec<AudiobookTrack>,
    pub track_index: usize,
    pub position_seconds: f64,
    pub playback_rate: f64,
    #[serde(default)]
    pub audio_bookmarks: Vec<AudioBookmark>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct BookXRayPatch {
    pub classification: Option<String>,
    pub whole_summary: Option<String>,
    pub skeleton_outline: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct FourQuestionsPatch {
    pub q1_whole: Option<String>,
    pub q2_detail: Option<String>,
    pub q3_truth: Option<String>,
    pub q4_significance: Option<String>,
    pub understood_claimed: Option<bool>,
    pub verdict: Option<String>,
    pub criteria: Option<Vec<String>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct BookTermPatch {
    pub id: Option<String>,
    pub term: String,
    pub meaning: Option<String>,
    pub location: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct BookArgumentPatch {
    pub id: Option<String>,
    pub premise: String,
    pub conclusion: String,
    pub location: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ReturnPinPatch {
    pub id: Option<String>,
    pub label: String,
    pub location: Option<String>,
    pub resolved: Option<bool>,
    pub created_at: Option<String>,
}

/// Partial study-metadata patch applied atomically by `LibraryAdlerStore::merge_book_study`.
/// Leaves non-study fields (`pinned`, `description`, `cover_data_url`, `adler_level`, `genre`,
/// `pyramid_tier`, `last_location`, `progress_percent`, `sittings`, `mark_metas`, `audiobook`) untouched.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct BookStudyPatch {
    pub xray: Option<BookXRayPatch>,
    pub four_questions: Option<FourQuestionsPatch>,
    pub terms: Option<Vec<BookTermPatch>>,
    pub arguments: Option<Vec<BookArgumentPatch>>,
    pub return_pins: Option<Vec<ReturnPinPatch>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DetachAudiobookResult {
    pub book: BookAdlerState,
    pub undo_token: String,
}

struct DetachedAudiobookUndo {
    token: String,
    book_id: i64,
    audiobook: BookAudiobookState,
    expires_at: Instant,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct BookAdlerState {
    pub pinned: bool,
    pub description: String,
    pub cover_data_url: String,
    pub adler_level: String,
    pub genre: String,
    pub pyramid_tier: String,
    pub last_location: String,
    pub progress_percent: f64,
    pub xray: BookXRay,
    pub four_questions: FourQuestionsState,
    pub terms: Vec<BookTerm>,
    pub arguments: Vec<BookArgument>,
    pub return_pins: Vec<ReturnPin>,
    pub sittings: Vec<ReadingSitting>,
    pub mark_metas: HashMap<String, MarkMeta>,
    #[serde(default)]
    pub audiobook: Option<BookAudiobookState>,
}

impl Default for BookAdlerState {
    fn default() -> Self {
        Self {
            pinned: false,
            description: String::new(),
            cover_data_url: String::new(),
            adler_level: "inspectional".to_string(),
            genre: "general".to_string(),
            pyramid_tier: "one-read".to_string(),
            last_location: String::new(),
            progress_percent: 0.0,
            xray: BookXRay::default(),
            four_questions: FourQuestionsState::default(),
            terms: Vec::new(),
            arguments: Vec::new(),
            return_pins: Vec::new(),
            sittings: Vec::new(),
            mark_metas: HashMap::new(),
            audiobook: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct LibraryAdlerSnapshot {
    pub schema_version: u32,
    pub calibre: CalibreConfig,
    pub books: HashMap<i64, BookAdlerState>,
}

impl Default for LibraryAdlerSnapshot {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            calibre: CalibreConfig::default(),
            books: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryExportResult {
    pub markdown_path: String,
    pub json_path: Option<String>,
    pub bytes_written: usize,
}

fn unix_timestamp_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn random_suffix() -> u64 {
    rand::random::<u64>()
}

fn is_blocked_ipv4(ip: Ipv4Addr) -> bool {
    ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_link_local()
        || ip.is_multicast()
        || ip.is_broadcast()
}

fn is_blocked_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_blocked_ipv4(v4);
    }
    let seg0 = ip.segments()[0];
    let is_link_local = (seg0 & 0xffc0) == 0xfe80;
    ip.is_loopback() || ip.is_unspecified() || is_link_local || ip.is_multicast()
}

/// Validates a Reference Book URL (strict http:// or https:// with host).
pub fn validate_reference_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Reference URL must be a valid http:// or https:// URL.".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("Reference URLs must use http:// or https://.".to_string());
    }
    if parsed.host().is_none() {
        return Err("Reference URL must include a valid host.".to_string());
    }
    Ok(trimmed.to_string())
}

/// Validates a Calibre-Web URL (allows public HTTPS/HTTP, RFC1918 LAN, NetBird CGNAT;
/// blocks loopback, unspecified, link-local, multicast, broadcast, and embedded credentials).
pub fn validate_calibre_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|_| "Enter a valid http:// or https:// Calibre-Web URL.".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("Only http:// and https:// URLs are allowed for Calibre-Web.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Embedded credentials in Calibre-Web URLs are not permitted.".to_string());
    }
    match parsed.host() {
        Some(Host::Domain(domain)) => {
            let normalized = domain.trim_end_matches('.').to_ascii_lowercase();
            if normalized.is_empty() || normalized == "localhost" || normalized.ends_with(".localhost") {
                return Err("Local loopback hosts are blocked for Calibre-Web.".to_string());
            }
        }
        Some(Host::Ipv4(ip)) => {
            if is_blocked_ipv4(ip) {
                return Err("Loopback, link-local, or multicast IPv4 hosts are blocked for Calibre-Web.".to_string());
            }
        }
        Some(Host::Ipv6(ip)) => {
            if is_blocked_ipv6(ip) {
                return Err("Loopback, link-local, or multicast IPv6 hosts are blocked for Calibre-Web.".to_string());
            }
        }
        None => {
            return Err("Calibre-Web URL must include a valid host.".to_string());
        }
    }
    Ok(parsed)
}

fn validate_book_state(state: &mut BookAdlerState) -> Result<(), String> {
    if !state.cover_data_url.is_empty() {
        let ok_prefix = state.cover_data_url.starts_with("data:image/jpeg;base64,")
            || state.cover_data_url.starts_with("data:image/png;base64,")
            || state.cover_data_url.starts_with("data:image/webp;base64,");
        if !ok_prefix {
            return Err("Book cover must be a JPEG, PNG, or WebP data URL.".to_string());
        }
        if state.cover_data_url.len() > MAX_COVER_BYTES {
            return Err("Book cover image exceeds the 200 KiB limit.".to_string());
        }
    }
    if !state.progress_percent.is_finite() {
        state.progress_percent = 0.0;
    } else {
        state.progress_percent = state.progress_percent.clamp(0.0, 100.0);
    }
    if state.terms.len() > MAX_TERMS {
        return Err(format!("Terms glossary exceeds maximum of {MAX_TERMS} entries."));
    }
    if state.arguments.len() > MAX_ARGUMENTS {
        return Err(format!("Arguments scratchpad exceeds maximum of {MAX_ARGUMENTS} entries."));
    }
    if state.return_pins.len() > MAX_RETURN_PINS {
        return Err(format!("Return pins exceed maximum of {MAX_RETURN_PINS} entries."));
    }
    if state.sittings.len() > MAX_SITTINGS {
        return Err(format!("Reading sittings exceed maximum of {MAX_SITTINGS} entries."));
    }
    if state.mark_metas.len() > MAX_MARK_METAS {
        return Err(format!("Mark metadata exceeds maximum of {MAX_MARK_METAS} entries."));
    }
    let serialized = serde_json::to_vec(state)
        .map_err(|err| format!("Could not encode book study state: {err}"))?;
    if serialized.len() > MAX_BOOK_BYTES {
        return Err("Book study metadata exceeds the 320 KiB per-book limit.".to_string());
    }
    Ok(())
}

fn write_atomic_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "Target path has no parent directory.".to_string())?;
    fs::create_dir_all(parent).map_err(|_| "Could not create sidecar directory.".to_string())?;
    if let Ok(sym_meta) = fs::symlink_metadata(target) {
        if sym_meta.file_type().is_symlink() || !sym_meta.is_file() {
            return Err("Refusing to overwrite symlink or non-regular sidecar file.".to_string());
        }
    }
    let file_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let tmp_path = parent.join(format!(".{file_name}.{}.tmp", random_suffix()));
    let write_res = (|| -> Result<(), String> {
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts
            .open(&tmp_path)
            .map_err(|_| "Could not create temporary sidecar file.".to_string())?;
        f.write_all(bytes)
            .map_err(|_| "Could not write temporary sidecar file.".to_string())?;
        f.sync_all()
            .map_err(|_| "Could not sync temporary sidecar file.".to_string())?;
        drop(f);
        if let Ok(sym_meta) = fs::symlink_metadata(target) {
            if sym_meta.file_type().is_symlink() || !sym_meta.is_file() {
                return Err("Refusing to overwrite symlink or non-regular sidecar file.".to_string());
            }
        }
        fs::rename(&tmp_path, target)
            .map_err(|_| "Could not finalize sidecar file write.".to_string())?;
        Ok(())
    })();
    if write_res.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_res
}

pub struct LibraryAdlerStore {
    app_data_dir: PathBuf,
    file_path: PathBuf,
    calibre_live: RwLock<CalibreConfig>,
    state: Mutex<LibraryAdlerSnapshot>,
    detach_undo: Mutex<Option<DetachedAudiobookUndo>>,
    dirty_gen: std::sync::atomic::AtomicU64,
    /// Single unified disk-write lock holding `persisted_gen` across sync AND async writers.
    persist_lock: Mutex<u64>,
    shutting_down: std::sync::atomic::AtomicBool,
    debounce_scheduled: std::sync::atomic::AtomicBool,
}

impl LibraryAdlerStore {
    pub fn open(app_data_dir: &Path, diagnostics: Option<&DiagnosticsLog>) -> Self {
        let file_path = app_data_dir.join("library-adler.json");
        let snapshot = Self::load_from_disk(&file_path, diagnostics);
        let calibre = snapshot.calibre.clone();
        Self {
            app_data_dir: app_data_dir.to_path_buf(),
            file_path,
            calibre_live: RwLock::new(calibre),
            state: Mutex::new(snapshot),
            detach_undo: Mutex::new(None),
            dirty_gen: std::sync::atomic::AtomicU64::new(0),
            persist_lock: Mutex::new(0),
            shutting_down: std::sync::atomic::AtomicBool::new(false),
            debounce_scheduled: std::sync::atomic::AtomicBool::new(false),
        }
    }

    pub(crate) fn set_shutting_down(&self, value: bool) {
        self.shutting_down
            .store(value, std::sync::atomic::Ordering::Release);
    }

    fn mark_dirty(&self) -> u64 {
        self.dirty_gen
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
            .saturating_add(1)
    }

    /// Flushes any dirty in-memory state to disk under the single unified `persist_lock`.
    /// Safe from both sync callers and `spawn_blocking` closures; never panics on Tokio.
    pub(crate) fn flush_blocking(&self) -> Result<(), String> {
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let current_dirty = self.dirty_gen.load(std::sync::atomic::Ordering::SeqCst);
        if current_dirty <= *persisted_gen {
            return Ok(());
        }
        let snapshot = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?
            .clone();
        let bytes = serde_json::to_vec(&snapshot)
            .map_err(|_| "Could not encode library study state.".to_string())?;
        if (bytes.len() as u64) > MAX_STORE_BYTES {
            return Err("Library study state exceeds the 32 MiB size limit.".to_string());
        }
        write_atomic_bytes(&self.file_path, &bytes)?;
        *persisted_gen = current_dirty;
        Ok(())
    }

    /// Runs `flush_blocking()` off the async executor thread.
    pub(crate) async fn persist_async(self: &std::sync::Arc<Self>) -> Result<(), String> {
        let store = std::sync::Arc::clone(self);
        tauri::async_runtime::spawn_blocking(move || store.flush_blocking())
            .await
            .map_err(|_| "Background library persistence task failed.".to_string())?
    }

    /// Coalesces rapid audiobook progress ticks into a single disk write after 2 seconds.
    /// Falls back to synchronous `flush_blocking()` if no Tokio runtime is present.
    pub(crate) fn schedule_debounced_persist(self: &std::sync::Arc<Self>) {
        if self
            .shutting_down
            .load(std::sync::atomic::Ordering::Acquire)
        {
            return;
        }
        let Ok(handle) = tokio::runtime::Handle::try_current() else {
            let _ = self.flush_blocking();
            return;
        };
        if self
            .debounce_scheduled
            .compare_exchange(
                false,
                true,
                std::sync::atomic::Ordering::AcqRel,
                std::sync::atomic::Ordering::Acquire,
            )
            .is_err()
        {
            return;
        }
        let store = std::sync::Arc::clone(self);
        handle.spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(2000)).await;
            store
                .debounce_scheduled
                .store(false, std::sync::atomic::Ordering::Release);
            if store
                .shutting_down
                .load(std::sync::atomic::Ordering::Acquire)
            {
                return;
            }
            let _ = tauri::async_runtime::spawn_blocking(move || store.flush_blocking()).await;
        });
    }

    /// Stages an audiobook progress update in memory immediately, returning the updated state.
    /// Caller decides whether to flush immediately (`persist_async`) or debounce (`schedule_debounced_persist`).
    pub(crate) fn save_audiobook_progress_staged(
        &self,
        book_id: i64,
        track_index: usize,
        position_seconds: f64,
        playback_rate: f64,
    ) -> Result<BookAudiobookState, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        if !position_seconds.is_finite() || position_seconds < 0.0 {
            return Err("Audiobook position must be a finite non-negative number.".to_string());
        }
        if !playback_rate.is_finite() {
            return Err("Audiobook playback rate must be a finite number.".to_string());
        }
        let clamped_rate = playback_rate.clamp(0.5, 3.0);

        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let Some(book) = guard.books.get_mut(&book_id) else {
            return Err("No audiobook attached to this book.".to_string());
        };
        let Some(ref mut ab) = book.audiobook else {
            return Err("No audiobook attached to this book.".to_string());
        };
        if track_index >= ab.tracks.len() {
            return Err("Audiobook track index is out of range.".to_string());
        }
        ab.track_index = track_index;
        ab.position_seconds = position_seconds;
        ab.playback_rate = clamped_rate;
        let updated = ab.clone();
        self.mark_dirty();
        Ok(updated)
    }

    fn load_from_disk(file_path: &Path, diagnostics: Option<&DiagnosticsLog>) -> LibraryAdlerSnapshot {
        let meta = match fs::symlink_metadata(file_path) {
            Ok(m) => m,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return LibraryAdlerSnapshot::default();
            }
            Err(err) => {
                if let Some(log) = diagnostics {
                    log.record("WARN", "library", &format!("library-adler.json unreadable: {err}"));
                }
                return LibraryAdlerSnapshot::default();
            }
        };
        if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > MAX_STORE_BYTES {
            if let Some(log) = diagnostics {
                log.record("WARN", "library", "library-adler.json failed file safety check; using defaults");
            }
            return LibraryAdlerSnapshot::default();
        }
        let raw = match fs::read_to_string(file_path) {
            Ok(s) => s,
            Err(err) => {
                if let Some(log) = diagnostics {
                    log.record("WARN", "library", &format!("Could not read library-adler.json: {err}"));
                }
                return LibraryAdlerSnapshot::default();
            }
        };
        match serde_json::from_str::<LibraryAdlerSnapshot>(&raw) {
            Ok(parsed) if parsed.schema_version <= SCHEMA_VERSION => parsed,
            Ok(parsed) => {
                Self::quarantine_corrupt(file_path, diagnostics, &format!("unsupported schemaVersion {}", parsed.schema_version));
                LibraryAdlerSnapshot::default()
            }
            Err(err) => {
                Self::quarantine_corrupt(file_path, diagnostics, &err.to_string());
                LibraryAdlerSnapshot::default()
            }
        }
    }

    fn quarantine_corrupt(file_path: &Path, diagnostics: Option<&DiagnosticsLog>, reason: &str) {
        let ts = unix_timestamp_secs();
        let backup_name = format!("library-adler.json.corrupt.{ts}");
        let backup = file_path.with_file_name(&backup_name);
        let _ = fs::rename(file_path, &backup);
        if let Some(log) = diagnostics {
            log.record(
                "WARN",
                "library",
                &format!("Quarantined corrupt library-adler.json to {backup_name} ({reason})"),
            );
        }
    }

    pub fn app_data_dir(&self) -> &Path {
        &self.app_data_dir
    }

    pub fn snapshot(&self) -> Result<LibraryAdlerSnapshot, String> {
        let guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        Ok(guard.clone())
    }

    pub fn calibre_config(&self) -> CalibreConfig {
        self.calibre_live
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    fn persist_snapshot_locked(
        &self,
        persisted_gen: &mut u64,
        staged: &LibraryAdlerSnapshot,
    ) -> Result<(), String> {
        if staged.books.len() > MAX_BOOKS {
            return Err(format!("Library sidecar exceeds maximum of {MAX_BOOKS} books."));
        }
        let encoded = serde_json::to_vec_pretty(staged)
            .map_err(|_| "Could not encode library-adler.json.".to_string())?;
        if (encoded.len() as u64) > MAX_STORE_BYTES {
            return Err("Library study store exceeds the 32 MiB size limit.".to_string());
        }
        write_atomic_bytes(&self.file_path, &encoded)?;
        let next_gen = self.mark_dirty();
        *persisted_gen = next_gen;
        Ok(())
    }

    pub fn save_book(&self, book_id: i64, mut book_state: BookAdlerState) -> Result<BookAdlerState, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        // Overwrite audiobook with the server-authoritative value before validation so JS
        // can never forge source_path/tracks, trip MAX_BOOK_BYTES, or clobber live progress.
        book_state.audiobook = guard
            .books
            .get(&book_id)
            .and_then(|existing| existing.audiobook.clone());
        validate_book_state(&mut book_state)?;
        let mut staged = guard.clone();
        staged.schema_version = SCHEMA_VERSION;
        staged.books.insert(book_id, book_state.clone());
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(book_state)
    }

    /// Atomically merge a partial study patch into one book's Adler state while holding
    /// `self.persist_lock` -> `self.state` across merge, validation, and persistence. Leaves non-study
    /// fields (`pinned`, `description`, `cover_data_url`, `adler_level`, `genre`, `pyramid_tier`,
    /// `last_location`, `progress_percent`, `sittings`, `mark_metas`, `audiobook`) untouched.
    pub(crate) fn merge_book_study(
        &self,
        book_id: i64,
        patch: BookStudyPatch,
    ) -> Result<BookAdlerState, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut staged = guard.clone();
        staged.schema_version = SCHEMA_VERSION;
        let entry = staged.books.entry(book_id).or_default();

        if let Some(xray) = patch.xray {
            if let Some(v) = xray.classification {
                entry.xray.classification = v;
            }
            if let Some(v) = xray.whole_summary {
                entry.xray.whole_summary = v;
            }
            if let Some(v) = xray.skeleton_outline {
                entry.xray.skeleton_outline = v;
            }
        }

        if let Some(fq) = patch.four_questions {
            if let Some(v) = fq.q1_whole {
                entry.four_questions.q1_whole = v;
            }
            if let Some(v) = fq.q2_detail {
                entry.four_questions.q2_detail = v;
            }
            if let Some(v) = fq.q3_truth {
                entry.four_questions.q3_truth = v;
            }
            if let Some(v) = fq.q4_significance {
                entry.four_questions.q4_significance = v;
            }
            if let Some(v) = fq.understood_claimed {
                entry.four_questions.understood_claimed = v;
            }
            if let Some(v) = fq.verdict {
                entry.four_questions.verdict = v;
            }
            if let Some(v) = fq.criteria {
                entry.four_questions.criteria = v;
            }
        }

        if let Some(terms) = patch.terms {
            entry.terms = terms
                .into_iter()
                .map(|t| BookTerm {
                    id: t
                        .id
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
                    term: t.term,
                    meaning: t.meaning.unwrap_or_default(),
                    location: t.location.unwrap_or_default(),
                })
                .collect();
        }

        if let Some(arguments) = patch.arguments {
            entry.arguments = arguments
                .into_iter()
                .map(|a| BookArgument {
                    id: a
                        .id
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
                    premise: a.premise,
                    conclusion: a.conclusion,
                    location: a.location.unwrap_or_default(),
                })
                .collect();
        }

        if let Some(pins) = patch.return_pins {
            let now = crate::mcp::trust::utc_now_iso();
            entry.return_pins = pins
                .into_iter()
                .map(|p| ReturnPin {
                    id: p
                        .id
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
                    label: p.label,
                    location: p.location.unwrap_or_default(),
                    resolved: p.resolved.unwrap_or(false),
                    created_at: p
                        .created_at
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| now.clone()),
                })
                .collect();
        }

        validate_book_state(entry)?;
        let updated = entry.clone();
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(updated)
    }

    pub fn attach_audiobook(
        &self,
        book_id: i64,
        state: BookAudiobookState,
    ) -> Result<BookAdlerState, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut staged = guard.clone();
        staged.schema_version = SCHEMA_VERSION;
        let entry = staged.books.entry(book_id).or_default();
        entry.audiobook = Some(state);
        validate_book_state(entry)?;
        let updated = entry.clone();
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(updated)
    }

    pub fn clear_detach_undo(&self) {
        if let Ok(mut stash) = self.detach_undo.lock() {
            *stash = None;
        }
    }

    pub fn detach_audiobook(&self, book_id: i64) -> Result<DetachAudiobookResult, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut staged = guard.clone();
        staged.schema_version = SCHEMA_VERSION;
        let entry = staged.books.entry(book_id).or_default();
        let previous = entry.audiobook.take();
        let updated = entry.clone();
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        drop(guard);
        drop(persisted_gen);

        let undo_token = if let Some(ab) = previous {
            let mut raw = [0u8; 16];
            rand::thread_rng().fill_bytes(&mut raw);
            let mut hex = String::with_capacity(32);
            for b in raw {
                use std::fmt::Write as _;
                let _ = write!(&mut hex, "{b:02x}");
            }
            if let Ok(mut stash) = self.detach_undo.lock() {
                *stash = Some(DetachedAudiobookUndo {
                    token: hex.clone(),
                    book_id,
                    audiobook: ab,
                    expires_at: Instant::now() + Duration::from_secs(DETACH_UNDO_TTL_SECS),
                });
            }
            hex
        } else {
            String::new()
        };

        Ok(DetachAudiobookResult {
            book: updated,
            undo_token,
        })
    }

    pub fn undo_detach_audiobook<F>(
        &self,
        token: &str,
        verify_book_exists: F,
    ) -> Result<BookAdlerState, String>
    where
        F: FnOnce(i64) -> Result<(), String>,
    {
        let presented = token.trim();
        if presented.len() != 32 {
            return Err("Audiobook undo token is invalid or expired.".to_string());
        }
        let stashed = {
            let mut stash_guard = self
                .detach_undo
                .lock()
                .map_err(|_| "Audiobook undo lock poisoned.".to_string())?;
            let Some(ref current) = *stash_guard else {
                return Err("Audiobook undo token is invalid or expired.".to_string());
            };
            if Instant::now() > current.expires_at {
                *stash_guard = None;
                return Err("Audiobook undo token has expired.".to_string());
            }
            let expected = current.token.as_bytes();
            let got = presented.as_bytes();
            if expected.len() != got.len() || !bool::from(expected.ct_eq(got)) {
                return Err("Audiobook undo token is invalid or expired.".to_string());
            }
            stash_guard
                .take()
                .ok_or_else(|| "Audiobook undo token is invalid or expired.".to_string())?
        };

        verify_book_exists(stashed.book_id)?;
        self.attach_audiobook(stashed.book_id, stashed.audiobook)
    }

    pub fn add_audiobook_bookmark(
        &self,
        book_id: i64,
        track_index: usize,
        position_seconds: f64,
        label: String,
    ) -> Result<BookAdlerState, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        if !position_seconds.is_finite() || position_seconds < 0.0 {
            return Err("Bookmark position must be a finite non-negative number.".to_string());
        }
        let clean_label: String = label
            .chars()
            .filter(|c| !c.is_control())
            .collect::<String>()
            .trim()
            .to_string();
        if clean_label.chars().count() > MAX_AUDIO_BOOKMARK_LABEL_CHARS {
            return Err(format!(
                "Bookmark label must be {MAX_AUDIO_BOOKMARK_LABEL_CHARS} characters or fewer."
            ));
        }

        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut staged = guard.clone();
        let Some(book) = staged.books.get_mut(&book_id) else {
            return Err("No audiobook attached to this book.".to_string());
        };
        let Some(ref mut ab) = book.audiobook else {
            return Err("No audiobook attached to this book.".to_string());
        };
        if track_index >= ab.tracks.len() {
            return Err("Audiobook track index is out of range.".to_string());
        }
        if ab.audio_bookmarks.len() >= MAX_AUDIO_BOOKMARKS {
            return Err(format!(
                "Audiobook bookmarks exceed maximum of {MAX_AUDIO_BOOKMARKS} entries."
            ));
        }
        ab.audio_bookmarks.push(AudioBookmark {
            id: uuid::Uuid::new_v4().to_string(),
            track_index,
            position_seconds,
            label: clean_label,
            created_at: crate::mcp::trust::utc_now_iso(),
        });
        validate_book_state(book)?;
        let updated = book.clone();
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(updated)
    }

    pub fn delete_audiobook_bookmark(
        &self,
        book_id: i64,
        bookmark_id: &str,
    ) -> Result<BookAdlerState, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        let clean_id = bookmark_id.trim();
        if clean_id.is_empty() {
            return Err("Invalid bookmark ID.".to_string());
        }
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut staged = guard.clone();
        let Some(book) = staged.books.get_mut(&book_id) else {
            return Err("No audiobook attached to this book.".to_string());
        };
        let Some(ref mut ab) = book.audiobook else {
            return Err("No audiobook attached to this book.".to_string());
        };
        let before = ab.audio_bookmarks.len();
        ab.audio_bookmarks.retain(|bm| bm.id != clean_id);
        if ab.audio_bookmarks.len() == before {
            return Err("Audiobook bookmark not found.".to_string());
        }
        let updated = book.clone();
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(updated)
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub fn save_audiobook_progress(
        &self,
        book_id: i64,
        track_index: usize,
        position_seconds: f64,
        playback_rate: f64,
    ) -> Result<BookAudiobookState, String> {
        if book_id <= 0 {
            return Err("Invalid book ID.".to_string());
        }
        if !position_seconds.is_finite() || position_seconds < 0.0 {
            return Err("Audiobook position must be a finite non-negative number.".to_string());
        }
        if !playback_rate.is_finite() {
            return Err("Audiobook playback rate must be a finite number.".to_string());
        }
        let clamped_rate = playback_rate.clamp(0.5, 3.0);

        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut staged = guard.clone();
        let Some(book) = staged.books.get_mut(&book_id) else {
            return Err("No audiobook attached to this book.".to_string());
        };
        let Some(ref mut ab) = book.audiobook else {
            return Err("No audiobook attached to this book.".to_string());
        };
        if track_index >= ab.tracks.len() {
            return Err("Audiobook track index is out of range.".to_string());
        }
        ab.track_index = track_index;
        ab.position_seconds = position_seconds;
        ab.playback_rate = clamped_rate;
        let updated = ab.clone();
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(updated)
    }

    pub fn get_audiobook(&self, book_id: i64) -> Option<BookAudiobookState> {
        let guard = self.state.lock().ok()?;
        guard.books.get(&book_id).and_then(|b| b.audiobook.clone())
    }

    pub fn delete_book(&self, book_id: i64) -> Result<(), String> {
        if let Ok(mut stash) = self.detach_undo.lock() {
            if stash.as_ref().is_some_and(|s| s.book_id == book_id) {
                *stash = None;
            }
        }
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        if !guard.books.contains_key(&book_id) {
            return Ok(());
        }
        let mut staged = guard.clone();
        staged.books.remove(&book_id);
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(())
    }

    pub fn prune_mark_meta(&self, key: &str) -> Result<(), String> {
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut changed = false;
        let mut staged = guard.clone();
        for book in staged.books.values_mut() {
            if book.mark_metas.remove(key).is_some() {
                changed = true;
            }
        }
        if !changed {
            return Ok(());
        }
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        Ok(())
    }

    pub fn save_calibre_config(
        &self,
        primary_url: String,
        lan_url: String,
        active_endpoint: String,
    ) -> Result<CalibreConfig, String> {
        if active_endpoint != "primary" && active_endpoint != "lan" {
            return Err("Calibre active endpoint must be 'primary' or 'lan'.".to_string());
        }
        let clean_primary = primary_url.trim().to_string();
        let clean_lan = lan_url.trim().to_string();
        if !clean_primary.is_empty() {
            validate_calibre_url(&clean_primary)?;
        }
        if !clean_lan.is_empty() {
            validate_calibre_url(&clean_lan)?;
        }
        let clearing_all = clean_primary.is_empty() && clean_lan.is_empty();
        if !clearing_all {
            let active_url = if active_endpoint == "primary" {
                &clean_primary
            } else {
                &clean_lan
            };
            if active_url.is_empty() {
                return Err(
                    "The selected active Calibre-Web endpoint URL cannot be empty.".to_string(),
                );
            }
        }
        let next_cfg = CalibreConfig {
            primary_url: clean_primary,
            lan_url: clean_lan,
            active_endpoint,
        };
        let mut persisted_gen = self
            .persist_lock
            .lock()
            .map_err(|_| "Library study persistence lock poisoned.".to_string())?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Library study store lock poisoned.".to_string())?;
        let mut staged = guard.clone();
        staged.calibre = next_cfg.clone();
        self.persist_snapshot_locked(&mut persisted_gen, &staged)?;
        *guard = staged;
        if let Ok(mut live) = self.calibre_live.write() {
            *live = next_cfg.clone();
        }
        Ok(next_cfg)
    }
}

pub fn sanitize_file_stem(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            out.push(ch);
            prev_dash = false;
        } else if ch == '-' || ch.is_whitespace() {
            if !prev_dash && !out.is_empty() {
                out.push('-');
                prev_dash = true;
            }
        }
    }
    let trimmed = out.trim_matches(|c| c == '.' || c == '-');
    let capped: String = trimmed.chars().take(100).collect();
    let final_stem = capped.trim_matches(|c| c == '.' || c == '-');
    if final_stem.is_empty() {
        "book-dossier".to_string()
    } else {
        final_stem.to_string()
    }
}

fn check_target_safe_for_overwrite(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_file() {
                return Err("Export target exists and is not a regular file.".to_string());
            }
            Ok(())
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("Could not inspect export target: {err}")),
    }
}

fn write_non_clobbering_file(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(target)
        .map_err(|err| format!("Could not create export file without overwriting: {err}"))?;
    f.write_all(bytes)
        .map_err(|err| format!("Could not write export file: {err}"))?;
    f.sync_all()
        .map_err(|err| format!("Could not sync export file: {err}"))?;
    Ok(())
}

/// Safely exports a Book Dossier Markdown (and optional JSON) into a user-selected directory.
/// Rejects `<app_data_dir>` and all mounted `VaultRegistry` roots (failing closed on registry errors).
pub fn export_dossier_file(
    dir_path: &str,
    file_stem: &str,
    markdown: &str,
    json_payload: Option<&str>,
    overwrite: bool,
    app_data_dir: &Path,
    vault_registry: Option<&VaultRegistry>,
) -> Result<LibraryExportResult, String> {
    let trimmed_dir = dir_path.trim();
    if trimmed_dir.is_empty() {
        return Err("Choose an export folder first.".to_string());
    }
    let combined_len = markdown.len() + json_payload.map_or(0, str::len);
    if combined_len > MAX_EXPORT_BYTES {
        return Err("Export payload exceeds the 5 MiB limit.".to_string());
    }

    let dir = Path::new(trimmed_dir);
    let dir_meta = fs::symlink_metadata(dir)
        .map_err(|_| "Selected export folder does not exist.".to_string())?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err("Selected export path must be a regular directory.".to_string());
    }
    let canonical_dir = fs::canonicalize(dir)
        .map_err(|err| format!("Could not resolve export folder: {err}"))?;

    if let Ok(canonical_app_data) = fs::canonicalize(app_data_dir) {
        if canonical_dir.starts_with(&canonical_app_data) {
            return Err("Exporting into Valdorian Desk internal app data is not permitted.".to_string());
        }
    }
    if let Some(reg) = vault_registry {
        let mounted = reg.list()?;
        for vault in mounted {
            if let Ok(canonical_vault) = fs::canonicalize(&vault.root_path) {
                if canonical_dir.starts_with(&canonical_vault) {
                    return Err("Export to a standalone folder outside mounted Obsidian vaults so your wiki stays clean.".to_string());
                }
            }
        }
    }

    let base_stem = sanitize_file_stem(file_stem);
    let (md_target, json_target) = if overwrite {
        let md = canonical_dir.join(format!("{base_stem}.md"));
        let js = json_payload.map(|_| canonical_dir.join(format!("{base_stem}.json")));
        check_target_safe_for_overwrite(&md)?;
        if let Some(ref jp) = js {
            check_target_safe_for_overwrite(jp)?;
        }
        (md, js)
    } else {
        let mut chosen: Option<(PathBuf, Option<PathBuf>)> = None;
        for idx in 1..=99 {
            let candidate_stem = if idx == 1 {
                base_stem.clone()
            } else {
                format!("{base_stem}-{idx}")
            };
            let md = canonical_dir.join(format!("{candidate_stem}.md"));
            let js = json_payload.map(|_| canonical_dir.join(format!("{candidate_stem}.json")));
            let md_exists = fs::symlink_metadata(&md).is_ok();
            let js_exists = js.as_ref().is_some_and(|p| fs::symlink_metadata(p).is_ok());
            if !md_exists && !js_exists {
                chosen = Some((md, js));
                break;
            }
        }
        chosen.ok_or_else(|| "Too many existing export files with that name (1..99). Choose a different folder or enable overwrite.".to_string())?
    };

    if overwrite {
        write_atomic_bytes(&md_target, markdown.as_bytes())?;
        if let (Some(jp), Some(j_str)) = (&json_target, json_payload) {
            write_atomic_bytes(jp, j_str.as_bytes())?;
        }
    } else {
        write_non_clobbering_file(&md_target, markdown.as_bytes())?;
        if let (Some(jp), Some(j_str)) = (&json_target, json_payload) {
            if let Err(err) = write_non_clobbering_file(jp, j_str.as_bytes()) {
                let _ = fs::remove_file(&md_target);
                return Err(err);
            }
        }
    }

    Ok(LibraryExportResult {
        markdown_path: md_target.to_string_lossy().to_string(),
        json_path: json_target.map(|p| p.to_string_lossy().to_string()),
        bytes_written: combined_len,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-library-adler-{name}-{}-{}",
            std::process::id(),
            random_suffix()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn calibre_url_validator_allows_proxy_lan_and_netbird_and_blocks_ssrf_targets() {
        assert!(validate_calibre_url("https://books.example.com/").is_ok());
        assert!(validate_calibre_url("http://192.0.2.10:8083").is_ok());
        let mesh_url = format!(
            "http://{}:8083/books",
            std::net::Ipv4Addr::new(100, 64, 10, 22)
        );
        assert!(validate_calibre_url(&mesh_url).is_ok());

        assert!(validate_calibre_url("file:///etc/passwd").is_err());
        assert!(validate_calibre_url("javascript:alert(1)").is_err());
        assert!(validate_calibre_url("http://localhost:8083").is_err());
        assert!(validate_calibre_url("http://localhost.:8083").is_err());
        assert!(validate_calibre_url("http://sub.localhost:8083").is_err());
        assert!(validate_calibre_url("http://127.0.0.1:1420").is_err());
        assert!(validate_calibre_url("http://0.0.0.0:8083").is_err());
        assert!(validate_calibre_url("http://169.254.169.254/latest").is_err());
        assert!(validate_calibre_url("http://[::1]:8083").is_err());
        assert!(validate_calibre_url("http://[fe80::1]:8083").is_err());
        assert!(validate_calibre_url("http://[::ffff:127.0.0.1]:1420").is_err());
        assert!(validate_calibre_url("http://[::ffff:169.254.169.254]/").is_err());
        assert!(validate_calibre_url("https://user:pass@books.example.com/").is_err());
    }

    #[test]
    fn sidecar_roundtrip_quarantine_and_delete_work_safely() {
        let dir = temp_dir("store");
        let store = LibraryAdlerStore::open(&dir, None);
        let mut book = BookAdlerState::default();
        book.pinned = true;
        book.adler_level = "analytical".to_string();
        book.progress_percent = f64::NAN;
        let saved = store.save_book(42, book).expect("save");
        assert_eq!(saved.progress_percent, 0.0);

        let reopened = LibraryAdlerStore::open(&dir, None);
        let snap = reopened.snapshot().expect("snapshot");
        assert_eq!(snap.books.get(&42).map(|b| b.adler_level.as_str()), Some("analytical"));

        reopened.delete_book(42).expect("delete");
        assert!(!reopened.snapshot().expect("snap2").books.contains_key(&42));

        // Corrupt JSON is quarantined rather than silently wiped
        fs::write(dir.join("library-adler.json"), "{bad json").expect("corrupt");
        let recovered = LibraryAdlerStore::open(&dir, None);
        assert!(recovered.snapshot().expect("snap3").books.is_empty());
        let has_backup = fs::read_dir(&dir)
            .expect("readdir")
            .filter_map(Result::ok)
            .any(|e| e.file_name().to_string_lossy().starts_with("library-adler.json.corrupt."));
        assert!(has_backup);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn export_dossier_sanitizes_blocks_app_data_and_avoids_clobber() {
        let app_dir = temp_dir("export-app");
        let out_dir = temp_dir("export-out");

        assert_eq!(sanitize_file_stem("..../../My Book: Vol 1!"), "My-Book-Vol-1");
        assert_eq!(sanitize_file_stem("..."), "book-dossier");

        // Blocked inside app_data_dir
        assert!(export_dossier_file(
            &app_dir.to_string_lossy(),
            "Meditations",
            "# Test",
            None,
            false,
            &app_dir,
            None,
        )
        .is_err());

        // Non-clobbering paired export
        let r1 = export_dossier_file(
            &out_dir.to_string_lossy(),
            "Meditations",
            "# Pass 1",
            Some("{}"),
            false,
            &app_dir,
            None,
        )
        .expect("export 1");
        assert!(r1.markdown_path.ends_with("Meditations.md"));
        assert!(r1.json_path.as_deref().unwrap_or("").ends_with("Meditations.json"));

        let r2 = export_dossier_file(
            &out_dir.to_string_lossy(),
            "Meditations",
            "# Pass 2",
            Some("{}"),
            false,
            &app_dir,
            None,
        )
        .expect("export 2");
        assert!(r2.markdown_path.ends_with("Meditations-2.md"));
        assert!(r2.json_path.as_deref().unwrap_or("").ends_with("Meditations-2.json"));

        let _ = fs::remove_dir_all(&app_dir);
        let _ = fs::remove_dir_all(&out_dir);
    }

    #[test]
    fn save_book_preserves_server_authoritative_audiobook_and_blocks_forgery() {
        let dir = temp_dir("audiobook-preserve");
        let store = LibraryAdlerStore::open(&dir, None);

        // Even if JS attempts to forge an audiobook via save_book on a book without one, it is stripped
        let mut forged = BookAdlerState::default();
        forged.audiobook = Some(BookAudiobookState {
            source_kind: "file".to_string(),
            source_path: "/etc/passwd".to_string(),
            tracks: vec![AudiobookTrack {
                index: 0,
                title: "evil".to_string(),
                rel_name: "passwd".to_string(),
                size_bytes: 123,
            }],
            track_index: 0,
            position_seconds: 0.0,
            playback_rate: 1.0,
            audio_bookmarks: Vec::new(),
        });
        let saved = store.save_book(7, forged).expect("save_book should strip forged audiobook");
        assert!(saved.audiobook.is_none());
        assert!(store.get_audiobook(7).is_none());

        // Attach via server-authoritative API
        let real = BookAudiobookState {
            source_kind: "folder".to_string(),
            source_path: "/books/meditations".to_string(),
            tracks: vec![
                AudiobookTrack {
                    index: 0,
                    title: "01 Intro".to_string(),
                    rel_name: "01 Intro.mp3".to_string(),
                    size_bytes: 1024,
                },
                AudiobookTrack {
                    index: 1,
                    title: "02 Book I".to_string(),
                    rel_name: "02 Book I.mp3".to_string(),
                    size_bytes: 2048,
                },
            ],
            track_index: 0,
            position_seconds: 0.0,
            playback_rate: 1.0,
            audio_bookmarks: Vec::new(),
        };
        let attached = store.attach_audiobook(7, real.clone()).expect("attach");
        assert_eq!(attached.audiobook, Some(real.clone()));

        // Subsequent save_book with None or forged audiobook must preserve the server-stored audiobook
        let mut updated = BookAdlerState::default();
        updated.pinned = true;
        updated.audiobook = None;
        let saved2 = store.save_book(7, updated).expect("save_book preserves audiobook");
        assert!(saved2.pinned);
        assert_eq!(saved2.audiobook, Some(real.clone()));

        // Detach clears audiobook and returns opaque undo token
        let detached = store.detach_audiobook(7).expect("detach");
        assert!(detached.book.audiobook.is_none());
        assert_eq!(detached.undo_token.len(), 32);
        assert!(store.get_audiobook(7).is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_audiobook_progress_validates_bounds_and_clamps_playback_rate() {
        let dir = temp_dir("audiobook-progress");
        let store = LibraryAdlerStore::open(&dir, None);

        // Fails when no audiobook attached
        assert!(store.save_audiobook_progress(9, 0, 12.0, 1.0).is_err());

        let ab = BookAudiobookState {
            source_kind: "folder".to_string(),
            source_path: "/books/republic".to_string(),
            tracks: vec![
                AudiobookTrack {
                    index: 0,
                    title: "Ch 1".to_string(),
                    rel_name: "01.mp3".to_string(),
                    size_bytes: 512,
                },
                AudiobookTrack {
                    index: 1,
                    title: "Ch 2".to_string(),
                    rel_name: "02.mp3".to_string(),
                    size_bytes: 512,
                },
            ],
            track_index: 0,
            position_seconds: 0.0,
            playback_rate: 1.0,
            audio_bookmarks: Vec::new(),
        };
        store.attach_audiobook(9, ab).expect("attach");

        // Out-of-range track index rejected
        assert!(store.save_audiobook_progress(9, 2, 10.0, 1.0).is_err());
        // Negative / NaN / infinite position rejected
        assert!(store.save_audiobook_progress(9, 0, -1.0, 1.0).is_err());
        assert!(store.save_audiobook_progress(9, 0, f64::NAN, 1.0).is_err());
        assert!(store.save_audiobook_progress(9, 0, f64::INFINITY, 1.0).is_err());
        // Non-finite playback_rate rejected
        assert!(store.save_audiobook_progress(9, 0, 5.0, f64::NAN).is_err());
        assert!(store.save_audiobook_progress(9, 0, 5.0, f64::INFINITY).is_err());

        // Valid update clamps playback_rate to 0.5..=3.0
        let high = store.save_audiobook_progress(9, 1, 42.5, 9.0).expect("clamp high");
        assert_eq!(high.track_index, 1);
        assert_eq!(high.position_seconds, 42.5);
        assert_eq!(high.playback_rate, 3.0);

        let low = store.save_audiobook_progress(9, 0, 0.0, 0.1).expect("clamp low");
        assert_eq!(low.track_index, 0);
        assert_eq!(low.position_seconds, 0.0);
        assert_eq!(low.playback_rate, 0.5);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn audiobook_bookmarks_and_detach_undo_respect_validation_delete_and_lock_clear() {
        let dir = temp_dir("audiobook-bookmarks-undo");
        let store = LibraryAdlerStore::open(&dir, None);
        let ab = BookAudiobookState {
            source_kind: "file".to_string(),
            source_path: "/books/ethics.m4b".to_string(),
            tracks: vec![AudiobookTrack {
                index: 0,
                title: "Part I".to_string(),
                rel_name: "ethics.m4b".to_string(),
                size_bytes: 4096,
            }],
            track_index: 0,
            position_seconds: 90.0,
            playback_rate: 1.0,
            audio_bookmarks: Vec::new(),
        };
        store.attach_audiobook(11, ab).expect("attach");

        // Add bookmark
        let added = store
            .add_audiobook_bookmark(11, 0, 95.5, "Key definition of virtue".to_string())
            .expect("add bookmark");
        let bms = &added.audiobook.as_ref().expect("ab").audio_bookmarks;
        assert_eq!(bms.len(), 1);
        assert_eq!(bms[0].label, "Key definition of virtue");
        let bm_id = bms[0].id.clone();

        // Validation: negative / NaN / too-long label rejected
        assert!(store.add_audiobook_bookmark(11, 0, -1.0, "bad".to_string()).is_err());
        assert!(store.add_audiobook_bookmark(11, 0, f64::NAN, "bad".to_string()).is_err());
        assert!(store.add_audiobook_bookmark(11, 0, 1.0, "x".repeat(241)).is_err());

        // Delete bookmark
        let after_del = store.delete_audiobook_bookmark(11, &bm_id).expect("delete bm");
        assert!(after_del.audiobook.as_ref().expect("ab").audio_bookmarks.is_empty());

        // Detach + undo happy path
        let detached = store.detach_audiobook(11).expect("detach");
        assert!(detached.book.audiobook.is_none());
        assert!(store.undo_detach_audiobook("0".repeat(32).as_str(), |_| Ok(())).is_err());
        let restored = store
            .undo_detach_audiobook(&detached.undo_token, |bid| {
                assert_eq!(bid, 11);
                Ok(())
            })
            .expect("undo detach");
        assert!(restored.audiobook.is_some());

        // Undo fails if book was deleted in SQLite
        let detached2 = store.detach_audiobook(11).expect("detach 2");
        assert!(
            store
                .undo_detach_audiobook(&detached2.undo_token, |_| Err("No book".to_string()))
                .is_err()
        );

        // Lock clear invalidates undo token
        store
            .attach_audiobook(
                11,
                BookAudiobookState {
                    source_kind: "file".to_string(),
                    source_path: "/books/ethics.m4b".to_string(),
                    tracks: vec![AudiobookTrack {
                        index: 0,
                        title: "Part I".to_string(),
                        rel_name: "ethics.m4b".to_string(),
                        size_bytes: 4096,
                    }],
                    track_index: 0,
                    position_seconds: 0.0,
                    playback_rate: 1.0,
                    audio_bookmarks: Vec::new(),
                },
            )
            .expect("reattach");
        let detached3 = store.detach_audiobook(11).expect("detach 3");
        store.clear_detach_undo();
        assert!(store.undo_detach_audiobook(&detached3.undo_token, |_| Ok(())).is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_calibre_config_allows_clear_all_and_rejects_half_empty() {
        let dir = temp_dir("calibre-clear-all");
        let store = LibraryAdlerStore::open(&dir, None);

        // Save valid primary + LAN config
        let saved = store
            .save_calibre_config(
                "https://books.example.com".to_string(),
                "http://192.0.2.10:8083".to_string(),
                "primary".to_string(),
            )
            .expect("save valid calibre config");
        assert_eq!(saved.primary_url, "https://books.example.com");
        assert_eq!(saved.lan_url, "http://192.0.2.10:8083");
        assert_eq!(store.calibre_config(), saved);

        // Reject half-empty: active_endpoint == "lan" with empty lan_url and non-empty primary_url
        assert!(
            store
                .save_calibre_config(
                    "https://books.example.com".to_string(),
                    "   ".to_string(),
                    "lan".to_string(),
                )
                .is_err()
        );

        // Reject half-empty: active_endpoint == "primary" with empty primary_url and non-empty lan_url
        assert!(
            store
                .save_calibre_config(
                    "".to_string(),
                    "http://192.0.2.10:8083".to_string(),
                    "primary".to_string(),
                )
                .is_err()
        );

        // Previous valid live config remains intact after rejected saves
        assert_eq!(store.calibre_config().primary_url, "https://books.example.com");

        // Allow clear-all when both URLs are empty, and verify calibre_live is cleared immediately
        let cleared = store
            .save_calibre_config("".to_string(), "  ".to_string(), "primary".to_string())
            .expect("clear all calibre urls");
        assert!(cleared.primary_url.is_empty());
        assert!(cleared.lan_url.is_empty());
        assert_eq!(cleared.active_endpoint, "primary");

        let live_after_clear = store.calibre_config();
        assert!(live_after_clear.primary_url.is_empty());
        assert!(live_after_clear.lan_url.is_empty());

        // Reopen from disk to verify persistence of cleared config
        let reopened = LibraryAdlerStore::open(&dir, None);
        assert!(reopened.calibre_config().primary_url.is_empty());
        assert!(reopened.calibre_config().lan_url.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn merge_book_study_preserves_non_study_fields_and_generates_ids() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-adler-merge-{}-{}",
            std::process::id(),
            random_suffix()
        ));
        fs::create_dir_all(&dir).expect("mkdir");
        let store = LibraryAdlerStore::open(&dir, None);

        let initial = BookAdlerState {
            pinned: true,
            description: "Keep me".to_string(),
            adler_level: "analytical".to_string(),
            genre: "history".to_string(),
            pyramid_tier: "masterpiece".to_string(),
            last_location: "ch3".to_string(),
            progress_percent: 42.5,
            xray: BookXRay {
                classification: "practical".to_string(),
                whole_summary: "Old summary".to_string(),
                skeleton_outline: "Old outline".to_string(),
            },
            ..Default::default()
        };
        store.save_book(7, initial).expect("seed");

        // Reject unknown nested fields fail-closed.
        let bad: Result<BookStudyPatch, _> =
            serde_json::from_str(r#"{"xray":{"wholeSummary":"x","unknownKey":true}}"#);
        assert!(bad.is_err());

        let patch: BookStudyPatch = serde_json::from_str(
            r#"{
                "xray": { "wholeSummary": "New summary" },
                "fourQuestions": { "q1Whole": "What it is about" },
                "terms": [{ "term": "Logos", "meaning": "Reason" }],
                "arguments": [{ "premise": "A", "conclusion": "B" }],
                "returnPins": [{ "label": "Revisit p.10" }]
            }"#,
        )
        .expect("parse patch");
        let merged = store.merge_book_study(7, patch).expect("merge");

        assert!(merged.pinned);
        assert_eq!(merged.description, "Keep me");
        assert_eq!(merged.adler_level, "analytical");
        assert_eq!(merged.genre, "history");
        assert_eq!(merged.pyramid_tier, "masterpiece");
        assert_eq!(merged.last_location, "ch3");
        assert!((merged.progress_percent - 42.5).abs() < f64::EPSILON);
        assert_eq!(merged.xray.classification, "practical");
        assert_eq!(merged.xray.whole_summary, "New summary");
        assert_eq!(merged.xray.skeleton_outline, "Old outline");
        assert_eq!(merged.four_questions.q1_whole, "What it is about");
        assert_eq!(merged.terms.len(), 1);
        assert!(!merged.terms[0].id.is_empty());
        assert_eq!(merged.arguments.len(), 1);
        assert!(!merged.arguments[0].id.is_empty());
        assert_eq!(merged.return_pins.len(), 1);
        assert!(!merged.return_pins[0].id.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unified_lock_atomic_0600_symlink_refusal_and_staged_flush() {
        let dir = temp_dir("unified-lock-flush");
        let store = LibraryAdlerStore::open(&dir, None);

        let ab = BookAudiobookState {
            source_kind: "folder".to_string(),
            source_path: "/books/odyssey".to_string(),
            tracks: vec![AudiobookTrack {
                index: 0,
                title: "Book 1".to_string(),
                rel_name: "01.mp3".to_string(),
                size_bytes: 1024,
            }],
            track_index: 0,
            position_seconds: 0.0,
            playback_rate: 1.0,
            audio_bookmarks: Vec::new(),
        };
        store.attach_audiobook(21, ab).expect("attach");

        // Staged updates coalesce in memory and persist cleanly on flush_blocking().
        store.save_audiobook_progress_staged(21, 0, 12.5, 1.25).expect("stage 1");
        store.save_audiobook_progress_staged(21, 0, 48.0, 1.5).expect("stage 2");
        store.flush_blocking().expect("flush");
        // Second flush is a clean no-op.
        store.flush_blocking().expect("flush noop");

        let reopened = LibraryAdlerStore::open(&dir, None);
        let loaded = reopened.get_audiobook(21).expect("reloaded audiobook");
        assert_eq!(loaded.position_seconds, 48.0);
        assert_eq!(loaded.playback_rate, 1.5);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dir.join("library-adler.json"))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);

            // Symlink target must be refused fail-closed.
            let target = dir.join("decoy.json");
            fs::write(&target, b"{}").expect("decoy");
            let file_path = dir.join("library-adler.json");
            fs::remove_file(&file_path).expect("rm");
            std::os::unix::fs::symlink(&target, &file_path).expect("symlink");
            store.save_audiobook_progress_staged(21, 0, 60.0, 1.5).expect("stage 3");
            assert!(store.flush_blocking().is_err());
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
