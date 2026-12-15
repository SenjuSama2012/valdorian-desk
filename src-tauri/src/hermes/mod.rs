//! Decoupled async Hermes HTTP/SSE gateway seam (`auth`, `sse`, `client`).
//! Strictly one-way: zero dependency on `turn_engine`.

pub(crate) mod auth;
pub(crate) mod client;
pub(crate) mod sse;

#[cfg(test)]
pub use auth::HermesConfig;
pub(crate) use auth::{hermes_home, validate_agent_endpoint_strict};
#[cfg(test)]
pub(crate) use auth::validate_probe_url;
pub use client::{
    HermesAgentListing, HermesClient, HermesGatewayProbe, HermesProfileProbe,
    probe_gateway, probe_profile,
};
pub(crate) use client::HermesGateway;
#[cfg(test)]
pub(crate) use client::GatewayFuture;
pub(crate) use sse::{
    ActiveTurnSnapshot, AgentStreamPayload, ApprovalDecisionResult, ApprovalRequestPayload,
    GatewayEvent, PolledRunStatus, StreamAccumulator, StreamEvent, StreamKind,
    TurnCancel, TurnText, elapsed_ms_since, idle_cancel, now_unix_ms,
    sanitize_approval_text, turn_stopped, validate_run_id,
};

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use focus_core::AgentSummary;

    use super::*;

    #[test]
    fn validators_reject_raw_traversal_ula_trailing_dot_and_userinfo() {
        assert!(validate_agent_endpoint_strict("http://127.0.0.1:8642/v1").is_ok());
        assert!(validate_agent_endpoint_strict("http://127.0.0.1:8642/p/diablo/v1").is_ok());
        assert!(validate_agent_endpoint_strict("http://127.0.0.1:8642/p/../v1").is_err());
        assert!(validate_agent_endpoint_strict("http://127.0.0.1:8642/p/%2e%2e/v1").is_err());
        assert!(validate_agent_endpoint_strict("http://127.0.0.1:8642/p/a%2fb/v1").is_err());
        assert!(validate_agent_endpoint_strict("http://127.0.0.1:8642/p/a\\b/v1").is_err());
        assert!(validate_agent_endpoint_strict("http://user:pass@127.0.0.1:8642/v1").is_err());
        assert!(validate_agent_endpoint_strict("http://localhost.:8642/v1").is_err());
        assert!(validate_agent_endpoint_strict("http://[fc00::1]:8642/v1").is_err());
        assert!(validate_agent_endpoint_strict("http://[fe80::1]:8642/v1").is_err());
        assert!(validate_agent_endpoint_strict("http://[::ffff:127.0.0.1]:8642/v1").is_err());
        assert!(validate_probe_url("http://[fc00::1]:8642/v1").is_err());
        assert!(validate_probe_url("http://127.0.0.1:8642/p/%2e%2e/v1").is_err());
    }

    #[tokio::test]
    async fn send_message_rejects_foreign_endpoint_without_configured_key() {
        let cfg = HermesConfig {
            mainrig_base: "http://127.0.0.1:8642".to_string(),
            akane_base: "http://127.0.0.1:8642".to_string(),
            optiplex_base: "http://127.0.0.1:8642".to_string(),
            bearer_token: "super-secret-mainrig-token".to_string(),
            env_path: PathBuf::from("/tmp/nonexistent/.env"),
            optiplex_token: None,
            optiplex_env_path: PathBuf::from("/tmp/nonexistent/optiplex.env"),
        };
        let client = HermesClient::new(cfg).expect("client");
        let foreign_ip = std::net::Ipv4Addr::new(198, 51, 100, 20);
        let foreign = AgentSummary {
            id: 99,
            name: "Foreign".to_string(),
            role: "test".to_string(),
            endpoint: Some(format!("http://{foreign_ip}:8642/v1")),
            port: Some(8642),
            model: Some("hermes-agent".to_string()),
            profile: Some("foreign".to_string()),
            env_path: None,
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
            last_active: None,
            reasoning_effort: None,
            position: 1,
        };
        let err = client
            .send_message_async(&[foreign], "Foreign", "hello")
            .await
            .expect_err("must refuse to leak mainrig token to foreign endpoint");
        assert!(err.contains("No API_SERVER_KEY"), "unexpected err: {err}");
    }

    #[test]
    fn hermes_module_has_zero_dependency_on_turn_engine() {
        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        for rel in [
            "src/hermes/mod.rs",
            "src/hermes/auth.rs",
            "src/hermes/sse.rs",
            "src/hermes/client.rs",
        ] {
            let full = std::fs::read_to_string(manifest_dir.join(rel)).expect("read hermes source");
            let prod = full.split("#[cfg(test)]").next().unwrap_or(&full);
            assert!(
                !prod.contains("crate::turn_engine")
                    && !prod.contains("crate::turn_registry")
                    && !prod.contains("super::turn_engine"),
                "circular dependency detected in {rel}"
            );
        }
    }

    #[test]
    fn sanitize_approval_text_strips_ansi_and_bidi() {
        let dirty = "\x1b[31mrm -rf\x1b[0m \u{202E}txt.exe\u{202C}\x07";
        let clean = sanitize_approval_text(dirty);
        assert_eq!(clean, "rm -rf txt.exe");
    }

    #[test]
    fn hermes_config_debug_redacts_tokens() {
        let cfg = HermesConfig {
            mainrig_base: "http://127.0.0.1:8642".to_string(),
            akane_base: "http://127.0.0.1:8643".to_string(),
            optiplex_base: "http://127.0.0.1:8644".to_string(),
            bearer_token: "super-secret-mainrig-token".to_string(),
            env_path: PathBuf::from("/tmp/main.env"),
            optiplex_token: Some("super-secret-optiplex-token".to_string()),
            optiplex_env_path: PathBuf::from("/tmp/opti.env"),
        };
        let formatted = format!("{cfg:?}");
        assert!(!formatted.contains("super-secret-mainrig-token"));
        assert!(!formatted.contains("super-secret-optiplex-token"));
        assert!(formatted.contains("[REDACTED]"));
    }
}
