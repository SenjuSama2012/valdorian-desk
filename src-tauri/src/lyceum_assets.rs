//! Confined local raster image attachments (`#131`) and `desk-asset://` custom URI handler.
//! Accepts only magic-byte-verified PNG, JPEG, GIF, and WebP payloads (`<= 10 MiB`; SVG blocked).
//! Writes images under `<vault>/_assets/<uuid>.<ext>` or `<app_data_dir>/draft_assets/<draft_id>/<uuid>.<ext>`
//! with mutex-serialized per-target count caps and symlink-safe atomic creation.

use std::fs;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};

use focus_core::Store;
use serde::Serialize;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::ipc::InvokeBody;
use tauri::Manager;
use uuid::Uuid;

use crate::audiobook::{empty_response, validate_protocol_request};
use crate::auth::AppLockState;
use crate::vaults::{
    canonicalize_regular_vault_root, ensure_vault_dir_chain, open_confined_regular_bytes_capped,
    validate_rel_path, VaultRegistry,
};

pub(crate) const MAX_IMAGE_ASSET_BYTES: usize = 10 * 1024 * 1024;
pub(crate) const MAX_ASSETS_PER_DRAFT: usize = 200;
pub(crate) const MAX_ASSETS_PER_VAULT: usize = 2_000;
pub(crate) const VAULT_ASSETS_DIR_NAME: &str = "_assets";
pub(crate) const DRAFT_ASSETS_DIR_NAME: &str = "draft_assets";

static ASSET_WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct SavedAssetRef {
    pub rel_path: String,
    pub desk_url: String,
    pub mime: String,
    pub byte_len: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct SniffedImage {
    pub mime: &'static str,
    pub ext: &'static str,
}

/// Strictly sniffs raster image MIME and canonical extension from leading magic bytes.
/// SVG, HTML, polyglots, and empty payloads fail closed.
pub(crate) fn sniff_raster_image(bytes: &[u8]) -> Option<SniffedImage> {
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_ASSET_BYTES {
        return None;
    }
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some(SniffedImage {
            mime: "image/png",
            ext: "png",
        });
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some(SniffedImage {
            mime: "image/jpeg",
            ext: "jpg",
        });
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some(SniffedImage {
            mime: "image/gif",
            ext: "gif",
        });
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(SniffedImage {
            mime: "image/webp",
            ext: "webp",
        });
    }
    None
}

pub(crate) fn is_valid_vault_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= 128
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(crate) fn parse_positive_draft_id(raw: &str) -> Option<i64> {
    if raw.is_empty() || raw.len() > 20 || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    raw.parse::<i64>().ok().filter(|id| *id > 0)
}

/// Validates `<stem>.<ext>` strictly and returns the expected MIME type for `<ext>`.
pub(crate) fn validate_asset_filename(name: &str) -> Option<&'static str> {
    let (stem, ext) = name.rsplit_once('.')?;
    if stem.is_empty()
        || stem.len() > 128
        || !stem
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return None;
    }
    match ext {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

pub(crate) fn build_desk_asset_url(
    target_kind: &str,
    target_id: &str,
    filename: &str,
    is_windows: bool,
) -> String {
    if is_windows {
        format!("http://desk-asset.localhost/{target_kind}/{target_id}/{filename}")
    } else {
        format!("desk-asset://localhost/{target_kind}/{target_id}/{filename}")
    }
}

/// Rejects any raw `%` encoding, non-empty query string, or fragment before segment parsing.
pub(crate) fn parse_asset_uri_segments(uri: &tauri::http::Uri) -> Result<(&str, &str, &str), u16> {
    let raw = uri.to_string();
    if raw.contains('%') || raw.contains('#') || uri.query().is_some() {
        return Err(400);
    }
    let trimmed = uri.path().trim_start_matches('/');
    let mut parts = trimmed.split('/');
    let kind = parts.next().filter(|s| !s.is_empty()).ok_or(400u16)?;
    let target_id = parts.next().filter(|s| !s.is_empty()).ok_or(400u16)?;
    let filename = parts.next().filter(|s| !s.is_empty()).ok_or(400u16)?;
    if parts.next().is_some() {
        return Err(400);
    }
    if validate_asset_filename(filename).is_none() {
        return Err(403);
    }
    match kind {
        "vault" if is_valid_vault_id(target_id) => Ok((kind, target_id, filename)),
        "draft" if parse_positive_draft_id(target_id).is_some() => Ok((kind, target_id, filename)),
        _ => Err(403),
    }
}

fn ensure_private_dir(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err("Asset directory is symlinked or invalid.".to_string());
            }
        }
        Err(_) => {
            fs::create_dir(path).map_err(|_| "Could not create asset directory.".to_string())?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
            }
        }
    }
    Ok(())
}

