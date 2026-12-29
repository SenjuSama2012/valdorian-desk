//! Local Library file validation and bounded reads keyed strictly by `book_id`.

use std::fs;
use std::path::{Path, PathBuf};

/// Maximum readable local Library file size (100 MiB).
pub(crate) const MAX_LIBRARY_FILE_BYTES: u64 = 100 * 1024 * 1024;

/// Allowed local file extensions for Library registration and reading.
pub(crate) fn source_kind_for_path(path: &Path) -> Result<&'static str, String> {
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase)
        .ok_or_else(|| "Only .pdf, .epub, and .md files can be added to Library.".to_string())?;
    match ext.as_str() {
        "pdf" => Ok("pdf"),
        "epub" => Ok("epub"),
        "md" => Ok("md"),
        _ => Err("Only .pdf, .epub, and .md files can be added to Library.".to_string()),
    }
}

/// Validate and canonicalize a user-selected local file path (rejecting symlinks and oversized files).
pub(crate) fn validate_library_file(raw_path: &str) -> Result<(PathBuf, &'static str), String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Choose a local .pdf, .epub, or .md file.".to_string());
    }
    let path = Path::new(trimmed);
    let kind = source_kind_for_path(path)?;
    let meta = fs::symlink_metadata(path)
        .map_err(|_| "File moved or missing — Relocate.".to_string())?;
    if meta.file_type().is_symlink() {
        return Err("Symlinks cannot be registered in Library.".to_string());
    }
    if !meta.is_file() {
        return Err("Choose a regular file, not a folder.".to_string());
    }
    if meta.len() > MAX_LIBRARY_FILE_BYTES {
        return Err("Library files must be 100 MiB or smaller.".to_string());
    }
    let canonical = fs::canonicalize(path)
        .map_err(|_| "File moved or missing — Relocate.".to_string())?;
    Ok((canonical, kind))
}

/// Read a registered Library file's bytes after re-validating extension, symlink, and size guardrails.
/// Opens with `O_NOFOLLOW | O_NONBLOCK` (Unix) and caps reads with `.take(MAX_LIBRARY_FILE_BYTES + 1)`
/// to prevent symlink-swap, FIFO-hang, and size-growth TOCTOU races.
pub(crate) fn read_validated_book_bytes(raw_path: &str) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let (canonical, _) = validate_library_file(raw_path)?;

    #[cfg(unix)]
    let file = {
        use std::os::unix::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc_o_nofollow_nonblock())
            .open(&canonical)
            .map_err(|_| "File moved or missing — Relocate.".to_string())?
    };
    #[cfg(not(unix))]
    let file = {
        let sym_meta = fs::symlink_metadata(&canonical)
            .map_err(|_| "File moved or missing — Relocate.".to_string())?;
        if sym_meta.file_type().is_symlink() || !sym_meta.is_file() {
            return Err("Symlinks cannot be registered in Library.".to_string());
        }
        fs::File::open(&canonical).map_err(|_| "File moved or missing — Relocate.".to_string())?
    };

    let meta = file
        .metadata()
        .map_err(|_| "File moved or missing — Relocate.".to_string())?;
    if !meta.is_file() {
        return Err("Choose a regular file, not a folder.".to_string());
    }
    if meta.len() > MAX_LIBRARY_FILE_BYTES {
        return Err("Library files must be 100 MiB or smaller.".to_string());
    }
    let mut buf = Vec::with_capacity((meta.len() as usize).min(MAX_LIBRARY_FILE_BYTES as usize));
    file.take(MAX_LIBRARY_FILE_BYTES.saturating_add(1))
        .read_to_end(&mut buf)
        .map_err(|_| "Could not read local Library file.".to_string())?;
    if (buf.len() as u64) > MAX_LIBRARY_FILE_BYTES {
        return Err("Library files must be 100 MiB or smaller.".to_string());
    }
    Ok(buf)
}

#[cfg(unix)]
fn libc_o_nofollow_nonblock() -> i32 {
    use rustix::fs::OFlags;
    (OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC).bits() as i32
}

/// Maximum writable markdown export size (5 MiB).
pub(crate) const MAX_MARKDOWN_EXPORT_BYTES: usize = 5 * 1024 * 1024;
pub(crate) const MAX_HTML_EXPORT_BYTES: usize = 16 * 1024 * 1024;
pub(crate) const MAX_PNG_EXPORT_BYTES: usize = 10 * 1024 * 1024;

