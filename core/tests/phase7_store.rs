use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use focus_core::{
    ApplyOutcome, DecryptedRemoteDelta, EntityType, Store, SyncAccountState,
};

fn temp_db_path(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "valdorian-phase7-{label}-{}-{nanos}.db",
        std::process::id()
    ))
}

fn enable_sync_account(store: &Store, device_id: &str) {
    store
        .set_sync_account_state(&SyncAccountState {
            server_url: "https://sync.example.invalid".to_string(),
            account_id: "acct-phase7".to_string(),
            username: "tester".to_string(),
            device_id: device_id.to_string(),
            device_name: format!("Device-{device_id}"),
            is_owner: true,
            totp_enabled: false,
            using_local_http: false,
            signed_in_at: "2026-12-10T00:00:00Z".to_string(),
        })
        .expect("set sync account");
}

#[test]
fn board_templates_crud_validation_and_blank_board_creation() {
    let path = temp_db_path("templates");
    let store = Store::open(&path).expect("open store");

    assert!(store.list_board_templates().expect("list empty").is_empty());

    assert!(store.create_board_template("   ", &["Todo".into()]).is_err());
    assert!(store.create_board_template("Bad", &["  ".into()]).is_err());
    assert!(store
        .create_board_template("Dup", &["Todo".into(), "todo".into()])
        .is_err());

    let tpl = store
        .create_board_template(
            "  Release Flow  ",
            &[" Draft ".into(), "QA".into(), "Ship".into()],
        )
        .expect("create template");
    assert_eq!(tpl.name, "Release Flow");
    assert_eq!(tpl.columns, vec!["Draft", "QA", "Ship"]);

    let listed = store.list_board_templates().expect("list templates");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, tpl.id);

    let board = store
        .create_board_with_columns("Q1 Release", None, &tpl.columns)
        .expect("create board with columns");
    let cols = store.list_columns(board.id).expect("list cols");
    let col_names: Vec<&str> = cols.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(col_names, vec!["Draft", "QA", "Ship"]);

    let blank = store
        .create_board_with_columns("Scratchpad", None, &[])
        .expect("create blank board");
    assert!(store.list_columns(blank.id).expect("blank cols").is_empty());

    assert!(store
        .create_board_with_columns("Orphan", Some(999_999), &["A".into()])
        .is_err());

    let remaining = store.delete_board_template(tpl.id).expect("delete tpl");
    assert!(remaining.is_empty());
    let again = store.delete_board_template(tpl.id).expect("idempotent delete");
    assert!(again.is_empty());

    let _ = std::fs::remove_file(&path);
}

