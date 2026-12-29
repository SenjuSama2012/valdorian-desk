use serde_json::{Value, json};

use super::super::server::McpState;
use super::{McpVaultSummary, opt_i64, req_str, to_text};

pub(crate) const MAX_FRAMED_VAULT_BYTES: usize = 65_536;

fn truncate_utf8_boundary(s: &str, max_bytes: usize) -> (&str, bool) {
    if s.len() <= max_bytes {
        return (s, false);
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    (&s[..end], true)
}

fn neutralize_vault_close_tag_fixed_point(raw: &str) -> String {
    const NEEDLE: &str = "</untrusted_vault_note>";
    let mut current = raw.to_string();
    loop {
        let lower = current.to_ascii_lowercase();
        let mut next = String::with_capacity(current.len());
        let mut cursor = 0usize;
        let mut changed = false;
        while let Some(rel) = lower[cursor..].find(NEEDLE) {
            let abs = cursor + rel;
            next.push_str(&current[cursor..abs]);
            next.push_str("&lt;/untrusted_vault_note&gt;");
            cursor = abs + NEEDLE.len();
            changed = true;
        }
        next.push_str(&current[cursor..]);
        if !changed {
            return current;
        }
        current = next;
    }
}

/// Frames untrusted vault prose inside `<untrusted_vault_note>...</untrusted_vault_note>`
/// with case-insensitive fixed-point closing-tag neutralization and strict UTF-8 byte capping
/// BEFORE wrapping (explicit headroom reserved for wrapper tags and escape expansion).
pub(crate) fn frame_untrusted_vault_text(raw: &str, max_bytes: usize) -> (String, bool) {
    const OPEN: &str = "<untrusted_vault_note>\n";
    const CLOSE: &str = "\n</untrusted_vault_note>";
    let overhead = OPEN.len() + CLOSE.len();
    let body_budget = max_bytes.saturating_sub(overhead);
    let (mut slice, mut truncated) = truncate_utf8_boundary(raw, body_budget);
    let mut neutralized = neutralize_vault_close_tag_fixed_point(slice);
    while neutralized.len() > body_budget && !slice.is_empty() {
        truncated = true;
        let excess = neutralized.len() - body_budget;
        let shrink = excess.max(1);
        let next_cap = slice.len().saturating_sub(shrink);
        let (shorter, _) = truncate_utf8_boundary(slice, next_cap);
        slice = shorter;
        neutralized = neutralize_vault_close_tag_fixed_point(slice);
    }
    (format!("{OPEN}{neutralized}{CLOSE}"), truncated)
}

fn parse_vault_limit(args: &Value, default: i64, max: i64) -> Result<usize, String> {
    match opt_i64(args, "limit")? {
        None => Ok(default as usize),
        Some(v) if v <= 0 => Err("limit must be a positive integer.".to_string()),
        Some(v) => Ok(v.min(max) as usize),
    }
}

pub(crate) fn dispatch_vault_tool(state: &McpState, name: &str, args: &Value) -> Result<String, String> {
    let host = state.proposals.host();
    host.require_unlocked()?;
    let registry = host
        .vaults()
        .ok_or_else(|| "Vault registry is unavailable.".to_string())?;
    match name {
        "vault_list_mounted" => {
            let items: Vec<McpVaultSummary> = registry
                .list()?
                .into_iter()
                .map(McpVaultSummary::from)
                .collect();
            to_text(&items)
        }
        "vault_list_files" => {
            let vault_id = req_str(args, "vault_id")?;
            let limit = parse_vault_limit(args, 500, 500)?;
            let vault = registry.get(vault_id)?;
            let mut files = crate::vaults::list_files_for_vault(&vault)
                .map_err(|_| crate::vaults::sanitize_vault_error("Could not list vault files."))?;
            files.truncate(limit);
            to_text(&files)
        }
        "vault_list_folders" => {
            let vault_id = req_str(args, "vault_id")?;
            let vault = registry.get(vault_id)?;
            let mut folders = crate::vaults::list_folders_for_vault(&vault)
                .map_err(|_| crate::vaults::sanitize_vault_error("Could not list vault folders."))?;
            folders.truncate(2_000);
            to_text(&folders)
        }
        "vault_read_note" => {
            let vault_id = req_str(args, "vault_id")?;
            let rel_path = req_str(args, "rel_path")?;
            let vault = registry.get(vault_id)?;
            let note = crate::vaults::read_note_for_vault(&vault, rel_path)?;
            let (framed_body, truncated) =
                frame_untrusted_vault_text(&note.body, MAX_FRAMED_VAULT_BYTES);
            let mut payload = json!({
                "untrusted_content": true,
                "vault_id": vault.id,
                "rel_path": note.rel_path,
                "title": note.title,
                "body": framed_body,
                "truncated": truncated,
                "mtime_ms": note.mtime_ms,
            });
            if truncated {
                payload["continuation_hint"] = Value::String(
                    "Note body exceeded 64 KiB and was truncated before untrusted framing."
                        .to_string(),
                );
            }
            to_text(&payload)
        }
        "vault_search_files" => {
            let vault_id = req_str(args, "vault_id")?;
            let query = req_str(args, "query")?;
            let limit = parse_vault_limit(args, 20, 50)?;
            let vault = registry.get(vault_id)?;
            let raw_hits = crate::vaults::search_files_for_vault(&vault, query, limit)?;
            let mut any_truncated = false;
            let hits: Vec<Value> = raw_hits
                .into_iter()
                .map(|hit| {
                    let (framed_snippet, hit_truncated) =
                        frame_untrusted_vault_text(&hit.snippet, MAX_FRAMED_VAULT_BYTES);
                    if hit_truncated {
                        any_truncated = true;
                    }
                    json!({
                        "rel_path": hit.rel_path,
                        "line": hit.line,
                        "snippet": framed_snippet,
                        "truncated": hit_truncated,
                    })
                })
                .collect();
            let mut payload = json!({
                "untrusted_content": true,
                "vault_id": vault.id,
                "hits": hits,
                "truncated": any_truncated,
            });
            if any_truncated {
                payload["continuation_hint"] = Value::String(
                    "One or more search snippets exceeded 64 KiB and were truncated before untrusted framing."
                        .to_string(),
                );
            }
            to_text(&payload)
        }
        _ => Err(format!("Unknown vault tool {name}.")),
    }
}
