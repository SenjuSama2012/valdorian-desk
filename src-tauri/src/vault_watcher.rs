//! Debounced OS filesystem watcher for the active mounted Lyceum vault.
//! Enforces opaque `vault_id` resolution, non-symlink directory walks capped at 2,000 dirs,
//! `EventKind::Access` exclusion, ancestor+leaf symlink checks on every event, and
//! `AppLockState` suppression before emitting `desk://vault-changed`.

use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use notify::event::{EventKind, ModifyKind};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::auth::AppLockState;
use crate::diagnostics::DiagnosticsLog;
use crate::vaults::{is_markdown_path, is_skipped_segment, is_vault_assets_dir, MountedVault};

pub(crate) const MAX_WATCHED_DIRS: usize = 2_000;
pub(crate) const MAX_PENDING_PATHS: usize = 256;
pub(crate) const MAX_EMIT_PATHS: usize = 64;
const DEBOUNCE_WINDOW: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VaultChangedPayload {
    pub vault_id: String,
    pub changed_rel_paths: Vec<String>,
    pub overflow: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ClassifiedVaultEvent {
    Ignore,
    MarkdownFile(String),
    DirectoryChanged(PathBuf),
}

struct ActiveWatcher {
    vault_id: String,
    cancelled: Arc<AtomicBool>,
    _watcher: Arc<Mutex<RecommendedWatcher>>,
}

impl Drop for ActiveWatcher {
    fn drop(&mut self) {
        self.cancelled.store(true, Ordering::Release);
    }
}

pub(crate) struct VaultWatcherState {
    active: Mutex<Option<ActiveWatcher>>,
}

impl VaultWatcherState {
    pub(crate) fn new() -> Self {
        Self {
            active: Mutex::new(None),
        }
    }

    pub(crate) fn stop(&self) {
        if let Ok(mut guard) = self.active.lock() {
            if let Some(prev) = guard.take() {
                prev.cancelled.store(true, Ordering::Release);
            }
        }
    }

    pub(crate) fn stop_if_vault(&self, vault_id: &str) {
        if let Ok(mut guard) = self.active.lock() {
            let matches = guard
                .as_ref()
                .map(|w| w.vault_id == vault_id)
                .unwrap_or(false);
            if matches {
                if let Some(prev) = guard.take() {
                    prev.cancelled.store(true, Ordering::Release);
                }
            }
        }
    }

    pub(crate) fn start(
        &self,
        app: AppHandle,
        vault: &MountedVault,
        app_lock: Arc<AppLockState>,
    ) -> Result<(), String> {
        // Stop any prior watcher first
        self.stop();

        let diag = app.state::<DiagnosticsLog>();
        let root = Path::new(&vault.root_path);
        let root_meta = fs::symlink_metadata(root).map_err(|_| {
            diag.record(
                "WARN",
                "vault-watcher",
                "Vault watcher init failed: root folder could not be inspected.",
            );
            "Could not watch vault folder for external changes.".to_string()
        })?;
        if root_meta.file_type().is_symlink() || !root_meta.is_dir() {
            diag.record(
                "WARN",
                "vault-watcher",
                "Vault watcher init rejected: root path is not a regular directory.",
            );
            return Err("Could not watch vault folder for external changes.".to_string());
        }
        let canonical_root = fs::canonicalize(root).map_err(|_| {
            diag.record(
                "WARN",
                "vault-watcher",
                "Vault watcher init failed: root folder could not be canonicalized.",
            );
            "Could not watch vault folder for external changes.".to_string()
        })?;

        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
        let watcher = notify::recommended_watcher(move |res| {
            let _ = tx.send(res);
        })
        .map_err(|err| {
            diag.record(
                "WARN",
                "vault-watcher",
                classify_notify_error_message(&err, "init"),
            );
            "Could not watch vault folder for external changes.".to_string()
        })?;

        let watcher = Arc::new(Mutex::new(watcher));
        let watched_dirs = Arc::new(Mutex::new(HashSet::<PathBuf>::new()));

        register_safe_subtree(&watcher, &watched_dirs, &canonical_root, Some(&diag))?;

        let cancelled = Arc::new(AtomicBool::new(false));
        let thread_cancel = Arc::clone(&cancelled);
        let thread_watcher = Arc::clone(&watcher);
        let thread_dirs = Arc::clone(&watched_dirs);
        let vault_id = vault.id.clone();
        let thread_vault_id = vault_id.clone();
        let thread_root = canonical_root.clone();

        std::thread::spawn(move || {
            let mut pending_paths = BTreeSet::<String>::new();
            let mut overflow = false;
            let mut deadline: Option<Instant> = None;

            loop {
                if thread_cancel.load(Ordering::Acquire) {
                    break;
                }
                let timeout = deadline
                    .map(|d| d.saturating_duration_since(Instant::now()))
                    .unwrap_or(Duration::from_millis(200));

                match rx.recv_timeout(timeout) {
                    Ok(Ok(event)) => {
                        if !is_relevant_event_kind(&event.kind) {
                            continue;
                        }
                        let mut saw_change = false;
                        for path in &event.paths {
                            match classify_event_path(&thread_root, path) {
                                ClassifiedVaultEvent::Ignore => {}
                                ClassifiedVaultEvent::MarkdownFile(rel) => {
                                    saw_change = true;
                                    if pending_paths.len() < MAX_PENDING_PATHS {
                                        pending_paths.insert(rel);
                                    } else {
                                        overflow = true;
                                    }
                                }
                                ClassifiedVaultEvent::DirectoryChanged(dir_path) => {
                                    saw_change = true;
                                    overflow = true;
                                    if matches!(event.kind, EventKind::Remove(_))
                                        || (matches!(event.kind, EventKind::Modify(ModifyKind::Name(_)))
                                            && !dir_path.exists())
                                    {
                                        unwatch_removed_subtree(&thread_watcher, &thread_dirs, &dir_path);
                                    } else if dir_path.is_dir() {
                                        let thread_diag = app.state::<DiagnosticsLog>();
                                        let _ = register_safe_subtree(
                                            &thread_watcher,
                                            &thread_dirs,
                                            &dir_path,
                                            Some(&thread_diag),
                                        );
                                    }
                                }
                            }
                        }
                        if saw_change && deadline.is_none() {
                            deadline = Some(Instant::now() + DEBOUNCE_WINDOW);
                        }
                    }
                    Ok(Err(_)) => {
                        // Ignore transient watcher backend errors without leaking OS paths
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }

                if let Some(d) = deadline {
                    if Instant::now() >= d {
                        if let Some(payload) = build_debounced_payload(
                            &thread_vault_id,
                            &pending_paths,
                            overflow,
                            app_lock.is_locked(),
                            thread_cancel.load(Ordering::Acquire),
                        ) {
                            let _ = app.emit("desk://vault-changed", payload);
                        }
                        pending_paths.clear();
                        overflow = false;
                        deadline = None;
                    }
                }
            }
        });

        let mut guard = self
            .active
            .lock()
            .map_err(|_| "Could not watch vault folder for external changes.".to_string())?;
        *guard = Some(ActiveWatcher {
            vault_id,
            cancelled,
            _watcher: watcher,
        });
        Ok(())
    }
}

pub(crate) fn build_debounced_payload(
    vault_id: &str,
    pending_paths: &BTreeSet<String>,
    overflow: bool,
    is_locked: bool,
    cancelled: bool,
) -> Option<VaultChangedPayload> {
    if cancelled || is_locked {
        return None;
    }
    let emit_overflow = overflow || pending_paths.len() > MAX_EMIT_PATHS;
    let changed_rel_paths: Vec<String> =
        pending_paths.iter().take(MAX_EMIT_PATHS).cloned().collect();
    Some(VaultChangedPayload {
        vault_id: vault_id.to_string(),
        changed_rel_paths,
        overflow: emit_overflow,
    })
}

pub(crate) fn is_relevant_event_kind(kind: &EventKind) -> bool {
    matches!(
        kind,
        EventKind::Create(_)
            | EventKind::Remove(_)
            | EventKind::Modify(ModifyKind::Data(_) | ModifyKind::Name(_) | ModifyKind::Any)
    )
}

pub(crate) fn classify_event_path(canonical_root: &Path, event_path: &Path) -> ClassifiedVaultEvent {
    let Ok(rel) = event_path.strip_prefix(canonical_root) else {
        return ClassifiedVaultEvent::Ignore;
    };
    if rel.as_os_str().is_empty() {
        return ClassifiedVaultEvent::Ignore;
    }

    let mut cursor = canonical_root.to_path_buf();
    let mut parts = Vec::<String>::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(seg) => {
                let Some(name) = seg.to_str() else {
                    return ClassifiedVaultEvent::Ignore;
                };
                if is_skipped_segment(name) || is_vault_assets_dir(name) {
                    return ClassifiedVaultEvent::Ignore;
                }
                cursor.push(seg);
                match fs::symlink_metadata(&cursor) {
                    Ok(meta) => {
                        if meta.file_type().is_symlink() {
                            return ClassifiedVaultEvent::Ignore;
                        }
                    }
                    Err(err) if err.kind() == ErrorKind::NotFound => {
                        // Deleted or renamed-away leaf/ancestor: allowed once all existing
                        // ancestors passed the symlink check.
                    }
                    Err(_) => return ClassifiedVaultEvent::Ignore,
                }
                parts.push(name.to_string());
            }
            _ => return ClassifiedVaultEvent::Ignore,
        }
    }

    if is_markdown_path(&cursor) {
        return ClassifiedVaultEvent::MarkdownFile(parts.join("/"));
    }

    match fs::symlink_metadata(&cursor) {
        Ok(meta) if meta.is_dir() => ClassifiedVaultEvent::DirectoryChanged(cursor),
        Err(err) if err.kind() == ErrorKind::NotFound && cursor.extension().is_none() => {
            ClassifiedVaultEvent::DirectoryChanged(cursor)
        }
        _ => ClassifiedVaultEvent::Ignore,
    }
}

