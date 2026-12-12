//! Rolling file diagnostics logger for Valdorian Desk (`<app_data_dir>/logs/desk.log`).

use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Seek, SeekFrom, Write};
use std::net::Ipv6Addr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;
const MAX_MESSAGE_CHARS: usize = 4000;
const TAIL_CHUNK_BYTES: u64 = 16 * 1024;

pub const MAX_CRASH_REPORT_BYTES: usize = 16 * 1024;
const CRASH_REPORT_FILENAME: &str = "last_crash.json";
const MAX_CRASH_REASON_CHARS: usize = 256;
const ALLOWED_CRASH_SLOTS: &[&str] = &[
    "main",
    "lyceum-research",
    "lyceum-research-win",
    "library-calibre",
    "library-calibre-window",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CrashKind {
    RustPanic,
    WebkitProcessTerminated,
    WebkitCrashLoop,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashReportDto {
    pub id: String,
    pub kind: CrashKind,
    pub occurred_at: String,
    pub app_version: String,
    pub os: String,
    pub slot: Option<String>,
    pub reason: Option<String>,
    pub detail: String,
    pub is_webkit_crash: bool,
    pub prompt_recovery: bool,
}

pub struct DiagnosticsLog {
    path: PathBuf,
    lock: Mutex<()>,
}

impl DiagnosticsLog {
    pub fn open(app_data_dir: &Path) -> Self {
        let log_dir = app_data_dir.join("logs");
        let _ = fs::create_dir_all(&log_dir);
        Self {
            path: log_dir.join("desk.log"),
            lock: Mutex::new(()),
        }
    }

    pub fn path_string(&self) -> String {
        self.path.to_string_lossy().to_string()
    }

    pub fn record(&self, level: &str, source: &str, message: &str) {
        let Ok(_guard) = self.lock.lock() else {
            return;
        };
        if let Ok(meta) = fs::metadata(&self.path) {
            if meta.len() >= MAX_LOG_BYTES {
                let backup = self.path.with_extension("log.1");
                let _ = fs::remove_file(&backup);
                let _ = fs::rename(&self.path, &backup);
            }
        }
        let clean_level = sanitize_tag(level, "INFO");
        let clean_source = sanitize_tag(source, "desk");
        let redacted = redact_secrets(message);
        let clean_msg: String = redacted
            .trim()
            .replace('\r', "")
            .chars()
            .take(MAX_MESSAGE_CHARS)
            .collect();
        if clean_msg.is_empty() {
            return;
        }
        let line = format!("{} [{}] [{}] {}\n", utc_stamp(), clean_level, clean_source, clean_msg);
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&self.path) {
            let _ = file.write_all(line.as_bytes());
        }
    }

    pub fn tail(&self, max_lines: usize) -> Result<Vec<String>, String> {
        let _guard = self.lock.lock().map_err(|_| "Log lock poisoned.".to_string())?;
        let meta = match fs::symlink_metadata(&self.path) {
            Ok(meta) => meta,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(err) => return Err(err.to_string()),
        };
        if meta.file_type().is_symlink() {
            return Err("Refusing to read symlinked diagnostics log.".to_string());
        }
        if !meta.file_type().is_file() {
            return Err("Refusing to read non-regular diagnostics log.".to_string());
        }

        let mut file = match File::open(&self.path) {
            Ok(file) => file,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(err) => return Err(err.to_string()),
        };
        let file_len = file.metadata().map_err(|err| err.to_string())?.len();
        if file_len == 0 {
            return Ok(Vec::new());
        }

        let cap = max_lines.clamp(1, 2000);
        let mut remaining_budget = MAX_LOG_BYTES.min(file_len);
        let mut cursor = file_len;
        let mut chunks: Vec<Vec<u8>> = Vec::new();
        let mut newline_count = 0usize;

        while cursor > 0 && remaining_budget > 0 && newline_count <= cap {
            let to_read = TAIL_CHUNK_BYTES.min(cursor).min(remaining_budget);
            cursor -= to_read;
            remaining_budget -= to_read;
            file.seek(SeekFrom::Start(cursor))
                .map_err(|err| err.to_string())?;
            let mut buf = vec![0u8; to_read as usize];
            file.read_exact(&mut buf).map_err(|err| err.to_string())?;
            newline_count += buf.iter().filter(|&&b| b == b'\n').count();
            chunks.push(buf);
        }

        let total_bytes: usize = chunks.iter().map(Vec::len).sum();
        let mut combined = Vec::with_capacity(total_bytes);
        for chunk in chunks.into_iter().rev() {
            combined.extend_from_slice(&chunk);
        }

        let decoded = String::from_utf8_lossy(&combined);
        let slice = if cursor > 0 {
            match decoded.find('\n') {
                Some(idx) => &decoded[idx + 1..],
                None => decoded.as_ref(),
            }
        } else {
            decoded.as_ref()
        };

        let lines: Vec<String> = slice.lines().map(str::to_string).collect();
        let start = lines.len().saturating_sub(cap);
        Ok(lines[start..].to_vec())
    }

    pub fn clear(&self) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "Log lock poisoned.".to_string())?;
        if self.path.exists() {
            fs::write(&self.path, b"").map_err(|err| err.to_string())?;
        }
        Ok(())
    }
}

