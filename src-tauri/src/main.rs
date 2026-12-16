#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Desktop entry point for the Valdorian Desk window host.

use std::process::ExitCode;

/// The NVIDIA switch. Unset, the window can die before it shows, with Gdk Error 71.
const EXPLICIT_SYNC: &str = "__NV_DISABLE_EXPLICIT_SYNC";

/// Disables WebKitGTK DMA-BUF renderer only when the user opts into Linux Compatibility
/// Mode via `<app_data_dir>/disable_dmabuf` (or sets the env var explicitly).
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
const DMABUF_RENDERER: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
const APP_DATA_DIR_NAME: &str = "valdorian.desk";

#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
const DISABLE_DMABUF_FLAG: &str = "disable_dmabuf";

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

/// Resolves `<app_data_dir>` on Linux from `$XDG_DATA_HOME` or `$HOME/.local/share`,
/// accepting an environment path only when it is non-empty and absolute (`Path::is_absolute()`).
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn resolve_linux_app_data_dir(
    xdg_data_home: Option<&std::ffi::OsStr>,
    home: Option<&std::ffi::OsStr>,
) -> Option<std::path::PathBuf> {
    if let Some(xdg) = xdg_data_home.filter(|v| !v.is_empty()) {
        let path = std::path::PathBuf::from(xdg);
        if path.is_absolute() {
            return Some(path.join(APP_DATA_DIR_NAME));
        }
    }
    if let Some(h) = home.filter(|v| !v.is_empty()) {
        let path = std::path::PathBuf::from(h);
        if path.is_absolute() {
            return Some(path.join(".local").join("share").join(APP_DATA_DIR_NAME));
        }
    }
    None
}

/// Verifies `<app_data_dir>` is a non-symlink directory and `<app_data_dir>/disable_dmabuf`
/// is a non-symlink regular file.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn has_disable_dmabuf_flag(app_data_dir: &std::path::Path) -> bool {
    let Ok(dir_meta) = std::fs::symlink_metadata(app_data_dir) else {
        return false;
    };
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return false;
    }
    let flag_path = app_data_dir.join(DISABLE_DMABUF_FLAG);
    let Ok(flag_meta) = std::fs::symlink_metadata(&flag_path) else {
        return false;
    };
    !flag_meta.file_type().is_symlink() && flag_meta.is_file()
}