fn classify_notify_error_message(err: &notify::Error, phase: &str) -> &'static str {
    match &err.kind {
        notify::ErrorKind::MaxFilesWatch => {
            "Vault watcher hit OS watch limit (ENOSPC); some subdirectories are not watched."
        }
        notify::ErrorKind::Io(io_err) if io_err.raw_os_error() == Some(28) => {
            "Vault watcher hit OS watch limit (ENOSPC); some subdirectories are not watched."
        }
        _ if phase == "init" => "Vault watcher failed to initialize OS file watcher.",
        _ => "Vault watcher encountered a partial watch registration failure.",
    }
}

fn register_safe_subtree(
    watcher: &Arc<Mutex<RecommendedWatcher>>,
    watched_dirs: &Arc<Mutex<HashSet<PathBuf>>>,
    start_dir: &Path,
    diag: Option<&DiagnosticsLog>,
) -> Result<(), String> {
    let mut stack = vec![start_dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let meta = match fs::symlink_metadata(&dir) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() || !meta.is_dir() {
            continue;
        }
        {
            let mut dirs = watched_dirs
                .lock()
                .map_err(|_| "Could not watch vault folder for external changes.".to_string())?;
            if dirs.contains(&dir) {
                continue;
            }
            if dirs.len() >= MAX_WATCHED_DIRS {
                if let Some(log) = diag {
                    log.record(
                        "WARN",
                        "vault-watcher",
                        "Vault watcher reached directory watch cap (2000); remaining subdirectories are not watched.",
                    );
                }
                break;
            }
            let mut w = watcher
                .lock()
                .map_err(|_| "Could not watch vault folder for external changes.".to_string())?;
            if let Err(err) = w.watch(&dir, RecursiveMode::NonRecursive) {
                if let Some(log) = diag {
                    log.record(
                        "WARN",
                        "vault-watcher",
                        classify_notify_error_message(&err, "watch"),
                    );
                }
                if dirs.is_empty() {
                    return Err("Could not watch vault folder for external changes.".to_string());
                }
                break;
            }
            dirs.insert(dir.clone());
        }

        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else {
                continue;
            };
            if is_skipped_segment(name_str) || is_vault_assets_dir(name_str) {
                continue;
            }
            let child = entry.path();
            if let Ok(cmeta) = fs::symlink_metadata(&child) {
                if !cmeta.file_type().is_symlink() && cmeta.is_dir() {
                    stack.push(child);
                }
            }
        }
    }
    Ok(())
}

