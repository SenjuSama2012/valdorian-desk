use std::sync::Arc;

use tauri::AppHandle;
use url::{Host, Url};

use crate::docked_webview::{self, Bounds, DockedWebviewSpec};

pub(crate) const CHILD_LABEL: &str = "lyceum-research";
const WINDOW_LABEL: &str = "lyceum-research-win";
const DISPLAY_NAME: &str = "research browser";

pub fn validate_research_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL cannot be empty.".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid URL.".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("Only http:// and https:// URLs are allowed in the Research Browser.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URLs with embedded credentials are not allowed in the Research Browser.".to_string());
    }
    match parsed.host() {
        Some(Host::Domain(domain)) => {
            let lower = domain.trim_end_matches('.').to_ascii_lowercase();
            if lower.is_empty() || lower == "localhost" || lower.ends_with(".localhost") {
                return Err("Local loopback hosts are blocked in the Research Browser.".to_string());
            }
        }
        Some(Host::Ipv4(ip)) => {
            if ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_link_local()
                || ip.is_multicast()
                || ip.is_broadcast()
            {
                return Err("Local, link-local, multicast, or broadcast IPv4 addresses are blocked in the Research Browser.".to_string());
            }
        }
        Some(Host::Ipv6(ip)) => {
            let is_link_local = (ip.segments()[0] & 0xffc0) == 0xfe80;
            if ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_multicast()
                || is_link_local
                || ip.to_ipv4_mapped().is_some_and(|v4| {
                    v4.is_loopback()
                        || v4.is_unspecified()
                        || v4.is_link_local()
                        || v4.is_multicast()
                        || v4.is_broadcast()
                })
            {
                return Err("Local, link-local, multicast, or broadcast IPv6 addresses are blocked in the Research Browser.".to_string());
            }
        }
        None => {
            return Err("URL must include a valid host.".to_string());
        }
    }
    Ok(parsed)
}

#[allow(clippy::too_many_arguments)]
pub fn open_research_browser(
    app: &AppHandle,
    raw_url: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    force_window: bool,
    viewport: Option<(f64, f64)>,
) -> Result<String, String> {
    let parsed = validate_research_url(raw_url)?;
    let spec = DockedWebviewSpec {
        child_label: CHILD_LABEL,
        window_label: WINDOW_LABEL,
        window_title: "Valdorian Desk — Research",
        window_size: (1100.0, 820.0),
        url_event: "desk://research-url",
        display_name: DISPLAY_NAME,
        validate_navigation: Arc::new(|_app, target| validate_research_url(target.as_str()).is_ok()),
        on_new_window_redirect: None,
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

pub fn navigate_research_browser(app: &AppHandle, action: &str) -> Result<(), String> {
    docked_webview::navigate_action(app, CHILD_LABEL, WINDOW_LABEL, DISPLAY_NAME, action)
}

pub fn set_research_browser_bounds(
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

pub fn set_research_browser_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    docked_webview::set_visible(app, CHILD_LABEL, DISPLAY_NAME, visible)
}

pub fn park_research_browser(app: &AppHandle, clear_page: bool) -> Result<(), String> {
    docked_webview::park(app, CHILD_LABEL, WINDOW_LABEL, DISPLAY_NAME, clear_page)
}

pub fn close_research_browser(app: &AppHandle) -> Result<(), String> {
    docked_webview::close(app, CHILD_LABEL, WINDOW_LABEL)
}

#[cfg(test)]
mod tests {
    use super::validate_research_url;
    use crate::docked_webview::strip_userinfo;
    use url::Url;

    #[test]
    fn allows_public_http_and_https_urls() {
        assert!(validate_research_url("https://en.wikipedia.org/wiki/Stoicism").is_ok());
        assert!(validate_research_url("http://example.com/article?id=1").is_ok());
    }

    #[test]
    fn blocks_dangerous_schemes_and_all_loopback_hosts() {
        assert!(validate_research_url("file:///etc/passwd").is_err());
        assert!(validate_research_url("javascript:alert(1)").is_err());
        assert!(validate_research_url("http://[::ffff:127.0.0.1]:1420/").is_err());
        assert!(validate_research_url("http://[::ffff:0.0.0.0]:1420/").is_err());
        assert!(validate_research_url("http://[::ffff:255.255.255.255]/").is_err());
        assert!(validate_research_url("http://255.255.255.255/").is_err());
        assert!(validate_research_url("https://user:pass@example.com/secret").is_err());
        assert!(validate_research_url("https://user@example.com/secret").is_err());
        assert!(validate_research_url("data:text/html,<h1>x</h1>").is_err());
        assert!(validate_research_url("tauri://localhost").is_err());
        assert!(validate_research_url("http://127.0.0.1:1420/").is_err());
        assert!(validate_research_url("http://127.0.0.2:14210/mcp").is_err());
        assert!(validate_research_url("http://localhost:1420/").is_err());
        assert!(validate_research_url("http://localhost.:1420/").is_err());
        assert!(validate_research_url("http://sub.localhost:8080/").is_err());
        assert!(validate_research_url("http://169.254.169.254/latest/meta-data/").is_err());
        assert!(validate_research_url("http://[fe80::1]/").is_err());
        assert!(validate_research_url("http://[::1]:1420/").is_err());
        assert!(validate_research_url("http://0.0.0.0:1420/").is_err());
    }

    #[test]
    fn strips_userinfo_from_urls() {
        let parsed = Url::parse("https://alice:secret@example.com/path?q=1").expect("valid url");
        assert_eq!(strip_userinfo(&parsed), "https://example.com/path?q=1");
    }
}
