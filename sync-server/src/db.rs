use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};

use crate::config::{ensure_secure_data_dir, reject_if_symlink};
use crate::crypto::{hex_encode, random_bytes};

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS accounts (
    id                      TEXT PRIMARY KEY,
    username                TEXT NOT NULL UNIQUE,
    password_hash           TEXT NOT NULL,
    is_owner                INTEGER NOT NULL DEFAULT 0,
    totp_enabled            INTEGER NOT NULL DEFAULT 0,
    totp_secret_enc         BLOB,
    totp_nonce              BLOB,
    totp_pending_enc        BLOB,
    totp_pending_nonce      BLOB,
    totp_pending_expires_at INTEGER,
    totp_pending_attempts   INTEGER NOT NULL DEFAULT 0,
    last_totp_step          INTEGER NOT NULL DEFAULT 0,
    failed_attempts         INTEGER NOT NULL DEFAULT 0,
    locked_until            INTEGER,
    created_at              INTEGER NOT NULL,
    updated_at              INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_single_owner ON accounts(is_owner) WHERE is_owner = 1;

CREATE TABLE IF NOT EXISTS totp_backup_codes (
    id         TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    code_hmac  TEXT NOT NULL,
    used_at    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_backup_codes_account ON totp_backup_codes(account_id);

CREATE TABLE IF NOT EXISTS device_sessions (
    id                      TEXT PRIMARY KEY,
    account_id              TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    device_name             TEXT NOT NULL,
    platform                TEXT NOT NULL,
    access_token_hash       TEXT NOT NULL,
    access_expires_at       INTEGER NOT NULL,
    refresh_token_hash      TEXT NOT NULL UNIQUE,
    prev_refresh_token_hash TEXT,
    refresh_expires_at      INTEGER NOT NULL,
    created_at              INTEGER NOT NULL,
    last_seen_at            INTEGER NOT NULL,
    revoked_at              INTEGER
);
CREATE INDEX IF NOT EXISTS idx_device_sessions_account ON device_sessions(account_id);
CREATE INDEX IF NOT EXISTS idx_device_sessions_access ON device_sessions(access_token_hash);
CREATE INDEX IF NOT EXISTS idx_device_sessions_prev_refresh ON device_sessions(prev_refresh_token_hash);

CREATE TABLE IF NOT EXISTS mfa_challenges (
    id          TEXT PRIMARY KEY,
    account_id  TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
    device_name TEXT NOT NULL,
    platform    TEXT NOT NULL,
    expires_at  INTEGER NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invite_codes (
    code_hash  TEXT PRIMARY KEY,
    created_by TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    used_by    TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS server_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ts          INTEGER NOT NULL,
    event_type  TEXT NOT NULL,
    account_id  TEXT,
    device_id   TEXT,
    status_code INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_key_checks (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    nonce      BLOB NOT NULL,
    ciphertext BLOB NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_deltas (
    seq            INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id     TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    device_id      TEXT NOT NULL,
    delta_id       TEXT NOT NULL,
    entity_type    TEXT NOT NULL,
    entity_sync_id TEXT NOT NULL,
    op             TEXT NOT NULL,
    hlc            TEXT NOT NULL,
    nonce          BLOB NOT NULL,
    ciphertext     BLOB NOT NULL,
    byte_len       INTEGER NOT NULL,
    created_at     INTEGER NOT NULL,
    UNIQUE(account_id, delta_id)
);
CREATE INDEX IF NOT EXISTS idx_sync_deltas_account_seq ON sync_deltas(account_id, seq);

CREATE TABLE IF NOT EXISTS sync_account_usage (
    account_id  TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    delta_count INTEGER NOT NULL DEFAULT 0,
    updated_at  INTEGER NOT NULL
);
"#;

type DbJob = Box<dyn FnOnce(&mut Connection) + Send + 'static>;

/// Single-writer SQLite WAL handle: serializes all DB access onto one dedicated OS thread
/// so concurrent HTTP requests never race on TOCTOU state transitions or hit SQLITE_BUSY.
#[derive(Clone)]
pub struct DbHandle {
    tx: mpsc::SyncSender<DbJob>,
}

impl DbHandle {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            ensure_secure_data_dir(parent)?;
        }
        reject_if_symlink(db_path)?;

        let path_owned = db_path.to_path_buf();
        let (init_tx, init_rx) = mpsc::channel::<Result<(), String>>();
        let (job_tx, job_rx) = mpsc::sync_channel::<DbJob>(256);

        std::thread::Builder::new()
            .name("valdorian-sync-db".to_string())
            .spawn(move || {
                let open_res = open_and_init_connection(&path_owned);
                match open_res {
                    Ok(mut conn) => {
                        let _ = init_tx.send(Ok(()));
                        while let Ok(job) = job_rx.recv() {
                            job(&mut conn);
                        }
                    }
                    Err(err) => {
                        let _ = init_tx.send(Err(err));
                    }
                }
            })
            .map_err(|_| "Failed to spawn DB writer thread".to_string())?;

        init_rx
            .recv()
            .map_err(|_| "DB writer thread exited during init".to_string())??;

        Ok(Self { tx: job_tx })
    }

    pub async fn exec<F, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&mut Connection) -> Result<T, String> + Send + 'static,
        T: Send + 'static,
    {
        let (resp_tx, resp_rx) = tokio::sync::oneshot::channel::<Result<T, String>>();
        let job: DbJob = Box::new(move |conn: &mut Connection| {
            let res = f(conn);
            let _ = resp_tx.send(res);
        });
        let tx = self.tx.clone();
        tokio::task::spawn_blocking(move || tx.send(job))
            .await
            .map_err(|_| "DB dispatch task panicked".to_string())?
            .map_err(|_| "DB writer channel closed".to_string())?;
        resp_rx
            .await
            .map_err(|_| "DB writer dropped response".to_string())?
    }
}

fn open_and_init_connection(db_path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(db_path).map_err(|_| "Failed to open sync.db".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(db_path, fs::Permissions::from_mode(0o600));
    }
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;
         PRAGMA foreign_keys = ON;",
    )
    .map_err(|_| "Failed to configure SQLite WAL pragmas".to_string())?;
    conn.execute_batch(SCHEMA_SQL)
        .map_err(|_| "Failed to initialize sync.db schema".to_string())?;
    Ok(conn)
}

pub fn record_audit(
    conn: &Connection,
    event_type: &str,
    account_id: Option<&str>,
    device_id: Option<&str>,
    status_code: u16,
) {
    let _ = conn.execute(
        "INSERT INTO audit_events (ts, event_type, account_id, device_id, status_code)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![now_unix(), event_type, account_id, device_id, status_code as i64],
    );
}

/// Opportunistic retention/pruning cap to prevent unbounded SQLite growth.
pub fn prune_expired(conn: &Connection, now: i64) {
    let _ = conn.execute("DELETE FROM mfa_challenges WHERE expires_at < ?1", params![now]);
    let seven_days_ago = now - 7 * 86_400;
    let _ = conn.execute(
        "DELETE FROM invite_codes WHERE used_at IS NULL AND expires_at < ?1",
        params![seven_days_ago],
    );
    let ninety_days_ago = now - 90 * 86_400;
    let _ = conn.execute(
        "DELETE FROM device_sessions WHERE (revoked_at IS NOT NULL AND revoked_at < ?1) OR refresh_expires_at < ?1",
        params![ninety_days_ago],
    );
    let _ = conn.execute(
        "DELETE FROM audit_events WHERE id NOT IN (SELECT id FROM audit_events ORDER BY id DESC LIMIT 50000)",
        [],
    );
}

pub fn count_accounts(conn: &Connection) -> Result<i64, String> {
    conn.query_row("SELECT COUNT(*) FROM accounts", [], |row| row.get(0))
        .map_err(|_| "Database error".to_string())
}

pub fn has_encrypted_totp_rows(conn: &Connection) -> Result<bool, String> {
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM accounts WHERE totp_secret_enc IS NOT NULL OR totp_pending_enc IS NOT NULL",
            [],
            |row| row.get(0),
        )
        .map_err(|_| "Database error".to_string())?;
    Ok(count > 0)
}

