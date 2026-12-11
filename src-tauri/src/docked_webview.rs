//! Shared Tauri v2 docked child-webview & companion-window lifecycle seam.
//! Enforces live navigation validation, `NewWindowResponse::Deny` (with optional allowlisted
//! in-place navigation), `strip_userinfo` before every IPC URL event, and zero Tauri IPC
//! capabilities on external content.

use std::sync::Arc;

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

fn scale_bounds_to_main_container(
    app: &AppHandle,
    bounds: Bounds,
    viewport: Option<(f64, f64)>,
) -> Bounds {
    let container = app.get_webview("main").and_then(|main_wv| {
        let rect = main_wv.bounds().ok()?;
        let scale_factor = app
            .get_window("main")
            .and_then(|w| w.scale_factor().ok())
            .filter(|s| s.is_finite() && *s > 0.0)
            .unwrap_or(1.0);
        let logical = rect.size.to_logical::<f64>(scale_factor);
        Some((logical.width, logical.height))
    });
    calibrate_bounds(bounds, container, viewport)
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
    let last_reload = Arc::new(Mutex::new(Option::<std::time::Instant>::None));
    gtk_wv.connect_web_process_terminated(move |wv, reason| {
        diag_handle.state::<crate::diagnostics::DiagnosticsLog>().record(
            "ERROR",
            "webview",
            &format!("{label} WebKitWebProcess terminated ({reason:?})"),
        );
        let should_reload = if let Ok(mut guard) = last_reload.lock() {
            let now = std::time::Instant::now();
            let ok = guard
                .map(|prev| now.duration_since(prev) >= std::time::Duration::from_secs(3))
                .unwrap_or(true);
            if ok {
                *guard = Some(now);
            }
            ok
        } else {
            false
        };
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
    let _ = app.emit(
        spec.url_event,
        WebviewUrlPayload {
            url: strip_userinfo(&parsed),
        },
    );

    if force_window {
        if let Some(existing_child) = app.get_webview(spec.child_label) {
            let _ = existing_child.close();
        }
    } else {
        if let Some(existing) = app.get_webview(spec.child_label) {
            if valid_bounds(bounds) {
                let calibrated = scale_bounds_to_main_container(app, bounds, viewport);
                let _ = existing.set_bounds(bounds_to_rect(calibrated));
                let _ = existing.show();
            }
            existing
                .navigate(parsed)
                .map_err(|_| format!("Could not navigate {}.", spec.display_name))?;
            if let Some(stale_win) = app.get_webview_window(spec.window_label) {
                let _ = stale_win.close();
            }
            return Ok("embedded".to_string());
        }

        if valid_bounds(bounds) {
            if let Some(main_win) = app.get_window("main") {
                let calibrated = scale_bounds_to_main_container(app, bounds, viewport);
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
                            let ok = validate(&nav_handle, target);
                            if ok {
                                let _ = nav_handle.emit(
                                    url_event,
                                    WebviewUrlPayload {
                                        url: strip_userinfo(target),
                                    },
                                );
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
                if let Ok(child_wv) = main_win.add_child(
                    builder,
                    LogicalPosition::new(norm.x, norm.y),
                    LogicalSize::new(norm.width, norm.height),
                ) {
                    attach_web_process_recovery(app, &child_wv, spec.child_label);
                    if let Some(stale_win) = app.get_webview_window(spec.window_label) {
                        let _ = stale_win.close();
                    }
                    return Ok("embedded".to_string());
                }
            }
        }
    }

    if let Some(existing_win) = app.get_webview_window(spec.window_label) {
        let _ = existing_win.show();
        let _ = existing_win.set_focus();
        existing_win
            .navigate(parsed)
            .map_err(|_| format!("Could not navigate {} window.", spec.display_name))?;
        return Ok("window".to_string());
    }

    let nav_handle = app.clone();
    let validate = Arc::clone(&spec.validate_navigation);
    let url_event = spec.url_event;
    let new_win_handle = app.clone();
    let redirect = spec.on_new_window_redirect.clone();
    let window_label = spec.window_label;
    let win = WebviewWindowBuilder::new(app, spec.window_label, WebviewUrl::External(parsed))
        .title(spec.window_title)
        .inner_size(spec.window_size.0, spec.window_size.1)
        .on_navigation(move |target| {
            let ok = validate(&nav_handle, target);
            if ok {
                let _ = nav_handle.emit(
                    url_event,
                    WebviewUrlPayload {
                        url: strip_userinfo(target),
                    },
                );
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
        .map_err(|_| format!("Could not open {} window.", spec.display_name))?;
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
    if !valid_bounds(bounds) {
        let _ = webview.hide();
        return Ok(());
    }
    let calibrated = scale_bounds_to_main_container(app, bounds, viewport);
    webview
        .set_bounds(bounds_to_rect(calibrated))
        .map_err(|_| format!("Could not update {display_name} bounds."))
}

pub(crate) fn set_visible(
    app: &AppHandle,
    child_label: &str,
    display_name: &str,
    visible: bool,
) -> Result<(), String> {
    let Some(webview) = app.get_webview(child_label) else {
        return Ok(());
    };
    if visible {
        webview
            .show()
            .map_err(|_| format!("Could not show {display_name}."))
    } else {
        webview
            .hide()
            .map_err(|_| format!("Could not hide {display_name}."))
    }
}

pub(crate) fn close(app: &AppHandle, child_label: &str, window_label: &str) -> Result<(), String> {
    if let Some(webview) = app.get_webview(child_label) {
        let _ = webview.close();
    }
    if let Some(win) = app.get_webview_window(window_label) {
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
}
