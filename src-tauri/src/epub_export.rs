//! Pure-Rust stored-ZIP EPUB 3 exporter (`#![forbid(unsafe_code)]`).
//! Zero external ZIP crates, zero external binaries, zero Markdown duplication.
//! Accepts pre-rendered semantic XHTML body fragments from `packagingHtml.ts`,
//! strips XML 1.0 illegal ASCII control characters, escapes XML entities strictly,
//! assigns fixed sequential filenames (`OEBPS/chapter-0001.xhtml`), and enforces
//! `16 MiB` caps on BOTH input payloads and the output ZIP archive.

#![forbid(unsafe_code)]

use serde::Deserialize;
use uuid::Uuid;

pub(crate) const MAX_EPUB_BYTES: usize = 16 * 1024 * 1024;
const MAX_CHAPTERS: usize = 500;
const EPUB_MIMETYPE: &[u8] = b"application/epub+zip";

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct EpubChapterInput {
    pub title: String,
    pub xhtml_body: String,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct EpubExportRequest {
    pub path: String,
    pub title: String,
    #[serde(default)]
    pub author: String,
    pub chapters: Vec<EpubChapterInput>,
}

/// Strips XML 1.0 illegal ASCII control chars (`0x00..=0x08`, `0x0B`, `0x0C`, `0x0E..=0x1F`).
pub(crate) fn strip_xml_control_chars(raw: &str) -> String {
    raw.chars()
        .filter(|&c| {
            let code = c as u32;
            !matches!(code, 0x00..=0x08 | 0x0B | 0x0C | 0x0E..=0x1F)
        })
        .collect()
}

/// Strictly escapes XML text/attribute content after stripping illegal control chars.
pub(crate) fn escape_xml(raw: &str) -> String {
    let cleaned = strip_xml_control_chars(raw);
    let mut out = String::with_capacity(cleaned.len());
    for ch in cleaned.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            other => out.push(other),
        }
    }
    out
}

/// IEEE 802.3 CRC-32 checksum (standard ZIP CRC).
fn crc32(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

struct StoredZipEntry {
    name: String,
    data: Vec<u8>,
}

fn build_stored_zip(entries: &[StoredZipEntry], max_bytes: usize) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut central = Vec::new();

    for entry in entries {
        let name_bytes = entry.name.as_bytes();
        let offset = u32::try_from(out.len()).map_err(|_| "EPUB exceeds ZIP offset limit.".to_string())?;
        let data_len =
            u32::try_from(entry.data.len()).map_err(|_| "EPUB entry exceeds size limit.".to_string())?;
        let name_len =
            u16::try_from(name_bytes.len()).map_err(|_| "EPUB entry name too long.".to_string())?;
        let crc = crc32(&entry.data);

        // Local file header (method 0 = STORE, zero extra field — required for `mimetype`)
        out.extend_from_slice(&0x0403_4B50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // version needed
        out.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 filename flag
        out.extend_from_slice(&0u16.to_le_bytes()); // compression method: STORE
        out.extend_from_slice(&0u16.to_le_bytes()); // mod time
        out.extend_from_slice(&0u16.to_le_bytes()); // mod date
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&data_len.to_le_bytes());
        out.extend_from_slice(&data_len.to_le_bytes());
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // extra field length = 0
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(&entry.data);
        if out.len() > max_bytes {
            return Err("EPUB archive exceeds the 16 MiB limit.".to_string());
        }

        // Central directory header
        central.extend_from_slice(&0x0201_4B50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes()); // version made by
        central.extend_from_slice(&20u16.to_le_bytes()); // version needed
        central.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 flag
        central.extend_from_slice(&0u16.to_le_bytes()); // STORE
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&data_len.to_le_bytes());
        central.extend_from_slice(&data_len.to_le_bytes());
        central.extend_from_slice(&name_len.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes()); // extra len
        central.extend_from_slice(&0u16.to_le_bytes()); // comment len
        central.extend_from_slice(&0u16.to_le_bytes()); // disk number
        central.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
        central.extend_from_slice(&0u32.to_le_bytes()); // external attrs
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name_bytes);
    }

    let cd_offset = u32::try_from(out.len()).map_err(|_| "EPUB exceeds ZIP offset limit.".to_string())?;
    let cd_size = u32::try_from(central.len()).map_err(|_| "EPUB central directory too large.".to_string())?;
    let count = u16::try_from(entries.len()).map_err(|_| "Too many EPUB entries.".to_string())?;

    if out.len().saturating_add(central.len()).saturating_add(22) > max_bytes {
        return Err("EPUB archive exceeds the 16 MiB limit.".to_string());
    }
    out.extend_from_slice(&central);

    // End of central directory record
    out.extend_from_slice(&0x0605_4B50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());

    Ok(out)
}

