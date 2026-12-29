use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::diagnostics::DiagnosticsLog;

const MAX_SCAN_FILES: usize = 5_000;
const MAX_SCAN_DIRS: usize = 2_000;
const MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_VAULTS_REGISTRY_BYTES: u64 = 256 * 1024;
const MAX_SEARCH_QUERY_CHARS: usize = 200;
const MAX_SEARCH_SCAN_FILES: usize = 500;
const MAX_SEARCH_READ_BYTES: u64 = 32 * 1024 * 1024;
static TEMP_NONCE: AtomicU64 = AtomicU64::new(1);

pub(crate) fn sanitize_vault_error(default: &str) -> String {
    default.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MountedVault {
    pub id: String,
    pub name: String,
    pub root_path: String,
    pub read_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultFileEntry {
    pub rel_path: String,
    pub title: String,
    pub folder: String,
    pub mtime_ms: u64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultNoteContent {
    pub rel_path: String,
    pub title: String,
    pub body: String,
    pub mtime_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultSearchHit {
    pub rel_path: String,
    pub title: String,
    pub snippet: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultReviewDateEntry {
    pub vault_id: String,
    pub vault_name: String,
    pub rel_path: String,
    pub title: String,
    pub review_date: String,
}

const MAX_REVIEW_SCAN_VAULTS: usize = 32;
const MAX_REVIEW_SCAN_FILES_PER_VAULT: usize = 500;
const MAX_REVIEW_PREFIX_BYTES: usize = 4_096;
const MAX_REVIEW_RESULTS: usize = 100;

pub struct VaultRegistry {
    store_path: PathBuf,
    vaults: Mutex<Vec<MountedVault>>,
}

impl VaultRegistry {
    pub fn open(app_data_dir: &Path, diag: Option<&DiagnosticsLog>) -> Self {
        let store_path = app_data_dir.join("vaults.json");
        let loaded = Self::load_from_disk(&store_path, diag);
        Self {
            store_path,
            vaults: Mutex::new(loaded),
        }
    }

    fn load_from_disk(store_path: &Path, diag: Option<&DiagnosticsLog>) -> Vec<MountedVault> {
        let mut opts = fs::OpenOptions::new();
        opts.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            let flag = crate::mcp::trust::unix_o_nofollow_flag();
            if flag != 0 {
                opts.custom_flags(flag);
            }
        }
        let file = match opts.open(store_path) {
            Ok(file) => file,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Vec::new(),
            Err(_) => {
                if let Some(log) = diag {
                    log.record(
                        "WARN",
                        "vaults",
                        "vaults.json failed safe open (symlink or permission error); starting empty.",
                    );
                }
                return Vec::new();
            }
        };
        let meta = match file.metadata() {
            Ok(meta) => meta,
            Err(_) => {
                if let Some(log) = diag {
                    log.record("WARN", "vaults", "vaults.json metadata unreadable; starting empty.");
                }
                return Vec::new();
            }
        };
        if !meta.is_file() || meta.len() > MAX_VAULTS_REGISTRY_BYTES {
            if let Some(log) = diag {
                log.record(
                    "WARN",
                    "vaults",
                    "vaults.json rejected (non-regular file or exceeds 256 KiB cap); starting empty.",
                );
            }
            return Vec::new();
        }
        let mut raw = Vec::new();
        if file
            .take(MAX_VAULTS_REGISTRY_BYTES + 1)
            .read_to_end(&mut raw)
            .is_err()
            || (raw.len() as u64) > MAX_VAULTS_REGISTRY_BYTES
        {
            if let Some(log) = diag {
                log.record("WARN", "vaults", "vaults.json exceeded 256 KiB cap or failed to read.");
            }
            return Vec::new();
        }
        match serde_json::from_slice::<Vec<MountedVault>>(&raw) {
            Ok(parsed) => parsed,
            Err(_) => {
                let backup = store_path.with_file_name("vaults.json.corrupt");
                let _ = fs::rename(store_path, &backup);
                if let Some(log) = diag {
                    log.record(
                        "WARN",
                        "vaults",
                        "vaults.json was corrupt and moved aside to vaults.json.corrupt.",
                    );
                }
                Vec::new()
            }
        }
    }

    fn persist(store_path: &Path, vaults: &[MountedVault]) -> Result<(), String> {
        if let Some(parent) = store_path.parent() {
            fs::create_dir_all(parent).map_err(|err| format!("Could not create vault config dir: {err}"))?;
        }
        let json = serde_json::to_string_pretty(vaults)
            .map_err(|err| format!("Could not serialize vault registry: {err}"))?;
        atomic_write_file(store_path, json.as_bytes())
    }

    pub fn list(&self) -> Result<Vec<MountedVault>, String> {
        let guard = self.vaults.lock().map_err(|err| err.to_string())?;
        Ok(guard.clone())
    }

    pub fn get(&self, vault_id: &str) -> Result<MountedVault, String> {
        let guard = self.vaults.lock().map_err(|err| err.to_string())?;
        guard
            .iter()
            .find(|v| v.id == vault_id)
            .cloned()
            .ok_or_else(|| "Mounted vault not found.".to_string())
    }

    pub fn mount(&self, name: &str, root_path: &str, read_only: bool) -> Result<MountedVault, String> {
        let trimmed_path = root_path.trim();
        if trimmed_path.is_empty() {
            return Err("Vault folder path is required.".to_string());
        }
        let canonical = fs::canonicalize(trimmed_path)
            .map_err(|err| format!("Vault folder could not be resolved: {err}"))?;
        if !canonical.is_dir() {
            return Err("Vault path must be an existing directory.".to_string());
        }
        let canonical_str = canonical.to_string_lossy().into_owned();
        let display_name = if name.trim().is_empty() {
            canonical
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("Vault")
                .to_string()
        } else {
            name.trim().to_string()
        };

        let mut guard = self.vaults.lock().map_err(|err| err.to_string())?;
        if let Some(existing) = guard.iter_mut().find(|v| v.root_path == canonical_str) {
            existing.name = display_name;
            existing.read_only = read_only;
            let updated = existing.clone();
            Self::persist(&self.store_path, &guard)?;
            return Ok(updated);
        }

        let seq = TEMP_NONCE.fetch_add(1, Ordering::Relaxed);
        let millis = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let vault = MountedVault {
            id: format!("vault-{millis}-{seq}"),
            name: display_name,
            root_path: canonical_str,
            read_only,
        };
        guard.push(vault.clone());
        Self::persist(&self.store_path, &guard)?;
        Ok(vault)
    }

    pub fn set_read_only(&self, vault_id: &str, read_only: bool) -> Result<MountedVault, String> {
        let mut guard = self.vaults.lock().map_err(|err| err.to_string())?;
        let Some(entry) = guard.iter_mut().find(|v| v.id == vault_id) else {
            return Err("Mounted vault not found.".to_string());
        };
        entry.read_only = read_only;
        let updated = entry.clone();
        Self::persist(&self.store_path, &guard)?;
        Ok(updated)
    }

    pub fn unmount(&self, vault_id: &str) -> Result<Vec<MountedVault>, String> {
        let mut guard = self.vaults.lock().map_err(|err| err.to_string())?;
        guard.retain(|v| v.id != vault_id);
        Self::persist(&self.store_path, &guard)?;
        Ok(guard.clone())
    }
}

pub(crate) fn is_skipped_segment(name: &str) -> bool {
    name.starts_with('.') || name.eq_ignore_ascii_case("node_modules")
}

pub(crate) fn is_markdown_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("md"))
        .unwrap_or(false)
}

fn validate_rel_segments(
    rel_raw: &str,
    require_md: bool,
    allow_empty: bool,
) -> Result<PathBuf, String> {
    let trimmed = rel_raw.trim();
    if trimmed.is_empty() {
        if allow_empty {
            return Ok(PathBuf::new());
        }
        return Err(if require_md {
            "Relative note path cannot be empty.".to_string()
        } else {
            "Folder path cannot be empty.".to_string()
        });
    }
    if trimmed.contains('\0') || trimmed.contains('\\') {
        return Err("Invalid characters in vault path.".to_string());
    }
    let rel = Path::new(trimmed);
    if rel.is_absolute() {
        return Err("Vault path must be relative.".to_string());
    }
    let mut clean = PathBuf::new();
    for component in rel.components() {
        match component {
            Component::Normal(part) => {
                let Some(seg) = part.to_str() else {
                    return Err("Invalid UTF-8 path segment.".to_string());
                };
                if seg.is_empty() || seg == "." || is_skipped_segment(seg) {
                    return Err("Hidden or disallowed directory segment in vault path.".to_string());
                }
                clean.push(seg);
            }
            Component::CurDir => {
                return Err("Dot path segments are not permitted.".to_string());
            }
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Path traversal is not permitted.".to_string());
            }
        }
    }
    if clean.as_os_str().is_empty() {
        if allow_empty {
            return Ok(clean);
        }
        return Err(if require_md {
            "Relative note path cannot be empty.".to_string()
        } else {
            "Folder path cannot be empty.".to_string()
        });
    }
    if require_md && !is_markdown_path(&clean) {
        return Err("Vault note path must end with .md.".to_string());
    }
    Ok(clean)
}

fn validate_rel_path(rel_path: &str) -> Result<PathBuf, String> {
    validate_rel_segments(rel_path, true, false)
}

fn validate_rel_folder(rel_folder: &str) -> Result<PathBuf, String> {
    validate_rel_segments(rel_folder, false, false)
}

fn normalize_rel_display(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn verify_no_symlink_ancestors(canonical_root: &Path, clean_rel: &Path) -> Result<PathBuf, String> {
    let mut current = canonical_root.to_path_buf();
    let components: Vec<_> = clean_rel.components().collect();
    if components.is_empty() {
        return Err("Vault path cannot be empty.".to_string());
    }
    for (idx, component) in components.iter().enumerate() {
        let Component::Normal(seg) = component else {
            return Err("Path traversal is not permitted.".to_string());
        };
        let Some(seg_str) = seg.to_str() else {
            return Err("Invalid UTF-8 path segment.".to_string());
        };
        if is_skipped_segment(seg_str) {
            return Err("Hidden or system directories are not accessible inside vaults.".to_string());
        }
        let next = current.join(seg);
        let meta = fs::symlink_metadata(&next).map_err(|_| {
            if idx + 1 == components.len() {
                "Vault item not found on disk.".to_string()
            } else {
                "Vault parent folder not found on disk.".to_string()
            }
        })?;
        if meta.file_type().is_symlink() {
            return Err("Symlinked items are not permitted inside vaults.".to_string());
        }
        if idx + 1 < components.len() && !meta.is_dir() {
            return Err("Parent path component is not a directory.".to_string());
        }
        let canon_next = fs::canonicalize(&next)
            .map_err(|_| "Could not resolve vault item path.".to_string())?;
        let stripped = canon_next
            .strip_prefix(canonical_root)
            .map_err(|_| "Vault path escapes root directory.".to_string())?;
        for stripped_comp in stripped.components() {
            if let Component::Normal(s) = stripped_comp {
                let text = s.to_string_lossy();
                if is_skipped_segment(&text) {
                    return Err(
                        "Hidden or system directories are not accessible inside vaults.".to_string(),
                    );
                }
            }
        }
        current = canon_next;
    }
    Ok(current)
}

fn ensure_vault_dir_chain(canonical_root: &Path, parent_rel: &Path) -> Result<PathBuf, String> {
    let mut current = canonical_root.to_path_buf();
    for component in parent_rel.components() {
        let Component::Normal(seg) = component else {
            return Err("Path traversal is not permitted.".to_string());
        };
        let Some(seg_str) = seg.to_str() else {
            return Err("Invalid UTF-8 path segment.".to_string());
        };
        if is_skipped_segment(seg_str) {
            return Err("Hidden or disallowed directory segment in vault path.".to_string());
        }
        let next = current.join(seg);
        match fs::symlink_metadata(&next) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err("Cannot operate inside a symlinked directory.".to_string());
                }
                if !meta.is_dir() {
                    return Err("Parent path component is not a directory.".to_string());
                }
                let canon_next = fs::canonicalize(&next)
                    .map_err(|_| "Could not resolve vault directory.".to_string())?;
                if !canon_next.starts_with(canonical_root) {
                    return Err("Parent directory escapes vault root.".to_string());
                }
                current = canon_next;
            }
            Err(_) => {
                fs::create_dir(&next)
                    .map_err(|_| "Could not create vault folder.".to_string())?;
                let canon_next = fs::canonicalize(&next)
                    .map_err(|_| "Could not resolve created vault folder.".to_string())?;
                if !canon_next.starts_with(canonical_root) {
                    return Err("Created folder escapes vault root.".to_string());
                }
                current = canon_next;
            }
        }
    }
    Ok(current)
}