fn sanitize_tag(raw: &str, fallback: &str) -> String {
    let clean: String = raw
        .trim()
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-' || *ch == '_' || *ch == '.' || *ch == ':')
        .take(32)
        .collect();
    if clean.is_empty() {
        fallback.to_string()
    } else {
        clean
    }
}

pub(crate) fn redact_recovery_keys(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i..].len() >= 68
            && bytes[i..i + 4].eq_ignore_ascii_case(b"VALD")
            && (bytes[i + 4] == b'-' || bytes[i + 4] == b' ')
        {
            let mut end = i + 4;
            let mut groups = 0usize;
            while groups < 11 && end < bytes.len() {
                let sep = bytes[end];
                if sep != b'-' && sep != b' ' {
                    break;
                }
                let expected = if groups < 10 { 5 } else { 3 };
                if end + 1 + expected > bytes.len() {
                    break;
                }
                if bytes[end + 1..end + 1 + expected]
                    .iter()
                    .all(|b| b.is_ascii_alphanumeric())
                {
                    end += 1 + expected;
                    groups += 1;
                } else {
                    break;
                }
            }
            if groups == 11 {
                out.push_str("<REDACTED>");
                i = end;
                continue;
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

/// Unified deterministic secret & home-path scrubber (no `regex` crate).
/// Parity with `src/diagnosticsFormat.ts` across Bearer tokens, auth headers,
/// env/JSON secret keys, GitHub/OpenAI/recovery tokens, URL credentials/query secrets,
/// and OS home directory paths.
pub(crate) fn redact_secrets(input: &str) -> String {
    let s = redact_recovery_keys(input);
    let s = redact_url_userinfo(&s);
    let s = redact_url_query_secrets(&s);
    let s = redact_bearer_tokens(&s);
    let s = redact_auth_headers(&s);
    let s = redact_env_assignments(&s);
    let s = redact_json_secret_fields(&s);
    let s = redact_prefixed_tokens(&s);
    let s = redact_home_paths(&s);
    redact_private_ips(&s)
}

fn is_token_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'+' | b'/' | b'=' | b':' | b'~')
}

fn is_word_boundary_before(bytes: &[u8], i: usize) -> bool {
    i == 0 || !bytes[i - 1].is_ascii_alphanumeric() && bytes[i - 1] != b'_'
}

fn starts_with_ignore_ascii_case(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.len() >= needle.len() && haystack[..needle.len()].eq_ignore_ascii_case(needle)
}