const EPUB_CSS: &str = r#"body { font-family: Georgia, serif; line-height: 1.65; margin: 1.25em auto; max-width: 42em; padding: 0 1em; color: #1a1a1a; }
h1, h2, h3, h4 { font-family: system-ui, -apple-system, sans-serif; line-height: 1.25; }
pre, code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.9em; background: #f4f4f5; }
pre { padding: 0.8em; overflow-x: auto; border-radius: 4px; }
blockquote { border-left: 3px solid #999; margin: 1em 0; padding-left: 1em; color: #444; }
table { border-collapse: collapse; width: 100%; margin: 1em 0; }
th, td { border: 1px solid #ccc; padding: 0.4em 0.6em; text-align: left; }
"#;

const CONTAINER_XML: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
"#;

/// Builds a standards-compliant EPUB 3 archive using uncompressed `STORE` entries.
pub(crate) fn build_epub_bytes(req: &EpubExportRequest) -> Result<Vec<u8>, String> {
    if req.chapters.is_empty() {
        return Err("EPUB export requires at least one chapter.".to_string());
    }
    if req.chapters.len() > MAX_CHAPTERS {
        return Err("EPUB export exceeds the 500-chapter limit.".to_string());
    }

    let mut total_input = req.title.len().saturating_add(req.author.len());
    for ch in &req.chapters {
        total_input = total_input
            .saturating_add(ch.title.len())
            .saturating_add(ch.xhtml_body.len());
        if total_input > MAX_EPUB_BYTES {
            return Err("EPUB input exceeds the 16 MiB limit.".to_string());
        }
    }

    let book_title_raw = if req.title.trim().is_empty() {
        "Untitled"
    } else {
        req.title.trim()
    };
    let book_title = escape_xml(book_title_raw);
    let book_author = escape_xml(req.author.trim());
    let uid = format!("urn:uuid:{}", Uuid::new_v4());

    let mut entries: Vec<StoredZipEntry> = Vec::with_capacity(req.chapters.len() + 5);
    // `mimetype` MUST be the very first entry, uncompressed, with zero extra field.
    entries.push(StoredZipEntry {
        name: "mimetype".to_string(),
        data: EPUB_MIMETYPE.to_vec(),
    });
    entries.push(StoredZipEntry {
        name: "META-INF/container.xml".to_string(),
        data: CONTAINER_XML.as_bytes().to_vec(),
    });
    entries.push(StoredZipEntry {
        name: "OEBPS/style.css".to_string(),
        data: EPUB_CSS.as_bytes().to_vec(),
    });

    let mut manifest_items = String::new();
    let mut spine_items = String::new();
    let mut nav_items = String::new();

    manifest_items.push_str(
        "    <item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/>\n",
    );
    manifest_items.push_str(
        "    <item id=\"style\" href=\"style.css\" media-type=\"text/css\"/>\n",
    );

    for (idx, ch) in req.chapters.iter().enumerate() {
        let num = idx + 1;
        let ch_file = format!("chapter-{num:04}.xhtml");
        let ch_id = format!("ch-{num:04}");
        let ch_title_raw = if ch.title.trim().is_empty() {
            format!("Chapter {num}")
        } else {
            ch.title.trim().to_string()
        };
        let ch_title = escape_xml(&ch_title_raw);
        let safe_body = strip_xml_control_chars(&ch.xhtml_body);

        manifest_items.push_str(&format!(
            "    <item id=\"{ch_id}\" href=\"{ch_file}\" media-type=\"application/xhtml+xml\"/>\n"
        ));
        spine_items.push_str(&format!("    <itemref idref=\"{ch_id}\"/>\n"));
        nav_items.push_str(&format!(
            "      <li><a href=\"{ch_file}\">{ch_title}</a></li>\n"
        ));

        let xhtml = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
             <!DOCTYPE html>\n\
             <html xmlns=\"http://www.w3.org/1999/xhtml\" xml:lang=\"en\" lang=\"en\">\n\
             <head>\n\
               <meta charset=\"utf-8\"/>\n\
               <title>{ch_title}</title>\n\
               <link rel=\"stylesheet\" type=\"text/css\" href=\"style.css\"/>\n\
             </head>\n\
             <body>\n\
               <h1>{ch_title}</h1>\n\
               {safe_body}\n\
             </body>\n\
             </html>\n"
        );
        entries.push(StoredZipEntry {
            name: format!("OEBPS/{ch_file}"),
            data: xhtml.into_bytes(),
        });
    }

    let creator_tag = if book_author.is_empty() {
        String::new()
    } else {
        format!("    <dc:creator>{book_author}</dc:creator>\n")
    };

    let opf = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"bookid\">\n\
           <metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n\
             <dc:identifier id=\"bookid\">{uid}</dc:identifier>\n\
             <dc:title>{book_title}</dc:title>\n\
             <dc:language>en</dc:language>\n\
         {creator_tag}\
             <meta property=\"dcterms:modified\">2026-12-28T00:00:00Z</meta>\n\
           </metadata>\n\
           <manifest>\n\
         {manifest_items}\
           </manifest>\n\
           <spine>\n\
         {spine_items}\
           </spine>\n\
         </package>\n"
    );

    let nav = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE html>\n\
         <html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" lang=\"en\">\n\
         <head>\n\
           <meta charset=\"utf-8\"/>\n\
           <title>{book_title}</title>\n\
         </head>\n\
         <body>\n\
           <nav epub:type=\"toc\" id=\"toc\">\n\
             <h1>Contents</h1>\n\
             <ol>\n\
         {nav_items}\
             </ol>\n\
           </nav>\n\
         </body>\n\
         </html>\n"
    );

    entries.push(StoredZipEntry {
        name: "OEBPS/content.opf".to_string(),
        data: opf.into_bytes(),
    });
    entries.push(StoredZipEntry {
        name: "OEBPS/nav.xhtml".to_string(),
        data: nav.into_bytes(),
    });

    build_stored_zip(&entries, MAX_EPUB_BYTES)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn epub_puts_mimetype_first_escapes_xml_strips_controls_and_matches_crc32() {
        let req = EpubExportRequest {
            path: "/tmp/out.epub".to_string(),
            title: "Notes <A> & \"B\"\u{0007}".to_string(),
            author: "Jane 'Doe'\u{000B}".to_string(),
            chapters: vec![EpubChapterInput {
                title: "One & Two\u{0000}".to_string(),
                xhtml_body: "<p>Hello\u{0008} world</p>".to_string(),
            }],
        };
        let bytes = build_epub_bytes(&req).expect("epub bytes");
        // Verify local file header signature + `mimetype` as entry 0 with method STORE (0) and zero extra len.
        assert_eq!(&bytes[0..4], &0x0403_4B50u32.to_le_bytes());
        let method = u16::from_le_bytes([bytes[8], bytes[9]]);
        let name_len = u16::from_le_bytes([bytes[26], bytes[27]]);
        let extra_len = u16::from_le_bytes([bytes[28], bytes[29]]);
        assert_eq!(method, 0);
        assert_eq!(extra_len, 0);
        assert_eq!(&bytes[30..30 + usize::from(name_len)], b"mimetype");
        let data_start = 30 + usize::from(name_len);
        assert_eq!(&bytes[data_start..data_start + EPUB_MIMETYPE.len()], EPUB_MIMETYPE);

        // Verify stored CRC-32 for mimetype matches IEEE vector.
        let crc = u32::from_le_bytes([bytes[14], bytes[15], bytes[16], bytes[17]]);
        assert_eq!(crc, crc32(EPUB_MIMETYPE));

        // Verify XML escaping & illegal control char stripping inside the XML payloads
        // (note: binary ZIP header flags legitimately contain bytes 0x00 and 0x08 for UTF-8 flag 0x0800).
        let as_lossy = String::from_utf8_lossy(&bytes);
        assert!(as_lossy.contains("Notes &lt;A&gt; &amp; &quot;B&quot;"));
        assert!(as_lossy.contains("Jane &apos;Doe&apos;"));
        assert!(as_lossy.contains("OEBPS/chapter-0001.xhtml"));
        assert!(as_lossy.contains("<p>Hello world</p>"));
        assert_eq!(strip_xml_control_chars("a\u{0000}b\u{0007}c\u{0008}d\u{000B}e\u{000C}f\u{001F}g"), "abcdefg");
        assert!(!as_lossy.contains("Hello\u{0008}"));
        assert!(!as_lossy.contains("&quot;B&quot;\u{0007}"));
        assert!(!as_lossy.contains("&apos;Doe&apos;\u{000B}"));
    }

    #[test]
    fn epub_enforces_input_cap_and_nonempty_chapters() {
        assert!(build_epub_bytes(&EpubExportRequest {
            path: "/tmp/empty.epub".to_string(),
            title: "Empty".to_string(),
            author: String::new(),
            chapters: vec![],
        })
        .is_err());

        let huge = "a".repeat(MAX_EPUB_BYTES + 1);
        assert!(build_epub_bytes(&EpubExportRequest {
            path: "/tmp/huge.epub".to_string(),
            title: "Huge".to_string(),
            author: String::new(),
            chapters: vec![EpubChapterInput {
                title: "Big".to_string(),
                xhtml_body: huge,
            }],
        })
        .is_err());
    }
}
