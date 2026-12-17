//! Single-source-of-truth Linux WebKitGTK graphics mode persistence, hybrid-GPU
//! DRM detection, startup env-var resolution, and runtime status reporting.

use std::ffi::OsStr;
use std::fs::OpenOptions;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;

pub const APP_DATA_DIR_NAME: &str = "valdorian.desk";
pub const GRAPHICS_MODE_FILENAME: &str = "linux_graphics_mode";
pub const LEGACY_DISABLE_DMABUF_FILENAME: &str = "disable_dmabuf";

pub const GDK_BACKEND_ENV: &str = "GDK_BACKEND";
pub const DMABUF_RENDERER_ENV: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
pub const INTERNAL_GDK_MARKER_ENV: &str = "VALDORIAN_DESK_INTERNAL_GDK_BACKEND";
pub const INTERNAL_DMABUF_MARKER_ENV: &str = "VALDORIAN_DESK_INTERNAL_DISABLE_DMABUF";

const MAX_MODE_FILE_BYTES: usize = 64;
const MAX_DRM_RAW_ENTRIES: usize = 256;
const MAX_DRM_CARD_ENTRIES: usize = 32;
const MAX_VENDOR_FILE_BYTES: u64 = 32;
const MAX_ENV_OVERRIDE_VALUE_CHARS: usize = 32;
const NVIDIA_PCI_VENDOR_ID: u16 = 0x10de;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinuxGraphicsMode {
    Auto,
    Wayland,
    X11,
    Software,
}