fn two_step_case_rename(src: &Path, dst: &Path) -> Result<(), String> {
    let Some(parent) = src.parent() else {
        return Err("Source item has no parent directory.".to_string());
    };
    let mut chosen_tmp: Option<PathBuf> = None;
    for _ in 0..8 {
        let nonce = TEMP_NONCE.fetch_add(1, Ordering::Relaxed);
        let candidate = parent.join(format!(".lyceum-rename-{}-{nonce}.tmp", std::process::id()));
        if fs::symlink_metadata(&candidate).is_err() {
            chosen_tmp = Some(candidate);
            break;
        }
    }
    let Some(tmp) = chosen_tmp else {
        return Err("Could not allocate a temporary name for rename.".to_string());
    };
    fs::rename(src, &tmp).map_err(|_| "Could not rename vault item.".to_string())?;
    if fs::symlink_metadata(dst).is_ok() {
        let _ = fs::rename(&tmp, src);
        return Err("An item with that name already exists.".to_string());
    }
    if fs::rename(&tmp, dst).is_err() {
        let _ = fs::rename(&tmp, src);
        return Err("Could not finalize vault item rename.".to_string());
    }
    Ok(())
}

fn mtime_millis(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn note_title_from_rel(rel: &Path) -> String {
    rel.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .to_string()
}

fn folder_from_rel(rel: &Path) -> String {
    rel.parent()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}

pub fn resolve_vault_file(root: &Path, rel_path: &str) -> Result<(PathBuf, fs::Metadata), String> {
    let canonical_root =
        fs::canonicalize(root).map_err(|_| "Vault root unavailable.".to_string())?;
    let clean_rel = validate_rel_path(rel_path)?;
    let canonical_target = verify_no_symlink_ancestors(&canonical_root, &clean_rel)?;
    let sym_meta = fs::symlink_metadata(&canonical_target)
        .map_err(|_| "Vault note not found on disk.".to_string())?;
    if sym_meta.file_type().is_symlink() {
        return Err("Symlinked files are not permitted inside vaults.".to_string());
    }
    if !sym_meta.is_file() {
        return Err("Target path is not a regular file.".to_string());
    }
    if sym_meta.len() > MAX_FILE_BYTES {
        return Err("Vault note exceeds the 5 MiB size limit.".to_string());
    }
    Ok((canonical_target, sym_meta))
}

pub fn resolve_vault_dir(root: &Path, rel_folder: &str) -> Result<PathBuf, String> {
    let canonical_root =
        fs::canonicalize(root).map_err(|_| "Vault root unavailable.".to_string())?;
    let clean_rel = validate_rel_folder(rel_folder)?;
    let canonical_target = verify_no_symlink_ancestors(&canonical_root, &clean_rel)?;
    if canonical_target == canonical_root {
        return Err("Cannot operate on the vault root folder.".to_string());
    }
    let meta = fs::symlink_metadata(&canonical_target)
        .map_err(|_| "Vault folder not found on disk.".to_string())?;
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Err("Target path is not a regular directory.".to_string());
    }
    Ok(canonical_target)
}

