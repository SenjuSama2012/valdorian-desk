use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use axum::{
    body::Body,
    http::{Method, Request, StatusCode, header},
};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use totp_rs::{Algorithm as TotpAlgorithm, Secret, TOTP};
use tower::ServiceExt;
use uuid::Uuid;

use valdorian_sync::config::ServerConfig;
use valdorian_sync::db::{now_unix, run_online_backup};
use valdorian_sync::{build_router, init_app_state};

fn test_config(dir: &TempDir, max_account_bytes: u64) -> ServerConfig {
    ServerConfig {
        bind_addr: SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 8742),
        data_dir: dir.path().join("data"),
        allow_open_signup: false,
        trust_proxy: false,
        totp_issuer: "Valdorian Desk".to_string(),
        max_account_bytes,
        env_totp_key: None,
        env_bootstrap_token: None,
    }
}

async fn send_json(
    app: &axum::Router,
    method: Method,
    uri: &str,
    bearer: Option<&str>,
    origin: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(tok) = bearer {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {tok}"));
    }
    if let Some(orig) = origin {
        builder = builder.header(header::ORIGIN, orig);
    }
    let req = if let Some(b) = body {
        builder
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(b.to_string()))
            .expect("request")
    } else {
        builder.body(Body::empty()).expect("request")
    };
    let resp = app.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let bytes = resp.into_body().collect().await.expect("body").to_bytes();
    let val = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({ "raw": String::from_utf8_lossy(&bytes) }))
    };
    (status, val)
}

