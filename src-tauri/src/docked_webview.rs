//! Shared Tauri v2 docked child-webview & companion-window lifecycle seam.
//! Enforces live navigation validation, `NewWindowResponse::Deny` (with optional allowlisted
//! in-place navigation), `strip_userinfo` before every IPC URL event, and zero Tauri IPC
//! capabilities on external content.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use serde::Serialize;
use tauri::{
    webview::NewWindowResponse, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager,
    WebviewBuilder, WebviewUrl, WebviewWindowBuilder,
};
use url::Url;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Bounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WebviewUrlPayload {
    url: String,
}

#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WebviewCrashLoopPayload {
    slot: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DockedWebviewErrorPayload {
    slot: String,
    message: String,
}

const DOCKED_SLOT_ALLOWLIST: &[&str] = &["lyceum-research", "library-calibre"];

static APP_EXITING: AtomicBool = AtomicBool::new(false);

pub(crate) fn set_app_exiting(exiting: bool) {
    APP_EXITING.store(exiting, Ordering::Release);
}

fn is_app_exiting() -> bool {
    APP_EXITING.load(Ordering::Acquire)
}

pub(crate) fn should_record_termination(app_exiting: bool, slot_closing: bool) -> bool {
    !app_exiting && !slot_closing
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct CachedNormalizedRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl CachedNormalizedRect {
    pub(crate) fn from_bounds(bounds: Bounds) -> Self {
        Self {
            x: bounds.x.round() as i32,
            y: bounds.y.round() as i32,
            width: bounds.width.round() as i32,
            height: bounds.height.round() as i32,
        }
    }
}

#[derive(Debug, Default)]
pub(crate) struct DockedWebviewState {
    visibility: HashMap<String, bool>,
    last_bounds: HashMap<String, CachedNormalizedRect>,
    closing_labels: HashSet<String>,
}

impl DockedWebviewState {
    pub(crate) fn set_visible(&mut self, slot: &str, visible: bool) {
        self.visibility.insert(slot.to_string(), visible);
        if !visible {
            self.last_bounds.remove(slot);
        }
    }

    pub(crate) fn is_visible(&self, slot: &str) -> bool {
        self.visibility.get(slot).copied().unwrap_or(false)
    }

    pub(crate) fn should_apply_bounds(&mut self, slot: &str, bounds: Bounds) -> bool {
        let visible = self.is_visible(slot);
        let next = CachedNormalizedRect::from_bounds(bounds);
        if visible && self.last_bounds.get(slot).copied() == Some(next) {
            return false;
        }
        self.last_bounds.insert(slot.to_string(), next);
        true
    }

    pub(crate) fn clear_bounds(&mut self, slot: &str) {
        self.last_bounds.remove(slot);
    }

    pub(crate) fn remove(&mut self, slot: &str) {
        self.visibility.remove(slot);
        self.last_bounds.remove(slot);
    }

    pub(crate) fn set_closing(&mut self, label: &str, closing: bool) {
        if closing {
            self.closing_labels.insert(label.to_string());
        } else {
            self.closing_labels.remove(label);
        }
    }

    pub(crate) fn is_closing(&self, label: &str) -> bool {
        self.closing_labels.contains(label)
    }
}

pub(crate) fn mark_slot_closing(label: &str, closing: bool) {
    let mut state = docked_visibility_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.set_closing(label, closing);
}

fn is_slot_closing(label: &str) -> bool {
    let state = docked_visibility_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.is_closing(label)
}

fn docked_visibility_state() -> &'static Mutex<DockedWebviewState> {
    static STATE: OnceLock<Mutex<DockedWebviewState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(DockedWebviewState::default()))
}

fn set_tracked_visibility(slot: &str, visible: bool) {
    let mut state = docked_visibility_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.set_visible(slot, visible);
}

fn is_tracked_visible(slot: &str) -> bool {
    let state = docked_visibility_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.is_visible(slot)
}

fn clear_tracked_visibility(slot: &str) {
    let mut state = docked_visibility_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.remove(slot);
}

fn should_apply_tracked_bounds(slot: &str, bounds: Bounds) -> bool {
    let mut state = docked_visibility_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.should_apply_bounds(slot, bounds)
}

fn clear_tracked_bounds(slot: &str) {
    let mut state = docked_visibility_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.clear_bounds(slot);
}

pub(crate) type NavigationValidator = Arc<dyn Fn(&AppHandle, &Url) -> bool + Send + Sync>;
pub(crate) type NewWindowRedirect = Arc<dyn Fn(&AppHandle, &Url) -> Option<Url> + Send + Sync>;

pub(crate) struct DockedWebviewSpec {
    pub child_label: &'static str,
    pub window_label: &'static str,
    pub window_title: &'static str,
    pub window_size: (f64, f64),
    pub url_event: &'static str,
    pub display_name: &'static str,
    pub validate_navigation: NavigationValidator,
    pub on_new_window_redirect: Option<NewWindowRedirect>,
}

pub(crate) fn strip_userinfo(url: &Url) -> String {
    let mut cleaned = url.clone();
    let _ = cleaned.set_username("");
    let _ = cleaned.set_password(None);
    cleaned.as_str().to_string()
}

