#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Desktop entry point for the Valdorian Desk window host.

use std::process::ExitCode;

/// The NVIDIA switch. Unset, the window can die before it shows, with Gdk Error 71.
const EXPLICIT_SYNC: &str = "__NV_DISABLE_EXPLICIT_SYNC";

/// Configures a child process command so Windows never flashes a console window
/// (`CREATE_NO_WINDOW = 0x08000000`). No-op on non-Windows platforms.
#[allow(dead_code)]
pub(crate) fn apply_no_window(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// What to write into the switch, if anything. A value already there stays, even an empty one.
fn explicit_sync_value(current: Option<&std::ffi::OsStr>) -> Option<&'static str> {
    match current {
        None => Some("1"),
        Some(_) => None,
    }
}

#[cfg(any(target_os = "linux", test))]
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct AppImageGstEnvPlan {
    pub set_plugin_path: Option<String>,
    pub set_plugin_scanner: Option<String>,
}

#[cfg(any(target_os = "linux", test))]
const GST_PLUGIN_CANDIDATE_DIRS: &[&str] = &[
    "/usr/lib/gstreamer-1.0",
    "/usr/lib64/gstreamer-1.0",
    "/usr/lib/x86_64-linux-gnu/gstreamer-1.0",
    "/usr/lib/aarch64-linux-gnu/gstreamer-1.0",
];

#[cfg(any(target_os = "linux", test))]
const GST_SCANNER_CANDIDATES: &[&str] = &[
    "/usr/lib/gstreamer-1.0/gst-plugin-scanner",
    "/usr/lib64/gstreamer-1.0/gst-plugin-scanner",
    "/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner",
    "/usr/lib/aarch64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner",
];

/// Resolves fallback GStreamer env vars when running inside an AppImage whose
/// bundled `$APPDIR/usr/lib/gstreamer-1.0` directory is absent.
#[cfg(any(target_os = "linux", test))]
pub(crate) fn resolve_appimage_gst_env(
    appdir: Option<&std::ffi::OsStr>,
    current_plugin_path: Option<&std::ffi::OsStr>,
    current_scanner: Option<&std::ffi::OsStr>,
    is_valid_dir: impl Fn(&std::path::Path) -> bool,
    is_valid_exec_file: impl Fn(&std::path::Path) -> bool,
) -> AppImageGstEnvPlan {
    let Some(appdir_os) = appdir.filter(|val| !val.is_empty()) else {
        return AppImageGstEnvPlan::default();
    };
    let appdir_path = std::path::Path::new(appdir_os);
    if !appdir_path.is_absolute() || !is_valid_dir(appdir_path) {
        return AppImageGstEnvPlan::default();
    }
    let bundled_plugins = appdir_path.join("usr/lib/gstreamer-1.0");
    if is_valid_dir(&bundled_plugins) {
        return AppImageGstEnvPlan::default();
    }

    let set_plugin_path = if current_plugin_path.is_none() {
        let joined: Vec<&str> = GST_PLUGIN_CANDIDATE_DIRS
            .iter()
            .copied()
            .filter(|dir| is_valid_dir(std::path::Path::new(dir)))
            .collect();
        if joined.is_empty() {
            None
        } else {
            Some(joined.join(":"))
        }
    } else {
        None
    };

    let set_plugin_scanner = if current_scanner.is_none() {
        GST_SCANNER_CANDIDATES
            .iter()
            .copied()
            .find(|scanner| is_valid_exec_file(std::path::Path::new(scanner)))
            .map(str::to_string)
    } else {
        None
    };

    AppImageGstEnvPlan {
        set_plugin_path,
        set_plugin_scanner,
    }
}

#[cfg(target_os = "linux")]
fn is_real_non_symlink_dir(path: &std::path::Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_dir())
}

#[cfg(target_os = "linux")]
fn is_real_exec_file(path: &std::path::Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::symlink_metadata(path)
        .is_ok_and(|meta| meta.file_type().is_file() && (meta.permissions().mode() & 0o111) != 0)
}