#[tokio::test]
async fn bootstrap_invite_auth_totp_refresh_reuse_and_idor() {
    let tmp = TempDir::new().expect("tempdir");
    let cfg = test_config(&tmp, 250 * 1024 * 1024);
    let bootstrap_path = cfg.bootstrap_token_path();
    let state = init_app_state(cfg).await.expect("init");
    let app = build_router(state, false);

    // Health check
    let (st, body) = send_json(&app, Method::GET, "/health", None, None, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["status"], "ok");

    // Browser Origin header rejected with 403
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/login",
        None,
        Some("https://evil.example.invalid"),
        Some(json!({"username":"alice","password":"correct-horse-battery","device_name":"Rig","platform":"linux"})),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // First registration without bootstrap token rejected (403)
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/register",
        None,
        None,
        Some(json!({"username":"alice","password":"correct-horse-battery","device_name":"Main Rig","platform":"linux"})),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Password < 12 bytes rejected (400)
    let boot_tok = std::fs::read_to_string(&bootstrap_path).expect("bootstrap file").trim().to_string();
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/register",
        None,
        None,
        Some(json!({"username":"alice","password":"short","device_name":"Main Rig","platform":"linux","bootstrap_token":boot_tok})),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    // Valid owner registration deletes bootstrap.token file
    let (st, owner_reg) = send_json(
        &app,
        Method::POST,
        "/v1/auth/register",
        None,
        None,
        Some(json!({"username":"Alice","password":"correct-horse-battery","device_name":"Main Rig","platform":"linux","bootstrap_token":boot_tok})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(owner_reg["account"]["is_owner"], true);
    assert_eq!(owner_reg["account"]["username"], "alice");
    assert!(!bootstrap_path.exists());

    let alice_access = owner_reg["access_token"].as_str().expect("access").to_string();
    let alice_refresh = owner_reg["refresh_token"].as_str().expect("refresh").to_string();
    let alice_dev_id = owner_reg["device_id"].as_str().expect("dev").to_string();

    // Second registration without invite rejected (403)
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/register",
        None,
        None,
        Some(json!({"username":"bob","password":"another-long-passphrase","device_name":"Laptop","platform":"linux"})),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Owner creates invite -> Bob registers -> invite reuse rejected
    let (st, inv) = send_json(
        &app,
        Method::POST,
        "/v1/auth/invites",
        Some(&alice_access),
        None,
        Some(json!({"ttl_hours":24})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    let invite_code = inv["invite_code"].as_str().expect("invite").to_string();

    let (st, bob_reg) = send_json(
        &app,
        Method::POST,
        "/v1/auth/register",
        None,
        None,
        Some(json!({"username":"bob","password":"another-long-passphrase","device_name":"Laptop","platform":"linux","invite_code":invite_code})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    let bob_access = bob_reg["access_token"].as_str().expect("bob access").to_string();

    // Reuse invite rejected
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/register",
        None,
        None,
        Some(json!({"username":"carol","password":"third-long-passphrase","device_name":"PC","platform":"windows","invite_code":invite_code})),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Non-owner Bob cannot mint invites (403)
    let (st, _) = send_json(&app, Method::POST, "/v1/auth/invites", Some(&bob_access), None, Some(json!({}))).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // IDOR: Bob cannot revoke Alice's device (404)
    let (st, _) = send_json(
        &app,
        Method::DELETE,
        &format!("/v1/auth/devices/{alice_dev_id}"),
        Some(&bob_access),
        None,
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);

    // TOTP setup -> confirm -> 409 on second setup -> login MFA -> replay blocked -> backup code once -> disable
    let (st, setup) = send_json(
        &app,
        Method::POST,
        "/v1/auth/totp/setup",
        Some(&alice_access),
        None,
        Some(json!({"current_password":"correct-horse-battery"})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let secret_b32 = setup["secret_base32"].as_str().expect("b32");
    let raw_secret = Secret::Encoded(secret_b32.to_string()).to_bytes().expect("secret bytes");
    let totp = TOTP::new(TotpAlgorithm::SHA1, 6, 1, 30, raw_secret, None, "alice".to_string()).expect("totp");
    let now = now_unix() as u64;
    let code_now = totp.generate(now);

    let (st, conf) = send_json(
        &app,
        Method::POST,
        "/v1/auth/totp/confirm",
        Some(&alice_access),
        None,
        Some(json!({"code":code_now})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let backup_codes = conf["backup_codes"].as_array().expect("codes");
    assert_eq!(backup_codes.len(), 8);

    // Overwrite bypass check: /totp/setup returns 409 when already enabled
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/totp/setup",
        Some(&alice_access),
        None,
        Some(json!({"current_password":"correct-horse-battery"})),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);

    // Login now returns mfa_required
    let (st, login_mfa) = send_json(
        &app,
        Method::POST,
        "/v1/auth/login",
        None,
        None,
        Some(json!({"username":"alice","password":"correct-horse-battery","device_name":"Laptop","platform":"linux"})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(login_mfa["status"], "mfa_required");
    let challenge = login_mfa["challenge_token"].as_str().expect("challenge").to_string();

    // Replaying the same TOTP code used during confirm is rejected (401)
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/login/totp",
        None,
        None,
        Some(json!({"challenge_token":challenge,"code":code_now})),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Using backup code #0 succeeds once
    let bc0 = backup_codes[0].as_str().expect("bc0").to_string();
    let (st, mfa_ok) = send_json(
        &app,
        Method::POST,
        "/v1/auth/login/totp",
        None,
        None,
        Some(json!({"challenge_token":challenge,"code":bc0})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(mfa_ok["status"], "authenticated");

    // Disable 2FA using backup code #1 (backup code #0 is already consumed!)
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/totp/disable",
        Some(&alice_access),
        None,
        Some(json!({"current_password":"correct-horse-battery","code":bc0})),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    let bc1 = backup_codes[1].as_str().expect("bc1").to_string();
    let (st, dis) = send_json(
        &app,
        Method::POST,
        "/v1/auth/totp/disable",
        Some(&alice_access),
        None,
        Some(json!({"current_password":"correct-horse-battery","code":bc1})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(dis["totp_enabled"], false);

    // Refresh token rotation + reuse detection revokes device session
    let (st, ref1) = send_json(
        &app,
        Method::POST,
        "/v1/auth/refresh",
        None,
        None,
        Some(json!({"refresh_token":alice_refresh})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let new_access = ref1["access_token"].as_str().expect("new access").to_string();

    // Reusing old refresh token triggers immediate revocation
    let (st, rev) = send_json(
        &app,
        Method::POST,
        "/v1/auth/refresh",
        None,
        None,
        Some(json!({"refresh_token":alice_refresh})),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    assert_eq!(rev["error"], "Session revoked");

    // Subsequent /me with rotated access token now fails (session revoked)
    let (st, _) = send_json(&app, Method::GET, "/v1/auth/me", Some(&new_access), None, None).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Logout with refresh_token works even without valid Bearer header
    let bob_refresh = bob_reg["refresh_token"].as_str().expect("bob ref").to_string();
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/logout",
        None,
        None,
        Some(json!({"refresh_token":bob_refresh})),
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    // Lockout returns uniform 401 (zero username enumeration)
    for _ in 0..6 {
        let (st, err) = send_json(
            &app,
            Method::POST,
            "/v1/auth/login",
            None,
            None,
            Some(json!({"username":"bob","password":"wrong-password-12345","device_name":"X","platform":"linux"})),
        )
        .await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);
        assert_eq!(err["error"], "Invalid credentials");
    }
    // Even the real password now returns uniform 401 while locked
    let (st, err) = send_json(
        &app,
        Method::POST,
        "/v1/auth/login",
        None,
        None,
        Some(json!({"username":"bob","password":"another-long-passphrase","device_name":"X","platform":"linux"})),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    assert_eq!(err["error"], "Invalid credentials");

    // Auth body > 64 KiB rejected with 413
    let huge = "a".repeat(70_000);
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/auth/login",
        None,
        None,
        Some(json!({"username":"bob","password":huge,"device_name":"X","platform":"linux"})),
    )
    .await;
    assert_eq!(st, StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn sync_key_check_push_pull_quota_and_online_backup() {
    let tmp = TempDir::new().expect("tempdir");
    // Small quota (4096 bytes) to verify 507 enforcement & idempotent retries
    let cfg = test_config(&tmp, 4096);
    let data_dir = cfg.data_dir.clone();
    let bootstrap_path = cfg.bootstrap_token_path();
    let state = init_app_state(cfg).await.expect("init");
    let app = build_router(state, false);

    let boot_tok = std::fs::read_to_string(&bootstrap_path).expect("boot").trim().to_string();
    let (st, reg) = send_json(
        &app,
        Method::POST,
        "/v1/auth/register",
        None,
        None,
        Some(json!({"username":"alice","password":"correct-horse-battery","device_name":"Rig","platform":"linux","bootstrap_token":boot_tok})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    let token = reg["access_token"].as_str().expect("tok").to_string();

    // Key check: 404 -> PUT 201 -> duplicate PUT 409 -> GET 200
    let (st, _) = send_json(&app, Method::GET, "/v1/sync/key-check", Some(&token), None, None).await;
    assert_eq!(st, StatusCode::NOT_FOUND);

    let nonce_b64 = B64.encode([7u8; 24]);
    let ct_b64 = B64.encode([9u8; 48]);
    let (st, _) = send_json(
        &app,
        Method::PUT,
        "/v1/sync/key-check",
        Some(&token),
        None,
        Some(json!({"nonce_b64":nonce_b64,"ciphertext_b64":ct_b64})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);

    let (st, _) = send_json(
        &app,
        Method::PUT,
        "/v1/sync/key-check",
        Some(&token),
        None,
        Some(json!({"nonce_b64":nonce_b64,"ciphertext_b64":ct_b64})),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);

    let (st, kc) = send_json(&app, Method::GET, "/v1/sync/key-check", Some(&token), None, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(kc["nonce_b64"], nonce_b64);

    // Push valid delta + idempotent retry does not double-count quota
    let delta_id = Uuid::new_v4().to_string();
    let delta_ct = B64.encode(vec![42u8; 2000]);
    let push_body = json!({
        "deltas": [{
            "delta_id": delta_id,
            "entity_type": "board_card",
            "entity_sync_id": Uuid::new_v4().to_string(),
            "op": "upsert",
            "hlc": "1765320000000:000001:dev1",
            "nonce_b64": nonce_b64,
            "ciphertext_b64": delta_ct
        }]
    });
    let (st, p1) = send_json(&app, Method::POST, "/v1/sync/push", Some(&token), None, Some(push_body.clone())).await;
    assert_eq!(st, StatusCode::OK);
    let bytes_after_first = p1["account_bytes"].as_u64().expect("bytes");
    assert_eq!(bytes_after_first, 24 + 2000 + 256);

    // Retry same delta_id near 4096 quota -> still 200 (not 507!) and same byte count
    let (st, p2) = send_json(&app, Method::POST, "/v1/sync/push", Some(&token), None, Some(push_body)).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(p2["account_bytes"].as_u64(), Some(bytes_after_first));

    // Phase 7 & 8: board_template + board_assignee entity_types accepted by ALLOWED_ENTITY_TYPES
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/sync/push",
        Some(&token),
        None,
        Some(json!({
            "deltas": [
                {
                    "delta_id": Uuid::new_v4().to_string(),
                    "entity_type": "board_template",
                    "entity_sync_id": Uuid::new_v4().to_string(),
                    "op": "upsert",
                    "hlc": "1765320000000:000002:dev1",
                    "nonce_b64": nonce_b64,
                    "ciphertext_b64": B64.encode(vec![9u8; 64])
                },
                {
                    "delta_id": Uuid::new_v4().to_string(),
                    "entity_type": "board_assignee",
                    "entity_sync_id": Uuid::new_v4().to_string(),
                    "op": "upsert",
                    "hlc": "1765320000000:000003:dev1",
                    "nonce_b64": nonce_b64,
                    "ciphertext_b64": B64.encode(vec![8u8; 64])
                }
            ]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    // Push a second large delta exceeding 4096 quota -> 507
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/sync/push",
        Some(&token),
        None,
        Some(json!({
            "deltas": [{
                "delta_id": Uuid::new_v4().to_string(),
                "entity_type": "draft",
                "entity_sync_id": Uuid::new_v4().to_string(),
                "op": "upsert",
                "hlc": "1765320000001:000001:dev1",
                "nonce_b64": nonce_b64,
                "ciphertext_b64": B64.encode(vec![1u8; 2500])
            }]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::INSUFFICIENT_STORAGE);

    // Health endpoint advertises opaque entity_type support
    let (st, health) = send_json(&app, Method::GET, "/health", None, None, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(health["accepts_opaque_entity_types"], true);

    // Malformed entity_type rejected (400)
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/v1/sync/push",
        Some(&token),
        None,
        Some(json!({
            "deltas": [{
                "delta_id": Uuid::new_v4().to_string(),
                "entity_type": "../etc",
                "entity_sync_id": "bad",
                "op": "upsert",
                "hlc": "1765320000001:000001:dev1",
                "nonce_b64": nonce_b64,
                "ciphertext_b64": ct_b64
            }]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    // Pull with exclude_self=false returns all 3 deltas (board_card + board_template + board_assignee); exclude_self=true still advances next_cursor
    let (st, pull1) = send_json(&app, Method::GET, "/v1/sync/pull?cursor=0&limit=10", Some(&token), None, None).await;
    assert_eq!(st, StatusCode::OK);
    let pulled = pull1["deltas"].as_array().expect("arr");
    assert_eq!(pulled.len(), 3);
    assert!(pulled.iter().any(|d| d["entity_type"].as_str() == Some("board_template")));
    assert!(pulled.iter().any(|d| d["entity_type"].as_str() == Some("board_assignee")));
    let seq = pull1["next_cursor"].as_i64().expect("seq");
    assert!(seq >= 1);

    let (st, pull_self) = send_json(&app, Method::GET, "/v1/sync/pull?cursor=0&limit=10&exclude_self=true", Some(&token), None, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(pull_self["deltas"].as_array().expect("arr").len(), 0);
    assert_eq!(pull_self["next_cursor"].as_i64(), Some(seq));

    // Online backup CLI creates valid 0o600 SQLite snapshot and rejects destination inside data_dir
    let inside_dest = data_dir.join("bad-backup.db");
    assert!(run_online_backup(&data_dir, &inside_dest).is_err());

    let backup_dest = tmp.path().join("snapshot.db");
    run_online_backup(&data_dir, &backup_dest).expect("online backup");
    assert!(backup_dest.is_file());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&backup_dest).expect("meta").permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }
}