pub(crate) fn redact_url_for_log(url: &Url) -> String {
    let mut cleaned = url.clone();
    let _ = cleaned.set_username("");
    let _ = cleaned.set_password(None);
    cleaned.set_query(None);
    cleaned.set_fragment(None);
    cleaned.as_str().to_string()
}

fn redact_urls_in_message(message: &str) -> String {
    let mut out = String::with_capacity(message.len());
    for (idx, token) in message.split_whitespace().enumerate() {
        if idx > 0 {
            out.push(' ');
        }
        let trimmed = token.trim_start_matches(|c: char| {
            matches!(c, '(' | '[' | '<' | '"' | '\'')
        });
        let candidate = trimmed.trim_end_matches(|c: char| {
            matches!(c, ')' | ']' | '>' | '"' | '\'' | ',' | ';' | '.')
        });
        if candidate.starts_with("http://") || candidate.starts_with("https://") {
            if let Ok(parsed) = Url::parse(candidate) {
                let redacted = redact_url_for_log(&parsed);
                out.push_str(&token.replace(candidate, &redacted));
                continue;
            }
        }
        out.push_str(token);
    }
    out
}

pub(crate) fn emit_docked_webview_error(app: &AppHandle, slot: &str, message: &str) {
    let redacted = redact_urls_in_message(message);
    if let Some(diag) = app.try_state::<crate::diagnostics::DiagnosticsLog>() {
        diag.record("ERROR", "webview", &format!("{slot}: {redacted}"));
    }
    let is_unlocked = app
        .try_state::<Arc<crate::auth::AppLockState>>()
        .is_some_and(|l| !l.is_locked());
    if is_unlocked {
        let _ = app.emit_to(
            "main",
            "desk://docked-webview-error",
            DockedWebviewErrorPayload {
                slot: slot.to_string(),
                message: redacted,
            },
        );
    }
}

pub(crate) fn validate_docked_external_url(slot: &str, raw_url: &str) -> Result<String, String> {
    if !DOCKED_SLOT_ALLOWLIST.contains(&slot) {
        return Err("Unsupported docked webview slot.".to_string());
    }
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err("URL must not be empty.".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid URL.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http and https URLs are allowed.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URLs with embedded credentials are not allowed.".to_string());
    }
    if parsed.host_str().is_none() {
        return Err("URL must include a host.".to_string());
    }
    Ok(strip_userinfo(&parsed))
}

pub(crate) fn is_allowed_park_url(target: &Url) -> bool {
    target.as_str() == "about:blank"
}

pub(crate) fn should_navigate_existing(current: Option<&Url>, target: &Url) -> bool {
    !current.is_some_and(|u| u.as_str() == target.as_str())
}

fn emit_url_if_unlocked(app: &AppHandle, url_event: &str, url: &Url) {
    if app
        .try_state::<Arc<crate::auth::AppLockState>>()
        .is_some_and(|l| !l.is_locked())
    {
        let _ = app.emit(
            url_event,
            WebviewUrlPayload {
                url: strip_userinfo(url),
            },
        );
    }
}

pub(crate) fn valid_bounds(bounds: Bounds) -> bool {
    bounds.x.is_finite()
        && bounds.y.is_finite()
        && bounds.width.is_finite()
        && bounds.height.is_finite()
        && bounds.width > 10.0
        && bounds.height > 10.0
}

pub(crate) fn calibrate_bounds(
    bounds: Bounds,
    container: Option<(f64, f64)>,
    viewport: Option<(f64, f64)>,
) -> Bounds {
    let (Some((cw, ch)), Some((vw, vh))) = (container, viewport) else {
        return bounds;
    };
    if !(cw.is_finite()
        && ch.is_finite()
        && vw.is_finite()
        && vh.is_finite()
        && cw > 10.0
        && ch > 10.0
        && vw > 10.0
        && vh > 10.0)
    {
        return bounds;
    }
    let sx = (cw / vw).clamp(0.25, 4.0);
    let sy = (ch / vh).clamp(0.25, 4.0);
    Bounds {
        x: bounds.x * sx,
        y: bounds.y * sy,
        width: bounds.width * sx,
        height: bounds.height * sy,
    }
}

pub(crate) fn clamp_bounds_to_container(
    bounds: Bounds,
    container: Option<(f64, f64)>,
) -> Option<Bounds> {
    if !valid_bounds(bounds) {
        return None;
    }
    let Some((cw, ch)) = container else {
        return Some(bounds);
    };
    if !(cw.is_finite() && ch.is_finite() && cw > 10.0 && ch > 10.0) {
        return None;
    }
    let x = bounds.x.clamp(0.0, cw);
    let y = bounds.y.clamp(0.0, ch);
    let max_w = (cw - x).max(0.0);
    let max_h = (ch - y).max(0.0);
    let clamped = Bounds {
        x,
        y,
        width: bounds.width.min(max_w),
        height: bounds.height.min(max_h),
    };
    if valid_bounds(clamped) {
        Some(clamped)
    } else {
        None
    }
}