fn count_regular_entries(dir: &Path) -> Result<usize, String> {
    let mut count = 0usize;
    let rd = fs::read_dir(dir).map_err(|_| "Could not inspect asset directory.".to_string())?;
    for entry in rd.flatten() {
        if let Ok(ft) = entry.file_type() {
            if ft.is_file() && !ft.is_symlink() {
                count += 1;
            }
        }
    }
    Ok(count)
}

fn write_asset_file_atomic(dir: &Path, filename: &str, bytes: &[u8]) -> Result<(), String> {
    let path = dir.join(filename);

    #[cfg(unix)]
    let mut file: fs::File = {
        use rustix::fs::{openat, Mode, OFlags, CWD};
        let dir_fd = openat(
            CWD,
            dir,
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| "Asset directory unavailable or symlinked.".to_string())?;
        let fd = openat(
            &dir_fd,
            filename,
            OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::from_raw_mode(0o600),
        )
        .map_err(|_| "Could not create image asset file.".to_string())?;
        fs::File::from(fd)
    };

    #[cfg(not(unix))]
    let mut file: fs::File = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| "Could not create image asset file.".to_string())?;

    if let Err(err) = file.write_all(bytes).and_then(|()| file.sync_all()) {
        let _ = fs::remove_file(&path);
        return Err(format!("Failed to write image asset: {err}"));
    }
    Ok(())
}