pub fn resolve_create_target(root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let canonical_root =
        fs::canonicalize(root).map_err(|_| "Vault root unavailable.".to_string())?;
    let clean_rel = validate_rel_path(rel_path)?;
    let full = canonical_root.join(&clean_rel);
    if fs::symlink_metadata(&full).is_ok() {
        return Err("A note with that path already exists.".to_string());
    }
    let current = match clean_rel.parent() {
        Some(parent_rel) if !parent_rel.as_os_str().is_empty() => {
            ensure_vault_dir_chain(&canonical_root, parent_rel)?
        }
        _ => canonical_root,
    };
    let Some(file_name) = clean_rel.file_name() else {
        return Err("Missing file name.".to_string());
    };
    Ok(current.join(file_name))
}

fn atomic_write_file(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let Some(parent) = target.parent() else {
        return Err("Target file has no parent directory.".to_string());
    };
    let nonce = TEMP_NONCE.fetch_add(1, Ordering::Relaxed);
    let tmp_path = parent.join(format!(".lyceum-{}-{nonce}.tmp", std::process::id()));
    let write_res = (|| -> Result<(), String> {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts
            .open(&tmp_path)
            .map_err(|_| "Could not open temp file.".to_string())?;
        file.write_all(bytes)
            .map_err(|_| "Could not write temp file.".to_string())?;
        file.sync_all()
            .map_err(|_| "Could not sync temp file.".to_string())?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if fs::rename(&tmp_path, target).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return Err("Could not finalize file write.".to_string());
    }
    Ok(())
}

/// Opens a regular markdown file confined to `canonical_root` with dirfd-anchored
/// `O_DIRECTORY | O_NOFOLLOW` traversal on Unix and `O_NOFOLLOW | O_NONBLOCK` on the leaf,
/// reading at most `max_bytes` bytes and failing closed on overflow (never silently truncating).
pub(crate) fn open_confined_regular_file_capped(
    canonical_root: &Path,
    clean_rel: &Path,
    max_bytes: u64,
) -> Result<(String, fs::Metadata), String> {
    let components: Vec<_> = clean_rel.components().collect();
    if components.is_empty() {
        return Err("Vault path cannot be empty.".to_string());
    }
    for component in &components {
        let Component::Normal(seg) = component else {
            return Err("Path traversal is not permitted.".to_string());
        };
        let Some(seg_str) = seg.to_str() else {
            return Err("Invalid UTF-8 path segment.".to_string());
        };
        if is_skipped_segment(seg_str) {
            return Err("Hidden or system directories are not accessible inside vaults.".to_string());
        }
    }

    #[cfg(unix)]
    let file: fs::File = {
        use rustix::fs::{Mode, OFlags, CWD, openat};
        let mut dir_fd = openat(
            CWD,
            canonical_root,
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| sanitize_vault_error("Vault root unavailable."))?;

        let last_idx = components.len() - 1;
        for component in &components[..last_idx] {
            let Component::Normal(seg) = component else {
                return Err("Path traversal is not permitted.".to_string());
            };
            dir_fd = openat(
                &dir_fd,
                *seg,
                OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .map_err(|_| sanitize_vault_error("Vault parent folder unavailable or symlinked."))?;
        }
        let Component::Normal(leaf) = components[last_idx] else {
            return Err("Path traversal is not permitted.".to_string());
        };
        let leaf_fd = openat(
            &dir_fd,
            leaf,
            OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| sanitize_vault_error("Vault note unavailable or symlinked."))?;
        fs::File::from(leaf_fd)
    };

    #[cfg(not(unix))]
    let file: fs::File = {
        let target = verify_no_symlink_ancestors(canonical_root, clean_rel)?;
        let sym_meta = fs::symlink_metadata(&target)
            .map_err(|_| sanitize_vault_error("Vault note not found on disk."))?;
        if sym_meta.file_type().is_symlink() || !sym_meta.is_file() {
            return Err(sanitize_vault_error("Target path is not a regular file."));
        }
        fs::File::open(&target).map_err(|_| sanitize_vault_error("Could not open vault note."))?
    };

    let meta = file
        .metadata()
        .map_err(|_| sanitize_vault_error("Could not inspect vault note."))?;
    if !meta.is_file() {
        return Err(sanitize_vault_error("Target path is not a regular file."));
    }
    if meta.len() > max_bytes {
        return Err(sanitize_vault_error("Vault note exceeds the allowed size limit."));
    }
    let mut buf = Vec::new();
    let cap = max_bytes.saturating_add(1);
    file.take(cap)
        .read_to_end(&mut buf)
        .map_err(|_| sanitize_vault_error("Could not read vault note."))?;
    if (buf.len() as u64) > max_bytes {
        return Err(sanitize_vault_error("Vault note exceeds the allowed size limit."));
    }
    let body = String::from_utf8(buf)
        .map_err(|_| sanitize_vault_error("Vault note is not valid UTF-8."))?;
    Ok((body, meta))
}

/// Rejects symlinked vault root leaves and canonicalizes OS-level directory symlinks.
pub(crate) fn canonicalize_regular_vault_root(root_path: &str) -> Result<PathBuf, String> {
    let trimmed = root_path.trim();
    if trimmed.is_empty() {
        return Err(sanitize_vault_error("Vault root path is empty."));
    }
    let meta = fs::symlink_metadata(trimmed)
        .map_err(|_| sanitize_vault_error("Vault root unavailable."))?;
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Err(sanitize_vault_error("Vault root must be a regular directory."));
    }
    let canonical = fs::canonicalize(trimmed)
        .map_err(|_| sanitize_vault_error("Vault root unavailable."))?;
    if !canonical.is_dir() {
        return Err(sanitize_vault_error("Vault root must be a regular directory."));
    }
    Ok(canonical)
}

/// Opens a confined regular file with `O_NOFOLLOW | O_NONBLOCK` and reads up to `max_bytes`
/// without rejecting larger regular files. Truncates cleanly to the last valid UTF-8 boundary.
pub(crate) fn read_confined_file_prefix(
    canonical_root: &Path,
    clean_rel: &str,
    max_bytes: usize,
) -> Result<String, String> {
    let rel_path = Path::new(clean_rel);
    let components: Vec<Component<'_>> = rel_path.components().collect();
    if components.is_empty() {
        return Err(sanitize_vault_error("Invalid relative vault note path."));
    }

    #[cfg(unix)]
    let file: fs::File = {
        use rustix::fs::{Mode, OFlags, open, openat};
        let mut dir_fd = open(
            canonical_root,
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| sanitize_vault_error("Vault root unavailable."))?;

        let last_idx = components.len() - 1;
        for component in &components[..last_idx] {
            let Component::Normal(seg) = component else {
                return Err("Path traversal is not permitted.".to_string());
            };
            dir_fd = openat(
                &dir_fd,
                *seg,
                OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .map_err(|_| sanitize_vault_error("Vault parent folder unavailable or symlinked."))?;
        }
        let Component::Normal(leaf) = components[last_idx] else {
            return Err("Path traversal is not permitted.".to_string());
        };
        let leaf_fd = openat(
            &dir_fd,
            leaf,
            OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| sanitize_vault_error("Vault note unavailable or symlinked."))?;
        fs::File::from(leaf_fd)
    };

    #[cfg(not(unix))]
    let file: fs::File = {
        let target = verify_no_symlink_ancestors(canonical_root, clean_rel)?;
        let sym_meta = fs::symlink_metadata(&target)
            .map_err(|_| sanitize_vault_error("Vault note not found on disk."))?;
        if sym_meta.file_type().is_symlink() || !sym_meta.is_file() {
            return Err(sanitize_vault_error("Target path is not a regular file."));
        }
        fs::File::open(&target).map_err(|_| sanitize_vault_error("Could not open vault note."))?
    };

    let meta = file
        .metadata()
        .map_err(|_| sanitize_vault_error("Could not inspect vault note."))?;
    if !meta.is_file() {
        return Err(sanitize_vault_error("Target path is not a regular file."));
    }
    let mut buf = Vec::with_capacity(max_bytes.min(meta.len() as usize));
    file.take(max_bytes as u64)
        .read_to_end(&mut buf)
        .map_err(|_| sanitize_vault_error("Could not read vault note prefix."))?;
    match String::from_utf8(buf) {
        Ok(text) => Ok(text),
        Err(err) => {
            let valid_up_to = err.utf8_error().valid_up_to();
            let raw = err.into_bytes();
            // Only tolerate trailing partial multi-byte UTF-8 sequence at the cap boundary.
            if raw.len() == max_bytes && raw.len().saturating_sub(valid_up_to) < 4 {
                String::from_utf8(raw[..valid_up_to].to_vec())
                    .map_err(|_| sanitize_vault_error("Vault note is not valid UTF-8."))
            } else {
                Err(sanitize_vault_error("Vault note is not valid UTF-8."))
            }
        }
    }
}

/// Deterministically scans up to 32 mounted vaults (<= 500 sorted `.md` files/vault, <= 4 KiB
/// frontmatter prefix per file) for valid `reviewDate: YYYY-MM-DD` entries.
pub fn scan_review_dates_for_vaults(vaults: &[MountedVault]) -> Vec<VaultReviewDateEntry> {
    let mut matches: Vec<VaultReviewDateEntry> = Vec::new();
    for vault in vaults.iter().take(MAX_REVIEW_SCAN_VAULTS) {
        let Ok(canonical_root) = canonicalize_regular_vault_root(&vault.root_path) else {
            continue;
        };
        let mut stack = vec![canonical_root.clone()];
        let mut visited_dirs = 0usize;
        let mut scanned_files = 0usize;

        while let Some(dir) = stack.pop() {
            if visited_dirs >= MAX_SCAN_DIRS || scanned_files >= MAX_REVIEW_SCAN_FILES_PER_VAULT {
                break;
            }
            visited_dirs += 1;
            let Ok(read_dir) = fs::read_dir(&dir) else {
                continue;
            };
            let mut entries: Vec<(String, PathBuf, fs::FileType)> = Vec::new();
            for entry in read_dir.flatten() {
                let Ok(ft) = entry.file_type() else {
                    continue;
                };
                if ft.is_symlink() {
                    continue;
                }
                let name_os = entry.file_name();
                let Some(name) = name_os.to_str() else {
                    continue;
                };
                if is_skipped_segment(name) {
                    continue;
                }
                entries.push((name.to_string(), entry.path(), ft));
            }
            // Deterministic lexicographical ordering before applying per-vault file cap.
            entries.sort_by(|a, b| a.0.cmp(&b.0));

            let mut subdirs: Vec<PathBuf> = Vec::new();
            for (_name, path, ft) in entries {
                if scanned_files >= MAX_REVIEW_SCAN_FILES_PER_VAULT {
                    break;
                }
                if ft.is_dir() {
                    subdirs.push(path);
                } else if ft.is_file() && is_markdown_path(&path) {
                    scanned_files += 1;
                    let Ok(rel) = path.strip_prefix(&canonical_root) else {
                        continue;
                    };
                    let rel_str = rel
                        .components()
                        .filter_map(|c| c.as_os_str().to_str())
                        .collect::<Vec<_>>()
                        .join("/");
                    let Ok(clean_path) = validate_rel_path(&rel_str) else {
                        continue;
                    };
                    let clean_rel = clean_path.to_string_lossy().replace('\\', "/");
                    let Ok(prefix) =
                        read_confined_file_prefix(&canonical_root, &clean_rel, MAX_REVIEW_PREFIX_BYTES)
                    else {
                        continue;
                    };
                    let Some(review_date) = focus_core::extract_frontmatter_review_date(&prefix)
                    else {
                        continue;
                    };
                    let title = path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or(&clean_rel)
                        .to_string();
                    matches.push(VaultReviewDateEntry {
                        vault_id: vault.id.clone(),
                        vault_name: vault.name.clone(),
                        rel_path: clean_rel,
                        title,
                        review_date,
                    });
                }
            }
            for subdir in subdirs.into_iter().rev() {
                stack.push(subdir);
            }
        }
    }
    matches.sort_by(|a, b| {
        a.review_date
            .cmp(&b.review_date)
            .then_with(|| a.title.cmp(&b.title))
            .then_with(|| a.rel_path.cmp(&b.rel_path))
    });
    matches.truncate(MAX_REVIEW_RESULTS);
    matches
}

fn walk_vault_md(
    canonical_root: &Path,
    start_dir: &Path,
    out: &mut Vec<(PathBuf, PathBuf, fs::Metadata)>,
) {
    let mut stack = vec![start_dir.to_path_buf()];
    let mut visited_dirs: usize = 0;

    while let Some(dir) = stack.pop() {
        if out.len() >= MAX_SCAN_FILES || visited_dirs >= MAX_SCAN_DIRS {
            break;
        }
        visited_dirs += 1;
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if out.len() >= MAX_SCAN_FILES {
                break;
            }
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let name_os = entry.file_name();
            let Some(name) = name_os.to_str() else {
                continue;
            };
            if is_skipped_segment(name) {
                continue;
            }
            let path = entry.path();
            if ft.is_dir() {
                stack.push(path);
            } else if ft.is_file() && is_markdown_path(&path) {
                let Ok(meta) = entry.metadata() else {
                    continue;
                };
                if let Ok(rel) = path.strip_prefix(canonical_root) {
                    out.push((rel.to_path_buf(), path, meta));
                }
            }
        }
    }
}

pub fn list_folders_for_vault(vault: &MountedVault) -> Result<Vec<String>, String> {
    let canonical_root = canonicalize_regular_vault_root(&vault.root_path)?;
    let mut folders = Vec::new();
    let mut stack = vec![canonical_root.clone()];
    let mut visited_dirs: usize = 0;

    while let Some(dir) = stack.pop() {
        if visited_dirs >= MAX_SCAN_DIRS {
            break;
        }
        visited_dirs += 1;
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if folders.len() >= MAX_SCAN_DIRS {
                break;
            }
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() || !ft.is_dir() {
                continue;
            }
            let name_os = entry.file_name();
            let Some(name) = name_os.to_str() else {
                continue;
            };
            if is_skipped_segment(name) {
                continue;
            }
            let path = entry.path();
            if let Ok(rel) = path.strip_prefix(&canonical_root) {
                folders.push(normalize_rel_display(rel));
                stack.push(path);
            }
        }
    }
    folders.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    Ok(folders)
}

