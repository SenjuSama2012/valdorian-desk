pub mod auth;
pub mod config;
pub mod crypto;
pub mod db;
pub mod sync;

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use axum::{
    Router,
    extract::ConnectInfo,
    http::{Request, StatusCode},
    middleware,
    routing::{delete, get, post, put},
};
use tokio::sync::Semaphore;
use tower_governor::{
    GovernorError, GovernorLayer, governor::GovernorConfigBuilder, key_extractor::KeyExtractor,
};
use tower_http::{limit::RequestBodyLimitLayer, timeout::TimeoutLayer};

use crate::auth::{AppState, security_headers_and_origin_guard};
use crate::config::{ServerConfig, ensure_secure_data_dir, load_or_init_totp_key, write_new_secret_file};
use crate::crypto::{
    derive_backup_hmac_key, make_dummy_password_hash, random_hex_token_32, sha256_hex,
};
use crate::db::{DbHandle, count_accounts, get_meta, has_encrypted_totp_rows, set_meta};

const AUTH_BODY_LIMIT: usize = 64 * 1024; // 64 KiB
const KEY_CHECK_BODY_LIMIT: usize = 4 * 1024; // 4 KiB
const SYNC_PUSH_BODY_LIMIT: usize = 4 * 1024 * 1024; // 4 MiB

/// Custom rate-limit key extractor honoring `VALDORIAN_TRUST_PROXY` safely:
/// - When `trust_proxy == false` (default): always uses TCP `peer_ip`.
/// - When `trust_proxy == true`: only inspects `X-Forwarded-For` when TCP `peer_ip` is loopback,
///   RFC 1918, or RFC 6598 CGNAT; extracts the rightmost non-loopback IP; falls back to `peer_ip`.
#[derive(Clone, Copy)]
pub struct SafeIpKeyExtractor {
    pub trust_proxy: bool,
}

fn is_trusted_proxy_peer(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => v6.is_loopback(),
    }
}

impl KeyExtractor for SafeIpKeyExtractor {
    type Key = IpAddr;

    fn extract<T>(&self, req: &Request<T>) -> Result<Self::Key, GovernorError> {
        let peer_ip = req
            .extensions()
            .get::<ConnectInfo<SocketAddr>>()
            .map(|ci| ci.0.ip())
            .unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST));

        if self.trust_proxy && is_trusted_proxy_peer(peer_ip) {
            if let Some(xff) = req.headers().get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
                for part in xff.split(',').rev() {
                    if let Ok(parsed) = part.trim().parse::<IpAddr>() {
                        let is_loop = match parsed {
                            IpAddr::V4(v4) => v4.is_loopback(),
                            IpAddr::V6(v6) => v6 == Ipv6Addr::LOCALHOST,
                        };
                        if !is_loop {
                            return Ok(parsed);
                        }
                    }
                }
            }
        }
        Ok(peer_ip)
    }
}

/// Initializes `AppState`, DB schema, TOTP encryption key (fail-closed), and idempotent bootstrap token.
pub async fn init_app_state(config: ServerConfig) -> Result<AppState, String> {
    ensure_secure_data_dir(&config.data_dir)?;
    let db = DbHandle::open(&config.db_path())?;

    let has_totp = db.exec(move |conn| has_encrypted_totp_rows(conn)).await?;
    let totp_key = load_or_init_totp_key(&config, has_totp)?;
    let backup_hmac_key = derive_backup_hmac_key(&totp_key)?;

    // Idempotent first-owner bootstrap token setup (never printed to stderr)
    let account_count = db.exec(move |conn| count_accounts(conn)).await?;
    if account_count == 0 {
        if let Some(ref env_tok) = config.env_bootstrap_token {
            let hash = sha256_hex(env_tok.as_bytes());
            db.exec(move |conn| set_meta(conn, "bootstrap_token_hash", &hash))
                .await?;
        } else {
            let existing_hash = db
                .exec(move |conn| get_meta(conn, "bootstrap_token_hash"))
                .await?;
            if existing_hash.is_none() {
                let fresh = random_hex_token_32()?;
                let hash = sha256_hex(fresh.as_bytes());
                write_new_secret_file(&config.bootstrap_token_path(), &format!("{}\n", &*fresh))?;
                db.exec(move |conn| set_meta(conn, "bootstrap_token_hash", &hash))
                    .await?;
            }
        }
    }

    let dummy_password_hash = Arc::new(make_dummy_password_hash()?);

    Ok(AppState {
        config: Arc::new(config),
        db,
        totp_key,
        backup_hmac_key,
        dummy_password_hash,
        argon2_sem: Arc::new(Semaphore::new(4)),
    })
}