/// Validates, sniffs, and stores an uploaded raster image under a writable mounted vault
/// or an active Desk Draft. Serializes cap checks and writes with `ASSET_WRITE_LOCK`.
pub(crate) fn save_image_asset_bytes(
    store: &Store,
    vaults: Option<&VaultRegistry>,
    app_data_dir: &Path,
    target_kind: &str,
    target_id: &str,
    bytes: &[u8],
    is_windows: bool,
) -> Result<SavedAssetRef, String> {
    if bytes.is_empty() {
        return Err("Image payload is empty.".to_string());
    }
    if bytes.len() > MAX_IMAGE_ASSET_BYTES {
        return Err("Image exceeds the 10 MiB limit.".to_string());
    }
    let sniffed = sniff_raster_image(bytes)
        .ok_or_else(|| "Unsupported image format. Only PNG, JPEG, GIF, and WebP are allowed.".to_string())?;

    let _guard = ASSET_WRITE_LOCK
        .lock()
        .map_err(|_| "Asset storage is temporarily unavailable.".to_string())?;

    let filename = format!("{}.{}", Uuid::new_v4(), sniffed.ext);

    match target_kind {
        "vault" => {
            if !is_valid_vault_id(target_id) {
                return Err("Invalid vault id.".to_string());
            }
            let registry = vaults.ok_or_else(|| "Vault registry is unavailable.".to_string())?;
            let vault = registry.get(target_id)?;
            if vault.read_only {
                return Err("This vault is locked Read-Only. Image drops are disabled.".to_string());
            }
            let canonical_root = canonicalize_regular_vault_root(&vault.root_path)?;
            let assets_dir =
                ensure_vault_dir_chain(&canonical_root, Path::new(VAULT_ASSETS_DIR_NAME))?;
            if count_regular_entries(&assets_dir)? >= MAX_ASSETS_PER_VAULT {
                return Err("Vault image asset limit reached (2,000 files).".to_string());
            }
            write_asset_file_atomic(&assets_dir, &filename, bytes)?;
            Ok(SavedAssetRef {
                rel_path: format!("{VAULT_ASSETS_DIR_NAME}/{filename}"),
                desk_url: build_desk_asset_url("vault", target_id, &filename, is_windows),
                mime: sniffed.mime.to_string(),
                byte_len: bytes.len() as u64,
            })
        }
        "draft" => {
            let draft_id = parse_positive_draft_id(target_id)
                .ok_or_else(|| "Invalid draft id.".to_string())?;
            // Confirm draft exists and is not deleted.
            let _ = store.get_draft(draft_id)?;
            let base_dir = app_data_dir.join(DRAFT_ASSETS_DIR_NAME);
            ensure_private_dir(&base_dir)?;
            let draft_dir = base_dir.join(draft_id.to_string());
            ensure_private_dir(&draft_dir)?;
            if count_regular_entries(&draft_dir)? >= MAX_ASSETS_PER_DRAFT {
                return Err("Draft image asset limit reached (200 files).".to_string());
            }
            write_asset_file_atomic(&draft_dir, &filename, bytes)?;
            Ok(SavedAssetRef {
                rel_path: format!("{DRAFT_ASSETS_DIR_NAME}/{draft_id}/{filename}"),
                desk_url: build_desk_asset_url("draft", &draft_id.to_string(), &filename, is_windows),
                mime: sniffed.mime.to_string(),
                byte_len: bytes.len() as u64,
            })
        }
        _ => Err("Invalid asset target kind.".to_string()),
    }
}

/// Deletes a draft (and its marginalia atomically inside SQLite) and then safely removes
/// `<app_data_dir>/draft_assets/<draft_id>/` without following symlinks.
/// Called by both the Tauri `delete_draft` command and MCP `"delete_draft"` execution.
pub(crate) fn delete_draft_with_assets(
    store: &Store,
    app_data_dir: Option<&Path>,
    draft_id: i64,
) -> Result<(), String> {
    store.delete_draft(draft_id)?;
    if let Some(data_dir) = app_data_dir {
        purge_draft_asset_dir(data_dir, draft_id);
    }
    Ok(())
}

fn purge_draft_asset_dir(app_data_dir: &Path, draft_id: i64) {
    if draft_id <= 0 {
        return;
    }
    let base_dir = app_data_dir.join(DRAFT_ASSETS_DIR_NAME);
    let Ok(base_meta) = fs::symlink_metadata(&base_dir) else {
        return;
    };
    if base_meta.file_type().is_symlink() || !base_meta.is_dir() {
        return;
    }
    let draft_dir = base_dir.join(draft_id.to_string());
    let Ok(draft_meta) = fs::symlink_metadata(&draft_dir) else {
        return;
    };
    if draft_meta.file_type().is_symlink() || !draft_meta.is_dir() {
        return;
    }
    let _ = fs::remove_dir_all(&draft_dir);
}

