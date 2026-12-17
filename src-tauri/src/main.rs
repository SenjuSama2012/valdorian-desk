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

    use super::explicit_sync_value;

    #[test]
    fn unset_is_set_to_one() {
        assert_eq!(explicit_sync_value(None), Some("1"));
    }

    #[test]
    fn preset_stays_untouched() {
        assert_eq!(explicit_sync_value(Some(OsStr::new("0"))), None);
        assert_eq!(explicit_sync_value(Some(OsStr::new(""))), None);
    }
}
