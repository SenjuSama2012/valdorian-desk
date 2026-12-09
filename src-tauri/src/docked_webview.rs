//! Shared Tauri v2 docked child-webview & Linux companion-window lifecycle seam.
//! Enforces live navigation validation, `NewWindowResponse::Deny` (with optional allowlisted
//! in-place navigation), `strip_userinfo` before every IPC URL event, and zero Tauri IPC
//! capabilities on external content.

use std::sync::Arc;

use serde::Serialize;
use tauri::{
    webview::NewWindowResponse, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager,
    WebviewUrl, WebviewWindowBuilder,
};
#[cfg(not(target_os = "linux"))]
use tauri::WebviewBuilder;
use url::Url;

#[derive(Debug, Clone, Copy)]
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

pub(crate) fn open(
    app: &AppHandle,
    spec: &DockedWebviewSpec,
    parsed: Url,
    bounds: Bounds,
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
    } else if let Some(existing) = app.get_webview(spec.child_label) {
        if valid_bounds(bounds) {
            let _ = existing.set_bounds(tauri::Rect {
                position: LogicalPosition::new(bounds.x, bounds.y).into(),
                size: LogicalSize::new(bounds.width, bounds.height).into(),
            });
            let _ = existing.show();
        }
        existing
            .navigate(parsed)
            .map_err(|err| format!("Could not navigate {}: {err}", spec.display_name))?;
        return Ok("embedded".to_string());
    }

    if let Some(existing_win) = app.get_webview_window(spec.window_label) {
        let _ = existing_win.show();
        let _ = existing_win.set_focus();
        existing_win
            .navigate(parsed)
            .map_err(|err| format!("Could not navigate {} window: {err}", spec.display_name))?;
        return Ok("window".to_string());
    }

    // Track 1 Linux fix: never call `add_child` on Linux WebKitGTK (GtkFixed reparenting stalls
    // hover/pointer dispatch across the main window). Always use a companion window on Linux.
    #[cfg(not(target_os = "linux"))]
    if !force_window && valid_bounds(bounds) {
        if let Some(main_win) = app.get_window("main") {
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
            if main_win
                .add_child(
                    builder,
                    LogicalPosition::new(bounds.x, bounds.y),
                    LogicalSize::new(bounds.width, bounds.height),
                )
                .is_ok()
            {
                return Ok("embedded".to_string());
            }
        }
    }

    let nav_handle = app.clone();
    let validate = Arc::clone(&spec.validate_navigation);
    let url_event = spec.url_event;
    let new_win_handle = app.clone();
    let redirect = spec.on_new_window_redirect.clone();
    let window_label = spec.window_label;
    WebviewWindowBuilder::new(app, spec.window_label, WebviewUrl::External(parsed))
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
        .map_err(|err| format!("Could not open {} window: {err}", spec.display_name))?;
    Ok("window".to_string())
}

pub(crate) fn set_bounds(
    app: &AppHandle,
    child_label: &str,
    display_name: &str,
    bounds: Bounds,
) -> Result<(), String> {
    let Some(webview) = app.get_webview(child_label) else {
        return Ok(());
    };
    if !valid_bounds(bounds) {
        let _ = webview.hide();
        return Ok(());
    }
    webview
        .set_bounds(tauri::Rect {
            position: LogicalPosition::new(bounds.x, bounds.y).into(),
            size: LogicalSize::new(bounds.width, bounds.height).into(),
        })
        .map_err(|err| format!("Could not update {display_name} bounds: {err}"))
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
            .map_err(|err| format!("Could not show {display_name}: {err}"))
    } else {
        webview
            .hide()
            .map_err(|err| format!("Could not hide {display_name}: {err}"))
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
    use super::{strip_userinfo, valid_bounds, Bounds};
    use url::Url;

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
}