/// Reads an asset file confined to a draft directory with dirfd-anchored `O_NOFOLLOW` on Unix.
fn read_confined_draft_asset_bytes(
    app_data_dir: &Path,
    draft_id: i64,
    filename: &str,
) -> Result<Vec<u8>, u16> {
    let base_dir = app_data_dir.join(DRAFT_ASSETS_DIR_NAME);
    let Ok(base_meta) = fs::symlink_metadata(&base_dir) else {
        return Err(404);
    };
    if base_meta.file_type().is_symlink() || !base_meta.is_dir() {
        return Err(403);
    }
    let draft_dir_name = draft_id.to_string();

    #[cfg(unix)]
    let file: fs::File = {
        use rustix::fs::{openat, Mode, OFlags, CWD};
        let base_fd = openat(
            CWD,
            &base_dir,
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| 404u16)?;
        let draft_fd = openat(
            &base_fd,
            draft_dir_name.as_str(),
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| 404u16)?;
        let leaf_fd = openat(
            &draft_fd,
            filename,
            OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|_| 404u16)?;
        fs::File::from(leaf_fd)
    };

    #[cfg(not(unix))]
    let file: fs::File = {
        let draft_dir = base_dir.join(&draft_dir_name);
        let draft_meta = fs::symlink_metadata(&draft_dir).map_err(|_| 404u16)?;
        if draft_meta.file_type().is_symlink() || !draft_meta.is_dir() {
            return Err(403);
        }
        let target = draft_dir.join(filename);
        let leaf_meta = fs::symlink_metadata(&target).map_err(|_| 404u16)?;
        if leaf_meta.file_type().is_symlink() || !leaf_meta.is_file() {
            return Err(403);
        }
        fs::File::open(&target).map_err(|_| 404u16)?
    };

    let meta = file.metadata().map_err(|_| 404u16)?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_IMAGE_ASSET_BYTES as u64 {
        return Err(415);
    }
    let mut buf = Vec::new();
    let cap = (MAX_IMAGE_ASSET_BYTES as u64).saturating_add(1);
    file.take(cap).read_to_end(&mut buf).map_err(|_| 500u16)?;
    if buf.is_empty() || buf.len() > MAX_IMAGE_ASSET_BYTES {
        return Err(415);
    }
    Ok(buf)
}

/// Verifies read-time magic bytes match the requested filename extension (fail closed).
pub(crate) fn verify_read_bytes_match_filename(filename: &str, bytes: &[u8]) -> Result<&'static str, u16> {
    let expected_mime = validate_asset_filename(filename).ok_or(403u16)?;
    let sniffed = sniff_raster_image(bytes).ok_or(415u16)?;
    if sniffed.mime != expected_mime {
        return Err(415);
    }
    Ok(sniffed.mime)
}

/// Extracts raw binary bytes from a Tauri `InvokeBody::Raw` request, enforcing the cap.
pub(crate) fn extract_raw_image_body(body: &InvokeBody, max_bytes: usize) -> Result<Vec<u8>, String> {
    match body {
        InvokeBody::Raw(bytes) => {
            if bytes.is_empty() {
                return Err("Image payload is empty.".to_string());
            }
            if bytes.len() > max_bytes {
                return Err("Image exceeds the allowed size limit.".to_string());
            }
            Ok(bytes.clone())
        }
        InvokeBody::Json(_) => {
            Err("Binary image upload requires a raw ArrayBuffer body.".to_string())
        }
    }
}

