use std::fs::OpenOptions;
use std::io::{ErrorKind, Read, Write};
use std::path::Path;
#[cfg(target_os = "linux")]
use std::sync::Mutex;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};

use serde::{Deserialize, Serialize};
#[cfg(target_os = "linux")]
use tauri::menu::{CheckMenuItem, Submenu};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager};

use crate::HostState;
use crate::diagnostics::DiagnosticsLog;

const TRAY_SETTINGS_FILENAME: &str = "tray_settings.json";
const MAX_TRAY_SETTINGS_BYTES: usize = 4096;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct TraySettingsFile {
    pub close_to_tray: bool,
}

impl Default for TraySettingsFile {
    fn default() -> Self {
        Self {
            close_to_tray: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct TraySettings {
    pub close_to_tray: bool,
    pub tray_available: bool,
}

#[cfg(target_os = "linux")]
struct LinuxGraphicsMenuItems {
    auto: CheckMenuItem<tauri::Wry>,
    wayland: CheckMenuItem<tauri::Wry>,
    x11: CheckMenuItem<tauri::Wry>,
    software: CheckMenuItem<tauri::Wry>,
}

pub(crate) struct TrayState {
    close_to_tray: AtomicBool,
    tray_available: AtomicBool,
    allow_exit: AtomicBool,
    hidden_at_ms: AtomicI64,
    #[cfg(target_os = "linux")]
    linux_graphics_items: Mutex<Option<LinuxGraphicsMenuItems>>,
}

impl TrayState {
    pub(crate) fn new(close_to_tray: bool) -> Self {
        Self {
            close_to_tray: AtomicBool::new(close_to_tray),
            tray_available: AtomicBool::new(false),
            allow_exit: AtomicBool::new(false),
            hidden_at_ms: AtomicI64::new(0),
            #[cfg(target_os = "linux")]
            linux_graphics_items: Mutex::new(None),
        }
    }

    #[cfg(target_os = "linux")]
    pub(crate) fn sync_linux_graphics_mode_checks(
        &self,
        mode: crate::linux_graphics::LinuxGraphicsMode,
    ) {
        use crate::linux_graphics::LinuxGraphicsMode;
        if let Ok(guard) = self.linux_graphics_items.lock() {
            if let Some(items) = guard.as_ref() {
                let _ = items.auto.set_checked(mode == LinuxGraphicsMode::Auto);
                let _ = items.wayland.set_checked(mode == LinuxGraphicsMode::Wayland);
                let _ = items.x11.set_checked(mode == LinuxGraphicsMode::X11);
                let _ = items.software.set_checked(mode == LinuxGraphicsMode::Software);
            }
        }
    }

    pub(crate) fn close_to_tray(&self) -> bool {
        self.close_to_tray.load(Ordering::Acquire)
    }

    pub(crate) fn set_close_to_tray(&self, enabled: bool) {
        self.close_to_tray.store(enabled, Ordering::Release);
    }

    pub(crate) fn tray_available(&self) -> bool {
        self.tray_available.load(Ordering::Acquire)
    }

    pub(crate) fn set_tray_available(&self, available: bool) {
        self.tray_available.store(available, Ordering::Release);
    }

    pub(crate) fn allow_exit(&self) -> bool {
        self.allow_exit.load(Ordering::Acquire)
    }

    pub(crate) fn set_allow_exit(&self, allow: bool) {
        self.allow_exit.store(allow, Ordering::Release);
    }

    pub(crate) fn hidden_at_ms(&self) -> i64 {
        self.hidden_at_ms.load(Ordering::Acquire)
    }

    pub(crate) fn set_hidden_at_ms(&self, ms: i64) {
        self.hidden_at_ms.store(ms, Ordering::Release);
    }

    pub(crate) fn snapshot(&self) -> TraySettings {
        TraySettings {
            close_to_tray: self.close_to_tray(),
            tray_available: self.tray_available(),
        }
    }

    pub(crate) fn should_minimize_on_close(&self) -> bool {
        self.tray_available() && !self.allow_exit() && self.close_to_tray()
    }
}

pub(crate) fn now_epoch_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or(0)
}

/// Pure pre-show idle-lock check evaluated before unhiding `"main"` from the system tray.
pub(crate) fn should_lock_on_tray_restore(
    hidden_at_ms: i64,
    now_ms: i64,
    idle_timeout_secs: Option<u64>,
) -> bool {
    if hidden_at_ms <= 0 {
        return false;
    }
    let Some(timeout_secs) = idle_timeout_secs else {
        return false;
    };
    if timeout_secs == 0 {
        return false;
    }
    let timeout_ms = i64::try_from(timeout_secs)
        .unwrap_or(i64::MAX)
        .saturating_mul(1_000);
    now_ms.saturating_sub(hidden_at_ms) >= timeout_ms
}

fn log_tray_warn(diag: Option<&DiagnosticsLog>, msg: &str) {
    if let Some(d) = diag {
        d.record("WARN", "tray", msg);
    } else {
        eprintln!("[tray] WARN: {msg}");
    }
}

/// Reads `<app_data_dir>/tray_settings.json` using symlink-safe `O_NOFOLLOW` and a 4096-byte cap.
/// - `NotFound` returns default (`close_to_tray: true`).
/// - Symlink, oversized, or corrupt JSON logs a redacted warning (zero OS paths), leaves the file
///   untouched on disk, and falls back to `close_to_tray: true`.
pub(crate) fn read_tray_settings(
    app_data_dir: &Path,
    diag: Option<&DiagnosticsLog>,
) -> TraySettingsFile {
    match std::fs::symlink_metadata(app_data_dir) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => return TraySettingsFile::default(),
        _ => {
            log_tray_warn(
                diag,
                "Refusing to read tray_settings.json from symlinked or invalid app data directory; using default.",
            );
            return TraySettingsFile::default();
        }
    }

    let path = app_data_dir.join(TRAY_SETTINGS_FILENAME);
    #[cfg(not(unix))]
    {
        match std::fs::symlink_metadata(&path) {
            Ok(meta) if !meta.file_type().is_symlink() && meta.is_file() => {}
            Err(err) if err.kind() == ErrorKind::NotFound => return TraySettingsFile::default(),
            _ => {
                log_tray_warn(
                    diag,
                    "Refusing to read symlinked or non-regular tray_settings.json; using default.",
                );
                return TraySettingsFile::default();
            }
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
        Err(err) if err.kind() == ErrorKind::NotFound => return TraySettingsFile::default(),
        Err(_) => {
            log_tray_warn(
                diag,
                "Refusing to read symlinked or inaccessible tray_settings.json; using default.",
            );
            return TraySettingsFile::default();
        }
    };

    let Ok(meta) = file.metadata() else {
        log_tray_warn(
            diag,
            "Could not inspect tray_settings.json metadata; using default.",
        );
        return TraySettingsFile::default();
    };
    if !meta.is_file() {
        log_tray_warn(
            diag,
            "Refusing to read non-regular tray_settings.json; using default.",
        );
        return TraySettingsFile::default();
    }

    let mut buf = Vec::new();
    if file
        .take((MAX_TRAY_SETTINGS_BYTES as u64) + 1)
        .read_to_end(&mut buf)
        .is_err()
    {
        log_tray_warn(
            diag,
            "Could not read tray_settings.json; using default.",
        );
        return TraySettingsFile::default();
    }
    if buf.len() > MAX_TRAY_SETTINGS_BYTES {
        log_tray_warn(
            diag,
            "tray_settings.json exceeds 4096-byte limit; leaving file untouched and using default.",
        );
        return TraySettingsFile::default();
    }

    match serde_json::from_slice::<TraySettingsFile>(&buf) {
        Ok(parsed) => parsed,
        Err(_) => {
            log_tray_warn(
                diag,
                "tray_settings.json is corrupt; leaving file untouched and using default.",
            );
            TraySettingsFile::default()
        }
    }
}

/// Atomically writes `<app_data_dir>/tray_settings.json` (`0o600` on Unix) via `create_new` temp
/// file + `sync_all` + `rename`, refusing symlinks.
pub(crate) fn write_tray_settings(
    app_data_dir: &Path,
    settings: &TraySettingsFile,
) -> Result<(), String> {
    const GENERIC_ERR: &str = "Could not save system tray settings.";
    if std::fs::symlink_metadata(app_data_dir).is_err() {
        std::fs::create_dir_all(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    }
    let dir_meta =
        std::fs::symlink_metadata(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err(GENERIC_ERR.to_string());
    }
    let path = app_data_dir.join(TRAY_SETTINGS_FILENAME);
    if let Ok(meta) = std::fs::symlink_metadata(&path) {
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(GENERIC_ERR.to_string());
        }
    }
    let payload = serde_json::to_vec(settings).map_err(|_| GENERIC_ERR.to_string())?;
    if payload.len() > MAX_TRAY_SETTINGS_BYTES {
        return Err(GENERIC_ERR.to_string());
    }
    let suffix = uuid::Uuid::new_v4().simple().to_string();
    let tmp_path = app_data_dir.join(format!(".{TRAY_SETTINGS_FILENAME}-{suffix}.tmp"));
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
    Ok(())
}

/// Canonical quit helper shared by tray "Quit" and the `quit_app` IPC command (`Ctrl+Q` / `Cmd+Q`).
pub(crate) fn perform_quit(app: &AppHandle) {
    crate::docked_webview::set_app_exiting(true);
    if let Some(host) = app.try_state::<HostState>() {
        if let Some(adler) = host.adler() {
            adler.set_shutting_down(true);
            let _ = adler.flush_blocking();
        }
    }
    if let Some(tray) = app.try_state::<Arc<TrayState>>() {
        tray.set_allow_exit(true);
    }
    let _ = crate::research_browser::close_research_browser(app);
    let _ = crate::calibre_browser::close_calibre_browser(app);
    app.exit(0);
}

fn restore_main_window(app: &AppHandle) {
    let hidden_at = app
        .try_state::<Arc<TrayState>>()
        .map(|tray| tray.hidden_at_ms())
        .unwrap_or(0);
    if hidden_at > 0 {
        if let Some(host) = app.try_state::<HostState>() {
            let timeout = host
                .with_store_bypass_lock(|s| s.get_local_app_lock())
                .ok()
                .flatten()
                .map(|row| row.idle_timeout_secs);
            if should_lock_on_tray_restore(hidden_at, now_epoch_ms(), timeout) {
                let _ = crate::commands::auth::perform_lock_now(app);
            }
        }
    }
    if let Some(tray) = app.try_state::<Arc<TrayState>>() {
        tray.set_hidden_at_ms(0);
    }
    if let Some(window) = app.get_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    let _ = app.emit_to("main", "desk://tray-restored", ());
}

fn handle_tray_lock(app: &AppHandle) {
    let Some(host) = app.try_state::<HostState>() else {
        return;
    };
    if host.is_locked() {
        return;
    }
    let configured = host
        .with_store_bypass_lock(|s| s.get_local_app_lock())
        .ok()
        .flatten()
        .is_some();
    if configured {
        let _ = crate::commands::auth::perform_lock_now(app);
    } else {
        if let Some(tray) = app.try_state::<Arc<TrayState>>() {
            tray.set_hidden_at_ms(0);
        }
        if let Some(window) = app.get_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        let _ = app.emit_to(
            "main",
            "desk://navigate",
            serde_json::json!({ "path": "/settings?section=account" }),
        );
    }
}

fn should_restore_on_tray_event(event: &TrayIconEvent) -> bool {
    matches!(
        event,
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } | TrayIconEvent::DoubleClick {
            button: MouseButton::Left,
            ..
        }
    )
}

#[cfg(target_os = "linux")]
fn apply_tray_graphics_mode(
    app_data_dir: &Path,
    mode: crate::linux_graphics::LinuxGraphicsMode,
    diag: Option<&DiagnosticsLog>,
) -> Result<crate::linux_graphics::LinuxGraphicsMode, String> {
    match crate::linux_graphics::write_persisted_mode(app_data_dir, mode) {
        Ok(saved) => {
            if let Some(d) = diag {
                d.record(
                    "INFO",
                    "tray",
                    &format!(
                        "Linux Graphics Mode set to {} from system tray. Restart Valdorian Desk for WebKitGTK to apply the change.",
                        saved.as_str()
                    ),
                );
            }
            Ok(saved)
        }
        Err(err) => {
            log_tray_warn(
                diag,
                "Could not update Linux Graphics Mode from system tray.",
            );
            Err(err)
        }
    }
}

pub(crate) fn setup_tray(app: &App) {
    let Some(tray_state) = app.try_state::<Arc<TrayState>>() else {
        return;
    };
    let build_res = (|| -> Result<(), tauri::Error> {
        let show_item = MenuItem::with_id(app, "tray_show", "Show Valdorian Desk", true, None::<&str>)?;
        let lock_item = MenuItem::with_id(app, "tray_lock", "Lock Desk", true, None::<&str>)?;
        let quit_item = MenuItem::with_id(app, "tray_quit", "Quit", true, None::<&str>)?;

        #[cfg(target_os = "linux")]
        let (gfx_submenu, restart_item) = {
            use crate::linux_graphics::LinuxGraphicsMode;
            let current = app
                .path()
                .app_data_dir()
                .ok()
                .and_then(|dir| crate::linux_graphics::read_persisted_mode(&dir).ok())
                .unwrap_or(LinuxGraphicsMode::Auto);
            let auto_item = CheckMenuItem::with_id(
                app,
                "gfx_mode_auto",
                "Auto (Recommended)",
                true,
                current == LinuxGraphicsMode::Auto,
                None::<&str>,
            )?;
            let wayland_item = CheckMenuItem::with_id(
                app,
                "gfx_mode_wayland",
                "Wayland GPU (Native)",
                true,
                current == LinuxGraphicsMode::Wayland,
                None::<&str>,
            )?;
            let x11_item = CheckMenuItem::with_id(
                app,
                "gfx_mode_x11",
                "XWayland GPU (Hybrid Laptop Fix)",
                true,
                current == LinuxGraphicsMode::X11,
                None::<&str>,
            )?;
            let software_item = CheckMenuItem::with_id(
                app,
                "gfx_mode_software",
                "Software Compatibility (No DMA-BUF)",
                true,
                current == LinuxGraphicsMode::Software,
                None::<&str>,
            )?;
            if let Ok(mut guard) = tray_state.linux_graphics_items.lock() {
                *guard = Some(LinuxGraphicsMenuItems {
                    auto: auto_item.clone(),
                    wayland: wayland_item.clone(),
                    x11: x11_item.clone(),
                    software: software_item.clone(),
                });
            }
            let submenu = Submenu::with_id_and_items(
                app,
                "linux_graphics_mode",
                "Linux Graphics Mode",
                true,
                &[&auto_item, &wayland_item, &x11_item, &software_item],
            )?;
            let restart_item =
                MenuItem::with_id(app, "tray_restart", "Restart Desk", true, None::<&str>)?;
            (submenu, restart_item)
        };

        #[cfg(target_os = "linux")]
        let menu = Menu::with_items(
            app,
            &[&show_item, &lock_item, &gfx_submenu, &restart_item, &quit_item],
        )?;
        #[cfg(not(target_os = "linux"))]
        let menu = Menu::with_items(app, &[&show_item, &lock_item, &quit_item])?;

        let mut builder = TrayIconBuilder::with_id("desk-tray")
            .tooltip("Valdorian Desk")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(move |app_handle, event| match event.id().as_ref() {
                "tray_show" => restore_main_window(app_handle),
                "tray_lock" => handle_tray_lock(app_handle),
                #[cfg(target_os = "linux")]
                id @ ("gfx_mode_auto"
                | "gfx_mode_wayland"
                | "gfx_mode_x11"
                | "gfx_mode_software") => {
                    use crate::linux_graphics::LinuxGraphicsMode;
                    let target = match id {
                        "gfx_mode_wayland" => LinuxGraphicsMode::Wayland,
                        "gfx_mode_x11" => LinuxGraphicsMode::X11,
                        "gfx_mode_software" => LinuxGraphicsMode::Software,
                        _ => LinuxGraphicsMode::Auto,
                    };
                    if let Ok(dir) = app_handle.path().app_data_dir() {
                        let diag = app_handle.try_state::<DiagnosticsLog>();
                        let tray = app_handle.try_state::<Arc<TrayState>>();
                        match apply_tray_graphics_mode(&dir, target, diag.as_deref()) {
                            Ok(saved) => {
                                if let Some(t) = tray {
                                    t.sync_linux_graphics_mode_checks(saved);
                                }
                            }
                            Err(_) => {
                                let fallback = crate::linux_graphics::read_persisted_mode(&dir)
                                    .unwrap_or(LinuxGraphicsMode::Auto);
                                if let Some(t) = tray {
                                    t.sync_linux_graphics_mode_checks(fallback);
                                }
                            }
                        }
                    }
                }
                #[cfg(target_os = "linux")]
                "tray_restart" => {
                    if let Some(diag) = app_handle.try_state::<DiagnosticsLog>() {
                        diag.record("INFO", "tray", "Restarting Valdorian Desk from system tray.");
                    }
                    crate::commands::system::prepare_safe_restart_cwd(app_handle);
                    app_handle.restart();
                }
                "tray_quit" => perform_quit(app_handle),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if should_restore_on_tray_event(&event) {
                    restore_main_window(tray.app_handle());
                }
            });

        if let Some(icon) = app.default_window_icon().cloned() {
            builder = builder.icon(icon);
        }

        let _tray = builder.build(app)?;
        Ok(())
    })();

    match build_res {
        Ok(()) => {
            tray_state.set_tray_available(true);
        }
        Err(_) => {
            tray_state.set_tray_available(false);
            let diag = app.try_state::<DiagnosticsLog>();
            log_tray_warn(
                diag.as_deref(),
                "System tray icon could not be created; close-to-tray disabled for this session.",
            );
        }
    }
}

#[tauri::command]
pub(crate) fn get_tray_settings(
    host: tauri::State<'_, HostState>,
    tray: tauri::State<'_, Arc<TrayState>>,
) -> Result<TraySettings, String> {
    host.require_unlocked()?;
    Ok(tray.snapshot())
}

#[tauri::command]
pub(crate) fn set_tray_settings(
    close_to_tray: bool,
    app: AppHandle,
    host: tauri::State<'_, HostState>,
    tray: tauri::State<'_, Arc<TrayState>>,
) -> Result<TraySettings, String> {
    host.require_unlocked()?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    write_tray_settings(&dir, &TraySettingsFile { close_to_tray })?;
    tray.set_close_to_tray(close_to_tray);
    Ok(tray.snapshot())
}

/// Explicitly allowed even when Local App Lock is active so `Ctrl+Q` / `Cmd+Q` always exits cleanly.
#[tauri::command]
pub(crate) fn quit_app(app: AppHandle) {
    perform_quit(&app);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn unique_temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "focus-tray-{name}-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn tray_settings_defaults_when_missing_and_roundtrips_atomically() {
        let dir = unique_temp_dir("roundtrip");
        assert_eq!(
            read_tray_settings(&dir, None),
            TraySettingsFile {
                close_to_tray: true
            }
        );

        write_tray_settings(
            &dir,
            &TraySettingsFile {
                close_to_tray: false,
            },
        )
        .expect("write false");
        assert_eq!(
            read_tray_settings(&dir, None),
            TraySettingsFile {
                close_to_tray: false
            }
        );

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join(TRAY_SETTINGS_FILENAME))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        write_tray_settings(
            &dir,
            &TraySettingsFile {
                close_to_tray: true,
            },
        )
        .expect("write true");
        assert_eq!(
            read_tray_settings(&dir, None),
            TraySettingsFile {
                close_to_tray: true
            }
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn tray_settings_corrupt_and_oversized_fallback_without_wiping_file() {
        let dir = unique_temp_dir("corrupt");
        let path = dir.join(TRAY_SETTINGS_FILENAME);

        std::fs::write(&path, b"{not-valid-json").expect("write corrupt");
        assert_eq!(
            read_tray_settings(&dir, None),
            TraySettingsFile {
                close_to_tray: true
            }
        );
        assert_eq!(
            std::fs::read(&path).expect("corrupt file untouched"),
            b"{not-valid-json"
        );

        let oversized = vec![b' '; MAX_TRAY_SETTINGS_BYTES + 16];
        std::fs::write(&path, &oversized).expect("write oversized");
        assert_eq!(
            read_tray_settings(&dir, None),
            TraySettingsFile {
                close_to_tray: true
            }
        );
        assert_eq!(
            std::fs::read(&path).expect("oversized file untouched").len(),
            MAX_TRAY_SETTINGS_BYTES + 16
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn tray_settings_refuses_symlinks_on_read_and_write() {
        let dir = unique_temp_dir("symlink");
        let outside = dir.join("outside.json");
        std::fs::write(&outside, br#"{"close_to_tray":false}"#).expect("write outside");
        let link = dir.join(TRAY_SETTINGS_FILENAME);
        std::os::unix::fs::symlink(&outside, &link).expect("create symlink");

        // Read must refuse symlink and fall back to default true
        assert_eq!(
            read_tray_settings(&dir, None),
            TraySettingsFile {
                close_to_tray: true
            }
        );
        // Write must refuse overwriting symlink target
        let err = write_tray_settings(
            &dir,
            &TraySettingsFile {
                close_to_tray: true,
            },
        )
        .expect_err("write should reject symlink");
        assert!(!err.is_empty());
        assert_eq!(
            std::fs::read_to_string(&outside).expect("outside untouched"),
            r#"{"close_to_tray":false}"#
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn tray_state_gates_close_to_tray_on_tray_available_and_allow_exit() {
        let state = TrayState::new(true);
        // Tray not yet available -> never trap close
        assert!(!state.should_minimize_on_close());

        state.set_tray_available(true);
        assert!(state.should_minimize_on_close());

        state.set_close_to_tray(false);
        assert!(!state.should_minimize_on_close());

        state.set_close_to_tray(true);
        assert!(state.should_minimize_on_close());

        state.set_allow_exit(true);
        assert!(!state.should_minimize_on_close());
    }

    #[test]
    fn pre_show_idle_lock_evaluates_timeout_boundaries() {
        // Not hidden -> never lock
        assert!(!should_lock_on_tray_restore(0, 100_000, Some(60)));
        // Unconfigured or zero timeout -> never lock
        assert!(!should_lock_on_tray_restore(1_000, 100_000, None));
        assert!(!should_lock_on_tray_restore(1_000, 100_000, Some(0)));
        // Under timeout -> no lock
        assert!(!should_lock_on_tray_restore(10_000, 69_999, Some(60)));
        // Exact boundary -> lock
        assert!(should_lock_on_tray_restore(10_000, 70_000, Some(60)));
        // Over timeout -> lock
        assert!(should_lock_on_tray_restore(10_000, 200_000, Some(60)));
        // Clock went backwards -> saturating_sub yields 0 -> no lock
        assert!(!should_lock_on_tray_restore(100_000, 50_000, Some(60)));
    }

    #[test]
    fn tray_event_restores_on_left_click_up_and_left_double_click() {
        let id = tauri::tray::TrayIconId::new("desk-tray");
        let position = tauri::PhysicalPosition::new(0.0, 0.0);
        let rect = tauri::Rect::default();

        assert!(should_restore_on_tray_event(&TrayIconEvent::Click {
            id: id.clone(),
            position,
            rect,
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
        }));
        assert!(!should_restore_on_tray_event(&TrayIconEvent::Click {
            id: id.clone(),
            position,
            rect,
            button: MouseButton::Left,
            button_state: MouseButtonState::Down,
        }));
        assert!(!should_restore_on_tray_event(&TrayIconEvent::Click {
            id: id.clone(),
            position,
            rect,
            button: MouseButton::Right,
            button_state: MouseButtonState::Up,
        }));
        assert!(should_restore_on_tray_event(&TrayIconEvent::DoubleClick {
            id: id.clone(),
            position,
            rect,
            button: MouseButton::Left,
        }));
        assert!(!should_restore_on_tray_event(&TrayIconEvent::DoubleClick {
            id,
            position,
            rect,
            button: MouseButton::Right,
        }));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn tray_linux_graphics_mode_persists_and_logs_restart_notice() {
        use crate::linux_graphics::{LinuxGraphicsMode, read_persisted_mode};

        let dir = unique_temp_dir("linux-graphics-mode-tray");
        let diag = DiagnosticsLog::open(&dir);

        assert_eq!(read_persisted_mode(&dir).expect("initial auto"), LinuxGraphicsMode::Auto);
        let x11 = apply_tray_graphics_mode(&dir, LinuxGraphicsMode::X11, Some(&diag))
            .expect("set x11");
        assert_eq!(x11, LinuxGraphicsMode::X11);
        assert_eq!(read_persisted_mode(&dir).expect("read x11"), LinuxGraphicsMode::X11);

        let sw = apply_tray_graphics_mode(&dir, LinuxGraphicsMode::Software, Some(&diag))
            .expect("set software");
        assert_eq!(sw, LinuxGraphicsMode::Software);
        assert_eq!(read_persisted_mode(&dir).expect("read software"), LinuxGraphicsMode::Software);

        let entries = diag.tail(10).expect("tail diagnostics");
        assert_eq!(entries.len(), 2);
        assert!(entries[0].contains("x11"));
        assert!(entries[0].contains("Restart"));
        assert!(entries[1].contains("software"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