/// Returns `Some("1")` only when unset and the opt-in `disable_dmabuf` flag file is present;
/// explicit user environment overrides always stay untouched.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn dmabuf_renderer_value(
    current: Option<&std::ffi::OsStr>,
    flag_file_present: bool,
) -> Option<&'static str> {
    if current.is_none() && flag_file_present {
        Some("1")
    } else {
        None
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
        let flag_file_present = resolve_linux_app_data_dir(
            std::env::var_os("XDG_DATA_HOME").as_deref(),
            std::env::var_os("HOME").as_deref(),
        )
        .is_some_and(|dir| has_disable_dmabuf_flag(&dir));
        if let Some(value) = dmabuf_renderer_value(
            std::env::var_os(DMABUF_RENDERER).as_deref(),
            flag_file_present,
        ) {
            // SAFETY: this is the start of main, on the main thread, before any threads or
            // GTK/WebKitGTK code has started, so nothing else can read or write the environment.
            unsafe { std::env::set_var(DMABUF_RENDERER, value) };
        }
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
    use std::path::PathBuf;

    use super::{
        DISABLE_DMABUF_FLAG, dmabuf_renderer_value, explicit_sync_value, has_disable_dmabuf_flag,
        resolve_linux_app_data_dir,
    };

    #[test]
    fn unset_is_set_to_one() {
        assert_eq!(explicit_sync_value(None), Some("1"));
    }

    #[test]
    fn dmabuf_renderer_is_set_only_when_unset_and_compat_flag_present() {
        assert_eq!(dmabuf_renderer_value(None, true), Some("1"));
        assert_eq!(dmabuf_renderer_value(None, false), None);
        assert_eq!(dmabuf_renderer_value(Some(OsStr::new("0")), true), None);
        assert_eq!(dmabuf_renderer_value(Some(OsStr::new("")), true), None);
    }

    #[test]
    fn resolve_linux_app_data_dir_requires_non_empty_absolute_paths() {
        assert_eq!(
            resolve_linux_app_data_dir(
                Some(OsStr::new("/tmp/xdg")),
                Some(OsStr::new("/tmp/test-home")),
            ),
            Some(PathBuf::from("/tmp/xdg/valdorian.desk"))
        );
        // Relative or empty XDG_DATA_HOME is ignored in favor of absolute HOME
        assert_eq!(
            resolve_linux_app_data_dir(
                Some(OsStr::new("relative/xdg")),
                Some(OsStr::new("/tmp/test-home")),
            ),
            Some(PathBuf::from("/tmp/test-home/.local/share/valdorian.desk"))
        );
        assert_eq!(
            resolve_linux_app_data_dir(
                Some(OsStr::new("")),
                Some(OsStr::new("/tmp/test-home")),
            ),
            Some(PathBuf::from("/tmp/test-home/.local/share/valdorian.desk"))
        );
        // Relative or missing HOME returns None
        assert_eq!(
            resolve_linux_app_data_dir(None, Some(OsStr::new("relative/home"))),
            None
        );
        assert_eq!(resolve_linux_app_data_dir(None, None), None);
    }

    #[test]
    fn has_disable_dmabuf_flag_checks_regular_non_symlink_dir_and_file() {
        let root = std::env::temp_dir().join(format!(
            "valdorian-dmabuf-flag-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let data_dir = root.join("valdorian.desk");
        std::fs::create_dir_all(&data_dir).expect("mkdir");

        assert!(!has_disable_dmabuf_flag(&data_dir));

        let flag = data_dir.join(DISABLE_DMABUF_FLAG);
        std::fs::write(&flag, b"1\n").expect("write flag");
        assert!(has_disable_dmabuf_flag(&data_dir));

        // Directory at flag path must not count as flag file
        std::fs::remove_file(&flag).expect("rm flag");
        std::fs::create_dir(&flag).expect("mkdir flag");
        assert!(!has_disable_dmabuf_flag(&data_dir));
        std::fs::remove_dir(&flag).expect("rmdir flag");

        #[cfg(unix)]
        {
            let target = root.join("real_flag");
            std::fs::write(&target, b"1\n").expect("write target");
            std::os::unix::fs::symlink(&target, &flag).expect("symlink flag");
            assert!(!has_disable_dmabuf_flag(&data_dir));
            std::fs::remove_file(&flag).expect("rm symlink flag");

            let real_dir = root.join("real_dir");
            std::fs::create_dir_all(&real_dir).expect("mkdir real_dir");
            std::fs::write(real_dir.join(DISABLE_DMABUF_FLAG), b"1\n").expect("write real flag");
            let sym_dir = root.join("sym_dir");
            std::os::unix::fs::symlink(&real_dir, &sym_dir).expect("symlink dir");
            assert!(!has_disable_dmabuf_flag(&sym_dir));
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn one_is_left_alone() {
        assert_eq!(explicit_sync_value(Some(OsStr::new("1"))), None);
    }

    #[test]
    fn zero_is_left_alone() {
        assert_eq!(explicit_sync_value(Some(OsStr::new("0"))), None);
    }

    #[test]
    fn empty_is_left_alone() {
        assert_eq!(explicit_sync_value(Some(OsStr::new(""))), None);
    }

    #[test]
    fn any_other_string_is_left_alone() {
        assert_eq!(explicit_sync_value(Some(OsStr::new("yes please"))), None);
    }

    #[test]
    fn apply_no_window_returns_command_ref() {
        let mut cmd = std::process::Command::new("echo");
        let configured = super::apply_no_window(&mut cmd);
        assert_eq!(configured.get_program(), OsStr::new("echo"));
    }
}