#[test]
fn board_template_sync_codec_upsert_tombstone_and_resurrection() {
    let path = temp_db_path("template-sync");
    let store = Store::open(&path).expect("open store");
    enable_sync_account(&store, "dev-1");

    let tpl = store
        .create_board_template("Ops", &["Triage".into(), "Done".into()])
        .expect("create template");
    let outbox = store.list_outbox_batch(50).expect("outbox");
    assert!(
        outbox
            .iter()
            .any(|d| d.entity_type == "board_template" && d.op == "upsert"),
        "expected board_template upsert in outbox"
    );

    let remote_sid = "tpl-remote-001".to_string();
    let payload_val = serde_json::json!({
        "name": "Remote Flow",
        "columns": ["One", "Two"]
    });
    let upsert_delta = DecryptedRemoteDelta {
        delta_id: "d-1".to_string(),
        entity_type: EntityType::BoardTemplate.as_str().to_string(),
        entity_sync_id: remote_sid.clone(),
        op: "upsert".to_string(),
        hlc: "1765320000000:000001:peer".to_string(),
        base_hlc: None,
        device_name: "Laptop".to_string(),
        payload: Some(payload_val.clone()),
    };
    assert_eq!(
        store.apply_remote_delta(&upsert_delta).expect("apply upsert"),
        ApplyOutcome::Applied
    );
    assert!(store
        .list_board_templates()
        .expect("list")
        .iter()
        .any(|t| t.name == "Remote Flow"));

    let tomb_delta = DecryptedRemoteDelta {
        delta_id: "d-2".to_string(),
        entity_type: "board_template".to_string(),
        entity_sync_id: remote_sid.clone(),
        op: "tombstone".to_string(),
        hlc: "1765320001000:000001:peer".to_string(),
        base_hlc: None,
        device_name: "Laptop".to_string(),
        payload: None,
    };
    assert_eq!(
        store.apply_remote_delta(&tomb_delta).expect("apply tomb"),
        ApplyOutcome::Applied
    );
    assert!(!store
        .list_board_templates()
        .expect("list after tomb")
        .iter()
        .any(|t| t.name == "Remote Flow"));

    let res_delta = DecryptedRemoteDelta {
        delta_id: "d-3".to_string(),
        entity_type: "board_template".to_string(),
        entity_sync_id: remote_sid,
        op: "upsert".to_string(),
        hlc: "1765320002000:000001:peer".to_string(),
        base_hlc: None,
        device_name: "Laptop".to_string(),
        payload: Some(payload_val),
    };
    assert_eq!(
        store.apply_remote_delta(&res_delta).expect("resurrect"),
        ApplyOutcome::Applied
    );
    assert!(store
        .list_board_templates()
        .expect("list after res")
        .iter()
        .any(|t| t.name == "Remote Flow"));

    store.delete_board_template(tpl.id).expect("soft delete");
    let outbox2 = store.list_outbox_batch(50).expect("outbox2");
    assert!(outbox2
        .iter()
        .any(|d| d.entity_type == "board_template" && d.op == "tombstone"));

    // Malformed remote board_template payload (duplicate columns) is rejected by SyncCodec validation.
    let bad_delta = DecryptedRemoteDelta {
        delta_id: "d-bad".to_string(),
        entity_type: "board_template".to_string(),
        entity_sync_id: "tpl-bad-001".to_string(),
        op: "upsert".to_string(),
        hlc: "1765320003000:000001:peer".to_string(),
        base_hlc: None,
        device_name: "Laptop".to_string(),
        payload: Some(serde_json::json!({
            "name": "Bad Remote",
            "columns": ["Dup", "dup"]
        })),
    };
    assert!(store.apply_remote_delta(&bad_delta).is_err());

    let _ = std::fs::remove_file(&path);
}

#[test]
fn add_board_card_with_details_inserts_at_top_and_move_board_group_reorders() {
    let path = temp_db_path("cards-groups");
    let store = Store::open(&path).expect("open store");
    enable_sync_account(&store, "dev-2");

    let g1 = store.create_board_group("Alpha").expect("g1");
    let g2 = store.create_board_group("Beta").expect("g2");
    let reordered = store.move_board_group(g2.id, 0).expect("move g2 to 0");
    assert_eq!(reordered[0].id, g2.id);
    assert!(reordered.iter().any(|g| g.id == g1.id));

    let board = store
        .create_board_with_columns("Sprint", Some(g2.id), &["Todo".into()])
        .expect("board");
    let col_id = store.list_columns(board.id).expect("cols")[0].id;

    let first = store
        .add_board_card_with_details(board.id, col_id, "First", Some("Desc 1"), Some(5), None)
        .expect("first card");
    assert_eq!(first.position, 0);
    assert_eq!(first.priority, Some(5));
    assert_eq!(first.description.as_deref(), Some("Desc 1"));

    let second = store
        .add_board_card_with_details(board.id, col_id, "Second", None, None, None)
        .expect("second card");
    assert_eq!(second.position, 0);

    let cards = store.list_board_cards(board.id).expect("list cards");
    assert_eq!(cards.len(), 2);
    assert_eq!(cards[0].id, second.id);
    assert_eq!(cards[0].position, 0);
    assert_eq!(cards[1].id, first.id);
    assert_eq!(cards[1].position, 1);

    assert!(store
        .add_board_card_with_details(board.id, col_id, "Bad Prio", None, Some(100), None)
        .is_err());

    // Verify sync outbox captured both group reorder and shifted card positions.
    let outbox = store.list_outbox_batch(100).expect("outbox");
    assert!(outbox.iter().any(|d| d.entity_type == "board_group" && d.op == "upsert"));
    let card_upserts = outbox
        .iter()
        .filter(|d| d.entity_type == "board_card" && d.op == "upsert")
        .count();
    assert!(card_upserts >= 3, "expected outbox upserts for new + shifted cards");

    let _ = std::fs::remove_file(&path);
}