pub fn create_folder_for_vault(vault: &MountedVault, rel_folder: &str) -> Result<String, String> {
    if vault.read_only {
        return Err("This vault is locked Read-Only.".to_string());
    }
    let canonical_root = canonicalize_regular_vault_root(&vault.root_path)?;
    let clean_rel = validate_rel_folder(rel_folder)?;
    let full = canonical_root.join(&clean_rel);
    if fs::symlink_metadata(&full).is_ok() {
        return Err("A folder with that path already exists.".to_string());
    }
    let _ = ensure_vault_dir_chain(&canonical_root, &clean_rel)?;
    Ok(normalize_rel_display(&clean_rel))
}

fn rename_noreplace(
    src: &Path,
    dst: &Path,
    exists_msg: &str,
    err_msg: &str,
) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use rustix::fs::{renameat_with, RenameFlags, CWD};
        use rustix::io::Errno;
        match renameat_with(CWD, src, CWD, dst, RenameFlags::NOREPLACE) {
            Ok(()) => return Ok(()),
            Err(Errno::EXIST) => return Err(exists_msg.to_string()),
            Err(Errno::NOSYS | Errno::INVAL | Errno::OPNOTSUPP) => {
                // FUSE/exFAT/NFS fallback: check symlink_metadata first, fail closed if exists.
                if fs::symlink_metadata(dst).is_ok() {
                    return Err(exists_msg.to_string());
                }
                return fs::rename(src, dst).map_err(|_| err_msg.to_string());
            }
            Err(_) => return Err(err_msg.to_string()),
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        if fs::symlink_metadata(dst).is_ok() {
            return Err(exists_msg.to_string());
        }
        fs::rename(src, dst).map_err(|_| err_msg.to_string())
    }
}