/// Generalized atomic export writer shared by `.md`, `.html`, `.png`, and `.epub`.
/// Enforces allowed extensions, max byte cap, canonical parent resolution, `<app_data_dir>`
/// exclusion, symlink refusal, and UUID temp file `create_new` + `sync_all` + `rename`.
pub(crate) fn write_user_export_file(
    raw_path: &str,
    bytes: &[u8],
    allowed_exts: &[&str],
    max_bytes: usize,
    app_data_dir: Option<&Path>,
) -> Result<(), String> {
    use std::io::Write;
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Choose a file path to export.".to_string());
    }
    if bytes.is_empty() {
        return Err("Export payload is empty.".to_string());
    }
    if bytes.len() > max_bytes {
        return Err(format!(
            "Export exceeds the {} MiB safety limit.",
            max_bytes / (1024 * 1024)
        ));
    }
    let path = Path::new(trimmed);
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase);
    if !ext
        .as_deref()
        .is_some_and(|e| allowed_exts.contains(&e))
    {
        return Err(format!(
            "Export file must end with {}.",
            allowed_exts
                .iter()
                .map(|e| format!(".{e}"))
                .collect::<Vec<_>>()
                .join(" or ")
        ));
    }
    let parent = path
        .parent()
        .filter(|dir| !dir.as_os_str().is_empty())
        .ok_or_else(|| "Choose a valid destination folder.".to_string())?;
    let canonical_parent = fs::canonicalize(parent)
        .map_err(|_| "Destination folder does not exist.".to_string())?;
    if let Some(app_dir) = app_data_dir {
        if let Ok(canonical_app) = fs::canonicalize(app_dir) {
            if canonical_parent.starts_with(&canonical_app) {
                return Err("Cannot export inside the application data directory.".to_string());
            }
        }
    }
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Invalid export file name.".to_string())?;
    let target = canonical_parent.join(file_name);
    if let Ok(meta) = fs::symlink_metadata(&target) {
        if meta.file_type().is_symlink() {
            return Err("Refusing to overwrite a symlink.".to_string());
        }
        if !meta.is_file() {
            return Err("Export destination must be a regular file.".to_string());
        }
    }
    let tmp_path = canonical_parent.join(format!(".valdorian-export-{}.tmp", uuid::Uuid::new_v4()));
    let mut tmp = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp_path)
        .map_err(|err| format!("Could not create export file: {err}"))?;
    if let Err(err) = tmp.write_all(bytes).and_then(|_| tmp.sync_all()) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Could not write export file: {err}"));
    }
    drop(tmp);
    fs::rename(&tmp_path, &target).map_err(|err| {
        let _ = fs::remove_file(&tmp_path);
        format!("Could not finalize export file: {err}")
    })
}

/// Write a Lyceum markdown export to a user-selected `.md` path safely.
pub(crate) fn write_markdown_file(
    raw_path: &str,
    content: &str,
    app_data_dir: Option<&Path>,
) -> Result<(), String> {
    write_user_export_file(
        raw_path,
        content.as_bytes(),
        &["md"],
        MAX_MARKDOWN_EXPORT_BYTES,
        app_data_dir,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-library-files-{name}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn allows_only_pdf_epub_and_md_extensions() {
        assert_eq!(source_kind_for_path(Path::new("/tmp/a.pdf")).expect("pdf"), "pdf");
        assert_eq!(source_kind_for_path(Path::new("/tmp/a.EPUB")).expect("epub"), "epub");
        assert_eq!(source_kind_for_path(Path::new("/tmp/a.md")).expect("md"), "md");
        assert!(source_kind_for_path(Path::new("/tmp/a.txt")).is_err());
        assert!(source_kind_for_path(Path::new("/tmp/a.exe")).is_err());
    }

    #[test]
    fn rejects_missing_files_and_symlinks() {
        let dir = temp_dir("symlink");
        let real = dir.join("book.md");
        fs::write(&real, "# Hello").expect("write");
        let (canonical, kind) = validate_library_file(&real.to_string_lossy()).expect("valid");
        assert_eq!(kind, "md");
        assert!(canonical.is_absolute());
        assert_eq!(
            read_validated_book_bytes(&real.to_string_lossy()).expect("bytes"),
            b"# Hello"
        );

        let missing = dir.join("gone.pdf");
        let err = validate_library_file(&missing.to_string_lossy()).expect_err("missing");
        assert!(err.contains("File moved or missing"));

        #[cfg(unix)]
        {
            let link = dir.join("link.md");
            std::os::unix::fs::symlink(&real, &link).expect("symlink");
            let err = validate_library_file(&link.to_string_lossy()).expect_err("symlink");
            assert!(err.contains("Symlinks"));
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_user_export_file_blocks_app_data_dir_and_symlinks() {
        let root = temp_dir("export-guard");
        let app_dir = root.join("app_data");
        fs::create_dir_all(&app_dir).expect("app_data");
        let inside = app_dir.join("leak.html");
        assert!(write_user_export_file(
            &inside.to_string_lossy(),
            b"<html></html>",
            &["html"],
            1024,
            Some(&app_dir),
        )
        .is_err());

        let good = root.join("essay.html");
        write_user_export_file(
            &good.to_string_lossy(),
            b"<h1>Hi</h1>",
            &["html"],
            1024,
            Some(&app_dir),
        )
        .expect("export ok");
        assert_eq!(fs::read(&good).expect("read"), b"<h1>Hi</h1>");

        #[cfg(unix)]
        {
            let link = root.join("sym.html");
            std::os::unix::fs::symlink(&good, &link).expect("symlink");
            assert!(write_user_export_file(
                &link.to_string_lossy(),
                b"<h1>Bad</h1>",
                &["html"],
                1024,
                Some(&app_dir),
            )
            .is_err());
        }
        let _ = fs::remove_dir_all(&root);
    }
}