fn scale_bounds_to_main_container(
    app: &AppHandle,
    bounds: Bounds,
    viewport: Option<(f64, f64)>,
) -> Option<Bounds> {
    if !valid_bounds(bounds) {
        return None;
    }
    let scale_factor = app
        .get_window("main")
        .and_then(|w| w.scale_factor().ok())
        .filter(|s| s.is_finite() && *s > 0.0)
        .unwrap_or(1.0);
    let container = app
        .get_window("main")
        .and_then(|main_win| {
            let phys = main_win.inner_size().ok()?;
            let logical = phys.to_logical::<f64>(scale_factor);
            Some((logical.width, logical.height))
        })
        .or_else(|| {
            app.get_webview("main").and_then(|main_wv| {
                let rect = main_wv.bounds().ok()?;
                let logical = rect.size.to_logical::<f64>(scale_factor);
                Some((logical.width, logical.height))
            })
        });
    let calibrated = calibrate_bounds(bounds, container, viewport);
    clamp_bounds_to_container(calibrated, container)
}

#[cfg(target_os = "linux")]
fn raise_and_redraw_gtk_webview(webview: &tauri::Webview) {
    use gtk::prelude::WidgetExt;
    let _ = webview.with_webview(|platform_webview| {
        let gtk_wv = platform_webview.inner();
        gtk_wv.queue_draw();
        if let Some(gdk_win) = gtk_wv.window() {
            gdk_win.raise();
        }
    });
}

#[cfg(not(target_os = "linux"))]
fn raise_and_redraw_gtk_webview(_webview: &tauri::Webview) {}

#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
struct CrashLoopTracker {
    last_reload: Option<std::time::Instant>,
    terminations: std::collections::VecDeque<std::time::Instant>,
    last_crash_loop_emit: Option<std::time::Instant>,
}

#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
impl CrashLoopTracker {
    const RELOAD_COOLDOWN: std::time::Duration = std::time::Duration::from_secs(3);
    const WINDOW: std::time::Duration = std::time::Duration::from_secs(30);
    const MAX_WINDOW_ENTRIES: usize = 8;
    const CRASH_LOOP_THRESHOLD: usize = 3;
    const EMIT_COOLDOWN: std::time::Duration = std::time::Duration::from_secs(60);

    fn new() -> Self {
        Self {
            last_reload: None,
            terminations: std::collections::VecDeque::with_capacity(Self::MAX_WINDOW_ENTRIES),
            last_crash_loop_emit: None,
        }
    }

    fn record_termination(&mut self, now: std::time::Instant) -> (bool, bool) {
        while let Some(&oldest) = self.terminations.front() {
            if now.saturating_duration_since(oldest) > Self::WINDOW {
                self.terminations.pop_front();
            } else {
                break;
            }
        }
        while self.terminations.len() >= Self::MAX_WINDOW_ENTRIES {
            self.terminations.pop_front();
        }
        self.terminations.push_back(now);

        let should_reload = self
            .last_reload
            .map(|prev| now.saturating_duration_since(prev) >= Self::RELOAD_COOLDOWN)
            .unwrap_or(true);
        if should_reload {
            self.last_reload = Some(now);
        }

        let should_emit = if self.terminations.len() >= Self::CRASH_LOOP_THRESHOLD {
            let ok = self
                .last_crash_loop_emit
                .map(|prev| now.saturating_duration_since(prev) >= Self::EMIT_COOLDOWN)
                .unwrap_or(true);
            if ok {
                self.last_crash_loop_emit = Some(now);
            }
            ok
        } else {
            false
        };

        (should_reload, should_emit)
    }
}

#[cfg(target_os = "linux")]
fn register_gtk_web_process_recovery(
    app: &AppHandle,
    gtk_wv: &webkit2gtk::WebView,
    label: &'static str,
) {
    use std::sync::Mutex;
    use webkit2gtk::WebViewExt;

    let diag_handle = app.clone();
    let tracker = Arc::new(Mutex::new(CrashLoopTracker::new()));
    gtk_wv.connect_web_process_terminated(move |wv, reason| {
        if !should_record_termination(is_app_exiting(), is_slot_closing(label)) {
            if let Some(diag) = diag_handle.try_state::<crate::diagnostics::DiagnosticsLog>() {
                diag.record(
                    "INFO",
                    "webview",
                    &format!("{label} WebKitWebProcess exited during intentional teardown ({reason:?})"),
                );
            }
            return;
        }
        if let Some(diag) = diag_handle.try_state::<crate::diagnostics::DiagnosticsLog>() {
            diag.record(
                "ERROR",
                "webview",
                &format!("{label} WebKitWebProcess terminated ({reason:?})"),
            );
        }
        let (should_reload, should_emit) = if let Ok(mut guard) = tracker.lock() {
            guard.record_termination(std::time::Instant::now())
        } else {
            (false, false)
        };
        let is_unlocked = diag_handle
            .try_state::<Arc<crate::auth::AppLockState>>()
            .is_some_and(|l| !l.is_locked());
        let prompt_recovery = (label == "main") || should_emit;
        if prompt_recovery {
            let report = crate::diagnostics::CrashReportDto {
                id: uuid::Uuid::new_v4().to_string(),
                kind: if should_emit {
                    crate::diagnostics::CrashKind::WebkitCrashLoop
                } else {
                    crate::diagnostics::CrashKind::WebkitProcessTerminated
                },
                occurred_at: crate::diagnostics::utc_stamp(),
                app_version: diag_handle.package_info().version.to_string(),
                os: std::env::consts::OS.to_string(),
                slot: Some(label.to_string()),
                reason: Some(format!("{reason:?}")),
                detail: format!("{label} WebKitWebProcess terminated ({reason:?})"),
                is_webkit_crash: true,
                prompt_recovery: true,
            };
            if let Ok(app_dir) = diag_handle.path().app_data_dir() {
                let _ = crate::diagnostics::write_crash_report(&app_dir, &report);
            }
            if is_unlocked {
                let _ = diag_handle.emit_to("main", "desk://crash-captured", &report);
            }
        }
        if should_emit && is_unlocked {
            let _ = diag_handle.emit_to(
                "main",
                "desk://webview-crash-loop",
                WebviewCrashLoopPayload { slot: label },
            );
        }
        if should_reload {
            wv.reload();
        }
    });
}