fn unwatch_removed_subtree(
    watcher: &Arc<Mutex<RecommendedWatcher>>,
    watched_dirs: &Arc<Mutex<HashSet<PathBuf>>>,
    removed_dir: &Path,
) {
    let to_remove: Vec<PathBuf> = {
        let Ok(mut dirs) = watched_dirs.lock() else {
            return;
        };
        let matching: Vec<PathBuf> = dirs
            .iter()
            .filter(|d| d.starts_with(removed_dir))
            .cloned()
            .collect();
        for d in &matching {
            dirs.remove(d);
        }
        matching
    };
    if let Ok(mut w) = watcher.lock() {
        for d in to_remove {
            let _ = w.unwatch(&d);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::{AccessKind, CreateKind, DataChange, MetadataKind, RemoveKind};

    fn temp_vault(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-vault-watcher-{name}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp vault");
        fs::canonicalize(&dir).expect("canonical temp vault")
    }

    #[test]
    fn event_kind_filter_excludes_access_and_metadata() {
        assert!(!is_relevant_event_kind(&EventKind::Access(AccessKind::Any)));
        assert!(!is_relevant_event_kind(&EventKind::Modify(ModifyKind::Metadata(
            MetadataKind::Any
        ))));
        assert!(is_relevant_event_kind(&EventKind::Create(CreateKind::File)));
        assert!(is_relevant_event_kind(&EventKind::Remove(RemoveKind::File)));
        assert!(is_relevant_event_kind(&EventKind::Modify(ModifyKind::Data(
            DataChange::Content
        ))));
    }

    #[test]
    fn classify_event_path_filters_hidden_node_modules_symlinks_and_allows_deleted_md() {
        let root = temp_vault("classify");
        let sub = root.join("Notes");
        fs::create_dir_all(&sub).expect("sub");
        let note = sub.join("hello.md");
        fs::write(&note, "# Hi").expect("note");

        assert_eq!(
            classify_event_path(&root, &note),
            ClassifiedVaultEvent::MarkdownFile("Notes/hello.md".to_string())
        );

        // Deleted .md file under valid non-symlink ancestor still propagates
        let deleted = sub.join("deleted.md");
        assert_eq!(
            classify_event_path(&root, &deleted),
            ClassifiedVaultEvent::MarkdownFile("Notes/deleted.md".to_string())
        );

        // Hidden dirs and node_modules are ignored
        assert_eq!(
            classify_event_path(&root, &root.join(".git/COMMIT_EDITMSG.md")),
            ClassifiedVaultEvent::Ignore
        );
        assert_eq!(
            classify_event_path(&root, &root.join(".obsidian/workspace.md")),
            ClassifiedVaultEvent::Ignore
        );
        assert_eq!(
            classify_event_path(&root, &root.join("node_modules/pkg/README.md")),
            ClassifiedVaultEvent::Ignore
        );

        // Outside root is ignored
        assert_eq!(
            classify_event_path(&root, Path::new("/etc/passwd.md")),
            ClassifiedVaultEvent::Ignore
        );

        #[cfg(unix)]
        {
            let outside = temp_vault("outside");
            let secret = outside.join("secret.md");
            fs::write(&secret, "secret").expect("secret");
            let link_file = sub.join("evil.md");
            std::os::unix::fs::symlink(&secret, &link_file).expect("file symlink");
            assert_eq!(
                classify_event_path(&root, &link_file),
                ClassifiedVaultEvent::Ignore
            );

            let link_dir = root.join("linked");
            std::os::unix::fs::symlink(&outside, &link_dir).expect("dir symlink");
            assert_eq!(
                classify_event_path(&root, &link_dir.join("secret.md")),
                ClassifiedVaultEvent::Ignore
            );
            // Deleted .md inside a symlinked ancestor directory must also be ignored
            assert_eq!(
                classify_event_path(&root, &link_dir.join("deleted-inside-link.md")),
                ClassifiedVaultEvent::Ignore
            );
            let _ = fs::remove_dir_all(&outside);
        }

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn build_debounced_payload_enforces_overflow_cap_and_suppresses_when_locked_or_cancelled() {
        let mut paths = BTreeSet::new();
        for i in 0..80 {
            paths.insert(format!("note-{i:03}.md"));
        }

        // Suppressed when locked or cancelled
        assert!(build_debounced_payload("v1", &paths, false, true, false).is_none());
        assert!(build_debounced_payload("v1", &paths, false, false, true).is_none());

        // Capped at MAX_EMIT_PATHS with overflow = true
        let payload = build_debounced_payload("v1", &paths, false, false, false)
            .expect("unlocked payload");
        assert_eq!(payload.vault_id, "v1");
        assert_eq!(payload.changed_rel_paths.len(), MAX_EMIT_PATHS);
        assert!(payload.overflow);

        // Under cap with overflow = false
        let mut small = BTreeSet::new();
        small.insert("a.md".to_string());
        let small_payload = build_debounced_payload("v1", &small, false, false, false)
            .expect("small payload");
        assert_eq!(small_payload.changed_rel_paths, vec!["a.md".to_string()]);
        assert!(!small_payload.overflow);
    }
}