impl LinuxGraphicsMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Wayland => "wayland",
            Self::X11 => "x11",
            Self::Software => "software",
        }
    }

    pub fn parse_strict(raw: &str) -> Result<Self, String> {
        match raw.trim() {
            "auto" => Ok(Self::Auto),
            "wayland" => Ok(Self::Wayland),
            "x11" => Ok(Self::X11),
            "software" => Ok(Self::Software),
            _ => Err(
                "Invalid Linux graphics mode. Expected auto, wayland, x11, or software."
                    .to_string(),
            ),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EffectiveGraphicsMode {
    Wayland,
    X11,
    Software,
}

impl EffectiveGraphicsMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Wayland => "wayland",
            Self::X11 => "x11",
            Self::Software => "software",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartupGraphicsState {
    pub effective_mode: EffectiveGraphicsMode,
    pub hybrid_gpu_detected: bool,
    pub env_override: Option<String>,
}

impl Default for StartupGraphicsState {
    fn default() -> Self {
        Self {
            effective_mode: EffectiveGraphicsMode::Wayland,
            hybrid_gpu_detected: false,
            env_override: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinuxGraphicsModeStatusDto {
    pub mode: String,
    pub effective_mode: String,
    pub hybrid_gpu_detected: bool,
    pub env_override: Option<String>,
    pub restart_required: bool,
    pub is_linux: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartupEnvPlan {
    pub effective_mode: EffectiveGraphicsMode,
    pub hybrid_gpu_detected: bool,
    pub env_override: Option<String>,
    pub set_gdk_backend: Option<&'static str>,
    pub set_disable_dmabuf: Option<&'static str>,
    pub clear_inherited_gdk_backend: bool,
    pub clear_inherited_disable_dmabuf: bool,
}

static STARTUP_STATE: OnceLock<StartupGraphicsState> = OnceLock::new();

pub fn record_startup_state(state: StartupGraphicsState) {
    let _ = STARTUP_STATE.set(state);
}

pub fn startup_state() -> StartupGraphicsState {
    STARTUP_STATE.get().cloned().unwrap_or_default()
}

/// Resolves `<app_data_dir>` on Linux from `$XDG_DATA_HOME` or `$HOME/.local/share`,
/// accepting an environment path only when it is non-empty and absolute.
pub fn resolve_linux_app_data_dir(
    xdg_data_home: Option<&OsStr>,
    home: Option<&OsStr>,
) -> Option<PathBuf> {
    if let Some(xdg) = xdg_data_home.filter(|v| !v.is_empty()) {
        let path = PathBuf::from(xdg);
        if path.is_absolute() {
            return Some(path.join(APP_DATA_DIR_NAME));
        }
    }
    if let Some(h) = home.filter(|v| !v.is_empty()) {
        let path = PathBuf::from(h);
        if path.is_absolute() {
            return Some(path.join(".local").join("share").join(APP_DATA_DIR_NAME));
        }
    }
    None
}

fn open_regular_nofollow(path: &Path) -> Result<std::fs::File, std::io::Error> {
    #[cfg(not(unix))]
    {
        let meta = std::fs::symlink_metadata(path)?;
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(std::io::Error::new(
                ErrorKind::PermissionDenied,
                "symlink or non-regular file rejected",
            ));
        }
    }
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(crate::mcp::trust::unix_o_nofollow_flag());
    }
    let file = opts.open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Err(std::io::Error::new(
            ErrorKind::PermissionDenied,
            "non-regular file rejected",
        ));
    }
    Ok(file)
}

/// Reads `<app_data_dir>/linux_graphics_mode` (or migrates legacy `disable_dmabuf` as `Software`).
/// Corrupt or oversized regular files degrade safely to `LinuxGraphicsMode::Auto`.
/// Symlinks or unreadable permissions fail closed with `Err`.
pub fn read_persisted_mode(app_data_dir: &Path) -> Result<LinuxGraphicsMode, String> {
    const GENERIC_ERR: &str = "Could not read Linux graphics mode.";
    match std::fs::symlink_metadata(app_data_dir) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(LinuxGraphicsMode::Auto),
        _ => return Err(GENERIC_ERR.to_string()),
    }

    let mode_path = app_data_dir.join(GRAPHICS_MODE_FILENAME);
    match open_regular_nofollow(&mode_path) {
        Ok(file) => {
            let mut buf = Vec::with_capacity(MAX_MODE_FILE_BYTES + 1);
            file.take((MAX_MODE_FILE_BYTES + 1) as u64)
                .read_to_end(&mut buf)
                .map_err(|_| GENERIC_ERR.to_string())?;
            if buf.len() > MAX_MODE_FILE_BYTES {
                return Ok(LinuxGraphicsMode::Auto);
            }
            let Ok(text) = std::str::from_utf8(&buf) else {
                return Ok(LinuxGraphicsMode::Auto);
            };
            Ok(LinuxGraphicsMode::parse_strict(text).unwrap_or(LinuxGraphicsMode::Auto))
        }
        Err(err) if err.kind() == ErrorKind::NotFound => {
            let legacy_path = app_data_dir.join(LEGACY_DISABLE_DMABUF_FILENAME);
            match open_regular_nofollow(&legacy_path) {
                Ok(_) => Ok(LinuxGraphicsMode::Software),
                Err(legacy_err) if legacy_err.kind() == ErrorKind::NotFound => {
                    Ok(LinuxGraphicsMode::Auto)
                }
                Err(_) => Err(GENERIC_ERR.to_string()),
            }
        }
        Err(_) => Err(GENERIC_ERR.to_string()),
    }
}

/// Atomically writes `<app_data_dir>/linux_graphics_mode` (`0o600` on Unix) and removes any
/// legacy regular `disable_dmabuf` flag file so old state cannot contradict the new mode.
pub fn write_persisted_mode(
    app_data_dir: &Path,
    mode: LinuxGraphicsMode,
) -> Result<LinuxGraphicsMode, String> {
    const GENERIC_ERR: &str = "Could not update Linux graphics mode.";
    match std::fs::symlink_metadata(app_data_dir) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => {
            std::fs::create_dir_all(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
            let meta =
                std::fs::symlink_metadata(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err(GENERIC_ERR.to_string());
            }
        }
        _ => return Err(GENERIC_ERR.to_string()),
    }

    let mode_path = app_data_dir.join(GRAPHICS_MODE_FILENAME);
    if let Ok(meta) = std::fs::symlink_metadata(&mode_path) {
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(GENERIC_ERR.to_string());
        }
    }

    let suffix = uuid::Uuid::new_v4().simple().to_string();
    let tmp_path = app_data_dir.join(format!(".{GRAPHICS_MODE_FILENAME}-{suffix}.tmp"));
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&tmp_path).map_err(|_| GENERIC_ERR.to_string())?;
    let write_res = (|| -> Result<(), String> {
        file.write_all(format!("{}\n", mode.as_str()).as_bytes())
            .map_err(|_| GENERIC_ERR.to_string())?;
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
    if std::fs::rename(&tmp_path, &mode_path).is_err() {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(GENERIC_ERR.to_string());
    }

    let legacy_path = app_data_dir.join(LEGACY_DISABLE_DMABUF_FILENAME);
    if let Ok(meta) = std::fs::symlink_metadata(&legacy_path) {
        if !meta.file_type().is_symlink() && meta.is_file() {
            let _ = std::fs::remove_file(&legacy_path);
        }
    }

    Ok(mode)
}

/// Returns `true` iff NVIDIA (`0x10de`) is present alongside at least one other valid
/// non-NVIDIA PCI GPU vendor ID (e.g. AMD `0x1002` or Intel `0x8086`).
pub fn detect_hybrid_nvidia_drm_vendors(vendors: &[u16]) -> bool {
    let mut has_nvidia = false;
    let mut has_other_gpu = false;
    for &v in vendors {
        if v == NVIDIA_PCI_VENDOR_ID {
            has_nvidia = true;
        } else if v != 0 && v != 0xffff {
            has_other_gpu = true;
        }
    }
    has_nvidia && has_other_gpu
}

fn is_drm_card_name(name: &OsStr) -> bool {
    let Some(s) = name.to_str() else {
        return false;
    };
    let Some(digits) = s.strip_prefix("card") else {
        return false;
    };
    !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())
}

fn parse_pci_vendor_hex(raw: &str) -> Option<u16> {
    let trimmed = raw.trim();
    let hex = trimmed
        .strip_prefix("0x")
        .or_else(|| trimmed.strip_prefix("0X"))
        .unwrap_or(trimmed);
    u16::from_str_radix(hex, 16).ok()
}

/// Reads PCI vendor IDs from `<drm_root>/card<digits>/device/vendor` (e.g. `/sys/class/drm`).
/// Bounded to 256 raw directory entries, 32 matched card entries, and 32 bytes per file.
pub fn read_linux_drm_vendors(drm_root: &Path) -> Vec<u16> {
    let Ok(entries) = std::fs::read_dir(drm_root) else {
        return Vec::new();
    };
    let mut vendors = Vec::new();
    let mut matched_cards = 0usize;
    for entry in entries.take(MAX_DRM_RAW_ENTRIES).flatten() {
        if matched_cards >= MAX_DRM_CARD_ENTRIES {
            break;
        }
        if !is_drm_card_name(&entry.file_name()) {
            continue;
        }
        matched_cards += 1;
        let vendor_path = entry.path().join("device").join("vendor");
        let Ok(file) = std::fs::File::open(&vendor_path) else {
            continue;
        };
        let mut raw = String::new();
        if file.take(MAX_VENDOR_FILE_BYTES).read_to_string(&mut raw).is_ok() {
            if let Some(vendor_id) = parse_pci_vendor_hex(&raw) {
                vendors.push(vendor_id);
            }
        }
    }
    vendors
}

pub fn resolve_target_mode(
    persisted: LinuxGraphicsMode,
    hybrid_gpu_detected: bool,
) -> EffectiveGraphicsMode {
    match persisted {
        LinuxGraphicsMode::Auto => {
            if hybrid_gpu_detected {
                EffectiveGraphicsMode::X11
            } else {
                EffectiveGraphicsMode::Wayland
            }
        }
        LinuxGraphicsMode::Wayland => EffectiveGraphicsMode::Wayland,
        LinuxGraphicsMode::X11 => EffectiveGraphicsMode::X11,
        LinuxGraphicsMode::Software => EffectiveGraphicsMode::Software,
    }
}

fn sanitize_env_value(raw: &OsStr) -> String {
    let lossy = raw.to_string_lossy();
    let mut out = String::new();
    let mut count = 0usize;
    for ch in lossy.chars() {
        let safe = if (' '..='~').contains(&ch) { ch } else { '?' };
        if count >= MAX_ENV_OVERRIDE_VALUE_CHARS {
            out.push('…');
            break;
        }
        out.push(safe);
        count += 1;
    }
    out
}

/// Computes the startup environment plan for Linux before GTK initializes.
/// Strips self-injected vars from prior in-app restarts while preserving external user overrides.
pub fn resolve_startup_env(
    persisted: LinuxGraphicsMode,
    hybrid_gpu_detected: bool,
    raw_gdk_backend: Option<&OsStr>,
    internal_gdk_marker: Option<&OsStr>,
    raw_disable_dmabuf: Option<&OsStr>,
    internal_dmabuf_marker: Option<&OsStr>,
) -> StartupEnvPlan {
    let clear_inherited_gdk_backend = matches!(
        (raw_gdk_backend, internal_gdk_marker),
        (Some(raw), Some(marker)) if raw == marker
    );
    let clear_inherited_disable_dmabuf = matches!(
        (raw_disable_dmabuf, internal_dmabuf_marker),
        (Some(raw), Some(marker)) if raw == marker
    );

    let external_gdk = if clear_inherited_gdk_backend {
        None
    } else {
        raw_gdk_backend
    };
    let external_dmabuf = if clear_inherited_disable_dmabuf {
        None
    } else {
        raw_disable_dmabuf
    };

    let mut overrides = Vec::new();
    if let Some(val) = external_gdk {
        overrides.push(format!("{GDK_BACKEND_ENV}={}", sanitize_env_value(val)));
    }
    if let Some(val) = external_dmabuf {
        overrides.push(format!(
            "{DMABUF_RENDERER_ENV}={}",
            sanitize_env_value(val)
        ));
    }
    let env_override = if overrides.is_empty() {
        None
    } else {
        Some(overrides.join(", "))
    };

    let mut effective_mode = resolve_target_mode(persisted, hybrid_gpu_detected);

    if let Some(dmabuf_raw) = external_dmabuf {
        let trimmed = dmabuf_raw.to_string_lossy();
        let trimmed = trimmed.trim();
        if !trimmed.is_empty() && trimmed != "0" {
            effective_mode = EffectiveGraphicsMode::Software;
        } else if effective_mode == EffectiveGraphicsMode::Software {
            effective_mode = EffectiveGraphicsMode::Wayland;
        }
    }

    if effective_mode != EffectiveGraphicsMode::Software {
        if let Some(gdk_raw) = external_gdk {
            let trimmed = gdk_raw.to_string_lossy();
            if trimmed.trim().to_ascii_lowercase().starts_with("x11") {
                effective_mode = EffectiveGraphicsMode::X11;
            } else {
                effective_mode = EffectiveGraphicsMode::Wayland;
            }
        }
    }

    let set_gdk_backend = if effective_mode == EffectiveGraphicsMode::X11 && external_gdk.is_none()
    {
        Some("x11")
    } else {
        None
    };

    let set_disable_dmabuf =
        if effective_mode == EffectiveGraphicsMode::Software && external_dmabuf.is_none() {
            Some("1")
        } else {
            None
        };

    StartupEnvPlan {
        effective_mode,
        hybrid_gpu_detected,
        env_override,
        set_gdk_backend,
        set_disable_dmabuf,
        clear_inherited_gdk_backend,
        clear_inherited_disable_dmabuf,
    }
}

pub fn build_status_dto(
    persisted: LinuxGraphicsMode,
    startup: &StartupGraphicsState,
    is_linux: bool,
) -> LinuxGraphicsModeStatusDto {
    let target = resolve_target_mode(persisted, startup.hybrid_gpu_detected);
    let restart_required =
        is_linux && startup.env_override.is_none() && target != startup.effective_mode;
    LinuxGraphicsModeStatusDto {
        mode: persisted.as_str().to_string(),
        effective_mode: startup.effective_mode.as_str().to_string(),
        hybrid_gpu_detected: startup.hybrid_gpu_detected,
        env_override: startup.env_override.clone(),
        restart_required,
        is_linux,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hybrid_nvidia_detection_distinguishes_single_vs_hybrid_gpus() {
        assert!(!detect_hybrid_nvidia_drm_vendors(&[]));
        assert!(!detect_hybrid_nvidia_drm_vendors(&[0x10de]));
        assert!(!detect_hybrid_nvidia_drm_vendors(&[0x1002]));
        assert!(!detect_hybrid_nvidia_drm_vendors(&[0x10de, 0x0000, 0xffff]));
        assert!(detect_hybrid_nvidia_drm_vendors(&[0x1002, 0x10de]));
        assert!(detect_hybrid_nvidia_drm_vendors(&[0x8086, 0x10de]));
    }

    #[test]
    fn read_linux_drm_vendors_handles_many_connectors_before_second_card() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-drm-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&dir).expect("create root");
        // Create 40 connector entries plus two actual card entries.
        for i in 0..40 {
            let conn = dir.join(format!("card0-DP-{i}"));
            std::fs::create_dir_all(&conn).expect("create connector");
        }
        std::fs::create_dir_all(dir.join("card0/device")).expect("card0");
        std::fs::write(dir.join("card0/device/vendor"), "0x1002\n").expect("write amd");
        std::fs::create_dir_all(dir.join("card1/device")).expect("card1");
        std::fs::write(dir.join("card1/device/vendor"), "0x10de\n").expect("write nvidia");
        std::fs::create_dir_all(dir.join("renderD128/device")).expect("renderD128");
        std::fs::write(dir.join("renderD128/device/vendor"), "0x8086\n").expect("write ignored");

        let vendors = read_linux_drm_vendors(&dir);
        let _ = std::fs::remove_dir_all(&dir);

        assert!(detect_hybrid_nvidia_drm_vendors(&vendors));
        assert!(!vendors.contains(&0x8086));
    }

    #[test]
    fn resolve_startup_env_covers_modes_hybrid_overrides_and_restart_markers() {
        // Single-GPU desktop Auto -> Wayland, no env vars injected.
        let p = resolve_startup_env(LinuxGraphicsMode::Auto, false, None, None, None, None);
        assert_eq!(p.effective_mode, EffectiveGraphicsMode::Wayland);
        assert_eq!(p.set_gdk_backend, None);
        assert_eq!(p.set_disable_dmabuf, None);
        assert_eq!(p.env_override, None);

        // Hybrid laptop Auto -> X11, injects GDK_BACKEND=x11.
        let p = resolve_startup_env(LinuxGraphicsMode::Auto, true, None, None, None, None);
        assert_eq!(p.effective_mode, EffectiveGraphicsMode::X11);
        assert_eq!(p.set_gdk_backend, Some("x11"));
        assert_eq!(p.set_disable_dmabuf, None);

        // In-app restart from Software -> X11 strips self-injected DMABUF marker.
        let p = resolve_startup_env(
            LinuxGraphicsMode::X11,
            true,
            None,
            None,
            Some(OsStr::new("1")),
            Some(OsStr::new("1")),
        );
        assert!(p.clear_inherited_disable_dmabuf);
        assert_eq!(p.effective_mode, EffectiveGraphicsMode::X11);
        assert_eq!(p.set_gdk_backend, Some("x11"));
        assert_eq!(p.set_disable_dmabuf, None);
        assert_eq!(p.env_override, None);

        // In-app restart from X11 -> Wayland strips self-injected GDK_BACKEND marker.
        let p = resolve_startup_env(
            LinuxGraphicsMode::Wayland,
            true,
            Some(OsStr::new("x11")),
            Some(OsStr::new("x11")),
            None,
            None,
        );
        assert!(p.clear_inherited_gdk_backend);
        assert_eq!(p.effective_mode, EffectiveGraphicsMode::Wayland);
        assert_eq!(p.set_gdk_backend, None);
        assert_eq!(p.env_override, None);

        // External WEBKIT_DISABLE_DMABUF_RENDERER=1 wins and sets effective_mode=Software.
        let p = resolve_startup_env(
            LinuxGraphicsMode::Auto,
            false,
            None,
            None,
            Some(OsStr::new("1")),
            None,
        );
        assert_eq!(p.effective_mode, EffectiveGraphicsMode::Software);
        assert_eq!(p.set_disable_dmabuf, None);
        assert_eq!(
            p.env_override.as_deref(),
            Some("WEBKIT_DISABLE_DMABUF_RENDERER=1")
        );

        // External empty-string env var prevents injection and downgrades effective_mode cleanly.
        let p = resolve_startup_env(
            LinuxGraphicsMode::Software,
            false,
            None,
            None,
            Some(OsStr::new("")),
            None,
        );
        assert_eq!(p.effective_mode, EffectiveGraphicsMode::Wayland);
        assert_eq!(p.set_disable_dmabuf, None);

        let p = resolve_startup_env(
            LinuxGraphicsMode::X11,
            true,
            Some(OsStr::new("")),
            None,
            None,
            None,
        );
        assert_eq!(p.effective_mode, EffectiveGraphicsMode::Wayland);
        assert_eq!(p.set_gdk_backend, None);
    }

    #[test]
    fn env_override_sanitizes_control_chars_and_truncates() {
        let long_val = "x11\n\x07_abcdefghijklmnopqrstuvwxyz0123456789";
        let p = resolve_startup_env(
            LinuxGraphicsMode::Auto,
            false,
            Some(OsStr::new(long_val)),
            None,
            None,
            None,
        );
        let ov = p.env_override.expect("override present");
        assert!(ov.starts_with("GDK_BACKEND=x11??_"));
        assert!(ov.ends_with('…'));
        assert!(!ov.contains('\n'));
    }

    #[test]
    fn persisted_mode_roundtrip_legacy_migration_corrupt_fallback_and_symlink_rejection() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-gfx-mode-{}",
            uuid::Uuid::new_v4().simple()
        ));
        assert_eq!(read_persisted_mode(&dir).expect("missing dir -> auto"), LinuxGraphicsMode::Auto);

        std::fs::create_dir_all(&dir).expect("create dir");
        std::fs::write(dir.join(LEGACY_DISABLE_DMABUF_FILENAME), b"1\n").expect("legacy flag");
        assert_eq!(
            read_persisted_mode(&dir).expect("legacy -> software"),
            LinuxGraphicsMode::Software
        );

        // Writing a new mode removes legacy disable_dmabuf.
        write_persisted_mode(&dir, LinuxGraphicsMode::X11).expect("write x11");
        assert!(!dir.join(LEGACY_DISABLE_DMABUF_FILENAME).exists());
        assert_eq!(read_persisted_mode(&dir).expect("read x11"), LinuxGraphicsMode::X11);

        // Corrupt or oversized regular file degrades safely to Auto.
        std::fs::write(dir.join(GRAPHICS_MODE_FILENAME), b"nonsense\n").expect("corrupt");
        assert_eq!(read_persisted_mode(&dir).expect("corrupt -> auto"), LinuxGraphicsMode::Auto);
        std::fs::write(dir.join(GRAPHICS_MODE_FILENAME), vec![b'a'; 128]).expect("oversized");
        assert_eq!(
            read_persisted_mode(&dir).expect("oversized -> auto"),
            LinuxGraphicsMode::Auto
        );

        #[cfg(unix)]
        {
            let target = dir.join("other");
            std::fs::write(&target, b"x11\n").expect("target");
            std::fs::remove_file(dir.join(GRAPHICS_MODE_FILENAME)).expect("rm mode");
            std::os::unix::fs::symlink(&target, dir.join(GRAPHICS_MODE_FILENAME)).expect("symlink");
            assert!(read_persisted_mode(&dir).is_err());
            assert!(write_persisted_mode(&dir, LinuxGraphicsMode::Wayland).is_err());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn build_status_dto_suppresses_restart_required_under_env_override() {
        let startup = StartupGraphicsState {
            effective_mode: EffectiveGraphicsMode::X11,
            hybrid_gpu_detected: true,
            env_override: None,
        };
        assert!(!build_status_dto(LinuxGraphicsMode::Auto, &startup, true).restart_required);
        assert!(build_status_dto(LinuxGraphicsMode::Wayland, &startup, true).restart_required);

        let overridden = StartupGraphicsState {
            effective_mode: EffectiveGraphicsMode::X11,
            hybrid_gpu_detected: false,
            env_override: Some("GDK_BACKEND=x11".to_string()),
        };
        assert!(!build_status_dto(LinuxGraphicsMode::Auto, &overridden, true).restart_required);
    }
}