pub(crate) fn attach_web_process_recovery(
    app: &AppHandle,
    webview: &tauri::Webview,
    label: &'static str,
) {
    #[cfg(target_os = "linux")]
    {
        let handle = app.clone();
        let _ = webview.with_webview(move |platform_webview| {
            let gtk_wv = platform_webview.inner();
            register_gtk_web_process_recovery(&handle, &gtk_wv, label);
        });
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, webview, label);
    }
}

pub(crate) fn attach_window_web_process_recovery(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    label: &'static str,
) {
    #[cfg(target_os = "linux")]
    {
        let handle = app.clone();
        let _ = window.with_webview(move |platform_webview| {
            let gtk_wv = platform_webview.inner();
            register_gtk_web_process_recovery(&handle, &gtk_wv, label);
        });
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, window, label);
    }
}

pub(crate) fn normalize_bounds(bounds: Bounds) -> Bounds {
    Bounds {
        x: bounds.x.max(0.0).round(),
        y: bounds.y.max(0.0).round(),
        width: bounds.width.floor().max(11.0),
        height: bounds.height.floor().max(11.0),
    }
}

fn bounds_to_rect(bounds: Bounds) -> tauri::Rect {
    let norm = normalize_bounds(bounds);
    tauri::Rect {
        position: LogicalPosition::new(norm.x, norm.y).into(),
        size: LogicalSize::new(norm.width, norm.height).into(),
    }
}

pub(crate) fn open(
    app: &AppHandle,
    spec: &DockedWebviewSpec,
    parsed: Url,
    bounds: Bounds,
    viewport: Option<(f64, f64)>,
    force_window: bool,
) -> Result<String, String> {
    emit_url_if_unlocked(app, spec.url_event, &parsed);

    if force_window {
        if let Some(existing_child) = app.get_webview(spec.child_label) {
            let _ = existing_child.hide();
        }
        set_tracked_visibility(spec.child_label, false);
    } else {
        if let Some(existing) = app.get_webview(spec.child_label) {
            if let Some(calibrated) = scale_bounds_to_main_container(app, bounds, viewport) {
                let _ = existing.set_bounds(bounds_to_rect(calibrated));
                let _ = existing.show();
                set_tracked_visibility(spec.child_label, true);
                raise_and_redraw_gtk_webview(&existing);
            }
            let current_url = existing.url().ok();
            if should_navigate_existing(current_url.as_ref(), &parsed) {
                if let Err(err) = existing.navigate(parsed) {
                    emit_docked_webview_error(
                        app,
                        spec.child_label,
                        &format!("Could not navigate {}: {err}", spec.display_name),
                    );
                    return Err(format!("Could not navigate {}.", spec.display_name));
                }
            }
            if let Some(stale_win) = app.get_webview_window(spec.window_label) {
                mark_slot_closing(spec.window_label, true);
                let _ = stale_win.close();
            }
            return Ok("embedded".to_string());
        }

        if let Some(calibrated) = scale_bounds_to_main_container(app, bounds, viewport) {
            if let Some(main_win) = app.get_window("main") {
                let norm = normalize_bounds(calibrated);
                let nav_handle = app.clone();
                let validate = Arc::clone(&spec.validate_navigation);
                let url_event = spec.url_event;
                let new_win_handle = app.clone();
                let redirect = spec.on_new_window_redirect.clone();
                let child_label = spec.child_label;
                let builder =
                    WebviewBuilder::new(spec.child_label, WebviewUrl::External(parsed.clone()))
                        .on_navigation(move |target| {
                            if is_allowed_park_url(target) {
                                return true;
                            }
                            let ok = validate(&nav_handle, target);
                            if ok {
                                emit_url_if_unlocked(&nav_handle, url_event, target);
                            }
                            ok
                        })
                        .on_new_window(move |target, _| {
                            if let Some(ref check_redirect) = redirect {
                                if let Some(allowed_url) = check_redirect(&new_win_handle, &target) {
                                    if let Some(wv) = new_win_handle.get_webview(child_label) {
                                        let _ = wv.navigate(allowed_url);
                                    }
                                }
                            }
                            NewWindowResponse::Deny
                        });
                match main_win.add_child(
                    builder,
                    LogicalPosition::new(norm.x, norm.y),
                    LogicalSize::new(norm.width, norm.height),
                ) {
                    Ok(child_wv) => {
                        let _ = child_wv.show();
                        set_tracked_visibility(spec.child_label, true);
                        mark_slot_closing(spec.child_label, false);
                        attach_web_process_recovery(app, &child_wv, spec.child_label);
                        raise_and_redraw_gtk_webview(&child_wv);
                        if let Some(stale_win) = app.get_webview_window(spec.window_label) {
                            mark_slot_closing(spec.window_label, true);
                            let _ = stale_win.close();
                        }
                        return Ok("embedded".to_string());
                    }
                    Err(err) => {
                        emit_docked_webview_error(
                            app,
                            spec.child_label,
                            &format!("Could not create embedded {} view: {err}", spec.display_name),
                        );
                    }
                }
            }
        }
    }

    if let Some(existing_win) = app.get_webview_window(spec.window_label) {
        let _ = existing_win.show();
        let _ = existing_win.set_focus();
        if let Err(err) = existing_win.navigate(parsed) {
            emit_docked_webview_error(
                app,
                spec.child_label,
                &format!("Could not navigate {} window: {err}", spec.display_name),
            );
            return Err(format!("Could not navigate {} window.", spec.display_name));
        }
        return Ok("window".to_string());
    }

    let nav_handle = app.clone();
    let validate = Arc::clone(&spec.validate_navigation);
    let url_event = spec.url_event;
    let new_win_handle = app.clone();
    let redirect = spec.on_new_window_redirect.clone();
    let window_label = spec.window_label;
    let win = match WebviewWindowBuilder::new(app, spec.window_label, WebviewUrl::External(parsed))
        .title(spec.window_title)
        .inner_size(spec.window_size.0, spec.window_size.1)
        .on_navigation(move |target| {
            if is_allowed_park_url(target) {
                return true;
            }
            let ok = validate(&nav_handle, target);
            if ok {
                emit_url_if_unlocked(&nav_handle, url_event, target);
            }
            ok
        })
        .on_new_window(move |target, _| {
            if let Some(ref check_redirect) = redirect {
                if let Some(allowed_url) = check_redirect(&new_win_handle, &target) {
                    if let Some(win) = new_win_handle.get_webview_window(window_label) {
                        let _ = win.navigate(allowed_url);
                    }
                }
            }
            NewWindowResponse::Deny
        })
        .build()
    {
        Ok(win) => win,
        Err(err) => {
            emit_docked_webview_error(
                app,
                spec.child_label,
                &format!("Could not open {} window: {err}", spec.display_name),
            );
            return Err(format!("Could not open {} window.", spec.display_name));
        }
    };
    mark_slot_closing(spec.window_label, false);
    attach_window_web_process_recovery(app, &win, spec.window_label);
    Ok("window".to_string())
}

