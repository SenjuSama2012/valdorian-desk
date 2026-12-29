//! Decoupled Desk MCP server (`proposals`, `tools`, `server`).

pub(crate) mod proposals;
pub(crate) mod server;
pub(crate) mod tools;
pub(crate) mod trust;

pub(crate) use proposals::{DeskEvents, PendingProposalView, ProposalEngine, TauriDeskEvents};
pub(crate) use server::{
    McpRuntime, PairingCodeResponse, connect_local_hermes_mcp, detect_local_mesh_ips,
    emit_listener_error, read_mcp_token_for_copy, rebind, start,
};
pub(crate) use trust::{
    CreatedAgentToken, CreatedExternalToken, McpTrustPolicyView, McpTrustStore, McpTrustTier,
};

#[cfg(test)]
mod tests {
    use std::net::{IpAddr, Ipv4Addr};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, SystemTime};

    use axum::body::Body;
    use axum::http::{Request, StatusCode, header};
    use http_body_util::BodyExt;
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use crate::HostState;
    use crate::auth::AppLockState;

    use super::proposals::*;
    use super::server::*;
    use super::trust::*;

    #[derive(Default)]
    struct RecordingDeskEvents {
        events: Mutex<Vec<(String, Value)>>,
    }

    impl DeskEvents for RecordingDeskEvents {
        fn emit(&self, name: &str, payload: &Value) {
            if let Ok(mut events) = self.events.lock() {
                events.push((name.to_string(), payload.clone()));
            }
        }
    }

    fn temp_dir_for(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-mcp-test-{}-{}",
            std::process::id(),
            name
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("mkdir");
        dir
    }

    const TEST_SESSION_ID: &str = "sess-1234567890abcdef";

    async fn init_session(router: &axum::Router, token: &str) -> String {
        let req = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header(header::HOST, "127.0.0.1:14210")
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .body(Body::from(
                serde_json::to_vec(&json!({
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": { "protocolVersion": "2025-06-18" }
                }))
                .expect("json"),
            ))
            .expect("req");
        let resp = router.clone().oneshot(req).await.expect("oneshot");
        assert_eq!(resp.status(), StatusCode::OK, "initialize failed");
        resp.headers()
            .get("mcp-session-id")
            .expect("mcp-session-id header")
            .to_str()
            .expect("utf8 sid")
            .to_string()
    }

    fn build_test_mcp(
        name: &str,
        locked: bool,
    ) -> (
        HostState,
        Arc<AppLockState>,
        Arc<tokio::sync::Notify>,
        Arc<RecordingDeskEvents>,
        Arc<McpState>,
        axum::Router,
    ) {
        let dir = temp_dir_for(name);
        let lock = Arc::new(AppLockState::new(locked));
        let write_notify = Arc::new(tokio::sync::Notify::new());
        let adler = Arc::new(crate::library_adler::LibraryAdlerStore::open(&dir, None));
        let trust = Arc::new(McpTrustStore::open(&dir, None));
        let vaults = Arc::new(crate::vaults::VaultRegistry::open(&dir, None));
        let host = HostState::open(&dir)
            .expect("open host")
            .with_app_lock(Arc::clone(&lock))
            .with_sync_notify(Arc::clone(&write_notify))
            .with_adler(adler)
            .with_mcp_trust(Arc::clone(&trust))
            .with_vaults(vaults);
        let events = Arc::new(RecordingDeskEvents::default());
        let engine = ProposalEngine::new(
            host.clone(),
            events.clone() as Arc<dyn DeskEvents>,
            Arc::new(SystemTime::now),
        );
        let token = "a".repeat(64);
        let mut sessions = std::collections::HashMap::new();
        sessions.insert(
            TEST_SESSION_ID.to_string(),
            super::server::McpSession {
                principal_id: format!("shared:{}", super::trust::sha256_hex(&token)),
                negotiated_protocol: "2025-06-18",
                last_seen: SystemTime::now(),
            },
        );
        let state = Arc::new(McpState {
            proposals: engine,
            trust,
            token,
            sessions: Arc::new(Mutex::new(sessions)),
            pairing: Arc::new(Mutex::new(None)),
            mcp_port: 14210,
            allowed_hosts: vec![
                "127.0.0.1:14210".to_string(),
                "localhost:14210".to_string(),
            ],
        });
        let router = mcp_router(Arc::clone(&state));
        (host, lock, write_notify, events, state, router)
    }

    async fn post_json(
        router: &axum::Router,
        path: &str,
        host_hdr: Option<&str>,
        origin: Option<&str>,
        token: Option<&str>,
        session: Option<&str>,
        body: Value,
    ) -> (StatusCode, Value) {
        let mut req = Request::builder().method("POST").uri(path);
        if let Some(h) = host_hdr {
            req = req.header(header::HOST, h);
        }
        if let Some(o) = origin {
            req = req.header(header::ORIGIN, o);
        }
        if let Some(t) = token {
            req = req.header(header::AUTHORIZATION, format!("Bearer {t}"));
        }
        if let Some(s) = session {
            req = req.header("mcp-session-id", s);
        }
        let req = req
            .body(Body::from(serde_json::to_vec(&body).expect("json")))
            .expect("req");
        let resp = router.clone().oneshot(req).await.expect("oneshot");
        let status = resp.status();
        let bytes = resp.into_body().collect().await.expect("body").to_bytes();
        let val = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, val)
    }

    #[tokio::test]
    async fn host_header_dns_rebinding_and_origin_hardening() {
        let (_host, _lock, _wn, _ev, state, router) = build_test_mcp("dns-rebind", false);
        let init_body = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "protocolVersion": "2025-06-18" }
        });

        // Missing Host -> 403
        let (st, _) = post_json(&router, "/mcp", None, None, Some(&state.token), None, init_body.clone()).await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Foreign Host (DNS rebinding) -> 403
        let (st, _) = post_json(&router, "/mcp", Some("evil.example:14210"), None, Some(&state.token), None, init_body.clone()).await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Wrong Origin port -> 403
        let (st, _) = post_json(&router, "/mcp", Some("127.0.0.1:14210"), Some("http://127.0.0.1:9999"), Some(&state.token), None, init_body.clone()).await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Empty Origin -> 403
        let (st, _) = post_json(&router, "/mcp", Some("127.0.0.1:14210"), Some(""), Some(&state.token), None, init_body.clone()).await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Valid Host + tauri://localhost Origin + valid bearer -> 200
        let (st, _) = post_json(&router, "/mcp", Some("127.0.0.1:14210"), Some("tauri://localhost"), Some(&state.token), None, init_body).await;
        assert_eq!(st, StatusCode::OK);
    }

    #[tokio::test]
    async fn pairing_checks_code_in_constant_time_before_423_and_preserves_slot() {
        let (_host, lock, _wn, _ev, state, router) = build_test_mcp("pair-lock-order", true);
        *state.pairing.lock().expect("pair lock") = Some(PairingSlot {
            code: "482910".to_string(),
            expires_at: SystemTime::now() + Duration::from_secs(300),
            failed_attempts: 0,
        });

        // Foreign Host on /mcp/pair -> 403
        let (st, _) = post_json(&router, "/mcp/pair", Some("evil.example:14210"), None, None, None, json!({"code": "482910"})).await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Wrong code while locked -> 401 (no pre-auth 423 oracle!)
        let (st, _) = post_json(&router, "/mcp/pair", Some("127.0.0.1:14210"), None, None, None, json!({"code": "000000"})).await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        // Correct code while locked -> 423 WITHOUT consuming the slot!
        let (st, body) = post_json(&router, "/mcp/pair", Some("127.0.0.1:14210"), None, None, None, json!({"code": "482910"})).await;
        assert_eq!(st, StatusCode::LOCKED);
        assert!(body.get("token").is_none());

        // Unlock -> same code now succeeds and returns token
        lock.set_locked(false);
        let (st, body) = post_json(&router, "/mcp/pair", Some("127.0.0.1:14210"), None, None, None, json!({"code": "482910"})).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body.get("token").and_then(Value::as_str), Some(state.token.as_str()));
    }

    #[tokio::test]
    async fn mcp_writes_notify_sync_and_proposal_engine_approves_book_and_agent_cleanly() {
        let (host, _lock, write_notify, events, state, router) = build_test_mcp("writes-approve", false);

        // MCP write tool triggers sync_write_notify
        let notified = write_notify.notified();
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&state.token),
            Some(TEST_SESSION_ID),
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "save_draft",
                    "arguments": { "title": "MCP Draft", "body": "Written via MCP" }
                }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["isError"], json!(false), "body: {body}");
        tokio::time::timeout(Duration::from_millis(200), notified)
            .await
            .expect("MCP write must trigger sync_write_notify");

        // Propose delete_book and approve directly via ProposalEngine (zero dummy McpState!)
        let book = host
            .with_store(|s| s.add_book("Meditations", "Marcus Aurelius"))
            .expect("add book");
        let proposed_text = state
            .proposals
            .propose("delete_book", &json!({ "id": book.id }), None)
            .expect("propose delete_book");
        let proposed_json: Value = serde_json::from_str(&proposed_text).expect("json");
        let proposal_id = proposed_json["proposal_id"].as_str().expect("id");

        let approved = state
            .proposals
            .approve(proposal_id, None)
            .await
            .expect("approve delete_book");
        assert_eq!(approved["status"], json!("approved"));
        assert!(
            host.with_store(|s| s.list_books())
                .expect("books after")
                .iter()
                .all(|b| b.id != book.id)
        );
        assert!(
            events
                .events
                .lock()
                .expect("events")
                .iter()
                .any(|(name, _)| name == STORE_CHANGED)
        );
    }

    #[test]
    fn proposal_queue_caps_at_64_pending_fail_closed() {
        let mut queue = ProposalQueue::new();
        let now = SystemTime::now();
        for i in 0..MAX_PENDING_PROPOSALS {
            let id = queue
                .push(
                    ProposalDraft {
                        tool: "delete_draft".to_string(),
                        summary: format!("Delete draft {i}"),
                        args_json: "{}".to_string(),
                        domain: "writer".to_string(),
                        kind: "draft".to_string(),
                        target_id: i as i64,
                        snapshot: VersionSnapshot {
                            updated_at: "t".to_string(),
                            child_count: 0,
                            max_child_updated_at: None,
                        },
                        actor: None,
                    },
                    now,
                )
                .expect("under cap");
            assert!(!id.is_empty());
        }
        let err = queue
            .push(
                ProposalDraft {
                    tool: "delete_draft".to_string(),
                    summary: "Overflow".to_string(),
                    args_json: "{}".to_string(),
                    domain: "writer".to_string(),
                    kind: "draft".to_string(),
                    target_id: 999,
                    snapshot: VersionSnapshot {
                        updated_at: "t".to_string(),
                        child_count: 0,
                        max_child_updated_at: None,
                    },
                    actor: None,
                },
                now,
            )
            .expect_err("must fail closed at 64 pending");
        assert_eq!(err, "Too many pending approval proposals");
        assert_eq!(queue.pending_ids(now).len(), MAX_PENDING_PROPOSALS);
    }

    #[test]
    fn bind_addresses_and_token_validation_work() {
        let cgnat = Ipv4Addr::new(100, 64, 1, 2).to_string();
        let addrs = bind_addresses(Some(&cgnat)).expect("cgnat");
        assert_eq!(
            addrs,
            vec![IpAddr::V4(Ipv4Addr::LOCALHOST), IpAddr::V4(Ipv4Addr::new(100, 64, 1, 2))]
        );
        assert!(bind_addresses(Some("0.0.0.0")).is_err());
        assert!(token_is_valid(&"a".repeat(64)));
        assert!(!token_is_valid(&"A".repeat(64)));
        assert!(bearer_matches("secret", "secret"));
        assert!(!bearer_matches("secret", "secreX"));
    }

    #[test]
    fn upsert_hermes_mcp_server_and_connect_local_work() {
        let url = "http://127.0.0.1:14210/mcp";
        let tok = "a".repeat(64);
        let out = upsert_hermes_mcp_server("", url, &tok);
        assert!(out.contains("mcp_servers:\n  valdorian-desk:\n"));
        assert!(out.contains(url));

        let dir = temp_dir_for("connect-local");
        let hermes_dir = dir.join("hermes");
        let tok_path = dir.join("mcp-token");
        std::fs::create_dir_all(&hermes_dir).expect("mkdir");
        let msg = connect_local_hermes_mcp_in(&hermes_dir, &tok_path, 14210).expect("connect");
        assert!(msg.contains("127.0.0.1:14210/mcp"));
        assert!(!msg.contains(&load_mcp_token(&tok_path).expect("tok")));
    }

    #[tokio::test]
    async fn mcp_trust_live_tier_per_agent_token_cascade_delete_and_vox_bell() {
        let (host, _lock, _wn, events, state, router) = build_test_mcp("trust-live-e2e", false);
        let agent = host
            .with_store(|s| s.insert_agent("Skeptic", "critic", None, Some(8642), None, None, None))
            .expect("insert agent");

        // Issue a read_only per-agent token
        let created = state
            .trust
            .create_agent_token(agent.id, McpTrustTier::ReadOnly)
            .expect("create agent token");
        let agent_sid = init_session(&router, &created.token).await;

        // Read tool succeeds with per-agent token
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&created.token),
            Some(&agent_sid),
            json!({
                "jsonrpc": "2.0",
                "id": 10,
                "method": "tools/call",
                "params": { "name": "list_boards", "arguments": {} }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["isError"], json!(false));

        // Write tool denied by read_only policy
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&created.token),
            Some(&agent_sid),
            json!({
                "jsonrpc": "2.0",
                "id": 11,
                "method": "tools/call",
                "params": { "name": "save_draft", "arguments": { "title": "X", "body": "Y" } }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["isError"], json!(true));
        assert!(
            body["result"]["content"][0]["text"]
                .as_str()
                .unwrap_or("")
                .contains("read_only")
        );

        // Cascade-revoke when agent is deleted via HostState::delete_agent
        host.delete_agent(agent.id, None).expect("delete agent");
        let (st, _) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&created.token),
            Some(&agent_sid),
            json!({
                "jsonrpc": "2.0",
                "id": 12,
                "method": "tools/call",
                "params": { "name": "list_boards", "arguments": {} }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        // Mutating MCP call with legacy token emits desk://vox-bell
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&state.token),
            Some(TEST_SESSION_ID),
            json!({
                "jsonrpc": "2.0",
                "id": 13,
                "method": "tools/call",
                "params": { "name": "save_draft", "arguments": { "title": "Bell", "body": "Note" } }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["isError"], json!(false));
        assert!(
            events
                .events
                .lock()
                .expect("events")
                .iter()
                .any(|(name, payload)| {
                    name == VOX_BELL_EVENT
                        && payload["category"] == json!("mcp")
                        && payload["title"].as_str().unwrap_or("").len() <= 240
                })
        );
    }

    #[tokio::test]
    async fn external_mcp_token_enforces_tier_threads_actor_to_vox_bell_audit_and_proposals() {
        let (host, _lock, _wn, events, state, router) =
            build_test_mcp("external-token-e2e", false);

        // Default tier is ReadOnly
        let ro = state
            .trust
            .create_external_token("Antigravity RO", None)
            .expect("create external ro");
        let ro_sid = init_session(&router, &ro.token).await;
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&ro.token),
            Some(&ro_sid),
            json!({
                "jsonrpc": "2.0",
                "id": 20,
                "method": "tools/call",
                "params": { "name": "save_draft", "arguments": { "title": "Denied", "body": "Nope" } }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["isError"], json!(true));
        assert!(
            body["result"]["content"][0]["text"]
                .as_str()
                .unwrap_or("")
                .contains("read_only")
        );

        // Standard external token writes, emits Vox Bell with "External: Antigravity", and logs actor
        let std_tok = state
            .trust
            .create_external_token("Antigravity", Some(McpTrustTier::Standard))
            .expect("create external standard");
        let std_sid = init_session(&router, &std_tok.token).await;
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&std_tok.token),
            Some(&std_sid),
            json!({
                "jsonrpc": "2.0",
                "id": 21,
                "method": "tools/call",
                "params": { "name": "save_draft", "arguments": { "title": "Ext Draft", "body": "Hello" } }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["isError"], json!(false));

        assert!(
            events
                .events
                .lock()
                .expect("events")
                .iter()
                .any(|(name, payload)| {
                    name == VOX_BELL_EVENT
                        && payload["title"]
                            .as_str()
                            .unwrap_or("")
                            .contains("External: Antigravity")
                })
        );

        // Confirm tool threads actor through Proposal -> pending + approved audits
        let book = host
            .with_store(|s| s.add_book("External Test Book", "Author"))
            .expect("add book");
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&std_tok.token),
            Some(&std_sid),
            json!({
                "jsonrpc": "2.0",
                "id": 22,
                "method": "tools/call",
                "params": { "name": "delete_book", "arguments": { "id": book.id } }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["isError"], json!(false));
        let proposed_text = body["result"]["content"][0]["text"]
            .as_str()
            .expect("proposal text");
        let proposed_json: Value = serde_json::from_str(proposed_text).expect("proposal json");
        let proposal_id = proposed_json["proposal_id"].as_str().expect("proposal id");
        state
            .proposals
            .approve(proposal_id, None)
            .await
            .expect("approve delete_book");

        let audits = host
            .with_store(|s| s.append_mcp_audit("test_probe", "{}", "ok"))
            .expect("audit entries");
        assert!(audits.iter().any(|e| {
            e.tool_name == "save_draft"
                && e.outcome == "ok"
                && e.actor.as_deref() == Some("External: Antigravity")
        }));
        assert!(audits.iter().any(|e| {
            e.tool_name == "delete_book"
                && e.outcome == "pending"
                && e.actor.as_deref() == Some("External: Antigravity")
        }));
        assert!(audits.iter().any(|e| {
            e.tool_name == "delete_book"
                && e.outcome == "approved"
                && e.actor.as_deref() == Some("External: Antigravity")
        }));
    }

    async fn call_mcp_tool(
        router: &axum::Router,
        token: &str,
        session_id: &str,
        id: i64,
        name: &str,
        arguments: Value,
    ) -> (bool, String) {
        let (st, body) = post_json(
            router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(token),
            Some(session_id),
            json!({
                "jsonrpc": "2.0",
                "id": id,
                "method": "tools/call",
                "params": { "name": name, "arguments": arguments }
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK, "tool={name} body={body}");
        assert!(body.get("error").is_none(), "rpc error for {name}: {body}");
        let is_err = body["result"]["isError"].as_bool().unwrap_or(true);
        let text = body["result"]["content"][0]["text"]
            .as_str()
            .unwrap_or("")
            .to_string();
        (is_err, text)
    }

    async fn post_json_with_proto(
        router: &axum::Router,
        token: &str,
        session: Option<&str>,
        proto_header: Option<&str>,
        body: Value,
    ) -> (StatusCode, Value) {
        let mut req = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header(header::HOST, "127.0.0.1:14210")
            .header(header::AUTHORIZATION, format!("Bearer {token}"));
        if let Some(s) = session {
            req = req.header("mcp-session-id", s);
        }
        if let Some(v) = proto_header {
            req = req.header("mcp-protocol-version", v);
        }
        let req = req
            .body(Body::from(serde_json::to_vec(&body).expect("json")))
            .expect("req");
        let resp = router.clone().oneshot(req).await.expect("oneshot");
        let status = resp.status();
        let bytes = resp.into_body().collect().await.expect("body").to_bytes();
        let val = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, val)
    }

    #[tokio::test]
    async fn wave3_initialize_negotiation_instructions_annotations_and_tools_list_filtering() {
        let (host, _lock, _wn, _ev, state, router) = build_test_mcp("wave3-proto", false);

        // 1. Missing params.protocolVersion -> HTTP 400 / JSON-RPC -32602
        let (st, body) = post_json_with_proto(
            &router,
            &state.token,
            None,
            None,
            json!({"jsonrpc": "2.0", "id": 1, "method": "initialize"}),
        )
        .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"]["code"], json!(-32602));

        // 2. Valid initialize returns 2025-06-18 and concise instructions
        let (st, body) = post_json_with_proto(
            &router,
            &state.token,
            None,
            None,
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "initialize",
                "params": {"protocolVersion": "2025-06-18"}
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["result"]["protocolVersion"], json!("2025-06-18"));
        let instr = body["result"]["instructions"].as_str().expect("instructions");
        assert!(instr.len() >= 200 && instr.len() <= 1400, "instructions len={}", instr.len());
        assert!(instr.contains("get_boards_structure"));
        assert!(instr.contains("move_board_card"));

        // 3. Invalid/unsupported non-absent MCP-Protocol-Version header on initialize -> HTTP 400
        for bad_hdr in ["", "   ", "2024-11-05", "2025-11-25"] {
            let (st, _) = post_json_with_proto(
                &router,
                &state.token,
                None,
                Some(bad_hdr),
                json!({
                    "jsonrpc": "2.0",
                    "id": 3,
                    "method": "initialize",
                    "params": {"protocolVersion": "2025-06-18"}
                }),
            )
            .await;
            assert_eq!(st, StatusCode::BAD_REQUEST);
        }

        // 4. Reject non-string, empty, whitespace, oversize, and non-ASCII protocolVersion with -32602
        let oversize = "2".repeat(65);
        for bad in [
            json!(20250618),
            json!(null),
            json!(""),
            json!("   "),
            json!("2025 06 18"),
            json!(oversize),
            json!("2025-06-\u{00e9}"),
        ] {
            let (st, body) = post_json_with_proto(
                &router,
                &state.token,
                None,
                None,
                json!({
                    "jsonrpc": "2.0",
                    "id": 4,
                    "method": "initialize",
                    "params": {"protocolVersion": bad}
                }),
            )
            .await;
            assert_eq!(st, StatusCode::BAD_REQUEST);
            assert_eq!(body["error"]["code"], json!(-32602));
        }

        // 4b. Unknown valid printable-ASCII protocolVersion strings negotiate to latest supported (2025-06-18)
        for unknown in ["2024-11-05", "2025-11-25", "2099-01-01"] {
            let (st, body) = post_json_with_proto(
                &router,
                &state.token,
                None,
                None,
                json!({
                    "jsonrpc": "2.0",
                    "id": 41,
                    "method": "initialize",
                    "params": {"protocolVersion": unknown}
                }),
            )
            .await;
            assert_eq!(st, StatusCode::OK);
            assert_eq!(body["result"]["protocolVersion"], json!("2025-06-18"));
        }

        // 5. Post-init rejects unsupported/mismatched MCP-Protocol-Version headers, accepts 2025-06-18
        for bad_hdr in ["2024-11-05", "2025-11-25", "2025-03-26"] {
            let (st, _) = post_json_with_proto(
                &router,
                &state.token,
                Some(TEST_SESSION_ID),
                Some(bad_hdr),
                json!({"jsonrpc": "2.0", "id": 5, "method": "ping"}),
            )
            .await;
            assert_eq!(st, StatusCode::BAD_REQUEST);
        }
        let (st, _) = post_json_with_proto(
            &router,
            &state.token,
            Some(TEST_SESSION_ID),
            Some("2025-06-18"),
            json!({"jsonrpc": "2.0", "id": 6, "method": "ping"}),
        )
        .await;
        assert_eq!(st, StatusCode::OK);

        // 6. Standard tools/list omits vault_* when allow_vault_read is false, includes annotations
        let (_, body) = post_json_with_proto(
            &router,
            &state.token,
            Some(TEST_SESSION_ID),
            None,
            json!({"jsonrpc": "2.0", "id": 7, "method": "tools/list"}),
        )
        .await;
        let tools_arr = body["result"]["tools"].as_array().expect("tools array");
        assert!(!tools_arr.iter().any(|t| t["name"].as_str().unwrap_or("").starts_with("vault_")));
        assert!(tools_arr.iter().any(|t| t["name"] == "place_board_card"));
        assert!(tools_arr.iter().any(|t| t["name"] == "set_board_card_assignee"));
        for tool in tools_arr {
            assert!(tool["annotations"]["readOnlyHint"].is_boolean());
            assert!(tool["annotations"]["destructiveHint"].is_boolean());
            assert!(tool["annotations"]["idempotentHint"].is_boolean());
            assert!(tool["annotations"]["openWorldHint"].is_boolean());
        }
        let diablo = tools_arr.iter().find(|t| t["name"] == "dispatch_diablo_calendar").expect("diablo");
        assert_eq!(diablo["annotations"]["openWorldHint"], json!(true));
        assert_eq!(diablo["annotations"]["destructiveHint"], json!(true));
        let patch_card = tools_arr.iter().find(|t| t["name"] == "patch_board_card").expect("patch");
        assert_eq!(patch_card["annotations"]["idempotentHint"], json!(true));
        assert_eq!(patch_card["inputSchema"]["properties"]["card_type"]["enum"], json!(["simple", "advanced"]));

        // 7. ReadOnly and BoardsCalendarWrite filtering + allow_vault_read toggle (each with its own session!)
        let agent_ro = host
            .with_store(|s| s.insert_agent("Reader", "read", None, None, None, None, None))
            .expect("agent ro");
        let tok_ro = state.trust.create_agent_token(agent_ro.id, McpTrustTier::ReadOnly).expect("tok ro");
        let sid_ro = init_session(&router, &tok_ro.token).await;
        let agent_bcw = host
            .with_store(|s| s.insert_agent("Planner", "plan", None, None, None, None, None))
            .expect("agent bcw");
        let tok_bcw = state
            .trust
            .create_agent_token(agent_bcw.id, McpTrustTier::BoardsCalendarWrite)
            .expect("tok bcw");
        let sid_bcw = init_session(&router, &tok_bcw.token).await;

        state.trust.set_allow_vault_read(true).expect("enable vault read");

        let (_, ro_body) = post_json_with_proto(
            &router,
            &tok_ro.token,
            Some(&sid_ro),
            None,
            json!({"jsonrpc": "2.0", "id": 8, "method": "tools/list"}),
        )
        .await;
        let ro_tools = ro_body["result"]["tools"].as_array().expect("ro tools");
        assert!(ro_tools.iter().any(|t| t["name"] == "vault_list_mounted"));
        assert!(!ro_tools.iter().any(|t| t["name"] == "add_board_card"));
        assert!(!ro_tools.iter().any(|t| t["name"] == "delete_board"));

        let (_, bcw_body) = post_json_with_proto(
            &router,
            &tok_bcw.token,
            Some(&sid_bcw),
            None,
            json!({"jsonrpc": "2.0", "id": 9, "method": "tools/list"}),
        )
        .await;
        let bcw_tools = bcw_body["result"]["tools"].as_array().expect("bcw tools");
        assert!(bcw_tools.iter().any(|t| t["name"] == "vault_read_note"));
        assert!(bcw_tools.iter().any(|t| t["name"] == "patch_board_card"));
        assert!(bcw_tools.iter().any(|t| t["name"] == "bulk_update_board_cards"));
        assert!(!bcw_tools.iter().any(|t| t["name"] == "set_board_card_assignee"));
        assert!(!bcw_tools.iter().any(|t| t["name"] == "place_board_card"));
        assert!(!bcw_tools.iter().any(|t| t["name"] == "delete_board"));
    }

    #[tokio::test]
    async fn wave3_vault_reads_read_sync_isolation_and_sidecar_redaction() {
        let (host, lock, write_notify, _ev, state, router) = build_test_mcp("wave3-vault-adler", false);
        let vault_dir = temp_dir_for("wave3-vault-root");
        std::fs::write(vault_dir.join("note.md"), "# Secret Note\nAlpha keyword here\n").expect("note");
        std::fs::create_dir_all(vault_dir.join("Sub")).expect("sub");
        #[cfg(unix)]
        {
            let outside = temp_dir_for("wave3-vault-outside");
            std::fs::write(outside.join("escape.md"), "SHOULD_NOT_READ").expect("outside");
            let _ = std::os::unix::fs::symlink(outside.join("escape.md"), vault_dir.join("link.md"));
        }

        let vault = host
            .vaults()
            .expect("vaults")
            .mount("Test Vault", vault_dir.to_str().expect("path"), true)
            .expect("mount");

        // Disabled by default -> fail closed even for Standard
        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 1, "vault_list_mounted", json!({})).await;
        assert!(is_err);
        assert!(text.contains("disabled"));

        // Enable allow_vault_read -> all 5 vault tools work safely
        state.trust.set_allow_vault_read(true).expect("enable");
        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 2, "vault_list_mounted", json!({})).await;
        assert!(!is_err, "{text}");
        assert!(!text.contains("root_path"), "must omit OS root_path: {text}");
        assert!(!text.contains(vault_dir.to_str().expect("dir")));

        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 3, "vault_list_files", json!({"vault_id": vault.id, "limit": 5})).await;
        assert!(!is_err, "{text}");
        assert!(text.contains("note.md"));

        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 4, "vault_list_folders", json!({"vault_id": vault.id})).await;
        assert!(!is_err, "{text}");
        assert!(text.contains("Sub"));

        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 5, "vault_read_note", json!({"vault_id": vault.id, "rel_path": "note.md"})).await;
        assert!(!is_err, "{text}");
        let note_val: Value = serde_json::from_str(&text).expect("note json");
        assert_eq!(note_val["untrusted_content"], json!(true));
        let framed_body = note_val["body"].as_str().unwrap_or("");
        assert!(framed_body.starts_with("<untrusted_vault_note>\n"));
        assert!(framed_body.ends_with("\n</untrusted_vault_note>"));
        assert!(framed_body.contains("Alpha keyword"));

        #[cfg(unix)]
        {
            let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 6, "vault_read_note", json!({"vault_id": vault.id, "rel_path": "link.md"})).await;
            assert!(is_err, "symlink must be denied");
            assert!(!text.contains(vault_dir.to_str().expect("dir")), "error must be sanitized: {text}");
        }

        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 7, "vault_search_files", json!({"vault_id": vault.id, "query": "Alpha", "limit": 10})).await;
        assert!(!is_err, "{text}");
        let search_val: Value = serde_json::from_str(&text).expect("search json");
        assert_eq!(search_val["untrusted_content"], json!(true));
        assert_eq!(search_val["hits"].as_array().expect("hits").len(), 1);

        // Library book SSRF denial, status allowlist, source_path stripping
        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 8, "add_book", json!({
            "title": "Bad", "author": "A", "source_path": "/etc/passwd"
        })).await;
        assert!(is_err);
        for bad_url in [
            "http://127.0.0.1:8080/b",
            "http://192.0.2.10/b",
            "https://198.51.100.5/b",
            "https://user:pass@example.invalid/b",
            "file:///tmp/b.epub",
            "http://localhost./b",
        ] {
            let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 9, "add_book", json!({
                "title": "Bad URL", "author": "A", "source_kind": "url", "source_url": bad_url
            })).await;
            assert!(is_err, "SSRF URL must fail closed: {bad_url}");
        }

        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 10, "add_book", json!({
            "title": "Missing URL", "author": "A", "source_kind": "url"
        })).await;
        assert!(is_err);

        let local_book = host
            .with_store(|s| s.add_book_with_source("Local Book", "Author", "epub", "/secret/local/book.epub", ""))
            .expect("local book");
        for (tool, args) in [
            ("get_book", json!({"id": local_book.id})),
            ("list_books", json!({})),
            ("search_library", json!({"query": "Local"})),
        ] {
            let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 11, tool, args).await;
            assert!(!is_err, "{tool}: {text}");
            assert!(!text.contains("source_path"), "{tool} leaked source_path: {text}");
            assert!(!text.contains("/secret/local/book.epub"), "{tool} leaked OS path: {text}");
        }

        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 12, "add_book", json!({
            "title": "Public Book", "author": "Pub Author", "source_kind": "url", "source_url": "https://example.invalid/book"
        })).await;
        assert!(!is_err, "{text}");
        assert!(!text.contains("source_path"));
        let pub_book: Value = serde_json::from_str(&text).expect("pub book");
        let pub_id = pub_book["id"].as_i64().expect("pub id");

        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 13, "update_book", json!({
            "id": pub_id, "status": "bogus_status"
        })).await;
        assert!(is_err);
        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 14, "update_book", json!({
            "id": pub_id, "source_url": null
        })).await;
        assert!(is_err, "cannot clear source_url on url-backed book");
        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 15, "update_book", json!({
            "id": pub_id, "status": "finished"
        })).await;
        assert!(!is_err, "{text}");
        assert!(!text.contains("source_path"));

        // Adler state strips audiobook.source_path on BOTH get and save
        host.adler()
            .expect("adler")
            .attach_audiobook(
                local_book.id,
                crate::library_adler::BookAudiobookState {
                    source_kind: "folder".to_string(),
                    source_path: "/secret/audio/dir".to_string(),
                    tracks: vec![],
                    track_index: 0,
                    position_seconds: 12.0,
                    playback_rate: 1.0,
                    audio_bookmarks: vec![],
                },
            )
            .expect("attach audio");

        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 16, "get_book_adler_state", json!({"book_id": local_book.id})).await;
        assert!(!is_err, "{text}");
        assert!(!text.contains("sourcePath"));
        assert!(!text.contains("/secret/audio/dir"));

        let (is_err, text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 17, "save_book_adler_study", json!({
            "book_id": local_book.id,
            "xray": {"wholeSummary": "ADLER_SECRET_SUMMARY"},
            "terms": [{"term": "Logos", "meaning": "Reason"}]
        })).await;
        assert!(!is_err, "{text}");
        assert!(!text.contains("sourcePath"));
        assert!(!text.contains("/secret/audio/dir"));
        let adler_val: Value = serde_json::from_str(&text).expect("adler json");
        assert_eq!(adler_val["xray"]["wholeSummary"], json!("ADLER_SECRET_SUMMARY"));
        assert_eq!(adler_val["terms"].as_array().expect("terms").len(), 1);

        // Orphan book_id & unknown nested key rejected
        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 18, "save_book_adler_study", json!({"book_id": 999999})).await;
        assert!(is_err);
        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 19, "save_book_adler_study", json!({
            "book_id": local_book.id, "xray": {"unknownKey": "x"}
        })).await;
        assert!(is_err);

        // Read tools must NOT wake sync_write_notify
        let _ = tokio::time::timeout(Duration::from_millis(20), write_notify.notified()).await;
        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 20, "get_boards_structure", json!({})).await;
        assert!(!is_err);
        let (is_err, _) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 21, "get_daily_brief", json!({})).await;
        assert!(!is_err);
        assert!(
            tokio::time::timeout(Duration::from_millis(50), write_notify.notified())
                .await
                .is_err(),
            "Read tools must not wake sync loop"
        );

        // Lock rejects store-less vault tool
        lock.set_locked(true);
        let (st, _) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&state.token),
            Some(TEST_SESSION_ID),
            json!({"jsonrpc": "2.0", "id": 22, "method": "tools/call", "params": {"name": "vault_list_mounted", "arguments": {}}}),
        )
        .await;
        assert_eq!(st, StatusCode::LOCKED);

        // Audit row for save_book_adler_study must not contain summary prose
        lock.set_locked(false);
        let audits = host
            .with_store_read(|s| s.list_mcp_audit_log(100, None, None, None))
            .expect("audits");
        let adler_audit = audits.iter().find(|e| e.tool_name == "save_book_adler_study").expect("adler audit");
        assert!(!adler_audit.args_json.contains("ADLER_SECRET_SUMMARY"));
        assert!(!adler_audit.args_json.contains("Logos"));

        let _ = std::fs::remove_dir_all(&vault_dir);
    }

    #[tokio::test]
    async fn wave3_new_tools_redacted_audit_agent_attribution_stale_audit_and_outbox_redaction() {
        let (host, _lock, _wn, events, state, router) = build_test_mcp("wave3-full", false);
        let agent = host
            .with_store(|s| {
                s.insert_agent(
                    "Scribe",
                    "writer",
                    Some("http://198.51.100.7:8642"),
                    Some(8642),
                    None,
                    None,
                    None,
                )
            })
            .expect("agent");
        let tok_std = state
            .trust
            .create_agent_token(agent.id, McpTrustTier::Standard)
            .expect("agent std token");
        let std_sid = init_session(&router, &tok_std.token).await;
        let expected_actor = format!("Agent #{}", agent.id);

        let sentinel = "SENTINEL_SECRET_9f8e7d6c";

        // Seed board & column
        let board = host.with_store(|s| s.list_boards()).expect("boards").remove(0);
        let col_a = host.with_store(|s| s.list_columns(board.id)).expect("cols").remove(0);
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 1, "create_column", json!({"board_id": board.id, "name": format!("Col {sentinel}")})).await;
        assert!(!is_err, "{text}");
        let cols: Vec<Value> = serde_json::from_str(&text).expect("cols json");
        let col_b_id = cols.last().expect("col b")["id"].as_i64().expect("col b id");

        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 2, "rename_column", json!({"id": col_b_id, "name": format!("Ren {sentinel}")})).await;
        assert!(!is_err);
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 3, "move_column", json!({"id": col_b_id, "index": 0})).await;
        assert!(!is_err);
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 4, "rename_board", json!({"id": board.id, "name": format!("Board {sentinel}")})).await;
        assert!(!is_err);

        // Template create + confirm delete
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 5, "create_board_template", json!({"name": format!("Tpl {sentinel}"), "columns": ["One", "Two"]})).await;
        assert!(!is_err, "{text}");
        let tpl_id = serde_json::from_str::<Value>(&text).expect("tpl")["id"].as_i64().expect("tpl id");

        // Assignee create + confirm delete
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 6, "create_board_assignee", json!({"display_name": format!("Role {sentinel}"), "kind": "role"})).await;
        assert!(!is_err, "{text}");
        let assignee_id = serde_json::from_str::<Value>(&text).expect("asg")["id"].as_i64().expect("asg id");

        // Duplicate board
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 7, "duplicate_board", json!({"source_board_id": board.id, "name": format!("Dup {sentinel}")})).await;
        assert!(!is_err, "{text}");

        // Card writes across prose-bearing tools + patch_board_card co-assignee preservation
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 8, "add_board_card", json!({"board_id": board.id, "column_id": col_a.id, "title": format!("Title {sentinel}")})).await;
        assert!(!is_err, "{text}");
        let card_id = serde_json::from_str::<Value>(&text).expect("card")["id"].as_i64().expect("card id");

        call_mcp_tool(&router, &tok_std.token, &std_sid, 9, "set_board_card_assignees", json!({"id": card_id, "assignees": ["alpha", "beta"]})).await;
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 10, "patch_board_card", json!({
            "id": card_id, "description": format!("Desc {sentinel}"), "column_id": col_b_id, "card_type": "advanced", "day": "2026-12-26"
        })).await;
        assert!(!is_err, "{text}");
        let patched: Value = serde_json::from_str(&text).expect("patched");
        assert_eq!(patched["assignees"], json!(["alpha", "beta"]), "column move must preserve co-assignees 2-5");

        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 11, "set_board_card_forgejo_ref", json!({"card_id": card_id, "forgejo_ref": "org/repo#42"})).await;
        assert!(!is_err);
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 12, "set_board_card_diablo_mark", json!({"id": card_id, "marked": true})).await;
        assert!(!is_err);
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 13, "list_queued_diablo_cards", json!({})).await;
        assert!(!is_err && text.contains(&card_id.to_string()));
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 14, "search_board_cards", json!({"query": sentinel, "board_id": board.id})).await;
        assert!(!is_err && text.contains(&card_id.to_string()));
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 15, "get_board_snapshot", json!({"board_id": board.id, "include_archived": true})).await;
        assert!(!is_err && text.contains("archived_cards"));

        // Confirm dispatch_diablo_calendar uses "Hermes Calendar"
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 16, "dispatch_diablo_calendar", json!({"id": card_id})).await;
        assert!(!is_err, "{text}");
        assert!(text.contains("Hermes Calendar."), "expected Hermes copy: {text}");

        // Check APPROVAL_REQUESTED event contains actor, createdAt, expiresAt
        {
            let evs = events.events.lock().expect("events");
            let req = evs
                .iter()
                .find(|(n, p)| n == APPROVAL_REQUESTED && p["tool"] == "dispatch_diablo_calendar")
                .expect("approval requested event");
            assert_eq!(req.1["actor"], json!(expected_actor));
            assert!(req.1["createdAt"].is_string());
            assert!(req.1["expiresAt"].is_string());
        }

        // list_pending_mcp_proposals returns active proposal
        let pending = state.proposals.list_pending().expect("pending");
        assert!(pending.iter().any(|p| p.tool == "dispatch_diablo_calendar" && p.actor.as_deref() == Some(expected_actor.as_str())));

        // Calendar patch preserves omitted text & supports day reschedule
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 17, "add_calendar_event", json!({
            "day": "2026-12-20", "kind": "task", "text": format!("Cal {sentinel}"), "at": "09:00", "duration_minutes": 45
        })).await;
        assert!(!is_err, "{text}");
        let ev_id = serde_json::from_str::<Value>(&text).expect("ev")["id"].as_i64().expect("ev id");
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 18, "update_calendar_event", json!({
            "id": ev_id, "day": "2026-12-25"
        })).await;
        assert!(!is_err, "{text}");
        let ev_after: Value = serde_json::from_str(&text).expect("ev after");
        assert_eq!(ev_after["day"], json!("2026-12-25"));
        assert_eq!(ev_after["text"], json!(format!("Cal {sentinel}")));
        assert_eq!(ev_after["duration_minutes"], json!(45));

        // Draft save preserves omitted folder/tags & include_body=false works
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 19, "save_draft", json!({
            "title": format!("Draft {sentinel}"), "body": format!("Body {sentinel}"), "folder": "Inbox", "tags": ["t1", "t2"]
        })).await;
        assert!(!is_err, "{text}");
        let draft_id = serde_json::from_str::<Value>(&text).expect("draft")["id"].as_i64().expect("draft id");
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 20, "save_draft", json!({
            "id": draft_id, "title": format!("Draft2 {sentinel}"), "body": format!("Body2 {sentinel}")
        })).await;
        assert!(!is_err, "{text}");
        let draft_after: Value = serde_json::from_str(&text).expect("draft after");
        assert_eq!(draft_after["folder"], json!("Inbox"));
        assert_eq!(draft_after["tags"], json!(["t1", "t2"]));
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 21, "list_drafts", json!({"include_body": false})).await;
        assert!(!is_err);
        let drafts_arr: Vec<Value> = serde_json::from_str(&text).expect("drafts");
        assert!(drafts_arr.iter().all(|d| d["body"] == json!("")));

        // Focus + Mastery + Conclave rooms/seats/outbox
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 22, "add_focus_line", json!({"text": format!("Focus {sentinel}")})).await;
        assert!(!is_err);
        let focus_id = serde_json::from_str::<Value>(&text).expect("focus")["id"].as_i64().expect("focus id");
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 23, "save_focus_sitting", json!({"body": format!("Sit {sentinel}")})).await;
        assert!(!is_err);
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 24, "graduate_focus_line", json!({"line_id": focus_id, "board_id": board.id, "column_id": col_a.id})).await;
        assert!(!is_err);

        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 25, "upsert_mastery_item", json!({"title": format!("Mast {sentinel}"), "prompt": format!("Prompt {sentinel}")})).await;
        assert!(!is_err, "{text}");
        let mastery_id = serde_json::from_str::<Value>(&text).expect("mastery")["id"].as_i64().expect("mastery id");
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 26, "record_mastery_review", json!({"id": mastery_id, "rating": "good", "advance_rung": true})).await;
        assert!(!is_err);
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 27, "record_mastery_review", json!({"id": mastery_id, "rating": "bad"})).await;
        assert!(is_err);

        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 28, "create_room", json!({"name": format!("Room {sentinel}"), "description": format!("RDesc {sentinel}")})).await;
        assert!(!is_err, "{text}");
        let room_id = serde_json::from_str::<Value>(&text).expect("room")["id"].as_i64().expect("room id");
        let (is_err, _) = call_mcp_tool(&router, &tok_std.token, &std_sid, 29, "add_room_agent", json!({"room_id": room_id, "agent_id": agent.id})).await;
        assert!(!is_err);
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 30, "list_room_seats", json!({"room_id": room_id})).await;
        assert!(!is_err && text.contains(&agent.id.to_string()));
        for i in 0..4 {
            call_mcp_tool(&router, &tok_std.token, &std_sid, 40 + i, "append_room_message", json!({
                "room_id": room_id, "role": "user", "speaker": "me", "content": format!("Msg{i} {sentinel}")
            })).await;
        }
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 50, "room_thread", json!({"room_id": room_id, "limit": 2})).await;
        assert!(!is_err);
        let room_msgs: Vec<Value> = serde_json::from_str(&text).expect("room msgs");
        assert_eq!(room_msgs.len(), 2);
        assert!(room_msgs[0]["content"].as_str().unwrap_or("").starts_with("Msg2"));
        assert!(room_msgs[1]["content"].as_str().unwrap_or("").starts_with("Msg3"));

        // Outbox redaction: omits gateway_origin, redacts secrets, caps prompt <= 200 & last_error <= 240
        let long_prompt = format!("Bearer super-secret-tok-123 {}", "p".repeat(300));
        let ob = host
            .with_store(|s| s.enqueue_offline_turn(agent.id, "agent", None, &long_prompt))
            .expect("enqueue outbox");
        host.with_store(|s| s.claim_next_offline_outbox_item("http://198.51.100.7:8642"))
            .expect("claim outbox");
        host.with_store(|s| {
            s.update_offline_outbox_status(
                ob.id,
                "failed",
                Some(&format!("Authorization: Bearer leaked-err-tok {}", "e".repeat(300))),
            )
        })
        .expect("fail outbox");
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 51, "list_offline_outbox", json!({})).await;
        assert!(!is_err, "{text}");
        assert!(!text.contains("gateway_origin"));
        assert!(!text.contains("198.51.100.7"));
        assert!(!text.contains("super-secret-tok-123"));
        assert!(!text.contains("leaked-err-tok"));
        let ob_rows: Vec<Value> = serde_json::from_str(&text).expect("ob rows");
        assert!(ob_rows[0]["prompt"].as_str().unwrap_or("").chars().count() <= 200);
        assert!(ob_rows[0]["last_error"].as_str().unwrap_or("").chars().count() <= 240);

        // Book note/highlight stamp uses note.id / mark.id (NOT book_id)
        let book = host.with_store(|s| s.add_book("B1", "A1")).expect("b1");
        let _book2 = host.with_store(|s| s.add_book("B2", "A2")).expect("b2");
        let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 52, "add_book_note", json!({
            "book_id": book.id, "content": format!("Note {sentinel}"), "location": "p.1"
        })).await;
        assert!(!is_err);
        let note_id = serde_json::from_str::<Value>(&text).expect("note")["id"].as_i64().expect("note id");
        {
            let evs = events.events.lock().expect("evs");
            let ev = evs.iter().rev().find(|(n, p)| n == STORE_CHANGED && p["action"] == "add_book_note").expect("note ev");
            assert_eq!(ev.1["ids"], json!([note_id]));
        }

        // Approve confirm deletes for template, assignee, focus_line, mastery_item
        for (tool, args) in [
            ("delete_board_template", json!({"id": tpl_id})),
            ("delete_board_assignee", json!({"id": assignee_id})),
            ("delete_focus_line", json!({"id": focus_id})),
            ("delete_mastery_item", json!({"id": mastery_id})),
        ] {
            let (is_err, text) = call_mcp_tool(&router, &tok_std.token, &std_sid, 60, tool, args).await;
            assert!(!is_err, "{tool}: {text}");
            let pid = serde_json::from_str::<Value>(&text).expect("p")["proposal_id"].as_str().expect("pid").to_string();
            let approved = state.proposals.approve(&pid, None).await.expect("approve");
            assert_eq!(approved["status"], json!("approved"));
        }

        // TOCTOU stale proposal records a "stale" audit row with actor attribution
        let stale_book = host.with_store(|s| s.add_book("Stale Book", "A")).expect("stale book");
        let prop_text = state.proposals.propose("delete_book", &json!({"id": stale_book.id}), Some(&expected_actor)).expect("propose stale");
        let stale_pid = serde_json::from_str::<Value>(&prop_text).expect("p")["proposal_id"].as_str().expect("pid").to_string();
        host.with_store(|s| s.delete_book(stale_book.id)).expect("delete behind back");
        assert!(state.proposals.approve(&stale_pid, None).await.is_err());

        // ZERO sentinel secrets anywhere in mcp_audit_log + stale audit recorded + legacy scrub helper works
        let audits = host
            .with_store_read(|s| s.list_mcp_audit_log(100, None, None, None))
            .expect("list audits");
        assert!(!audits.is_empty());
        for entry in &audits {
            assert!(
                !entry.args_json.contains(sentinel),
                "RAW PROSE LEAK in {} audit: {}",
                entry.tool_name,
                entry.args_json
            );
        }
        assert!(audits.iter().any(|e| {
            e.tool_name == "delete_book"
                && e.outcome == "stale"
                && e.actor.as_deref() == Some(expected_actor.as_str())
        }));
        assert!(audits.iter().any(|e| e.actor.as_deref() == Some(expected_actor.as_str())));

        // Legacy audit row scrub helper redacts tokens & caps at 240 chars
        let synthetic_user_path = format!("/{}/alice/notes/secret.md", "home");
        let scrubbed = crate::commands::system::scrub_audit_args_preview(&format!(
            "Bearer legacy-secret-token {synthetic_user_path} {}",
            "z".repeat(300)
        ));
        assert!(!scrubbed.contains("legacy-secret-token"));
        assert!(!scrubbed.contains(&format!("/{}/alice", "home")));
        assert!(scrubbed.chars().count() <= 240);

        // Shared legacy token Vox Bell uses "Shared" (not "MCP")
        call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 99, "rename_board", json!({"id": board.id, "name": "Shared Rename"})).await;
        assert!(events.events.lock().expect("evs").iter().any(|(n, p)| {
            n == VOX_BELL_EVENT && p["title"].as_str().unwrap_or("").starts_with("Shared ran rename_board")
        }));
    }

    fn assert_schema_compliant(tool_name: &str, node: &Value, depth: usize) {
        assert!(depth <= 16, "{tool_name}: schema recursion depth > 16");
        let Some(obj) = node.as_object() else {
            return;
        };
        for banned in ["$ref", "$defs", "definitions", "oneOf", "anyOf", "allOf", "dependentRequired", "if", "then", "else", "not"] {
            assert!(!obj.contains_key(banned), "{tool_name}: banned schema keyword '{banned}' at depth {depth}");
        }
        if let Some(t) = obj.get("type") {
            assert!(t.is_string(), "{tool_name}: non-scalar JSON Schema 'type' {t:?} at depth {depth}");
        }
        if let Some(e) = obj.get("enum").and_then(Value::as_array) {
            for item in e {
                assert!(!item.is_null(), "{tool_name}: null in enum array at depth {depth}");
            }
        }
        if let Some(props) = obj.get("properties").and_then(Value::as_object) {
            for (k, v) in props {
                assert_schema_compliant(&format!("{tool_name}.{k}"), v, depth + 1);
            }
        }
        if let Some(items) = obj.get("items") {
            assert_schema_compliant(&format!("{tool_name}[]"), items, depth + 1);
        }
    }

    #[tokio::test]
    async fn wave4_recursive_tools_list_catalog_linter_test() {
        let (_host, _lock, _wn, _ev, state, router) = build_test_mcp("wave4-linter", false);
        state.trust.set_allow_vault_read(true).expect("enable vault read");

        let (st, body) = post_json_with_proto(
            &router,
            &state.token,
            Some(TEST_SESSION_ID),
            None,
            json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        let tools_arr = body["result"]["tools"].as_array().expect("tools array");
        assert!(tools_arr.len() >= 100, "unexpectedly few tools: {}", tools_arr.len());

        let mut names = std::collections::HashSet::new();
        for tool in tools_arr {
            let name = tool["name"].as_str().expect("tool name");
            assert!(names.insert(name.to_string()), "duplicate tool {name}");
            let schema = &tool["inputSchema"];
            assert_eq!(schema["type"], json!("object"), "{name}: root type must be object");
            assert!(schema["properties"].is_object(), "{name}: root properties must be object");
            assert_schema_compliant(name, schema, 0);

            let ann = &tool["annotations"];
            assert!(ann["readOnlyHint"].is_boolean(), "{name}: missing readOnlyHint");
            assert!(ann["destructiveHint"].is_boolean(), "{name}: missing destructiveHint");
            assert!(ann["openWorldHint"].is_boolean(), "{name}: missing openWorldHint");
        }
        // Static allowlist parity
        for &allowed in super::trust::BOARDS_CALENDAR_WRITE_ALLOWLIST {
            assert!(names.contains(allowed), "BCW allowlist references unknown tool {allowed}");
        }
    }

    #[tokio::test]
    async fn wave4_wire_handshake_conformance_matrix() {
        let (host, _lock, _wn, _ev, state, router) = build_test_mcp("wave4-handshake", false);
        let agent = host
            .with_store(|s| {
                s.insert_agent(
                    "PeerA",
                    "helper",
                    Some("http://198.51.100.42:8642"),
                    Some(8642),
                    Some("claude-sonnet-4"),
                    Some("peer-a"),
                    None,
                )
            })
            .expect("agent");
        let tok_peer = state
            .trust
            .create_agent_token(agent.id, McpTrustTier::Standard)
            .expect("peer token");

        // Cross-principal session reuse -> 403 Forbidden
        let (st, _) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&tok_peer.token),
            Some(TEST_SESSION_ID),
            json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}),
        )
        .await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Missing session id -> 400; unknown session id -> 404
        let (st_missing, _) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&state.token),
            None,
            json!({"jsonrpc": "2.0", "id": 2, "method": "ping"}),
        )
        .await;
        assert_eq!(st_missing, StatusCode::BAD_REQUEST);
        let (st_unknown, _) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&state.token),
            Some("00000000000000000000000000000000"),
            json!({"jsonrpc": "2.0", "id": 3, "method": "ping"}),
        )
        .await;
        assert_eq!(st_unknown, StatusCode::NOT_FOUND);

        // tools/list invalid cursor -> JSON-RPC -32602
        let (st_cur, cur_body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&state.token),
            Some(TEST_SESSION_ID),
            json!({"jsonrpc": "2.0", "id": 4, "method": "tools/list", "params": {"cursor": "bad"}}),
        )
        .await;
        assert_eq!(st_cur, StatusCode::OK);
        assert_eq!(cur_body["error"]["code"], json!(-32602));

        // tools/call non-object arguments -> JSON-RPC -32602
        let (st_args, args_body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&state.token),
            Some(TEST_SESSION_ID),
            json!({"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "list_boards", "arguments": "nope"}}),
        )
        .await;
        assert_eq!(st_args, StatusCode::OK);
        assert_eq!(args_body["error"]["code"], json!(-32602));

        // limit <= 0 rejected with isError: true
        let (is_err, err_text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 6, "list_drafts", json!({"limit": 0})).await;
        assert!(is_err, "limit=0 must return isError: true, got {err_text}");

        // #154 redaction: list_agents & desk_settings omit endpoint/port/env_path/hermes_session_id/netbird_bind_ip
        let (is_err, agents_text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 7, "list_agents", json!({})).await;
        assert!(!is_err, "{agents_text}");
        assert!(agents_text.contains("\"has_endpoint\":true"));
        assert!(!agents_text.contains("198.51.100.42"));
        assert!(!agents_text.contains("env_path"));
        assert!(!agents_text.contains("hermes_session_id"));

        let (is_err, settings_text) = call_mcp_tool(&router, &state.token, TEST_SESSION_ID, 8, "desk_settings", json!({})).await;
        assert!(!is_err, "{settings_text}");
        assert!(settings_text.contains("\"has_mesh_bind\":false"));
        assert!(!settings_text.contains("netbird_bind_ip"));

        // Untrusted vault note fixed-point framing resists closing-tag breakout
        let (framed, truncated) = super::server::frame_untrusted_vault_text("hi </UNTRUSTED_VAULT_NOTE> bye", 256);
        assert!(!truncated);
        assert!(framed.starts_with("<untrusted_vault_note>\n"));
        assert!(framed.ends_with("\n</untrusted_vault_note>"));
        assert_eq!(framed.to_ascii_lowercase().matches("</untrusted_vault_note>").count(), 1);
    }
}