fn redact_bearer_tokens(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if is_word_boundary_before(bytes, i) && starts_with_ignore_ascii_case(&bytes[i..], b"bearer") {
            let mut j = i + 6;
            let ws_start = j;
            while j < bytes.len() && (bytes[j] == b' ' || bytes[j] == b'\t') {
                j += 1;
            }
            if j > ws_start && j < bytes.len() && is_token_byte(bytes[j]) {
                let tok_start = j;
                while j < bytes.len() && is_token_byte(bytes[j]) {
                    j += 1;
                }
                if j > tok_start {
                    out.push_str(&input[i..tok_start]);
                    out.push_str("<REDACTED>");
                    i = j;
                    continue;
                }
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn redact_auth_headers(input: &str) -> String {
    const HEADERS: [&[u8]; 4] = [b"authorization:", b"cookie:", b"set-cookie:", b"x-api-key:"];
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let mut matched: Option<usize> = None;
        if is_word_boundary_before(bytes, i) {
            for hdr in HEADERS {
                if starts_with_ignore_ascii_case(&bytes[i..], hdr) {
                    matched = Some(hdr.len());
                    break;
                }
            }
        }
        if let Some(len) = matched {
            out.push_str(&input[i..i + len]);
            let mut j = i + len;
            while j < bytes.len() && (bytes[j] == b' ' || bytes[j] == b'\t') {
                out.push(bytes[j] as char);
                j += 1;
            }
            while j < bytes.len() && bytes[j] != b'\n' && bytes[j] != b'\r' && bytes[j] != b'"' && bytes[j] != b',' {
                j += 1;
            }
            out.push_str("<REDACTED>");
            i = j;
            continue;
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn redact_env_assignments(input: &str) -> String {
    const FIXED_KEYS: [&[u8]; 5] = [
        b"API_SERVER_KEY=",
        b"FORGEJO_TOKEN=",
        b"GH_TOKEN=",
        b"GITHUB_TOKEN=",
        b"VALDORIAN_",
    ];
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if is_word_boundary_before(bytes, i) {
            let mut eq_pos: Option<usize> = None;
            for key in FIXED_KEYS {
                if starts_with_ignore_ascii_case(&bytes[i..], key) {
                    if key.ends_with(b"=") {
                        eq_pos = Some(i + key.len());
                    } else {
                        let mut k = i + key.len();
                        while k < bytes.len() && (bytes[k].is_ascii_alphanumeric() || bytes[k] == b'_') {
                            k += 1;
                        }
                        if k < bytes.len() && bytes[k] == b'=' {
                            eq_pos = Some(k + 1);
                        }
                    }
                    break;
                }
            }
            if let Some(val_start) = eq_pos {
                out.push_str(&input[i..val_start]);
                let mut j = val_start;
                if j < bytes.len() && (bytes[j] == b'"' || bytes[j] == b'\'') {
                    let quote = bytes[j];
                    j += 1;
                    while j < bytes.len() && bytes[j] != quote && bytes[j] != b'\n' {
                        j += 1;
                    }
                    if j < bytes.len() && bytes[j] == quote {
                        j += 1;
                    }
                } else {
                    while j < bytes.len() && !bytes[j].is_ascii_whitespace() && bytes[j] != b';' && bytes[j] != b'&' {
                        j += 1;
                    }
                }
                out.push_str("<REDACTED>");
                i = j;
                continue;
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn redact_json_secret_fields(input: &str) -> String {
    const JSON_KEYS: [&[u8]; 14] = [
        b"\"access_token\"",
        b"\"refresh_token\"",
        b"\"challenge_token\"",
        b"\"secret_base32\"",
        b"\"totp_secret\"",
        b"\"otpauth_uri\"",
        b"\"passphrase\"",
        b"\"recovery_key\"",
        b"\"backup_codes\"",
        b"\"api_key\"",
        b"\"invite_code\"",
        b"\"bootstrap_token\"",
        b"\"current_password\"",
        b"\"formatted_key\"",
    ];
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let mut matched: Option<usize> = None;
        for key in JSON_KEYS {
            if starts_with_ignore_ascii_case(&bytes[i..], key) {
                matched = Some(key.len());
                break;
            }
        }
        if let Some(len) = matched {
            let mut j = i + len;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b':' {
                j += 1;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b'"' {
                    out.push_str(&input[i..j]);
                    out.push_str("\"<REDACTED>\"");
                    j += 1;
                    while j < bytes.len() {
                        if bytes[j] == b'\\' && j + 1 < bytes.len() {
                            j += 2;
                            continue;
                        }
                        if bytes[j] == b'"' {
                            j += 1;
                            break;
                        }
                        j += 1;
                    }
                    i = j;
                    continue;
                } else if j < bytes.len() && bytes[j] == b'[' {
                    out.push_str(&input[i..j]);
                    out.push_str("[\"<REDACTED>\"]");
                    let mut depth = 0usize;
                    let mut in_str = false;
                    while j < bytes.len() {
                        if in_str {
                            if bytes[j] == b'\\' && j + 1 < bytes.len() {
                                j += 2;
                                continue;
                            }
                            if bytes[j] == b'"' {
                                in_str = false;
                            }
                        } else if bytes[j] == b'"' {
                            in_str = true;
                        } else if bytes[j] == b'[' {
                            depth += 1;
                        } else if bytes[j] == b']' {
                            depth = depth.saturating_sub(1);
                            if depth == 0 {
                                j += 1;
                                break;
                            }
                        }
                        j += 1;
                    }
                    i = j;
                    continue;
                }
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn redact_prefixed_tokens(input: &str) -> String {
    const PREFIXES: [(&[u8], usize); 3] = [
        (b"github_pat_", 12),
        (b"ghp_", 12),
        (b"sk-", 16),
    ];
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if is_word_boundary_before(bytes, i) {
            let mut hit = false;
            for (prefix, min_tail) in PREFIXES {
                if bytes[i..].starts_with(prefix) {
                    let mut j = i + prefix.len();
                    while j < bytes.len() && (bytes[j].is_ascii_alphanumeric() || bytes[j] == b'_' || bytes[j] == b'-') {
                        j += 1;
                    }
                    if j - (i + prefix.len()) >= min_tail {
                        out.push_str("<REDACTED>");
                        i = j;
                        hit = true;
                        break;
                    }
                }
            }
            if hit {
                continue;
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn redact_url_userinfo(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let scheme_len = if starts_with_ignore_ascii_case(&bytes[i..], b"https://") {
            Some(8)
        } else if starts_with_ignore_ascii_case(&bytes[i..], b"http://") {
            Some(7)
        } else {
            None
        };
        if let Some(len) = scheme_len {
            let auth_start = i + len;
            let mut j = auth_start;
            let mut at_pos = None;
            while j < bytes.len()
                && !bytes[j].is_ascii_whitespace()
                && bytes[j] != b'/'
                && bytes[j] != b'?'
                && bytes[j] != b'#'
            {
                if bytes[j] == b'@' {
                    at_pos = Some(j);
                    break;
                }
                j += 1;
            }
            if let Some(at) = at_pos {
                if at > auth_start {
                    out.push_str(&input[i..auth_start]);
                    out.push_str("<REDACTED>@");
                    i = at + 1;
                    continue;
                }
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn redact_url_query_secrets(input: &str) -> String {
    const PARAMS: [&[u8]; 5] = [b"token=", b"api_key=", b"access_token=", b"key=", b"secret="];
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if i > 0 && (bytes[i - 1] == b'?' || bytes[i - 1] == b'&') {
            let mut matched = None;
            for param in PARAMS {
                if starts_with_ignore_ascii_case(&bytes[i..], param) {
                    matched = Some(param.len());
                    break;
                }
            }
            if let Some(len) = matched {
                out.push_str(&input[i..i + len]);
                let mut j = i + len;
                while j < bytes.len()
                    && !bytes[j].is_ascii_whitespace()
                    && bytes[j] != b'&'
                    && bytes[j] != b'#'
                    && bytes[j] != b'"'
                    && bytes[j] != b'\''
                {
                    j += 1;
                }
                out.push_str("<REDACTED>");
                i = j;
                continue;
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn redact_home_paths(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let prefix_len = if bytes[i..].starts_with(b"/home/") {
            Some((6usize, b'/'))
        } else if bytes[i..].starts_with(b"/Users/") {
            Some((7usize, b'/'))
        } else if bytes[i..].len() >= 11
            && bytes[i].is_ascii_alphabetic()
            && starts_with_ignore_ascii_case(&bytes[i + 1..], b":\\\\users\\\\")
        {
            Some((11usize, b'\\'))
        } else if bytes[i..].len() >= 9
            && bytes[i].is_ascii_alphabetic()
            && starts_with_ignore_ascii_case(&bytes[i + 1..], b":\\users\\")
        {
            Some((9usize, b'\\'))
        } else {
            None
        };
        if let Some((plen, sep)) = prefix_len {
            let user_start = i + plen;
            let mut j = user_start;
            while j < bytes.len()
                && bytes[j] != sep
                && !bytes[j].is_ascii_whitespace()
                && bytes[j] != b'"'
                && bytes[j] != b'\''
                && bytes[j] != b')'
            {
                j += 1;
            }
            if j > user_start {
                out.push('~');
                i = j;
                continue;
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn is_private_ipv4_octets(o: [u8; 4]) -> bool {
    o[0] == 10
        || (o[0] == 172 && (16..=31).contains(&o[1]))
        || (o[0] == 192 && o[1] == 168)
        || (o[0] == 169 && o[1] == 254)
        || (o[0] == 100 && (64..=127).contains(&o[1]))
}

fn try_parse_ipv4_at(bytes: &[u8], start: usize) -> Option<([u8; 4], usize)> {
    if start > 0
        && (bytes[start - 1].is_ascii_alphanumeric()
            || bytes[start - 1] == b'.'
            || bytes[start - 1] == b'_')
    {
        return None;
    }
    let mut pos = start;
    let mut octets = [0u8; 4];
    for (idx, slot) in octets.iter_mut().enumerate() {
        let seg_start = pos;
        let mut val: u16 = 0;
        let mut digits = 0usize;
        while pos < bytes.len() && bytes[pos].is_ascii_digit() && digits < 3 {
            val = val * 10 + u16::from(bytes[pos] - b'0');
            pos += 1;
            digits += 1;
        }
        if digits == 0 || val > 255 {
            return None;
        }
        // Reject more than 3 consecutive digits in an octet
        if pos < bytes.len() && bytes[pos].is_ascii_digit() {
            return None;
        }
        // Reject leading zeros on multi-digit octets (e.g. 010)
        if digits > 1 && bytes[seg_start] == b'0' {
            return None;
        }
        *slot = val as u8;
        if idx < 3 {
            if pos >= bytes.len() || bytes[pos] != b'.' {
                return None;
            }
            pos += 1;
        }
    }
    if pos < bytes.len()
        && (bytes[pos].is_ascii_alphanumeric() || bytes[pos] == b'.' || bytes[pos] == b'_')
    {
        return None;
    }
    Some((octets, pos))
}

fn try_parse_private_ipv6_at(input: &str, start: usize) -> Option<usize> {
    let bytes = input.as_bytes();
    if start > 0 && (bytes[start - 1].is_ascii_hexdigit() || bytes[start - 1] == b':') {
        return None;
    }
    if bytes.len().saturating_sub(start) < 6 {
        return None;
    }
    // Quick prefix check: 4 hex digits followed by ':'
    if !(bytes[start].is_ascii_hexdigit()
        && bytes[start + 1].is_ascii_hexdigit()
        && bytes[start + 2].is_ascii_hexdigit()
        && bytes[start + 3].is_ascii_hexdigit()
        && bytes[start + 4] == b':')
    {
        return None;
    }
    let first_hex = &input[start..start + 4];
    let first_seg = u16::from_str_radix(first_hex, 16).ok()?;
    let is_link_local_or_ula = (first_seg & 0xffc0) == 0xfe80 || (first_seg & 0xfe00) == 0xfc00;
    if !is_link_local_or_ula {
        return None;
    }

    let mut end = start + 5;
    while end < bytes.len()
        && (bytes[end].is_ascii_hexdigit() || bytes[end] == b':' || bytes[end] == b'.')
    {
        end += 1;
    }
    // Strip a single trailing ':' if it is not '::' (e.g. "fe80::1: message")
    while end > start + 2 && bytes[end - 1] == b':' && bytes[end - 2] != b':' {
        end -= 1;
    }
    let candidate = &input[start..end];
    let parsed: Ipv6Addr = candidate.parse().ok()?;
    let seg0 = parsed.segments()[0];
    if (seg0 & 0xffc0) != 0xfe80 && (seg0 & 0xfe00) != 0xfc00 {
        return None;
    }
    // Optionally consume a link-local zone ID like %eth0 or %wlan0
    if end < bytes.len() && bytes[end] == b'%' {
        let mut z = end + 1;
        while z < bytes.len()
            && (bytes[z].is_ascii_alphanumeric() || bytes[z] == b'_' || bytes[z] == b'-')
        {
            z += 1;
        }
        if z > end + 1 {
            end = z;
        }
    }
    Some(end)
}

fn redact_private_ips(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            if let Some((octets, end)) = try_parse_ipv4_at(bytes, i) {
                if is_private_ipv4_octets(octets) {
                    out.push_str("<REDACTED_IP>");
                    i = end;
                    continue;
                }
            }
        }
        if bytes[i].is_ascii_hexdigit() {
            if let Some(end) = try_parse_private_ipv6_at(input, i) {
                out.push_str("<REDACTED_IP>");
                i = end;
                continue;
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn sanitize_crash_report(report: &CrashReportDto) -> CrashReportDto {
    let id = {
        let trimmed: String = report.id.trim().chars().take(128).collect();
        if trimmed.is_empty() {
            uuid::Uuid::new_v4().to_string()
        } else {
            trimmed
        }
    };
    let occurred_at = {
        let trimmed: String = report.occurred_at.trim().chars().take(64).collect();
        if trimmed.is_empty() {
            utc_stamp()
        } else {
            trimmed
        }
    };
    let app_version: String = report.app_version.trim().chars().take(64).collect();
    let os: String = report.os.trim().chars().take(32).collect();
    let slot = report
        .slot
        .as_deref()
        .map(str::trim)
        .filter(|s| ALLOWED_CRASH_SLOTS.contains(s))
        .map(str::to_string);
    let reason = report
        .reason
        .as_deref()
        .map(|r| {
            redact_secrets(r)
                .trim()
                .replace('\r', "")
                .chars()
                .take(MAX_CRASH_REASON_CHARS)
                .collect::<String>()
        })
        .filter(|s| !s.is_empty());
    let detail = redact_secrets(&report.detail).trim().replace('\r', "");

    CrashReportDto {
        id,
        kind: report.kind,
        occurred_at,
        app_version,
        os,
        slot,
        reason,
        detail,
        is_webkit_crash: report.is_webkit_crash,
        prompt_recovery: report.prompt_recovery,
    }
}

fn truncate_str_to_char_boundary(s: &mut String, max_bytes: usize) {
    if s.len() <= max_bytes {
        return;
    }
    let mut new_len = max_bytes;
    while new_len > 0 && !s.is_char_boundary(new_len) {
        new_len -= 1;
    }
    s.truncate(new_len);
}

fn serialize_bounded_crash_report(report: &CrashReportDto) -> Result<Vec<u8>, String> {
    let mut sanitized = sanitize_crash_report(report);
    let mut bytes = serde_json::to_vec(&sanitized)
        .map_err(|_| "Could not serialize crash report.".to_string())?;
    while bytes.len() > MAX_CRASH_REPORT_BYTES {
        let excess = bytes.len() - MAX_CRASH_REPORT_BYTES;
        if !sanitized.detail.is_empty() {
            let target_len = sanitized.detail.len().saturating_sub(excess.max(1));
            truncate_str_to_char_boundary(&mut sanitized.detail, target_len);
        } else if let Some(ref mut reason) = sanitized.reason {
            if !reason.is_empty() {
                let target_len = reason.len().saturating_sub(excess.max(1));
                truncate_str_to_char_boundary(reason, target_len);
            } else {
                sanitized.reason = None;
            }
        } else {
            return Err("Crash report exceeds maximum size.".to_string());
        }
        bytes = serde_json::to_vec(&sanitized)
            .map_err(|_| "Could not serialize crash report.".to_string())?;
    }
    Ok(bytes)
}

fn remove_regular_file_best_effort(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if !meta.file_type().is_symlink() && meta.is_file() {
            let _ = fs::remove_file(path);
        }
    }
}

/// Panic-free, lock-free atomic writer for `<app_data_dir>/last_crash.json`.
/// Never acquires `DiagnosticsLog`'s mutex and never calls `unwrap()`/`expect()`.
pub(crate) fn write_crash_report(app_data_dir: &Path, report: &CrashReportDto) -> Result<(), String> {
    const GENERIC_ERR: &str = "Could not write crash report.";
    let payload = serialize_bounded_crash_report(report)?;

    if fs::symlink_metadata(app_data_dir).is_err() {
        fs::create_dir_all(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    }
    let dir_meta = fs::symlink_metadata(app_data_dir).map_err(|_| GENERIC_ERR.to_string())?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err("Refusing to write crash report into symlinked directory.".to_string());
    }

    let target_path = app_data_dir.join(CRASH_REPORT_FILENAME);
    if let Ok(meta) = fs::symlink_metadata(&target_path) {
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err("Refusing to overwrite symlinked crash report.".to_string());
        }
    }

    let suffix = uuid::Uuid::new_v4().simple().to_string();
    let tmp_path = app_data_dir.join(format!(".{CRASH_REPORT_FILENAME}-{suffix}.tmp"));
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&tmp_path).map_err(|_| GENERIC_ERR.to_string())?;
    let write_res = (|| -> Result<(), String> {
        file.write_all(&payload).map_err(|_| GENERIC_ERR.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(fs::Permissions::from_mode(0o600))
                .map_err(|_| GENERIC_ERR.to_string())?;
        }
        file.sync_all().map_err(|_| GENERIC_ERR.to_string())?;
        Ok(())
    })();
    drop(file);
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if fs::rename(&tmp_path, &target_path).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return Err(GENERIC_ERR.to_string());
    }
    Ok(())
}

pub(crate) fn read_pending_crash_report(
    app_data_dir: &Path,
) -> Result<Option<CrashReportDto>, String> {
    match fs::symlink_metadata(app_data_dir) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        _ => return Err("Refusing to read crash report from symlinked directory.".to_string()),
    }

    let target_path = app_data_dir.join(CRASH_REPORT_FILENAME);
    #[cfg(not(unix))]
    {
        match fs::symlink_metadata(&target_path) {
            Ok(meta) if !meta.file_type().is_symlink() && meta.is_file() => {}
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
            _ => return Err("Refusing to read symlinked crash report.".to_string()),
        }
    }

    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let flag = crate::mcp::trust::unix_o_nofollow_flag();
        if flag != 0 {
            opts.custom_flags(flag);
        }
    }
    let file = match opts.open(&target_path) {
        Ok(file) => file,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("Refusing to read symlinked or inaccessible crash report.".to_string()),
    };

    let meta = file
        .metadata()
        .map_err(|_| "Could not inspect crash report.".to_string())?;
    if !meta.is_file() {
        return Err("Refusing to read non-regular crash report.".to_string());
    }

    let mut buf = Vec::new();
    file.take((MAX_CRASH_REPORT_BYTES as u64) + 1)
        .read_to_end(&mut buf)
        .map_err(|_| "Could not read crash report.".to_string())?;

    if buf.len() > MAX_CRASH_REPORT_BYTES {
        remove_regular_file_best_effort(&target_path);
        return Ok(None);
    }

    match serde_json::from_slice::<CrashReportDto>(&buf) {
        Ok(report) => Ok(Some(report)),
        Err(_) => {
            remove_regular_file_best_effort(&target_path);
            Ok(None)
        }
    }
}

pub(crate) fn dismiss_crash_report_file(
    app_data_dir: &Path,
    expected_id: Option<&str>,
) -> Result<(), String> {
    match fs::symlink_metadata(app_data_dir) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_dir() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(()),
        _ => return Err("Refusing to dismiss crash report in symlinked directory.".to_string()),
    }

    let target_path = app_data_dir.join(CRASH_REPORT_FILENAME);
    match fs::symlink_metadata(&target_path) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_file() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(()),
        _ => return Err("Refusing to remove symlinked crash report.".to_string()),
    }

    if let Some(expected) = expected_id {
        match read_pending_crash_report(app_data_dir)? {
            Some(existing) if existing.id != expected => return Ok(()),
            None => return Ok(()),
            Some(_) => {}
        }
    }

    match fs::symlink_metadata(&target_path) {
        Ok(meta) if !meta.file_type().is_symlink() && meta.is_file() => {
            match fs::remove_file(&target_path) {
                Ok(()) => Ok(()),
                Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
                Err(_) => Err("Could not dismiss crash report.".to_string()),
            }
        }
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
        _ => Err("Refusing to remove symlinked crash report.".to_string()),
    }
}

pub(crate) fn utc_stamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = secs / 86_400;
    let rem = secs % 86_400;
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;
    let (year, month, day) = civil_from_days(days as i64);
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u32;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(m <= 2);
    (year, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_tails_and_clears_log_entries() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-diagnostics-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let log = DiagnosticsLog::open(&dir);
        log.record("INFO", "boot", "Desk started");
        log.record("ERROR", "reader", "Something failed");
        log.record("WARN", "mcp", "Port busy");

        let last_two = log.tail(2).expect("tail");
        assert_eq!(last_two.len(), 2);
        assert!(last_two[0].contains("[ERROR] [reader] Something failed"));
        assert!(last_two[1].contains("[WARN] [mcp] Port busy"));

        log.clear().expect("clear");
        assert!(log.tail(10).expect("after clear").is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn tail_handles_missing_multi_chunk_multibyte_utf8_and_symlinks() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-diagnostics-tail-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let log = DiagnosticsLog::open(&dir);

        // Missing file returns empty Vec
        assert!(log.tail(10).expect("missing file").is_empty());

        // Write > 20 KiB with multibyte UTF-8 characters ("—", "⚡", "日本語") straddling 16 KiB boundaries
        let mut content = String::new();
        for i in 0..320 {
            content.push_str(&format!(
                "2026-12-09T00:00:00Z [INFO] [boot] line-{i:04} — ⚡ 日本語 payload padding text to exceed sixteen kilobytes cleanly\n"
            ));
        }
        assert!(content.len() > (TAIL_CHUNK_BYTES as usize));
        fs::write(&log.path, content.as_bytes()).expect("write big log");

        let last_five = log.tail(5).expect("tail 5");
        assert_eq!(last_five.len(), 5);
        assert!(last_five[0].contains("line-0315 — ⚡ 日本語"));
        assert!(last_five[4].contains("line-0319 — ⚡ 日本語"));

        let last_260 = log.tail(260).expect("tail 260 across chunk boundary");
        assert_eq!(last_260.len(), 260);
        assert!(last_260[0].contains("line-0060 — ⚡ 日本語"));
        assert!(last_260[259].contains("line-0319 — ⚡ 日本語"));
        assert!(!last_260.iter().any(|line| line.contains('\u{FFFD}')));

        #[cfg(unix)]
        {
            let target = dir.join("other.txt");
            fs::write(&target, b"secret\n").expect("write target");
            let _ = fs::remove_file(&log.path);
            std::os::unix::fs::symlink(&target, &log.path).expect("create symlink");
            let err = log.tail(5).expect_err("symlink must be rejected");
            assert!(err.contains("symlink"));
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn redact_secrets_scrubs_tokens_headers_json_env_urls_and_home_paths() {
        // Assemble synthetic fixtures dynamically so pre-push leak-check stays at 0 findings.
        let bearer_val = ["supersecret", "_tok_", "999"].concat();
        let gh_tok = ["ghp", "_", "abcdefghijklmnopqrstuvwxyz123456"].concat();
        let sk_tok = ["sk", "-proj-", "1234567890abcdef1234567890"].concat();
        let linux_home = ["/", "home", "/", "exampleuser", "/.hermes/.env"].concat();
        let mac_home = ["/", "Users", "/", "macuser", "/desk"].concat();
        let sample = format!(
            "Authorization: Bearer {bearer_val}\n\
            X-API-Key: key123\n\
            API_SERVER_KEY=my_secret_val\n\
            FORGEJO_TOKEN=tok_abc\n\
            VALDORIAN_DESK_MCP_TOKEN=mcp_tok\n\
            {{\"access_token\":\"jwt123\",\"backup_codes\":[\"code1\",\"code2\"],\"passphrase\":\"hunter2\",\"invite_code\":\"inv99\"}}\n\
            {gh_tok}\n\
            {sk_tok}\n\
            https://alice:pw123@example.invalid/v1?api_key=abc&token=xyz\n\
            {linux_home} {mac_home}"
        );
        let scrubbed = redact_secrets(&sample);
        assert!(!scrubbed.contains(&bearer_val));
        assert!(!scrubbed.contains("key123"));
        assert!(!scrubbed.contains("my_secret_val"));
        assert!(!scrubbed.contains("tok_abc"));
        assert!(!scrubbed.contains("mcp_tok"));
        assert!(!scrubbed.contains("jwt123"));
        assert!(!scrubbed.contains("code1"));
        assert!(!scrubbed.contains("hunter2"));
        assert!(!scrubbed.contains("inv99"));
        assert!(!scrubbed.contains(&gh_tok));
        assert!(!scrubbed.contains(&sk_tok));
        assert!(!scrubbed.contains("alice:pw123"));
        assert!(!scrubbed.contains("api_key=abc"));
        assert!(!scrubbed.contains("token=xyz"));
        assert!(!scrubbed.contains("exampleuser"));
        assert!(!scrubbed.contains("macuser"));
        assert!(scrubbed.contains("~/.hermes/.env"));
        assert!(scrubbed.contains("~/desk"));
    }

    #[test]
    fn redact_secrets_scrubs_private_ips_and_double_escaped_windows_paths() {
        use std::net::Ipv4Addr;

        let ip_10 = Ipv4Addr::new(10, 42, 0, 7).to_string();
        let ip_172 = Ipv4Addr::new(172, 20, 5, 9).to_string();
        let ip_192 = Ipv4Addr::new(192, 168, 4, 12).to_string();
        let ip_link = Ipv4Addr::new(169, 254, 169, 254).to_string();
        let ip_cgnat = Ipv4Addr::new(100, 64, 12, 34).to_string();
        let ip_public = Ipv4Addr::new(198, 51, 100, 23).to_string();
        let ipv6_ll = ["fe80", "::1a2b:3c4d%eth0"].concat();
        let ipv6_ula = ["fd12", ":3456:789a::1"].concat();
        let ipv6_fc = ["fc00", "::99"].concat();
        let win_escaped = ["C:", "\\\\", "Users", "\\\\", "winuser", "\\\\", "desk.db"].concat();
        let win_single = ["D:", "\\", "Users", "\\", "otheruser", "\\", "notes.md"].concat();

        let ver_str = format!("v{}.{}.{}.{}", 10, 0, 1, 2);
        let sample = format!(
            "peers={ip_10},{ip_172},{ip_192},{ip_link},{ip_cgnat} pub={ip_public} {ver_str} \
             v6={ipv6_ll} {ipv6_ula} [{ipv6_fc}]:8080 path=\"{win_escaped}\" {win_single}"
        );
        let scrubbed = redact_secrets(&sample);

        assert!(!scrubbed.contains(&ip_10));
        assert!(!scrubbed.contains(&ip_172));
        assert!(!scrubbed.contains(&ip_192));
        assert!(!scrubbed.contains(&ip_link));
        assert!(!scrubbed.contains(&ip_cgnat));
        assert!(!scrubbed.contains("fe80"));
        assert!(!scrubbed.contains("fd12"));
        assert!(!scrubbed.contains("fc00"));
        assert!(!scrubbed.contains("winuser"));
        assert!(!scrubbed.contains("otheruser"));
        // Public documentation IP and version string remain untouched
        assert!(scrubbed.contains(&ip_public));
        assert!(scrubbed.contains(&ver_str));
        assert!(scrubbed.contains("~\\\\desk.db"));
        assert!(scrubbed.contains("~\\notes.md"));
    }

    #[test]
    fn crash_report_write_read_truncate_reject_oversize_symlink_and_dismiss() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-crash-report-test-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).expect("mkdir");

        // Missing file returns None
        assert!(read_pending_crash_report(&dir).expect("missing").is_none());

        // Oversized UTF-8 detail is truncated on char boundaries to <= 16 KiB, slot allowlisted, reason capped
        let huge_detail = format!(
            "panic at {} {}",
            ["/", "home", "/", "alice", "/src/main.rs"].concat(),
            "⚡日本語".repeat(5000)
        );
        let report = CrashReportDto {
            id: "crash-1".to_string(),
            kind: CrashKind::RustPanic,
            occurred_at: "2026-12-12T00:00:00Z".to_string(),
            app_version: "0.10.1".to_string(),
            os: "linux".to_string(),
            slot: Some("evil-slot".to_string()),
            reason: Some("r".repeat(400)),
            detail: huge_detail,
            is_webkit_crash: false,
            prompt_recovery: true,
        };
        write_crash_report(&dir, &report).expect("write truncated report");

        let raw_bytes = fs::read(dir.join(CRASH_REPORT_FILENAME)).expect("read raw");
        assert!(raw_bytes.len() <= MAX_CRASH_REPORT_BYTES);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dir.join(CRASH_REPORT_FILENAME))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        let loaded = read_pending_crash_report(&dir)
            .expect("read back")
            .expect("present");
        assert_eq!(loaded.id, "crash-1");
        assert_eq!(loaded.slot, None); // disallowed slot stripped
        assert_eq!(loaded.reason.as_deref().map(|s| s.chars().count()), Some(256));
        assert!(!loaded.detail.contains("alice"));
        assert!(loaded.detail.contains("~/src/main.rs"));

        // Mismatched id preserves report
        dismiss_crash_report_file(&dir, Some("different-id")).expect("mismatch dismiss");
        assert!(read_pending_crash_report(&dir).expect("still there").is_some());

        // Matching id removes report
        dismiss_crash_report_file(&dir, Some("crash-1")).expect("match dismiss");
        assert!(read_pending_crash_report(&dir).expect("gone").is_none());

        // Oversized file on disk (> 16 KiB) is rejected and cleaned up
        fs::write(
            dir.join(CRASH_REPORT_FILENAME),
            vec![b'a'; MAX_CRASH_REPORT_BYTES + 10],
        )
        .expect("write oversize");
        assert!(read_pending_crash_report(&dir).expect("oversize").is_none());
        assert!(!dir.join(CRASH_REPORT_FILENAME).exists());

        // Symlinked crash report is rejected fail-closed
        #[cfg(unix)]
        {
            let decoy = dir.join("decoy.json");
            fs::write(&decoy, b"{}").expect("write decoy");
            std::os::unix::fs::symlink(&decoy, dir.join(CRASH_REPORT_FILENAME)).expect("symlink");
            assert!(read_pending_crash_report(&dir).is_err());
            assert!(write_crash_report(&dir, &report).is_err());
            assert!(dismiss_crash_report_file(&dir, None).is_err());
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
