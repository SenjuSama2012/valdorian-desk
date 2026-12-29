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

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct UrlMetadataPreview {
    pub final_url: String,
    pub title: String,
    pub description: String,
    pub author: String,
}

const MAX_METADATA_BODY_BYTES: usize = 256 * 1024;
const MAX_METADATA_REDIRECTS: usize = 3;

fn decode_basic_html_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp..];
        if let Some(semi) = after.find(';').filter(|&i| i <= 12) {
            let ent = &after[1..semi];
            let decoded: Option<char> = match ent {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" | "#39" => Some('\''),
                "nbsp" => Some(' '),
                _ if ent.starts_with("#x") || ent.starts_with("#X") => {
                    u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32)
                }
                _ if ent.starts_with('#') => ent[1..].parse::<u32>().ok().and_then(char::from_u32),
                _ => None,
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &after[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &after[1..];
    }
    out.push_str(rest);
    out
}

fn clean_meta_text(raw: &str, max_chars: usize) -> String {
    let decoded = decode_basic_html_entities(raw);
    decoded
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max_chars)
        .collect()
}

fn extract_tag_attr(tag: &str, attr_name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let needle = format!("{attr_name}=");
    let mut search_from = 0;
    while let Some(rel) = lower[search_from..].find(&needle) {
        let idx = search_from + rel;
        let prev_ok = idx == 0
            || lower.as_bytes()[idx - 1].is_ascii_whitespace();
        if prev_ok {
            let val_start = idx + needle.len();
            let tail = &tag[val_start..];
            if let Some(first) = tail.chars().next() {
                if first == '"' || first == '\'' {
                    let inner = &tail[first.len_utf8()..];
                    if let Some(end) = inner.find(first) {
                        return Some(inner[..end].to_string());
                    }
                } else {
                    let end = tail
                        .find(|c: char| c.is_ascii_whitespace() || c == '>' || c == '/')
                        .unwrap_or(tail.len());
                    return Some(tail[..end].to_string());
                }
            }
            return None;
        }
        search_from = idx + needle.len();
    }
    None
}