pub fn get_meta(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT value FROM server_meta WHERE key = ?1",
        params![key],
        |row| row.get(0),
    )
    .optional()
    .map_err(|_| "Database error".to_string())
}

pub fn set_meta(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO server_meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|_| "Database error".to_string())?;
    Ok(())
}

/// Runs SQLite's online backup API from `<data_dir>/sync.db` to `<dest>` atomically with `0o600` permissions,
/// rejecting symlinks and preventing self-overwrite inside `<data_dir>`.
pub fn run_online_backup(data_dir: &Path, dest: &Path) -> Result<(), String> {
    let canonical_data = fs::canonicalize(data_dir)
        .map_err(|_| "Data directory does not exist or cannot be resolved".to_string())?;
    let src_db = canonical_data.join("sync.db");
    reject_if_symlink(&src_db)?;
    if !src_db.is_file() {
        return Err("sync.db does not exist in data directory".to_string());
    }

    // Normalize empty parent (bare filename) to "."
    let raw_parent = match dest.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let canonical_parent = fs::canonicalize(raw_parent)
        .map_err(|_| "Backup destination parent directory does not exist".to_string())?;

    let file_name = dest
        .file_name()
        .ok_or_else(|| "Invalid backup destination filename".to_string())?;
    let resolved_dest = canonical_parent.join(file_name);

    // Block destination inside canonical data_dir (prevents overwriting live sync.db)
    if resolved_dest.starts_with(&canonical_data) {
        return Err("Backup destination must be outside VALDORIAN_DATA_DIR".to_string());
    }

    if let Ok(meta) = fs::symlink_metadata(&resolved_dest) {
        if meta.file_type().is_symlink() {
            return Err("Backup destination must not be a symlink".to_string());
        }
        if meta.file_type().is_dir() {
            return Err("Backup destination must not be a directory".to_string());
        }
    }

    let rand_suffix = hex_encode(&random_bytes::<12>()?);
    let tmp_path: PathBuf = canonical_parent.join(format!(".valdorian-backup-{rand_suffix}.tmp"));
    {
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let _ = opts
            .open(&tmp_path)
            .map_err(|_| "Failed to create temporary backup file".to_string())?;
    }

    let backup_result = (|| -> Result<(), String> {
        let src_conn = Connection::open(&src_db)
            .map_err(|_| "Failed to open source sync.db".to_string())?;
        let mut dst_conn = Connection::open(&tmp_path)
            .map_err(|_| "Failed to open temporary backup DB".to_string())?;
        dst_conn
            .execute_batch("PRAGMA journal_mode = DELETE; PRAGMA synchronous = NORMAL;")
            .map_err(|_| "Failed to configure backup destination pragmas".to_string())?;
        {
            let backup = rusqlite::backup::Backup::new(&src_conn, &mut dst_conn)
                .map_err(|_| "Failed to initialize SQLite online backup".to_string())?;
            backup
                .run_to_completion(100, Duration::from_millis(10), None)
                .map_err(|_| "SQLite online backup failed".to_string())?;
        }
        drop(dst_conn);
        drop(src_conn);

        let file = OpenOptions::new()
            .read(true)
            .open(&tmp_path)
            .map_err(|_| "Failed to open backup file for sync".to_string())?;
        file.sync_all()
            .map_err(|_| "Failed to sync backup file to disk".to_string())?;
        drop(file);

        fs::rename(&tmp_path, &resolved_dest)
            .map_err(|_| "Failed to atomically move backup into place".to_string())?;
        Ok(())
    })();

    if backup_result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    backup_result
}
