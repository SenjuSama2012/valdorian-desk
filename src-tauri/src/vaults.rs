use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

const MAX_SCAN_FILES: usize = 5_000;
const MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;
static TEMP_NONCE: AtomicU64 = AtomicU64::new(1);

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

pub struct VaultRegistry {
    store_path: PathBuf,
    vaults: Mutex<Vec<MountedVault>>,
}

impl VaultRegistry {
    pub fn open(app_data_dir: &Path) -> Self {
        let store_path = app_data_dir.join("vaults.json");
        let loaded = fs::read_to_string(&store_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<MountedVault>>(&raw).ok())
            .unwrap_or_default();
        Self {
            store_path,
            vaults: Mutex::new(loaded),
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

fn validate_rel_path(rel_path: &str) -> Result<PathBuf, String> {
    let trimmed = rel_path.trim();
    if trimmed.is_empty() {
        return Err("Relative note path cannot be empty.".to_string());
    }
    let rel = Path::new(trimmed);
    if rel.is_absolute() {
        return Err("Relative note path must not be absolute.".to_string());
    }
    let mut clean = PathBuf::new();
    for component in rel.components() {
        match component {
            Component::Normal(part) => {
                let Some(seg) = part.to_str() else {
                    return Err("Invalid UTF-8 path segment.".to_string());
                };
                if seg.is_empty() || is_skipped_segment(seg) {
                    return Err("Hidden or disallowed directory segment in vault path.".to_string());
                }
                clean.push(seg);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Path traversal is not permitted.".to_string());
            }
        }
    }
    if clean.as_os_str().is_empty() || !is_markdown_path(&clean) {
        return Err("Vault note path must end with .md.".to_string());
    }
    Ok(clean)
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
        fs::canonicalize(root).map_err(|err| format!("Vault root unavailable: {err}"))?;
    let clean_rel = validate_rel_path(rel_path)?;
    let candidate = canonical_root.join(&clean_rel);

    let sym_meta = fs::symlink_metadata(&candidate)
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

    let canonical_target = fs::canonicalize(&candidate)
        .map_err(|err| format!("Could not resolve vault note: {err}"))?;
    let stripped = canonical_target
        .strip_prefix(&canonical_root)
        .map_err(|_| "Vault path escapes root directory.".to_string())?;
    for component in stripped.components() {
        if let Component::Normal(seg) = component {
            let text = seg.to_string_lossy();
            if is_skipped_segment(&text) {
                return Err("Hidden or system directories are not accessible inside vaults.".to_string());
            }
        }
    }
    Ok((canonical_target, sym_meta))
}

pub fn resolve_create_target(root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let canonical_root =
        fs::canonicalize(root).map_err(|err| format!("Vault root unavailable: {err}"))?;
    let clean_rel = validate_rel_path(rel_path)?;
    let full = canonical_root.join(&clean_rel);
    if fs::symlink_metadata(&full).is_ok() {
        return Err("A note with that path already exists.".to_string());
    }

    let mut current = canonical_root.clone();
    if let Some(parent_rel) = clean_rel.parent() {
        for component in parent_rel.components() {
            if let Component::Normal(seg) = component {
                let next = current.join(seg);
                match fs::symlink_metadata(&next) {
                    Ok(meta) => {
                        if meta.file_type().is_symlink() {
                            return Err("Cannot create note inside a symlinked directory.".to_string());
                        }
                        if !meta.is_dir() {
                            return Err("Parent path component is not a directory.".to_string());
                        }
                        let canon_next = fs::canonicalize(&next)
                            .map_err(|err| format!("Could not resolve directory: {err}"))?;
                        if !canon_next.starts_with(&canonical_root) {
                            return Err("Parent directory escapes vault root.".to_string());
                        }
                        current = canon_next;
                    }
                    Err(_) => {
                        fs::create_dir(&next)
                            .map_err(|err| format!("Could not create vault folder: {err}"))?;
                        let canon_next = fs::canonicalize(&next)
                            .map_err(|err| format!("Could not resolve created folder: {err}"))?;
                        if !canon_next.starts_with(&canonical_root) {
                            return Err("Created folder escapes vault root.".to_string());
                        }
                        current = canon_next;
                    }
                }
            }
        }
    }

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
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|err| format!("Could not open temp file: {err}"))?;
        file.write_all(bytes)
            .map_err(|err| format!("Could not write temp file: {err}"))?;
        file.sync_all()
            .map_err(|err| format!("Could not sync temp file: {err}"))?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if let Err(err) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Could not finalize file write: {err}"));
    }
    Ok(())
}

fn walk_vault_md(
    canonical_root: &Path,
    dir: &Path,
    out: &mut Vec<(PathBuf, PathBuf, fs::Metadata)>,
) {
    if out.len() >= MAX_SCAN_FILES {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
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
            walk_vault_md(canonical_root, &path, out);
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
    let (target, meta) = resolve_vault_file(Path::new(&vault.root_path), rel_path)?;
    let body = fs::read_to_string(&target)
        .map_err(|err| format!("Could not read vault note: {err}"))?;
    let clean_rel = validate_rel_path(rel_path)?;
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
    let needle = query.trim().to_lowercase();
    if needle.is_empty() || limit == 0 {
        return Ok(Vec::new());
    }
    let canonical_root = fs::canonicalize(&vault.root_path)
        .map_err(|err| format!("Vault root unavailable: {err}"))?;
    let mut found = Vec::new();
    walk_vault_md(&canonical_root, &canonical_root, &mut found);

    let mut hits = Vec::new();
    for (rel, abs, meta) in found {
        if hits.len() >= limit {
            break;
        }
        if meta.len() > MAX_FILE_BYTES {
            continue;
        }
        let Ok(content) = fs::read_to_string(&abs) else {
            continue;
        };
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
        let registry = VaultRegistry::open(&app_dir);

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
}
