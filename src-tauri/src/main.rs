//! Desktop entry point for the Valdorian Desk window host.

use std::process::ExitCode;

/// The NVIDIA switch. Unset, the window can die before it shows, with Gdk Error 71.
const EXPLICIT_SYNC: &str = "__NV_DISABLE_EXPLICIT_SYNC";

/// Disables WebKitGTK DMA-BUF renderer on Linux+NVIDIA so SkiaGPUWorker does not segfault
/// inside `libnvidia-eglcore.so` during TLS teardown.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
const DMABUF_RENDERER: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

/// What to write into the switch, if anything. A value already there stays, even an empty one.
fn explicit_sync_value(current: Option<&std::ffi::OsStr>) -> Option<&'static str> {
    match current {
        None => Some("1"),
        Some(_) => None,
    }
}

/// Returns `Some("1")` only when unset and an NVIDIA driver is present; explicit overrides stay.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn dmabuf_renderer_value(
    current: Option<&std::ffi::OsStr>,
    nvidia_present: bool,
) -> Option<&'static str> {
    if current.is_none() && nvidia_present {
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
        let nvidia_present = std::path::Path::new("/dev/nvidiactl").exists()
            || std::path::Path::new("/sys/module/nvidia").exists();
        if let Some(value) =
            dmabuf_renderer_value(std::env::var_os(DMABUF_RENDERER).as_deref(), nvidia_present)
        {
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

    use super::{dmabuf_renderer_value, explicit_sync_value};

    #[test]
    fn unset_is_set_to_one() {
        assert_eq!(explicit_sync_value(None), Some("1"));
    }

    #[test]
    fn dmabuf_renderer_is_set_only_when_unset_and_nvidia_present() {
        assert_eq!(dmabuf_renderer_value(None, true), Some("1"));
        assert_eq!(dmabuf_renderer_value(None, false), None);
        assert_eq!(dmabuf_renderer_value(Some(OsStr::new("0")), true), None);
        assert_eq!(dmabuf_renderer_value(Some(OsStr::new("")), true), None);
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
}