pub(crate) fn validate_nav_action(action: &str) -> Result<&'static str, String> {
    match action {
        "back" => Ok("back"),
        "forward" => Ok("forward"),
        "reload" => Ok("reload"),
        _ => Err("Unsupported browser navigation action.".to_string()),
    }
}

pub(crate) fn navigate_action(
    app: &AppHandle,
    child_label: &str,
    window_label: &str,
    display_name: &str,
    action: &str,
) -> Result<(), String> {
    let kind = validate_nav_action(action)?;
    if let Some(webview) = app.get_webview(child_label) {
        return match kind {
            "reload" => webview
                .reload()
                .map_err(|_| format!("Could not reload {display_name}.")),
            "back" => {
                #[cfg(target_os = "linux")]
                {
                    use webkit2gtk::WebViewExt;
                    webview
                        .with_webview(|wv| wv.inner().go_back())
                        .map_err(|_| format!("Could not navigate {display_name} back."))
                }
                #[cfg(not(target_os = "linux"))]
                {
                    webview
                        .eval("window.history.back()")
                        .map_err(|_| format!("Could not navigate {display_name} back."))
                }
            }
            "forward" => {
                #[cfg(target_os = "linux")]
                {
                    use webkit2gtk::WebViewExt;
                    webview
                        .with_webview(|wv| wv.inner().go_forward())
                        .map_err(|_| format!("Could not navigate {display_name} forward."))
                }
                #[cfg(not(target_os = "linux"))]
                {
                    webview
                        .eval("window.history.forward()")
                        .map_err(|_| format!("Could not navigate {display_name} forward."))
                }
            }
            _ => Err("Unsupported browser navigation action.".to_string()),
        };
    }

    if let Some(win) = app.get_webview_window(window_label) {
        return match kind {
            "reload" => win
                .reload()
                .map_err(|_| format!("Could not reload {display_name} window.")),
            "back" => {
                #[cfg(target_os = "linux")]
                {
                    use webkit2gtk::WebViewExt;
                    win.with_webview(|wv| wv.inner().go_back())
                        .map_err(|_| format!("Could not navigate {display_name} window back."))
                }
                #[cfg(not(target_os = "linux"))]
                {
                    win.eval("window.history.back()")
                        .map_err(|_| format!("Could not navigate {display_name} window back."))
                }
            }
            "forward" => {
                #[cfg(target_os = "linux")]
                {
                    use webkit2gtk::WebViewExt;
                    win.with_webview(|wv| wv.inner().go_forward())
                        .map_err(|_| format!("Could not navigate {display_name} window forward."))
                }
                #[cfg(not(target_os = "linux"))]
                {
                    win.eval("window.history.forward()")
                        .map_err(|_| format!("Could not navigate {display_name} window forward."))
                }
            }
            _ => Err("Unsupported browser navigation action.".to_string()),
        };
    }

    Ok(())
}

