//! Decoupled Desk MCP server (`proposals`, `tools`, `server`).

pub(crate) mod proposals;
pub(crate) mod server;
pub(crate) mod tools;
pub(crate) mod trust;

pub(crate) use proposals::{DeskEvents, ProposalEngine, TauriDeskEvents};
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
        let host = HostState::open(&dir)
            .expect("open host")
            .with_app_lock(Arc::clone(&lock))
            .with_sync_notify(Arc::clone(&write_notify))
            .with_adler(adler)
            .with_mcp_trust(Arc::clone(&trust));
        let events = Arc::new(RecordingDeskEvents::default());
        let engine = ProposalEngine::new(
            host.clone(),
            events.clone() as Arc<dyn DeskEvents>,
            Arc::new(SystemTime::now),
        );
        let token = "a".repeat(64);
        let state = Arc::new(McpState {
            proposals: engine,
            trust,
            token,
            session_id: "sess-1234567890".to_string(),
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
        let init_body = json!({"jsonrpc": "2.0", "id": 1, "method": "initialize"});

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
            Some(&state.session_id),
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

        // Read tool succeeds with per-agent token
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&created.token),
            Some(&state.session_id),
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
            Some(&state.session_id),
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
            Some(&state.session_id),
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
            Some(&state.session_id),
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
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&ro.token),
            Some(&state.session_id),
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
        let (st, body) = post_json(
            &router,
            "/mcp",
            Some("127.0.0.1:14210"),
            None,
            Some(&std_tok.token),
            Some(&state.session_id),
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
            Some(&state.session_id),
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
}