/// Builds the Axum router with scoped body limits, `Origin` rejection, `Cache-Control: no-store`,
/// and optional `tower_governor` rate limiting (enabled in production; toggleable in unit tests).
pub fn build_router(state: AppState, enable_rate_limits: bool) -> Router {
    let strict_auth_routes = Router::new()
        .route("/v1/auth/register", post(auth::register))
        .route("/v1/auth/login", post(auth::login))
        .route("/v1/auth/login/totp", post(auth::login_totp))
        .route("/v1/auth/refresh", post(auth::refresh))
        .route("/v1/auth/totp/setup", post(auth::totp_setup))
        .route("/v1/auth/totp/confirm", post(auth::totp_confirm))
        .route("/v1/auth/totp/disable", post(auth::totp_disable))
        .layer(RequestBodyLimitLayer::new(AUTH_BODY_LIMIT));

    let general_auth_routes = Router::new()
        .route("/v1/auth/logout", post(auth::logout))
        .route("/v1/auth/me", get(auth::me))
        .route("/v1/auth/devices", get(auth::list_devices))
        .route("/v1/auth/devices/{device_id}", delete(auth::revoke_device))
        .route("/v1/auth/invites", post(auth::create_invite))
        .layer(RequestBodyLimitLayer::new(AUTH_BODY_LIMIT));

    let key_check_routes = Router::new()
        .route("/v1/sync/key-check", get(sync::get_key_check))
        .route("/v1/sync/key-check", put(sync::put_key_check))
        .layer(RequestBodyLimitLayer::new(KEY_CHECK_BODY_LIMIT));

    let sync_push_route = Router::new()
        .route("/v1/sync/push", post(sync::push_deltas))
        .layer(RequestBodyLimitLayer::new(SYNC_PUSH_BODY_LIMIT));

    let sync_read_routes = Router::new()
        .route("/v1/sync/pull", get(sync::pull_deltas))
        .route("/v1/sync/status", get(sync::sync_status))
        .layer(RequestBodyLimitLayer::new(AUTH_BODY_LIMIT));

    let trust_proxy = state.config.trust_proxy;

    let v1_routes = if enable_rate_limits {
        let strict_gov = GovernorConfigBuilder::default()
            .per_second(6) // 10 req/min
            .burst_size(5)
            .key_extractor(SafeIpKeyExtractor { trust_proxy })
            .finish();
        let general_gov = GovernorConfigBuilder::default()
            .per_second(1) // 60 req/min
            .burst_size(20)
            .key_extractor(SafeIpKeyExtractor { trust_proxy })
            .finish();

        let strict_layered = match strict_gov {
            Some(cfg) => strict_auth_routes.layer(GovernorLayer::new(cfg)),
            None => strict_auth_routes,
        };
        let general_merged = general_auth_routes
            .merge(key_check_routes)
            .merge(sync_push_route)
            .merge(sync_read_routes);
        let general_layered = match general_gov {
            Some(cfg) => general_merged.layer(GovernorLayer::new(cfg)),
            None => general_merged,
        };
        strict_layered.merge(general_layered)
    } else {
        strict_auth_routes
            .merge(general_auth_routes)
            .merge(key_check_routes)
            .merge(sync_push_route)
            .merge(sync_read_routes)
    };

    let protected_v1 = v1_routes.layer(middleware::from_fn(security_headers_and_origin_guard));

    Router::new()
        .route("/health", get(auth::health))
        .merge(protected_v1)
        .layer(TimeoutLayer::with_status_code(
            StatusCode::GATEWAY_TIMEOUT,
            Duration::from_secs(15),
        ))
        .with_state(state)
}
