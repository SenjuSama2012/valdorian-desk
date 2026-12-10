use std::fs::{self, OpenOptions};
use std::io::Write;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};

use crate::crypto::{SecretKey32, hex_decode_32, hex_encode, random_bytes};

pub const DEFAULT_BIND_ADDR: &str = "127.0.0.1:8742";
pub const DEFAULT_DATA_DIR: &str = "./data";
pub const DEFAULT_TOTP_ISSUER: &str = "Valdorian Desk";
pub const DEFAULT_MAX_ACCOUNT_BYTES: u64 = 250 * 1024 * 1024; // 250 MiB

#[derive(Debug, Clone)]
pub struct ServerConfig {
    pub bind_addr: SocketAddr,
    pub data_dir: PathBuf,
    pub allow_open_signup: bool,
    pub trust_proxy: bool,
    pub totp_issuer: String,
    pub max_account_bytes: u64,
    pub env_totp_key: Option<SecretKey32>,
    pub env_bootstrap_token: Option<String>,
}

impl ServerConfig {
    pub fn from_env() -> Result<Self, String> {
        let bind_raw = std::env::var("VALDORIAN_BIND_ADDR")
            .unwrap_or_else(|_| DEFAULT_BIND_ADDR.to_string());
        let bind_addr: SocketAddr = bind_raw
            .parse()
            .map_err(|_| "Invalid VALDORIAN_BIND_ADDR (expected ip:port)".to_string())?;

        let data_dir = std::env::var("VALDORIAN_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from(DEFAULT_DATA_DIR));

        let allow_open_signup = parse_bool_env("VALDORIAN_ALLOW_OPEN_SIGNUP", false)?;
        let trust_proxy = parse_bool_env("VALDORIAN_TRUST_PROXY", false)?;

        let totp_issuer = std::env::var("VALDORIAN_TOTP_ISSUER")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| DEFAULT_TOTP_ISSUER.to_string());

        let max_account_bytes = match std::env::var("VALDORIAN_MAX_ACCOUNT_BYTES") {
            Ok(raw) if !raw.trim().is_empty() => raw
                .trim()
                .parse::<u64>()
                .map_err(|_| "Invalid VALDORIAN_MAX_ACCOUNT_BYTES".to_string())?,
            _ => DEFAULT_MAX_ACCOUNT_BYTES,
        };

        let env_totp_key = match std::env::var("VALDORIAN_TOTP_ENCRYPTION_KEY") {
            Ok(raw) if !raw.trim().is_empty() => {
                let bytes = hex_decode_32(&raw).map_err(|_| {
                    "VALDORIAN_TOTP_ENCRYPTION_KEY must be exact 64-char hex".to_string()
                })?;
                Some(SecretKey32::new(bytes))
            }
            _ => None,
        };

        let env_bootstrap_token = match std::env::var("VALDORIAN_BOOTSTRAP_TOKEN") {
            Ok(raw) if !raw.trim().is_empty() => {
                // Validate exact 64-char hex fail-closed on startup
                let _ = hex_decode_32(&raw).map_err(|_| {
                    "VALDORIAN_BOOTSTRAP_TOKEN must be exact 64-char hex".to_string()
                })?;
                Some(raw.trim().to_ascii_lowercase())
            }
            _ => None,
        };

        Ok(Self {
            bind_addr,
            data_dir,
            allow_open_signup,
            trust_proxy,
            totp_issuer,
            max_account_bytes,
            env_totp_key,
            env_bootstrap_token,
        })
    }

    pub fn db_path(&self) -> PathBuf {
        self.data_dir.join("sync.db")
    }

    pub fn totp_key_path(&self) -> PathBuf {
        self.data_dir.join("totp.key")
    }

    pub fn bootstrap_token_path(&self) -> PathBuf {
        self.data_dir.join("bootstrap.token")
    }
}

fn parse_bool_env(name: &str, default: bool) -> Result<bool, String> {
    match std::env::var(name) {
        Ok(val) => match val.trim().to_ascii_lowercase().as_str() {
            "" => Ok(default),
            "1" | "true" | "yes" => Ok(true),
            "0" | "false" | "no" => Ok(false),
            _ => Err(format!("Invalid boolean for {name}")),
        },
        Err(_) => Ok(default),
    }
}

/// Ensures `data_dir` exists with mode `0o700` on Unix and is not a symlink.
pub fn ensure_secure_data_dir(dir: &Path) -> Result<(), String> {
    if let Ok(meta) = fs::symlink_metadata(dir) {
        if meta.file_type().is_symlink() {
            return Err("Data directory must not be a symlink".to_string());
        }
        if !meta.file_type().is_dir() {
            return Err("Data directory path is not a directory".to_string());
        }
    } else {
        fs::create_dir_all(dir).map_err(|_| "Failed to create data directory".to_string())?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o700);
        fs::set_permissions(dir, perms)
            .map_err(|_| "Failed to set 0o700 permissions on data directory".to_string())?;
    }
    Ok(())
}

/// Rejects symlinks on any existing file in `data_dir`.
pub fn reject_if_symlink(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return Err("Refusing to access symlinked file".to_string());
            }
            Ok(())
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("Failed to inspect file metadata".to_string()),
    }
}

/// Atomically creates a new `0o600` file using `create_new(true)` + `sync_all()`.
pub fn write_new_secret_file(path: &Path, content: &str) -> Result<(), String> {
    reject_if_symlink(path)?;
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts
        .open(path)
        .map_err(|_| "Failed to create secret file atomically".to_string())?;
    file.write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|_| "Failed to write secret file".to_string())?;
    Ok(())
}

/// Loads or initializes the 32-byte TOTP encryption key.
/// Fails closed if `has_encrypted_totp_rows` is true and no key is available.
pub fn load_or_init_totp_key(
    cfg: &ServerConfig,
    has_encrypted_totp_rows: bool,
) -> Result<SecretKey32, String> {
    if let Some(ref key) = cfg.env_totp_key {
        return Ok(key.clone());
    }
    let key_path = cfg.totp_key_path();
    reject_if_symlink(&key_path)?;
    if key_path.exists() {
        let raw = fs::read_to_string(&key_path)
            .map_err(|_| "Failed to read TOTP key file".to_string())?;
        let bytes = hex_decode_32(&raw)
            .map_err(|_| "TOTP key file is corrupted (expected 64-char hex)".to_string())?;
        return Ok(SecretKey32::new(bytes));
    }
    if has_encrypted_totp_rows {
        return Err(
            "Fail-closed startup: encrypted TOTP secrets exist in sync.db but totp.key is missing"
                .to_string(),
        );
    }
    let fresh = random_bytes::<32>()?;
    let hex = hex_encode(&fresh);
    write_new_secret_file(&key_path, &format!("{hex}\n"))?;
    Ok(SecretKey32::new(fresh))
}
