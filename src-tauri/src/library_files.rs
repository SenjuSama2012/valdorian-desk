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
pub(crate) fn read_validated_book_bytes(raw_path: &str) -> Result<Vec<u8>, String> {
    let (canonical, _) = validate_library_file(raw_path)?;
    fs::read(&canonical).map_err(|_| "File moved or missing — Relocate.".to_string())
}

/// Maximum writable markdown export size (5 MiB).
const MAX_MARKDOWN_EXPORT_BYTES: usize = 5 * 1024 * 1024;

/// Write a Lyceum markdown export to a user-selected `.md` path safely (no symlinks,
/// bounded size, excluded from `app_data_dir`, and written atomically via temp + rename).
pub(crate) fn write_markdown_file(
    raw_path: &str,
    content: &str,
    app_data_dir: Option<&Path>,
) -> Result<(), String> {
    use std::io::Write;
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Choose a file path to export.".to_string());
    }
    if content.len() > MAX_MARKDOWN_EXPORT_BYTES {
        return Err("Markdown export exceeds the 5 MiB safety limit.".to_string());
    }
    let path = Path::new(trimmed);
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase);
    if ext.as_deref() != Some("md") {
        return Err("Markdown exports must end with .md.".to_string());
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
                return Err("Cannot export Markdown inside the application data directory.".to_string());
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
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = canonical_parent.join(format!(".valdorian-export-{}-{stamp}.tmp", std::process::id()));
    let mut tmp = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp_path)
        .map_err(|err| format!("Could not create export file: {err}"))?;
    if let Err(err) = tmp.write_all(content.as_bytes()).and_then(|_| tmp.sync_all()) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Could not write export file: {err}"));
    }
    drop(tmp);
    fs::rename(&tmp_path, &target).map_err(|err| {
        let _ = fs::remove_file(&tmp_path);
        format!("Could not finalize export file: {err}")
    })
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
}