fn main() -> ExitCode {
    // This stays first. The switches must be in place before any window code runs.
    if let Some(value) = explicit_sync_value(std::env::var_os(EXPLICIT_SYNC).as_deref()) {
        // SAFETY: this is the start of main, on the main thread. No other thread or window
        // code has started, so nothing else can read or write the environment during the set.
        unsafe { std::env::set_var(EXPLICIT_SYNC, value) };
    }

    #[cfg(target_os = "linux")]
    {
        use std::path::Path;
        use valdorian_desk_host::linux_graphics::{
            DMABUF_RENDERER_ENV, GDK_BACKEND_ENV, INTERNAL_DMABUF_MARKER_ENV,
            INTERNAL_GDK_MARKER_ENV, LinuxGraphicsMode, StartupGraphicsState,
            detect_hybrid_nvidia_drm_vendors, read_linux_drm_vendors, read_persisted_mode,
            record_startup_state, resolve_linux_app_data_dir, resolve_startup_env,
        };

        let gst_plan = resolve_appimage_gst_env(
            std::env::var_os("APPDIR").as_deref(),
            std::env::var_os("GST_PLUGIN_PATH_1_0").as_deref(),
            std::env::var_os("GST_PLUGIN_SCANNER").as_deref(),
            is_real_non_symlink_dir,
            is_real_exec_file,
        );
        // SAFETY: single-threaded start of main(), before GTK/WebKitGTK or any threads exist.
        unsafe {
            if let Some(plugin_path) = gst_plan.set_plugin_path {
                std::env::set_var("GST_PLUGIN_PATH_1_0", plugin_path);
            }
            if let Some(scanner) = gst_plan.set_plugin_scanner {
                std::env::set_var("GST_PLUGIN_SCANNER", scanner);
            }
        }

        let persisted = resolve_linux_app_data_dir(
            std::env::var_os("XDG_DATA_HOME").as_deref(),
            std::env::var_os("HOME").as_deref(),
        )
        .and_then(|dir| read_persisted_mode(&dir).ok())
        .unwrap_or(LinuxGraphicsMode::Auto);

        let drm_vendors = read_linux_drm_vendors(Path::new("/sys/class/drm"));
        let hybrid_gpu_detected = detect_hybrid_nvidia_drm_vendors(&drm_vendors);

        let plan = resolve_startup_env(
            persisted,
            hybrid_gpu_detected,
            std::env::var_os(GDK_BACKEND_ENV).as_deref(),
            std::env::var_os(INTERNAL_GDK_MARKER_ENV).as_deref(),
            std::env::var_os(DMABUF_RENDERER_ENV).as_deref(),
            std::env::var_os(INTERNAL_DMABUF_MARKER_ENV).as_deref(),
        );

        // SAFETY: single-threaded start of main(), before GTK/WebKitGTK or any threads exist.
        unsafe {
            std::env::remove_var(INTERNAL_GDK_MARKER_ENV);
            std::env::remove_var(INTERNAL_DMABUF_MARKER_ENV);
            if plan.clear_inherited_gdk_backend {
                std::env::remove_var(GDK_BACKEND_ENV);
            }
            if plan.clear_inherited_disable_dmabuf {
                std::env::remove_var(DMABUF_RENDERER_ENV);
            }
            if let Some(val) = plan.set_gdk_backend {
                std::env::set_var(GDK_BACKEND_ENV, val);
                std::env::set_var(INTERNAL_GDK_MARKER_ENV, val);
            }
            if let Some(val) = plan.set_disable_dmabuf {
                std::env::set_var(DMABUF_RENDERER_ENV, val);
                std::env::set_var(INTERNAL_DMABUF_MARKER_ENV, val);
            }
        }

        record_startup_state(StartupGraphicsState {
            effective_mode: plan.effective_mode,
            hybrid_gpu_detected: plan.hybrid_gpu_detected,
            env_override: plan.env_override,
        });
    }

    match valdorian_desk_host::run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("the window did not start: {error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use std::ffi::OsStr;
    use std::path::Path;

    use super::{AppImageGstEnvPlan, explicit_sync_value, resolve_appimage_gst_env};

    #[test]
    fn unset_is_set_to_one() {
        assert_eq!(explicit_sync_value(None), Some("1"));
    }

    #[test]
    fn preset_stays_untouched() {
        assert_eq!(explicit_sync_value(Some(OsStr::new("0"))), None);
        assert_eq!(explicit_sync_value(Some(OsStr::new(""))), None);
    }

    #[test]
    fn appimage_gst_env_skips_non_appimage_and_relative_or_empty_appdir() {
        let always_true = |_: &Path| true;
        assert_eq!(
            resolve_appimage_gst_env(None, None, None, always_true, always_true),
            AppImageGstEnvPlan::default()
        );
        assert_eq!(
            resolve_appimage_gst_env(
                Some(OsStr::new("")),
                None,
                None,
                always_true,
                always_true
            ),
            AppImageGstEnvPlan::default()
        );
        assert_eq!(
            resolve_appimage_gst_env(
                Some(OsStr::new("relative/appdir")),
                None,
                None,
                always_true,
                always_true
            ),
            AppImageGstEnvPlan::default()
        );
    }

    #[test]
    fn appimage_gst_env_skips_when_bundled_plugins_exist() {
        let has_bundled = |p: &Path| {
            p == Path::new("/tmp/.mount_app")
                || p == Path::new("/tmp/.mount_app/usr/lib/gstreamer-1.0")
                || p == Path::new("/usr/lib/gstreamer-1.0")
        };
        assert_eq!(
            resolve_appimage_gst_env(
                Some(OsStr::new("/tmp/.mount_app")),
                None,
                None,
                has_bundled,
                |_| true
            ),
            AppImageGstEnvPlan::default()
        );
    }

    #[test]
    fn appimage_gst_env_joins_existing_dirs_and_picks_first_scanner() {
        let dirs = |p: &Path| {
            matches!(
                p.to_str(),
                Some("/tmp/.mount_app")
                    | Some("/usr/lib/gstreamer-1.0")
                    | Some("/usr/lib/x86_64-linux-gnu/gstreamer-1.0")
            )
        };
        let files = |p: &Path| {
            p == Path::new("/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner")
        };
        assert_eq!(
            resolve_appimage_gst_env(
                Some(OsStr::new("/tmp/.mount_app")),
                None,
                None,
                dirs,
                files
            ),
            AppImageGstEnvPlan {
                set_plugin_path: Some(
                    "/usr/lib/gstreamer-1.0:/usr/lib/x86_64-linux-gnu/gstreamer-1.0".to_string()
                ),
                set_plugin_scanner: Some(
                    "/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"
                        .to_string()
                ),
            }
        );
    }

    #[test]
    fn appimage_gst_env_respects_user_overrides_and_missing_scanner() {
        let dirs = |p: &Path| {
            matches!(
                p.to_str(),
                Some("/tmp/.mount_app") | Some("/usr/lib/gstreamer-1.0")
            )
        };
        assert_eq!(
            resolve_appimage_gst_env(
                Some(OsStr::new("/tmp/.mount_app")),
                Some(OsStr::new("")),
                None,
                dirs,
                |_| false
            ),
            AppImageGstEnvPlan {
                set_plugin_path: None,
                set_plugin_scanner: None,
            }
        );
        assert_eq!(
            resolve_appimage_gst_env(
                Some(OsStr::new("/tmp/.mount_app")),
                Some(OsStr::new("/custom/plugins")),
                Some(OsStr::new("/custom/scanner")),
                dirs,
                |_| true
            ),
            AppImageGstEnvPlan::default()
        );
    }
}