pub fn rename_note_for_vault(
    vault: &MountedVault,
    old_rel_path: &str,
    new_rel_path: &str,
) -> Result<VaultFileEntry, String> {
    if vault.read_only {
        return Err("This vault is locked Read-Only.".to_string());
    }
    let canonical_root = canonicalize_regular_vault_root(&vault.root_path)?;
    let old_clean = validate_rel_path(old_rel_path)?;
    let new_clean = validate_rel_path(new_rel_path)?;
    let (src, meta) = resolve_vault_file(&canonical_root, old_rel_path)?;

    let old_norm = normalize_rel_display(&old_clean);
    let new_norm = normalize_rel_display(&new_clean);
    if old_norm == new_norm {
        return Ok(VaultFileEntry {
            rel_path: old_norm,
            title: note_title_from_rel(&old_clean),
            folder: folder_from_rel(&old_clean),
            mtime_ms: mtime_millis(&meta),
            size_bytes: meta.len(),
        });
    }

    let old_parent = old_clean.parent().unwrap_or_else(|| Path::new(""));
    let new_parent = new_clean.parent().unwrap_or_else(|| Path::new(""));
    let is_same_parent_case_only =
        old_parent == new_parent && old_norm.to_lowercase() == new_norm.to_lowercase();

    let dst = if is_same_parent_case_only {
        let Some(file_name) = new_clean.file_name() else {
            return Err("Missing destination file name.".to_string());
        };
        let parent_dir = src
            .parent()
            .ok_or_else(|| "Source note has no parent directory.".to_string())?;
        let target = parent_dir.join(file_name);
        two_step_case_rename(&src, &target)?;
        target
    } else {
        let dst_parent = if new_parent.as_os_str().is_empty() {
            canonical_root.clone()
        } else {
            ensure_vault_dir_chain(&canonical_root, new_parent)?
        };
        let Some(file_name) = new_clean.file_name() else {
            return Err("Missing destination file name.".to_string());
        };
        let target = dst_parent.join(file_name);
        rename_noreplace(
            &src,
            &target,
            "A note with that path already exists.",
            "Could not rename vault note.",
        )?;
        target
    };

    let fresh_meta =
        fs::metadata(&dst).map_err(|_| "Could not read renamed note metadata.".to_string())?;
    Ok(VaultFileEntry {
        rel_path: new_norm,
        title: note_title_from_rel(&new_clean),
        folder: folder_from_rel(&new_clean),
        mtime_ms: mtime_millis(&fresh_meta),
        size_bytes: fresh_meta.len(),
    })
}

pub fn rename_folder_for_vault(
    vault: &MountedVault,
    old_rel_folder: &str,
    new_rel_folder: &str,
) -> Result<String, String> {
    if vault.read_only {
        return Err("This vault is locked Read-Only.".to_string());
    }
    let canonical_root = canonicalize_regular_vault_root(&vault.root_path)?;
    let old_clean = validate_rel_folder(old_rel_folder)?;
    let new_clean = validate_rel_folder(new_rel_folder)?;
    let src = resolve_vault_dir(&canonical_root, old_rel_folder)?;

    let old_norm = normalize_rel_display(&old_clean);
    let new_norm = normalize_rel_display(&new_clean);
    if old_norm == new_norm {
        return Ok(old_norm);
    }

    let old_parent = old_clean.parent().unwrap_or_else(|| Path::new(""));
    let new_parent = new_clean.parent().unwrap_or_else(|| Path::new(""));
    let is_same_parent_case_only =
        old_parent == new_parent && old_norm.to_lowercase() == new_norm.to_lowercase();

    if !is_same_parent_case_only {
        let descendant_prefix = format!("{old_norm}/");
        if new_norm == old_norm || new_norm.starts_with(&descendant_prefix) {
            return Err("Cannot move a folder into itself or a subfolder.".to_string());
        }
    }

    if is_same_parent_case_only {
        let Some(folder_name) = new_clean.file_name() else {
            return Err("Missing destination folder name.".to_string());
        };
        let parent_dir = src
            .parent()
            .ok_or_else(|| "Source folder has no parent directory.".to_string())?;
        let target = parent_dir.join(folder_name);
        two_step_case_rename(&src, &target)?;
    } else {
        let dst_parent = if new_parent.as_os_str().is_empty() {
            canonical_root.clone()
        } else {
            ensure_vault_dir_chain(&canonical_root, new_parent)?
        };
        let Some(folder_name) = new_clean.file_name() else {
            return Err("Missing destination folder name.".to_string());
        };
        let target = dst_parent.join(folder_name);
        rename_noreplace(
            &src,
            &target,
            "A folder with that path already exists.",
            "Could not rename vault folder.",
        )?;
    }

    Ok(new_norm)
}