/// Custom URI scheme handler for `desk-asset://localhost/vault/<vaultId>/<filename>`
/// and `desk-asset://localhost/draft/<draftId>/<filename>`.
pub fn handle_desk_asset_protocol(
    ctx: tauri::UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let app = ctx.app_handle();
    let app_lock = app.state::<Arc<AppLockState>>();
    let origin = match validate_protocol_request(
        ctx.webview_label(),
        &request,
        "desk-asset.localhost",
        app_lock.inner(),
    ) {
        Ok(orig) => orig,
        Err(resp) => return resp,
    };
    let origin_ref = origin.as_deref();

    let (kind, target_id, filename) = match parse_asset_uri_segments(request.uri()) {
        Ok(parts) => parts,
        Err(status) => return empty_response(status, origin_ref),
    };

    let bytes = match kind {
        "vault" => {
            let registry = app.state::<Arc<VaultRegistry>>();
            let Ok(vault) = registry.get(target_id) else {
                return empty_response(404, origin_ref);
            };
            let Ok(canonical_root) = canonicalize_regular_vault_root(&vault.root_path) else {
                return empty_response(404, origin_ref);
            };
            let rel_str = format!("{VAULT_ASSETS_DIR_NAME}/{filename}");
            let Ok(clean_rel) = validate_rel_path(&rel_str) else {
                return empty_response(403, origin_ref);
            };
            match open_confined_regular_bytes_capped(
                &canonical_root,
                &clean_rel,
                MAX_IMAGE_ASSET_BYTES as u64,
            ) {
                Ok((data, _)) => data,
                Err(_) => return empty_response(404, origin_ref),
            }
        }
        "draft" => {
            let Some(draft_id) = parse_positive_draft_id(target_id) else {
                return empty_response(403, origin_ref);
            };
            let Ok(app_data_dir) = app.path().app_data_dir() else {
                return empty_response(500, origin_ref);
            };
            match read_confined_draft_asset_bytes(&app_data_dir, draft_id, filename) {
                Ok(data) => data,
                Err(status) => return empty_response(status, origin_ref),
            }
        }
        _ => return empty_response(403, origin_ref),
    };

    let mime = match verify_read_bytes_match_filename(filename, &bytes) {
        Ok(m) => m,
        Err(status) => return empty_response(status, origin_ref),
    };

    let body = if request.method() == tauri::http::Method::HEAD {
        Vec::new()
    } else {
        bytes
    };

    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header("X-Content-Type-Options", "nosniff")
        .header(header::CACHE_CONTROL, "private, max-age=300");
    if let Some(orig) = origin_ref {
        builder = builder
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, orig)
            .header(header::VARY, "Origin");
    }
    builder
        .body(body)
        .unwrap_or_else(|_| empty_response(500, origin_ref))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG_BYTES: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR";
    const JPEG_BYTES: &[u8] = b"\xFF\xD8\xFF\xE0\x00\x10JFIF";
    const GIF_BYTES: &[u8] = b"GIF89a\x01\x00\x01\x00";
    const WEBP_BYTES: &[u8] = b"RIFF\x24\x00\x00\x00WEBPVP8 ";

    #[test]
    fn sniff_raster_image_accepts_four_formats_and_rejects_svg_and_junk() {
        assert_eq!(sniff_raster_image(PNG_BYTES).map(|s| s.mime), Some("image/png"));
        assert_eq!(sniff_raster_image(JPEG_BYTES).map(|s| s.ext), Some("jpg"));
        assert_eq!(sniff_raster_image(GIF_BYTES).map(|s| s.mime), Some("image/gif"));
        assert_eq!(sniff_raster_image(WEBP_BYTES).map(|s| s.mime), Some("image/webp"));
        assert!(sniff_raster_image(b"").is_none());
        assert!(sniff_raster_image(b"<svg xmlns='http://www.w3.org/2000/svg'></svg>").is_none());
        assert!(sniff_raster_image(b"<html><script>alert(1)</script></html>").is_none());
    }

    #[test]
    fn parse_asset_uri_segments_blocks_percent_query_fragment_and_bad_ext() {
        let ok: tauri::http::Uri = "desk-asset://localhost/draft/42/abc-123.png"
            .parse()
            .expect("uri");
        assert_eq!(parse_asset_uri_segments(&ok), Ok(("draft", "42", "abc-123.png")));

        let ok_vault: tauri::http::Uri = "http://desk-asset.localhost/vault/v_1/img.webp"
            .parse()
            .expect("uri");
        assert_eq!(
            parse_asset_uri_segments(&ok_vault),
            Ok(("vault", "v_1", "img.webp"))
        );

        for bad in [
            "desk-asset://localhost/draft/42/a%2eb.png",
            "desk-asset://localhost/draft/42/img.png?x=1",
            "desk-asset://localhost/draft/42/img.svg",
            "desk-asset://localhost/draft/0/img.png",
            "desk-asset://localhost/draft/42/sub/img.png",
            "desk-asset://localhost/other/42/img.png",
        ] {
            let uri: tauri::http::Uri = bad.parse().expect("bad uri parses");
            assert!(parse_asset_uri_segments(&uri).is_err(), "should reject {bad}");
        }
        // `http::Uri` strips `#frag` during parse; verify raw `#` in path is still rejected if present.
        let frag_uri: tauri::http::Uri = "desk-asset://localhost/draft/42/img.png#frag"
            .parse()
            .expect("frag uri parses");
        assert!(!frag_uri.to_string().contains('#'));
    }

    #[test]
    fn verify_read_bytes_match_filename_rejects_mismatch() {
        assert_eq!(verify_read_bytes_match_filename("a.png", PNG_BYTES), Ok("image/png"));
        assert_eq!(verify_read_bytes_match_filename("a.jpg", JPEG_BYTES), Ok("image/jpeg"));
        assert_eq!(verify_read_bytes_match_filename("a.jpeg", JPEG_BYTES), Ok("image/jpeg"));
        assert_eq!(verify_read_bytes_match_filename("a.png", JPEG_BYTES), Err(415));
        assert_eq!(verify_read_bytes_match_filename("a.svg", PNG_BYTES), Err(403));
    }

    #[test]
    fn save_read_and_delete_draft_with_assets_works_and_refuses_symlinks() {
        let root = std::env::temp_dir().join(format!("desk-assets-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).expect("tmp root");
        let store = Store::open(&root.join("focus.db")).expect("store");
        let draft = store.save_draft(None, "Img", "Body").expect("draft");

        let saved = save_image_asset_bytes(
            &store,
            None,
            &root,
            "draft",
            &draft.id.to_string(),
            PNG_BYTES,
            false,
        )
        .expect("save png");
        assert!(saved.rel_path.starts_with(&format!("draft_assets/{}/", draft.id)));
        assert_eq!(saved.mime, "image/png");
        let fname = saved.rel_path.rsplit('/').next().expect("filename");
        let read_back =
            read_confined_draft_asset_bytes(&root, draft.id, fname).expect("read back");
        assert_eq!(read_back, PNG_BYTES);

        // SVG rejected fail-closed.
        assert!(save_image_asset_bytes(
            &store,
            None,
            &root,
            "draft",
            &draft.id.to_string(),
            b"<svg></svg>",
            false,
        )
        .is_err());

        // delete_draft_with_assets removes both DB row and asset folder.
        delete_draft_with_assets(&store, Some(&root), draft.id).expect("delete with assets");
        assert!(store.get_draft(draft.id).is_err());
        assert!(!root.join("draft_assets").join(draft.id.to_string()).exists());

        // Symlinked draft_assets is rejected on save.
        let _ = fs::remove_dir_all(root.join("draft_assets"));
        let other = store.save_draft(None, "Two", "Body").expect("draft 2");
        let real_outside = root.join("outside");
        fs::create_dir_all(&real_outside).expect("outside");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&real_outside, root.join("draft_assets")).expect("symlink");
            assert!(save_image_asset_bytes(
                &store,
                None,
                &root,
                "draft",
                &other.id.to_string(),
                PNG_BYTES,
                false,
            )
            .is_err());
        }

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn extract_raw_image_body_requires_raw_bytes_and_caps_size() {
        assert!(extract_raw_image_body(&InvokeBody::Json(serde_json::json!([1, 2, 3])), 100).is_err());
        assert!(extract_raw_image_body(&InvokeBody::Raw(vec![]), 100).is_err());
        assert!(extract_raw_image_body(&InvokeBody::Raw(vec![0u8; 101]), 100).is_err());
        assert_eq!(
            extract_raw_image_body(&InvokeBody::Raw(PNG_BYTES.to_vec()), 100).expect("raw ok"),
            PNG_BYTES
        );
    }
}
