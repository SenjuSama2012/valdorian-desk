//! Embedded Tauri v2 child webview (with companion window fallback) for Calibre-Web
//! inside Library (`Athenaeum`). Enforces a live origin allowlist read from `LibraryAdlerStore`
//! on every navigation and denies unmanaged new windows.

use std::sync::Arc;

use tauri::{AppHandle, Manager};
use url::Url;

use crate::docked_webview::{self, Bounds, DockedWebviewSpec};
use crate::library_adler::{validate_calibre_url, CalibreConfig, LibraryAdlerStore};

pub(crate) const CHILD_LABEL: &str = "library-calibre";
const WINDOW_LABEL: &str = "library-calibre-window";
const DISPLAY_NAME: &str = "Calibre-Web";

fn normalized_host(url: &Url) -> Option<String> {
    url.host_str()
        .map(|h| h.trim_end_matches('.').to_ascii_lowercase())
}

fn url_matches_configured_origin(target: &Url, allowed_raw: &str) -> bool {
    let trimmed = allowed_raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let Ok(allowed) = validate_calibre_url(trimmed) else {
        return false;
    };
    let (Some(target_host), Some(allowed_host)) = (normalized_host(target), normalized_host(&allowed)) else {
        return false;
    };
    if target_host != allowed_host {
        return false;
    }
    let target_port = target.port_or_known_default();
    let allowed_port = allowed.port_or_known_default();

    // Exact (scheme, host, port) match
    if target.scheme() == allowed.scheme() && target_port == allowed_port {
        return true;
    }
    // Permit standard HTTP(80) -> HTTPS(443) upgrade on the same configured host
    if allowed.scheme() == "http"
        && allowed_port == Some(80)
        && target.scheme() == "https"
        && target_port == Some(443)
    {
        return true;
    }
    false
}

pub fn is_url_allowed_for_config(raw_url: &str, config: &CalibreConfig) -> Result<Url, String> {
    let parsed = validate_calibre_url(raw_url)?;
    if url_matches_configured_origin(&parsed, &config.primary_url)
        || url_matches_configured_origin(&parsed, &config.lan_url)
    {
        Ok(parsed)
    } else {
        Err("URL is outside your configured Calibre-Web origin(s).".to_string())
    }
}

#[allow(clippy::too_many_arguments)]
pub fn open_calibre_browser(
    app: &AppHandle,
    store: &LibraryAdlerStore,
    raw_url: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    force_window: bool,
    viewport: Option<(f64, f64)>,
) -> Result<String, String> {
    let cfg = store.calibre_config();
    let parsed = is_url_allowed_for_config(raw_url, &cfg)?;
    let spec = DockedWebviewSpec {
        child_label: CHILD_LABEL,
        window_label: WINDOW_LABEL,
        window_title: "Valdorian Desk — Calibre-Web",
        window_size: (1180.0, 860.0),
        url_event: "desk://calibre-url",
        display_name: DISPLAY_NAME,
        validate_navigation: Arc::new(|handle, target| {
            let Some(adler_store) = handle.try_state::<Arc<LibraryAdlerStore>>() else {
                return false;
            };
            let live_cfg = adler_store.calibre_config();
            is_url_allowed_for_config(target.as_str(), &live_cfg).is_ok()
        }),
        on_new_window_redirect: Some(Arc::new(|handle, target| {
            let adler_store = handle.try_state::<Arc<LibraryAdlerStore>>()?;
            let live_cfg = adler_store.calibre_config();
            is_url_allowed_for_config(target.as_str(), &live_cfg).ok()
        })),
    };
    docked_webview::open(
        app,
        &spec,
        parsed,
        Bounds { x, y, width, height },
        viewport,
        force_window,
    )
}

pub fn navigate_calibre_browser(app: &AppHandle, action: &str) -> Result<(), String> {
    docked_webview::navigate_action(app, CHILD_LABEL, WINDOW_LABEL, DISPLAY_NAME, action)
}

pub fn set_calibre_browser_bounds(
    app: &AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    viewport: Option<(f64, f64)>,
) -> Result<(), String> {
    docked_webview::set_bounds(
        app,
        CHILD_LABEL,
        DISPLAY_NAME,
        Bounds { x, y, width, height },
        viewport,
    )
}

pub fn set_calibre_browser_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    docked_webview::set_visible(app, CHILD_LABEL, DISPLAY_NAME, visible)
}

pub fn park_calibre_browser(app: &AppHandle, clear_page: bool) -> Result<(), String> {
    docked_webview::park(app, CHILD_LABEL, WINDOW_LABEL, DISPLAY_NAME, clear_page)
}

pub fn close_calibre_browser(app: &AppHandle) -> Result<(), String> {
    docked_webview::close(app, CHILD_LABEL, WINDOW_LABEL)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_allowlist_permits_configured_proxy_lan_and_http80_upgrade_only() {
        let cfg = CalibreConfig {
            primary_url: "https://books.example.com/".to_string(),
            lan_url: "http://192.0.2.10:8083".to_string(),
            active_endpoint: "primary".to_string(),
        };
        assert!(is_url_allowed_for_config("https://books.example.com/book/42", &cfg).is_ok());
        assert!(is_url_allowed_for_config("http://192.0.2.10:8083/read/42/epub", &cfg).is_ok());
        // Different port on LAN host is blocked
        assert!(is_url_allowed_for_config("https://192.0.2.10:443/", &cfg).is_err());
        assert!(is_url_allowed_for_config("http://192.0.2.10:9000/", &cfg).is_err());
        // Foreign host is blocked
        assert!(is_url_allowed_for_config("https://evil.example.com/", &cfg).is_err());

        // HTTP(80) -> HTTPS(443) upgrade on same host is allowed
        let upgrade_cfg = CalibreConfig {
            primary_url: "http://books.example.com/".to_string(),
            lan_url: String::new(),
            active_endpoint: "primary".to_string(),
        };
        assert!(is_url_allowed_for_config("https://books.example.com/login", &upgrade_cfg).is_ok());
    }
}