pub(crate) fn set_bounds(
    app: &AppHandle,
    child_label: &str,
    display_name: &str,
    bounds: Bounds,
    viewport: Option<(f64, f64)>,
) -> Result<(), String> {
    let Some(webview) = app.get_webview(child_label) else {
        return Ok(());
    };
    let Some(calibrated) = scale_bounds_to_main_container(app, bounds, viewport) else {
        clear_tracked_bounds(child_label);
        let _ = webview.hide();
        return Ok(());
    };
    if !should_apply_tracked_bounds(child_label, calibrated) {
        return Ok(());
    }
    webview
        .set_bounds(bounds_to_rect(calibrated))
        .map_err(|_| format!("Could not update {display_name} bounds."))?;
    if is_tracked_visible(child_label) {
        let _ = webview.show();
        raise_and_redraw_gtk_webview(&webview);
    }
    Ok(())
}

pub(crate) fn set_visible(
    app: &AppHandle,
    child_label: &str,
    display_name: &str,
    visible: bool,
) -> Result<(), String> {
    set_tracked_visibility(child_label, visible);
    let Some(webview) = app.get_webview(child_label) else {
        return Ok(());
    };
    if visible {
        webview
            .show()
            .map_err(|_| format!("Could not show {display_name}."))?;
        raise_and_redraw_gtk_webview(&webview);
        Ok(())
    } else {
        webview
            .hide()
            .map_err(|_| format!("Could not hide {display_name}."))
    }
}

pub fn park(
    app: &AppHandle,
    child_label: &str,
    window_label: &str,
    display_name: &str,
    clear_page: bool,
) -> Result<(), String> {
    set_tracked_visibility(child_label, false);
    if clear_page {
        if let Some(win) = app.get_webview_window(window_label) {
            mark_slot_closing(window_label, true);
            let _ = win.close();
        }
        if let Some(webview) = app.get_webview(child_label) {
            if let Ok(blank) = Url::parse("about:blank") {
                let _ = webview.navigate(blank);
            }
            webview
                .hide()
                .map_err(|_| format!("Could not park {display_name}."))?;
        }
    } else if let Some(webview) = app.get_webview(child_label) {
        webview
            .hide()
            .map_err(|_| format!("Could not park {display_name}."))?;
    }
    Ok(())
}