pub fn delete_note_for_vault(vault: &MountedVault, rel_path: &str) -> Result<(), String> {
    if vault.read_only {
        return Err("This vault is locked Read-Only.".to_string());
    }
    let (target, _meta) = resolve_vault_file(Path::new(&vault.root_path), rel_path)?;
    fs::remove_file(&target).map_err(|_| "Could not delete vault note.".to_string())
}

pub fn delete_folder_for_vault(vault: &MountedVault, rel_folder: &str) -> Result<(), String> {
    if vault.read_only {
        return Err("This vault is locked Read-Only.".to_string());
    }
    let target = resolve_vault_dir(Path::new(&vault.root_path), rel_folder)?;
    match fs::remove_dir(&target) {
        Ok(()) => Ok(()),
        Err(err) => {
            if err.kind() == std::io::ErrorKind::DirectoryNotEmpty {
                Err("Only empty folders can be deleted from Lyceum. Move or delete the files inside first.".to_string())
            } else {
                Err("Could not delete vault folder.".to_string())
            }
        }
    }
}

pub fn resolve_reveal_target(
    vault: &MountedVault,
    rel_path: Option<&str>,
) -> Result<PathBuf, String> {
    let canonical_root = canonicalize_regular_vault_root(&vault.root_path)?;
    let root_meta = fs::symlink_metadata(&vault.root_path)
        .map_err(|_| "Vault root unavailable.".to_string())?;
    if root_meta.file_type().is_symlink() || !root_meta.is_dir() {
        return Err("Vault root is not a regular directory.".to_string());
    }
    let Some(raw) = rel_path.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(canonical_root);
    };
    let clean_rel = validate_rel_segments(raw, false, false)?;
    let target = verify_no_symlink_ancestors(&canonical_root, &clean_rel)?;
    let meta = fs::symlink_metadata(&target)
        .map_err(|_| "Vault item not found on disk.".to_string())?;
    if meta.file_type().is_symlink() {
        return Err("Symlinked items cannot be revealed from Lyceum.".to_string());
    }
    if meta.is_dir() {
        return resolve_vault_dir(&canonical_root, raw);
    }
    if meta.is_file() {
        let (resolved, _) = resolve_vault_file(&canonical_root, raw)?;
        return Ok(resolved);
    }
    Err("Vault item is not a regular file or folder.".to_string())
}

pub fn list_files_for_vault(vault: &MountedVault) -> Result<Vec<VaultFileEntry>, String> {
    let canonical_root = fs::canonicalize(&vault.root_path)
        .map_err(|err| format!("Vault root unavailable: {err}"))?;
    let mut found = Vec::new();
    walk_vault_md(&canonical_root, &canonical_root, &mut found);
    let mut items: Vec<VaultFileEntry> = found
        .into_iter()
        .map(|(rel, _abs, meta)| VaultFileEntry {
            rel_path: rel.to_string_lossy().replace('\\', "/"),
            title: note_title_from_rel(&rel),
            folder: folder_from_rel(&rel),
            mtime_ms: mtime_millis(&meta),
            size_bytes: meta.len(),
        })
        .collect();
    items.sort_by(|a, b| a.rel_path.to_lowercase().cmp(&b.rel_path.to_lowercase()));
    Ok(items)
}

pub fn read_note_for_vault(vault: &MountedVault, rel_path: &str) -> Result<VaultNoteContent, String> {
    let canonical_root =
        fs::canonicalize(&vault.root_path).map_err(|_| sanitize_vault_error("Vault root unavailable."))?;
    let clean_rel = validate_rel_path(rel_path)?;
    let (body, meta) = open_confined_regular_file_capped(&canonical_root, &clean_rel, MAX_FILE_BYTES)?;
    Ok(VaultNoteContent {
        rel_path: clean_rel.to_string_lossy().replace('\\', "/"),
        title: note_title_from_rel(&clean_rel),
        body,
        mtime_ms: mtime_millis(&meta),
    })
}

pub fn write_note_for_vault(
    vault: &MountedVault,
    rel_path: &str,
    body: &str,
    expected_mtime_ms: Option<u64>,
) -> Result<VaultNoteContent, String> {
    if vault.read_only {
        return Err("This vault is locked Read-Only.".to_string());
    }
    if (body.len() as u64) > MAX_FILE_BYTES {
        return Err("Vault note exceeds the 5 MiB size limit.".to_string());
    }
    let (target, meta) = resolve_vault_file(Path::new(&vault.root_path), rel_path)?;
    let current_mtime = mtime_millis(&meta);
    if let Some(expected) = expected_mtime_ms {
        if current_mtime != expected {
            return Err("CONFLICT: File was modified externally.".to_string());
        }
    }
    atomic_write_file(&target, body.as_bytes())?;
    let fresh_meta =
        fs::metadata(&target).map_err(|err| format!("Could not read saved note metadata: {err}"))?;
    let clean_rel = validate_rel_path(rel_path)?;
    Ok(VaultNoteContent {
        rel_path: clean_rel.to_string_lossy().replace('\\', "/"),
        title: note_title_from_rel(&clean_rel),
        body: body.to_string(),
        mtime_ms: mtime_millis(&fresh_meta),
    })
}

pub fn create_note_for_vault(
    vault: &MountedVault,
    rel_path: &str,
    body: &str,
) -> Result<VaultNoteContent, String> {
    if vault.read_only {
        return Err("This vault is locked Read-Only.".to_string());
    }
    if (body.len() as u64) > MAX_FILE_BYTES {
        return Err("Vault note exceeds the 5 MiB size limit.".to_string());
    }
    let target = resolve_create_target(Path::new(&vault.root_path), rel_path)?;
    atomic_write_file(&target, body.as_bytes())?;
    let fresh_meta =
        fs::metadata(&target).map_err(|err| format!("Could not read created note metadata: {err}"))?;
    let clean_rel = validate_rel_path(rel_path)?;
    Ok(VaultNoteContent {
        rel_path: clean_rel.to_string_lossy().replace('\\', "/"),
        title: note_title_from_rel(&clean_rel),
        body: body.to_string(),
        mtime_ms: mtime_millis(&fresh_meta),
    })
}

