//! Desktop entry point for the Valdorian Desk window host.

use std::process::ExitCode;

/// The NVIDIA switch. Unset, the window can die before it shows, with Gdk Error 71.
const EXPLICIT_SYNC: &str = "__NV_DISABLE_EXPLICIT_SYNC";

/// What to write into the switch, if anything. A value already there stays, even an empty one.
fn explicit_sync_value(current: Option<&std::ffi::OsStr>) -> Option<&'static str> {
    match current {
        None => Some("1"),
        Some(_) => None,
    }
}

fn main() -> ExitCode {
    // This stays first. The switch must be in place before any window code runs.
    if let Some(value) = explicit_sync_value(std::env::var_os(EXPLICIT_SYNC).as_deref()) {
        // SAFETY: this is the start of main, on the main thread. No other thread or window
        // code has started, so nothing else can read or write the environment during the set.
        unsafe { std::env::set_var(EXPLICIT_SYNC, value) };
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