pub(crate) fn close(app: &AppHandle, child_label: &str, window_label: &str) -> Result<(), String> {
    clear_tracked_visibility(child_label);
    if let Some(webview) = app.get_webview(child_label) {
        mark_slot_closing(child_label, true);
        let _ = webview.close();
    }
    if let Some(win) = app.get_webview_window(window_label) {
        mark_slot_closing(window_label, true);
        let _ = win.close();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        calibrate_bounds, normalize_bounds, strip_userinfo, valid_bounds, validate_nav_action,
        Bounds,
    };
    use url::Url;

    #[test]
    fn calibrate_bounds_handles_identity_fractional_scales_invalid_and_clamp() {
        let raw = Bounds {
            x: 100.0,
            y: 40.0,
            width: 800.0,
            height: 600.0,
        };
        // 1.0x identity
        assert_eq!(
            calibrate_bounds(raw, Some((1920.0, 1080.0)), Some((1920.0, 1080.0))),
            raw
        );
        // 1.25x Hyprland fractional scale (cw = 1920, vw = 1536)
        assert_eq!(
            calibrate_bounds(raw, Some((1920.0, 1080.0)), Some((1536.0, 864.0))),
            Bounds {
                x: 125.0,
                y: 50.0,
                width: 1000.0,
                height: 750.0,
            }
        );
        // 1.5x fractional scale
        assert_eq!(
            calibrate_bounds(raw, Some((1920.0, 1080.0)), Some((1280.0, 720.0))),
            Bounds {
                x: 150.0,
                y: 60.0,
                width: 1200.0,
                height: 900.0,
            }
        );
        // Invalid / NaN / zero viewport falls back to identity
        assert_eq!(calibrate_bounds(raw, None, Some((1536.0, 864.0))), raw);
        assert_eq!(calibrate_bounds(raw, Some((1920.0, 1080.0)), None), raw);
        assert_eq!(
            calibrate_bounds(raw, Some((1920.0, 1080.0)), Some((0.0, 864.0))),
            raw
        );
        assert_eq!(
            calibrate_bounds(raw, Some((1920.0, 1080.0)), Some((f64::NAN, 864.0))),
            raw
        );
        // Extreme ratio clamps to [0.25, 4.0]
        assert_eq!(
            calibrate_bounds(raw, Some((10000.0, 10000.0)), Some((100.0, 100.0))),
            Bounds {
                x: 400.0,
                y: 160.0,
                width: 3200.0,
                height: 2400.0,
            }
        );
        assert_eq!(
            calibrate_bounds(raw, Some((100.0, 100.0)), Some((10000.0, 10000.0))),
            Bounds {
                x: 25.0,
                y: 10.0,
                width: 200.0,
                height: 150.0,
            }
        );
    }

    #[test]
    fn strip_userinfo_removes_credentials_and_keeps_path_and_query() {
        let parsed = Url::parse("https://alice:secret@example.com/path?q=1").expect("valid url");
        assert_eq!(strip_userinfo(&parsed), "https://example.com/path?q=1");
    }

    #[test]
    fn valid_bounds_rejects_non_finite_and_tiny_rects() {
        assert!(valid_bounds(Bounds {
            x: 10.0,
            y: 20.0,
            width: 400.0,
            height: 300.0,
        }));
        assert!(!valid_bounds(Bounds {
            x: f64::NAN,
            y: 0.0,
            width: 400.0,
            height: 300.0,
        }));
        assert!(!valid_bounds(Bounds {
            x: 0.0,
            y: 0.0,
            width: 10.0,
            height: 300.0,
        }));
    }

    #[test]
    fn normalize_bounds_clamps_negative_origin_and_rounds_logical_coords() {
        assert_eq!(
            normalize_bounds(Bounds {
                x: -4.2,
                y: 12.6,
                width: 420.9,
                height: 10.4,
            }),
            Bounds {
                x: 0.0,
                y: 13.0,
                width: 420.0,
                height: 11.0,
            }
        );
    }

    #[test]
    fn validate_nav_action_enforces_strict_allowlist() {
        assert_eq!(validate_nav_action("back").expect("back"), "back");
        assert_eq!(validate_nav_action("forward").expect("forward"), "forward");
        assert_eq!(validate_nav_action("reload").expect("reload"), "reload");
        assert!(validate_nav_action("eval").is_err());
        assert!(validate_nav_action("javascript:alert(1)").is_err());
        assert!(validate_nav_action("").is_err());
    }

    #[test]
    fn crash_loop_tracker_triggers_at_three_in_30s_and_throttles_60s() {
        use std::time::{Duration, Instant};

        let mut tracker = super::CrashLoopTracker::new();
        let t0 = Instant::now();

        let (reload1, emit1) = tracker.record_termination(t0);
        assert!(reload1);
        assert!(!emit1);

        let (reload2, emit2) = tracker.record_termination(t0 + Duration::from_secs(5));
        assert!(reload2);
        assert!(!emit2);

        // Third within 30s triggers crash-loop emit
        let (reload3, emit3) = tracker.record_termination(t0 + Duration::from_secs(10));
        assert!(reload3);
        assert!(emit3);

        // Fourth 5s later is throttled (< 60s since last emit)
        let (_, emit4) = tracker.record_termination(t0 + Duration::from_secs(15));
        assert!(!emit4);

        // After 60s cooldown, 3 more crashes in 30s emit again
        let t_later = t0 + Duration::from_secs(75);
        assert!(!tracker.record_termination(t_later).1);
        assert!(!tracker.record_termination(t_later + Duration::from_secs(4)).1);
        assert!(tracker.record_termination(t_later + Duration::from_secs(8)).1);
    }

    #[test]
    fn warm_pool_allows_exact_about_blank_only_and_skips_same_url_navigation() {
        let blank = Url::parse("about:blank").expect("about:blank");
        let srcdoc = Url::parse("about:srcdoc").expect("about:srcdoc");
        let blank_hash = Url::parse("about:blank#x").expect("about:blank#x");
        let blank_query = Url::parse("about:blank?a=1").expect("about:blank?a=1");
        let page_a = Url::parse("https://docs.example.test/guide").expect("page a");
        let page_b = Url::parse("https://docs.example.test/api").expect("page b");

        assert!(super::is_allowed_park_url(&blank));
        assert!(!super::is_allowed_park_url(&srcdoc));
        assert!(!super::is_allowed_park_url(&blank_hash));
        assert!(!super::is_allowed_park_url(&blank_query));
        assert!(!super::is_allowed_park_url(&page_a));

        assert!(!super::should_navigate_existing(Some(&page_a), &page_a));
        assert!(super::should_navigate_existing(Some(&page_a), &page_b));
        assert!(super::should_navigate_existing(Some(&blank), &page_a));
        assert!(super::should_navigate_existing(None, &page_a));
    }

    #[test]
    fn docked_webview_state_tracks_visibility_per_slot_and_clears_on_remove() {
        let mut state = super::DockedWebviewState::default();
        assert!(!state.is_visible("lyceum-research"));
        assert!(!state.is_visible("library-calibre"));

        state.set_visible("lyceum-research", true);
        assert!(state.is_visible("lyceum-research"));
        assert!(!state.is_visible("library-calibre"));

        // Occlusion hides one slot without affecting another
        state.set_visible("library-calibre", true);
        state.set_visible("lyceum-research", false);
        assert!(!state.is_visible("lyceum-research"));
        assert!(state.is_visible("library-calibre"));

        // Closing removes the slot entry
        state.remove("library-calibre");
        assert!(!state.is_visible("library-calibre"));
    }

    #[test]
    fn clamp_bounds_to_container_skips_zero_size_and_clamps_to_logical_inner_size() {
        // Zero-size input rect is skipped
        assert_eq!(
            super::clamp_bounds_to_container(
                Bounds {
                    x: 0.0,
                    y: 0.0,
                    width: 0.0,
                    height: 0.0,
                },
                Some((1280.0, 720.0)),
            ),
            None
        );

        // Zero-size container (e.g. minimized Windows window) is skipped
        assert_eq!(
            super::clamp_bounds_to_container(
                Bounds {
                    x: 100.0,
                    y: 40.0,
                    width: 800.0,
                    height: 600.0,
                },
                Some((0.0, 0.0)),
            ),
            None
        );

        // Overflowing bounds at fractional DPI scale clamp cleanly to logical inner size
        assert_eq!(
            super::clamp_bounds_to_container(
                Bounds {
                    x: 240.0,
                    y: 48.0,
                    width: 1100.0,
                    height: 700.0,
                },
                Some((1280.0, 720.0)),
            ),
            Some(Bounds {
                x: 240.0,
                y: 48.0,
                width: 1040.0,
                height: 672.0,
            })
        );

        // Out-of-bounds origin that collapses width below threshold is skipped
        assert_eq!(
            super::clamp_bounds_to_container(
                Bounds {
                    x: 1275.0,
                    y: 48.0,
                    width: 400.0,
                    height: 300.0,
                },
                Some((1280.0, 720.0)),
            ),
            None
        );
    }

    #[test]
    fn validate_docked_external_url_enforces_slot_scheme_and_no_userinfo() {
        assert_eq!(
            super::validate_docked_external_url(
                "lyceum-research",
                "https://docs.example.test/guide?q=1#top"
            )
            .expect("valid https url"),
            "https://docs.example.test/guide?q=1#top"
        );
        assert_eq!(
            super::validate_docked_external_url(
                "library-calibre",
                "http://calibre.example.test:8080/books"
            )
            .expect("valid http url"),
            "http://calibre.example.test:8080/books"
        );

        // Disallowed slot
        assert!(
            super::validate_docked_external_url("main", "https://docs.example.test/").is_err()
        );
        assert!(
            super::validate_docked_external_url("unknown-slot", "https://docs.example.test/")
                .is_err()
        );

        // Disallowed schemes
        assert!(
            super::validate_docked_external_url("lyceum-research", "javascript:alert(1)").is_err()
        );
        assert!(
            super::validate_docked_external_url("lyceum-research", "file:///etc/passwd").is_err()
        );
        assert!(super::validate_docked_external_url("lyceum-research", "about:blank").is_err());

        // Embedded userinfo rejected
        assert!(super::validate_docked_external_url(
            "lyceum-research",
            "https://alice:secret@docs.example.test/private"
        )
        .is_err());
        assert!(super::validate_docked_external_url(
            "library-calibre",
            "https://alice@calibre.example.test/"
        )
        .is_err());
    }

    #[test]
    fn redact_urls_in_message_strips_userinfo_query_and_fragment() {
        let msg = "Failed to open (https://alice:secret@docs.example.test/path?token=xyz#frag).";
        assert_eq!(
            super::redact_urls_in_message(msg),
            "Failed to open (https://docs.example.test/path)."
        );
    }

    #[test]
    fn should_record_termination_suppresses_when_exiting_or_slot_closing() {
        assert!(super::should_record_termination(false, false));
        assert!(!super::should_record_termination(true, false));
        assert!(!super::should_record_termination(false, true));
        assert!(!super::should_record_termination(true, true));
    }

    #[test]
    fn docked_webview_state_deduplicates_normalized_bounds_and_invalidates_on_hide_clear_remove() {
        let mut state = super::DockedWebviewState::default();
        let rect_a = Bounds {
            x: 240.0,
            y: 48.0,
            width: 800.0,
            height: 600.0,
        };
        let rect_a_subpx = Bounds {
            x: 240.2,
            y: 47.8,
            width: 800.1,
            height: 599.9,
        };
        let rect_b = Bounds {
            x: 240.0,
            y: 48.0,
            width: 820.0,
            height: 600.0,
        };

        // Not visible yet: always applies and records normalized rect.
        assert!(state.should_apply_bounds("lyceum-research", rect_a));
        state.set_visible("lyceum-research", true);
        // Same normalized integer rect while visible: skipped!
        assert!(!state.should_apply_bounds("lyceum-research", rect_a_subpx));
        // Changed rect while visible: applied.
        assert!(state.should_apply_bounds("lyceum-research", rect_b));
        assert!(!state.should_apply_bounds("lyceum-research", rect_b));

        // Hiding invalidates cached bounds so re-showing reapplies even with same rect.
        state.set_visible("lyceum-research", false);
        assert!(state.should_apply_bounds("lyceum-research", rect_b));
        state.set_visible("lyceum-research", true);
        assert!(!state.should_apply_bounds("lyceum-research", rect_b));

        // Explicit clear_bounds invalidates cached bounds.
        state.clear_bounds("lyceum-research");
        assert!(state.should_apply_bounds("lyceum-research", rect_b));

        // Removing slot clears both visibility and cached bounds.
        state.remove("lyceum-research");
        assert!(!state.is_visible("lyceum-research"));
        assert!(state.should_apply_bounds("lyceum-research", rect_b));
    }
}