pub fn search_files_for_vault(
    vault: &MountedVault,
    query: &str,
    limit: usize,
) -> Result<Vec<VaultSearchHit>, String> {
    let trimmed = query.trim();
    if trimmed.chars().count() > MAX_SEARCH_QUERY_CHARS {
        return Err("Search query must be 200 characters or fewer.".to_string());
    }
    let needle = trimmed.to_lowercase();
    if needle.is_empty() || limit == 0 {
        return Ok(Vec::new());
    }
    let canonical_root = fs::canonicalize(&vault.root_path)
        .map_err(|_| sanitize_vault_error("Vault root unavailable."))?;
    let mut found = Vec::new();
    walk_vault_md(&canonical_root, &canonical_root, &mut found);

    let mut hits = Vec::new();
    let mut scanned_files: usize = 0;
    let mut remaining_budget: u64 = MAX_SEARCH_READ_BYTES;
    for (rel, _abs, _meta) in found {
        if hits.len() >= limit || scanned_files >= MAX_SEARCH_SCAN_FILES || remaining_budget == 0 {
            break;
        }
        scanned_files += 1;
        let file_cap = MAX_FILE_BYTES.min(remaining_budget);
        let Ok((content, _fresh_meta)) =
            open_confined_regular_file_capped(&canonical_root, &rel, file_cap)
        else {
            continue;
        };
        remaining_budget = remaining_budget.saturating_sub(content.len() as u64);
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        let title = note_title_from_rel(&rel);
        for (idx, line) in content.lines().enumerate() {
            if line.to_lowercase().contains(&needle) {
                let snippet: String = line.trim().chars().take(180).collect();
                hits.push(VaultSearchHit {
                    rel_path: rel_str,
                    title,
                    snippet,
                    line: idx + 1,
                });
                break;
            }
        }
    }
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-vaults-{name}-{}-{}",
            std::process::id(),
            TEMP_NONCE.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn path_confinement_blocks_traversal_hidden_dirs_and_non_md() {
        let root = temp_dir("confinement");
        fs::write(root.join("note.md"), "# Hello").expect("write");
        fs::create_dir_all(root.join(".obsidian")).expect("mkdir");
        fs::write(root.join(".obsidian/app.md"), "hidden").expect("write hidden");
        fs::write(root.join("secret.txt"), "nope").expect("write txt");

        assert!(resolve_vault_file(&root, "note.md").is_ok());
        assert!(resolve_vault_file(&root, "../etc/passwd.md").is_err());
        assert!(resolve_vault_file(&root, "/etc/passwd.md").is_err());
        assert!(resolve_vault_file(&root, ".obsidian/app.md").is_err());
        assert!(resolve_vault_file(&root, "secret.txt").is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn read_only_lock_mtime_conflict_and_nested_create_work_safely() {
        let app_dir = temp_dir("registry");
        let vault_dir = temp_dir("vault-rw");
        let registry = VaultRegistry::open(&app_dir, None);

        let ro_vault = registry
            .mount("Karpathy Wiki", vault_dir.to_str().expect("utf8"), true)
            .expect("mount ro");
        assert!(create_note_for_vault(&ro_vault, "sub/new.md", "hi").is_err());

        let rw_vault = registry.set_read_only(&ro_vault.id, false).expect("set rw");
        let created =
            create_note_for_vault(&rw_vault, "sub/deep/essay.md", "# Draft 1").expect("create");
        assert_eq!(created.rel_path, "sub/deep/essay.md");
        assert_eq!(created.title, "essay");

        // Conflict check rejects stale mtime
        let err = write_note_for_vault(&rw_vault, "sub/deep/essay.md", "# Draft 2", Some(1))
            .expect_err("conflict");
        assert!(err.starts_with("CONFLICT:"));

        // Matching mtime writes atomically
        let saved = write_note_for_vault(
            &rw_vault,
            "sub/deep/essay.md",
            "# Draft 2\nStoicism note",
            Some(created.mtime_ms),
        )
        .expect("write");
        assert_eq!(saved.body, "# Draft 2\nStoicism note");

        let hits = search_files_for_vault(&rw_vault, "stoicism", 10).expect("search");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].line, 2);

        let _ = fs::remove_dir_all(&app_dir);
        let _ = fs::remove_dir_all(&vault_dir);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_escape_is_blocked_on_read_create_and_walk() {
        use std::os::unix::fs::symlink;
        let vault_dir = temp_dir("vault-sym");
        let outside = temp_dir("outside");
        fs::write(outside.join("secret.md"), "top secret").expect("write outside");
        symlink(outside.join("secret.md"), vault_dir.join("escape.md")).expect("symlink file");
        symlink(&outside, vault_dir.join("escape-dir")).expect("symlink dir");

        assert!(resolve_vault_file(&vault_dir, "escape.md").is_err());
        assert!(resolve_create_target(&vault_dir, "escape-dir/new.md").is_err());

        let vault = MountedVault {
            id: "v1".to_string(),
            name: "V".to_string(),
            root_path: vault_dir.to_string_lossy().into_owned(),
            read_only: false,
        };
        let listed = list_files_for_vault(&vault).expect("list");
        assert!(listed.is_empty());

        let _ = fs::remove_dir_all(&vault_dir);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn folders_rename_delete_and_reveal_work_safely() {
        let vault_dir = temp_dir("vault-ops");
        let vault = MountedVault {
            id: "v-ops".to_string(),
            name: "Ops".to_string(),
            root_path: vault_dir.to_string_lossy().into_owned(),
            read_only: false,
        };
        let ro_vault = MountedVault {
            read_only: true,
            ..vault.clone()
        };

        // Create nested and empty folders
        assert!(create_folder_for_vault(&ro_vault, "Research").is_err());
        assert_eq!(
            create_folder_for_vault(&vault, "Research/Empty").expect("create folder"),
            "Research/Empty"
        );
        assert!(create_folder_for_vault(&vault, "Research/Empty").is_err());
        let folders = list_folders_for_vault(&vault).expect("list folders");
        assert_eq!(folders, vec!["Research", "Research/Empty"]);

        // Hidden / invalid segments rejected
        assert!(validate_rel_folder("").is_err());
        assert!(validate_rel_folder(".").is_err());
        assert!(validate_rel_folder("a\\b").is_err());
        assert!(validate_rel_folder("a\0b").is_err());
        assert!(validate_rel_folder("node_modules/pkg").is_err());
        assert!(validate_rel_path("a\\b.md").is_err());
        assert!(validate_rel_path("a\0b.md").is_err());
        assert!(validate_rel_path("./note.md").is_err());

        // Create note, no-op rename, move to new folder, case-only rename
        let created = create_note_for_vault(&vault, "Research/Note.md", "# Title").expect("note");
        let noop =
            rename_note_for_vault(&vault, "Research/Note.md", "Research/Note.md").expect("noop");
        assert_eq!(noop.rel_path, created.rel_path);
        let cased = rename_note_for_vault(&vault, "Research/Note.md", "Research/note.md")
            .expect("case rename");
        assert_eq!(cased.rel_path, "Research/note.md");
        assert_eq!(cased.title, "note");
        let moved = rename_note_for_vault(&vault, "Research/note.md", "Archive/2026/Note.md")
            .expect("move note");
        assert_eq!(moved.rel_path, "Archive/2026/Note.md");
        assert_eq!(moved.folder, "Archive/2026");

        // Folder rename: sibling prefix allowed, descendant rejected, case-only allowed
        let sibling = rename_folder_for_vault(&vault, "Research", "Research2").expect("sibling");
        assert_eq!(sibling, "Research2");
        assert!(rename_folder_for_vault(&vault, "Research2", "Research2/Child").is_err());
        let folder_case =
            rename_folder_for_vault(&vault, "Research2", "research2").expect("folder case");
        assert_eq!(folder_case, "research2");
        assert!(rename_folder_for_vault(&ro_vault, "research2", "Nope").is_err());

        // Delete empty folder succeeds; non-empty rejected
        assert!(delete_folder_for_vault(&vault, "Archive").is_err());
        let non_empty_err = delete_folder_for_vault(&vault, "Archive/2026")
            .expect_err("non-empty must fail");
        assert!(non_empty_err.contains("empty folders"));
        assert!(delete_folder_for_vault(&vault, "research2/Empty").is_ok());
        assert!(delete_folder_for_vault(&vault, "research2").is_ok());

        // Delete note
        assert!(delete_note_for_vault(&ro_vault, "Archive/2026/Note.md").is_err());
        assert!(delete_note_for_vault(&vault, "Archive/2026/Note.md").is_ok());
        assert!(delete_folder_for_vault(&vault, "Archive/2026").is_ok());

        // Reveal target supports root, regular note, and folder ending in .md
        create_folder_for_vault(&vault, "notes.md").expect("folder named .md");
        let root_target = resolve_reveal_target(&vault, None).expect("reveal root");
        assert_eq!(root_target, fs::canonicalize(&vault_dir).expect("canon"));
        let md_dir_target =
            resolve_reveal_target(&vault, Some("notes.md")).expect("reveal .md folder");
        assert!(md_dir_target.is_dir());

        let _ = fs::remove_dir_all(&vault_dir);
    }

    #[cfg(unix)]
    #[test]
    fn in_vault_ancestor_symlink_is_rejected_on_file_and_dir_ops() {
        use std::os::unix::fs::symlink;
        let vault_dir = temp_dir("vault-in-sym");
        fs::create_dir_all(vault_dir.join("Real")).expect("mkdir");
        fs::write(vault_dir.join("Real/note.md"), "real").expect("write");
        symlink(vault_dir.join("Real"), vault_dir.join("Alias")).expect("symlink");

        let vault = MountedVault {
            id: "v-sym".to_string(),
            name: "Sym".to_string(),
            root_path: vault_dir.to_string_lossy().into_owned(),
            read_only: false,
        };

        assert!(resolve_vault_file(&vault_dir, "Alias/note.md").is_err());
        assert!(resolve_vault_dir(&vault_dir, "Alias").is_err());
        assert!(delete_note_for_vault(&vault, "Alias/note.md").is_err());
        assert!(rename_folder_for_vault(&vault, "Alias", "Renamed").is_err());
        assert!(resolve_reveal_target(&vault, Some("Alias/note.md")).is_err());
        assert!(vault_dir.join("Real/note.md").exists());

        let _ = fs::remove_dir_all(&vault_dir);
    }

    #[test]
    fn list_folders_respects_max_scan_dirs_cap() {
        let vault_dir = temp_dir("max-scan-dirs");
        for i in 0..(MAX_SCAN_DIRS + 25) {
            fs::create_dir(vault_dir.join(format!("d{i:04}"))).expect("mkdir");
        }
        let vault = MountedVault {
            id: "v-cap".to_string(),
            name: "Cap".to_string(),
            root_path: vault_dir.to_string_lossy().into_owned(),
            read_only: true,
        };
        let folders = list_folders_for_vault(&vault).expect("list folders");
        assert_eq!(folders.len(), MAX_SCAN_DIRS);
        let _ = fs::remove_dir_all(&vault_dir);
    }

    #[test]
    fn vault_registry_quarantines_corrupt_json_and_blocks_oversized_or_symlink() {
        let app_dir = temp_dir("corrupt-reg");
        let reg_path = app_dir.join("vaults.json");
        fs::write(&reg_path, "{ not valid json").expect("write corrupt");
        let diag = DiagnosticsLog::open(&app_dir);
        let reg = VaultRegistry::open(&app_dir, Some(&diag));
        assert!(reg.list().expect("list").is_empty());
        assert!(app_dir.join("vaults.json.corrupt").exists());
        assert!(!reg_path.exists());

        let oversized = vec![b' '; (MAX_VAULTS_REGISTRY_BYTES as usize) + 16];
        fs::write(&reg_path, oversized).expect("write oversized");
        let reg2 = VaultRegistry::open(&app_dir, Some(&diag));
        assert!(reg2.list().expect("list2").is_empty());

        let _ = fs::remove_dir_all(&app_dir);
    }

    #[cfg(unix)]
    #[test]
    fn confined_opener_blocks_symlink_parent_and_size_overflow() {
        use std::os::unix::fs::symlink;
        let vault_dir = temp_dir("confined-op");
        let outside = temp_dir("confined-out");
        fs::write(outside.join("secret.md"), "nope").expect("write secret");
        fs::create_dir_all(vault_dir.join("sub")).expect("mkdir sub");
        fs::write(vault_dir.join("sub/ok.md"), "0123456789").expect("write ok");
        symlink(&outside, vault_dir.join("linkdir")).expect("symlink dir");
        symlink(outside.join("secret.md"), vault_dir.join("link.md")).expect("symlink file");

        let canon = fs::canonicalize(&vault_dir).expect("canon");
        assert!(open_confined_regular_file_capped(&canon, Path::new("linkdir/secret.md"), 64).is_err());
        assert!(open_confined_regular_file_capped(&canon, Path::new("link.md"), 64).is_err());
        assert!(open_confined_regular_file_capped(&canon, Path::new("sub/ok.md"), 5).is_err());
        let (body, _) =
            open_confined_regular_file_capped(&canon, Path::new("sub/ok.md"), 10).expect("exact fit");
        assert_eq!(body, "0123456789");

        let vault = MountedVault {
            id: "v-q".to_string(),
            name: "Q".to_string(),
            root_path: vault_dir.to_string_lossy().into_owned(),
            read_only: true,
        };
        assert!(search_files_for_vault(&vault, &"a".repeat(201), 10).is_err());

        let _ = fs::remove_dir_all(&vault_dir);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn scan_review_dates_reads_large_file_prefix_and_sorts_deterministically() {
        let vault_dir = temp_dir("review-scan");
        let large_body = format!(
            "---\nreviewDate: 2027-01-15\n---\n{}\n",
            "x".repeat(8 * 1024)
        );
        fs::write(vault_dir.join("beta.md"), large_body).expect("write beta");
        fs::write(
            vault_dir.join("alpha.md"),
            "---\nreviewDate: 2026-12-29\n---\nSoon.\n",
        )
        .expect("write alpha");
        fs::write(
            vault_dir.join("invalid.md"),
            "---\nreviewDate: 2026-02-31\n---\nBad date.\n",
        )
        .expect("write invalid");
        fs::write(vault_dir.join("no-fm.md"), "reviewDate: 2026-01-01\n").expect("write no-fm");

        let vault = MountedVault {
            id: "v-rev".to_string(),
            name: "Reviews".to_string(),
            root_path: vault_dir.to_string_lossy().into_owned(),
            read_only: true,
        };
        let hits = scan_review_dates_for_vaults(&[vault]);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].rel_path, "alpha.md");
        assert_eq!(hits[0].review_date, "2026-12-29");
        assert_eq!(hits[1].rel_path, "beta.md");
        assert_eq!(hits[1].review_date, "2027-01-15");

        let _ = fs::remove_dir_all(&vault_dir);
    }
}