pub(crate) fn extract_html_metadata(html: &str, final_url: String) -> UrlMetadataPreview {
    let lower = html.to_ascii_lowercase();
    let title = if let Some(open) = lower.find("<title") {
        if let Some(gt) = lower[open..].find('>') {
            let start = open + gt + 1;
            let end = lower[start..].find("</title>").map(|i| start + i).unwrap_or(html.len());
            clean_meta_text(&html[start..end], 300)
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    let mut description = String::new();
    let mut author = String::new();
    let mut cursor = 0;
    while let Some(rel) = lower[cursor..].find("<meta") {
        let start = cursor + rel;
        let after_meta = start + 5;
        let boundary_ok = lower
            .as_bytes()
            .get(after_meta)
            .is_some_and(|b| b.is_ascii_whitespace());
        let Some(gt_rel) = lower[start..].find('>') else {
            break;
        };
        let end = start + gt_rel + 1;
        if boundary_ok {
            let tag = &html[start..end];
            let name = extract_tag_attr(tag, "name")
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            let prop = extract_tag_attr(tag, "property")
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if let Some(content) = extract_tag_attr(tag, "content") {
                if description.is_empty() && (name == "description" || prop == "og:description") {
                    description = clean_meta_text(&content, 600);
                } else if author.is_empty() && (name == "author" || prop == "article:author") {
                    author = clean_meta_text(&content, 200);
                }
            }
        }
        cursor = end;
        if !description.is_empty() && !author.is_empty() {
            break;
        }
    }

    UrlMetadataPreview {
        final_url,
        title,
        description,
        author,
    }
}

/// Fetches HTML `<title>`, description, and author via a strict public-only SSRF-safe HTTP client:
/// - `PublicOnlyResolver` blocks all non-public IPv4/IPv6 ranges (including NAT64, 6to4, Teredo, CGNAT, ULA, RFC 1918)
/// - `redirect::Policy::none()`, `no_proxy()`, cookie-free, `8s` timeout
/// - Manual redirect loop (max 3 hops) re-validating every `Location` target
/// - Strict pre-`;` media-type allowlist (`text/html`, `application/xhtml+xml`)
/// - Streaming `256 KiB` body cap (early abort)
pub async fn fetch_url_metadata(raw_url: &str) -> Result<UrlMetadataPreview, String> {
    crate::net_guard::validate_public_http_url(raw_url)?;
    let mut current = Url::parse(raw_url.trim()).map_err(|_| "Invalid URL.".to_string())?;
    let client = crate::net_guard::build_public_only_client(std::time::Duration::from_secs(8))?;

    for hop in 0..=MAX_METADATA_REDIRECTS {
        let mut resp = client
            .get(current.clone())
            .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml")
            .send()
            .await
            .map_err(|_| "Could not reach URL (blocked or timed out).".to_string())?;

        if resp.status().is_redirection() {
            if hop == MAX_METADATA_REDIRECTS {
                return Err("Too many redirects while fetching URL metadata.".to_string());
            }
            let Some(loc_raw) = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
            else {
                return Err("Redirect response lacked a valid Location header.".to_string());
            };
            let next_url = current
                .join(loc_raw.trim())
                .map_err(|_| "Invalid redirect URL.".to_string())?;
            if current.scheme() == "https" && next_url.scheme() != "https" {
                return Err("Blocked insecure HTTPS-to-HTTP redirect.".to_string());
            }
            crate::net_guard::validate_public_http_url(next_url.as_str())?;
            current = next_url;
            continue;
        }

        if !resp.status().is_success() {
            return Err(format!("Remote server returned HTTP {}.", resp.status().as_u16()));
        }

        let media_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
            .unwrap_or_default();
        if media_type != "text/html" && media_type != "application/xhtml+xml" {
            return Err("URL did not return an HTML page.".to_string());
        }

        let mut body = Vec::new();
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|_| "Failed while reading URL response body.".to_string())?
        {
            let remaining = MAX_METADATA_BODY_BYTES.saturating_sub(body.len());
            if remaining == 0 {
                break;
            }
            let take_len = chunk.len().min(remaining);
            body.extend_from_slice(&chunk[..take_len]);
            if body.len() >= MAX_METADATA_BODY_BYTES {
                break;
            }
        }
        let html = String::from_utf8_lossy(&body);
        return Ok(extract_html_metadata(&html, current.to_string()));
    }

    Err("Could not fetch URL metadata.".to_string())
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

    #[test]
    fn public_only_url_and_ip_guards_block_private_cgnat_ula_nat64_6to4_and_teredo() {
        use crate::net_guard::{validate_public_http_url, validate_public_ip};
        use std::net::IpAddr;

        let rfc1918_a = format!("http://{}.{}.{}.{}/", 10, 0, 0, 1);
        let rfc1918_b = format!("http://{}.{}.{}.{}/", 172, 16, 0, 1);
        let rfc1918_c = format!("http://{}.{}.{}.{}/", 192, 168, 1, 1);
        let cgnat_a = format!("http://{}.{}.{}.{}/", 100, 64, 0, 1);
        for bad_url in [
            rfc1918_a.as_str(),
            rfc1918_b.as_str(),
            rfc1918_c.as_str(),
            cgnat_a.as_str(),
            "http://[fc00::1]/",
            "http://[fd00::1]/",
            "http://[64:ff9b::1]/",
            "http://[64:ff9b:1::1]/",
            "http://[2002:7f00:1::]/",
            "http://[2001:0::1]/",
            "http://[100::1]/",
            "http://[::127.0.0.1]/",
            "https://example.com./",
            "https://user:pass@example.com/",
            "https://example.com/\nfoo",
        ] {
            assert!(
                validate_public_http_url(bad_url).is_err(),
                "expected blocked non-public URL: {bad_url}"
            );
        }
        assert!(validate_public_http_url("https://example.com/article").is_ok());
        assert!(validate_public_ip("203.0.113.10".parse::<IpAddr>().expect("ip")).is_err());
        assert!(validate_public_ip("198.51.100.1".parse::<IpAddr>().expect("ip")).is_err());
        assert!(validate_public_ip("93.184.216.34".parse::<IpAddr>().expect("ip")).is_ok());
    }

    #[test]
    fn extract_html_metadata_decodes_entities_and_bounds_lengths() {
        let html = format!(
            "<html><head><title>Truth &amp; Rigor</title>\
             <meta name=\"description\" content=\"{}\">\
             <meta name=\"author\" content=\"Jane &quot;J&quot; Doe\">\
             </head><body><script>evil()</script></body></html>",
            "x".repeat(700)
        );
        let meta = super::extract_html_metadata(&html, "https://example.com/post".to_string());
        assert_eq!(meta.title, "Truth & Rigor");
        assert_eq!(meta.author, "Jane \"J\" Doe");
        assert_eq!(meta.description.chars().count(), 600);
    }
}
