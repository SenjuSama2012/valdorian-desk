use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use focus_core::{
    ApplyOutcome, DecryptedRemoteDelta, EntityType, MirroredCardInput, PriorityPatch,
    PriorityShift, Store, SyncAccountState,
};

fn temp_db_path(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "valdorian-phase8-{label}-{}-{nanos}.db",
        std::process::id()
    ))
}

fn enable_sync_account(store: &Store, device_id: &str) {
    store
        .set_sync_account_state(&SyncAccountState {
            server_url: "https://sync.example.invalid".to_string(),
            account_id: "acct-phase8".to_string(),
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
fn v36_migration_rebuilds_board_cards_and_drops_legacy_assignee_check() {
    let path = temp_db_path("v36-upgrade");
    {
        let store = Store::open(&path).expect("open fresh store");
        let board = store.list_boards().expect("boards").remove(0);
        let col = store.list_columns(board.id).expect("cols").remove(0);
        let card = store
            .add_board_card(board.id, col.id, "Legacy card")
            .expect("card");
        // Dynamic assignee slug beyond default/frey/gabiru must succeed cleanly.
        let updated = store
            .set_board_card_assignee(card.id, Some("rimuru"))
            .expect("set dynamic assignee");
        assert_eq!(updated.assignee.as_deref(), Some("rimuru"));
        assert_eq!(updated.assignees, vec!["rimuru"]);
    }
    let _ = std::fs::remove_file(&path);
}

#[test]
fn board_assignees_crud_cap_agent_collision_and_roster_dedup() {
    let path = temp_db_path("assignees-crud");
    let store = Store::open(&path).expect("open");

    // Register a Hermes agent whose profile slug is "rimuru".
    let agent = store
        .insert_agent(
            "Rimuru",
            "Architect",
            Some("http://127.0.0.1:8642"),
            Some(8642),
            Some("grok-4"),
            Some("rimuru"),
            None,
        )
        .expect("add agent");

    // Creating a custom assignee colliding with an active agent slug must fail.
    assert!(store.create_board_assignee("Rimuru", Some("person")).is_err());

    // Valid custom person + role + non-ASCII fallback slug.
    let me = store
        .create_board_assignee("Me", Some("person"))
        .expect("create me");
    assert_eq!(me.slug, "me");
    assert_eq!(me.kind, "person");

    let qa = store
        .create_board_assignee("QA Lead", Some("role"))
        .expect("create qa");
    assert_eq!(qa.slug, "qa-lead");
    assert_eq!(qa.kind, "role");

    let jp = store
        .create_board_assignee("太郎", None)
        .expect("non-ascii slug");
    assert!(jp.slug.starts_with("u-"));
    assert_eq!(jp.kind, "person");

    // Duplicate custom slug rejected.
    assert!(store.create_board_assignee("me", Some("person")).is_err());

    // Roster merges agents first then custom assignees.
    let roster = store.list_assignee_roster().expect("roster");
    assert_eq!(roster[0].slug, "rimuru");
    assert_eq!(roster[0].kind, "agent");
    assert_eq!(roster[0].agent_id, Some(agent.id));
    assert!(roster.iter().any(|r| r.slug == "me" && r.custom_id == Some(me.id)));
    assert!(roster.iter().any(|r| r.slug == "qa-lead" && r.kind == "role"));

    // Delete in Local-Only mode and verify idempotency.
    let after = store.delete_board_assignee(qa.id).expect("delete qa");
    assert!(!after.iter().any(|a| a.id == qa.id));
    let again = store.delete_board_assignee(qa.id).expect("idempotent delete");
    assert_eq!(again.len(), after.len());

    let _ = std::fs::remove_file(&path);
}

#[test]
fn multi_assignee_verbs_assigned_query_atomic_placement_and_copy_board() {
    let path = temp_db_path("multi-assignee");
    let store = Store::open(&path).expect("open");
    let board = store.list_boards().expect("boards").remove(0);
    let cols = store.list_columns(board.id).expect("cols");
    let c1 = &cols[0];
    let c2 = &cols[1];

    let card = store
        .add_board_card_with_details(
            board.id,
            c1.id,
            "Multi card",
            Some("Details"),
            Some(5),
            Some(&["Rimuru".into(), "Me".into()]),
        )
        .expect("add with assignees");
    assert_eq!(card.assignees, vec!["rimuru", "me"]);
    assert_eq!(card.assignee.as_deref(), Some("rimuru"));

    let added = store
        .add_board_card_assignee(card.id, "qa-lead")
        .expect("add assignee");
    assert_eq!(added.assignees, vec!["rimuru", "me", "qa-lead"]);

    // Max 5 cap enforced.
    store.add_board_card_assignee(card.id, "dev-a").expect("4th");
    store.add_board_card_assignee(card.id, "dev-b").expect("5th");
    assert!(store.add_board_card_assignee(card.id, "dev-c").is_err());

    let removed = store
        .remove_board_card_assignee(card.id, "dev-b")
        .expect("remove");
    assert_eq!(removed.assignees.len(), 4);

    // list_assigned_cards finds via json_each and respects include_completed.
    let hits = store
        .list_assigned_cards("qa-lead", Some(board.id), false)
        .expect("assigned");
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].id, card.id);

    // Atomic place_board_card_with_assignees with PriorityPatch + PriorityShift.
    let neighbor = store
        .add_board_card_with_details(board.id, c2.id, "Neighbor", None, Some(2), None)
        .expect("neighbor");
    let placed = store
        .place_board_card_with_assignees(
            card.id,
            c2.id,
            Some(0),
            &["me".into(), "rimuru".into()],
            PriorityPatch::Set { value: 2 },
            &[PriorityShift {
                id: neighbor.id,
                priority: 3,
            }],
        )
        .expect("place multi");
    assert_eq!(placed.column_id, c2.id);
    assert_eq!(placed.assignees, vec!["me", "rimuru"]);
    assert_eq!(placed.priority, Some(2));
    let neighbor_after = store.board_card(neighbor.id).expect("neighbor after");
    assert_eq!(neighbor_after.priority, Some(3));

    // copy_board preserves assignees_json and clears mirror fields.
    let (mirrored, created) = store
        .upsert_mirrored_card(
            board.id,
            "hermes",
            &MirroredCardInput {
                external_key: "run-1".into(),
                column_name: c1.name.clone(),
                title: "Mirrored Task".into(),
                description: Some("Body".into()),
                assignees: Some(vec!["rimuru".into(), "me".into()]),
                priority: Some(1),
                agent_pulse: Some("running".into()),
                pulse_note: Some("Working...".into()),
            },
        )
        .expect("mirror");
    assert!(created);
    assert_eq!(mirrored.external_source.as_deref(), Some("hermes"));

    let copied_board = store
        .copy_board(board.id, board.group_id)
        .expect("copy board");
    let copied_cards = store.list_board_cards(copied_board.id).expect("copied cards");
    let copied_mirror = copied_cards
        .iter()
        .find(|c| c.title == "Mirrored Task")
        .expect("copied mirror card");
    assert_eq!(copied_mirror.assignees, vec!["rimuru", "me"]);
    assert!(copied_mirror.external_source.is_none());
    assert!(copied_mirror.external_key.is_none());
    assert!(copied_mirror.agent_pulse.is_none());
    assert!(copied_mirror.pulse_note.is_none());
    assert!(copied_mirror.pulse_updated_at.is_none());

    let _ = std::fs::remove_file(&path);
}

#[test]
fn mirror_upsert_and_sync_kanban_snapshot_caps_and_archival() {
    let path = temp_db_path("mirror-snapshot");
    let store = Store::open(&path).expect("open");
    let board = store.list_boards().expect("boards").remove(0);
    let cols = store.list_columns(board.id).expect("cols");

    // Empty tasks + archive_missing rejected.
    assert!(store
        .sync_kanban_snapshot(board.id, "hermes", &[], true)
        .is_err());

    // >50 tasks rejected.
    let too_many: Vec<MirroredCardInput> = (0..51)
        .map(|i| MirroredCardInput {
            external_key: format!("k-{i}"),
            column_name: cols[0].name.clone(),
            title: format!("Task {i}"),
            description: None,
            assignees: None,
            priority: None,
            agent_pulse: None,
            pulse_note: None,
        })
        .collect();
    assert!(store
        .sync_kanban_snapshot(board.id, "hermes", &too_many, false)
        .is_err());

    // Initial snapshot creates 2 cards.
    let snap1 = store
        .sync_kanban_snapshot(
            board.id,
            "hermes",
            &[
                MirroredCardInput {
                    external_key: "t-1".into(),
                    column_name: cols[0].name.clone(),
                    title: "One".into(),
                    description: Some("First".into()),
                    assignees: Some(vec!["rimuru".into()]),
                    priority: Some(1),
                    agent_pulse: Some("running".into()),
                    pulse_note: Some("Step 1".into()),
                },
                MirroredCardInput {
                    external_key: "t-2".into(),
                    column_name: "NonExistentCol".into(), // falls back to first column
                    title: "Two".into(),
                    description: None,
                    assignees: None,
                    priority: None,
                    agent_pulse: Some("done".into()),
                    pulse_note: None,
                },
            ],
            false,
        )
        .expect("snap1");
    assert_eq!(snap1.created, 2);
    assert_eq!(snap1.updated, 0);
    assert_eq!(snap1.archived, 0);
    assert_eq!(snap1.touched_card_ids.len(), 2);

    // Second snapshot updates t-1 and archives missing t-2.
    let snap2 = store
        .sync_kanban_snapshot(
            board.id,
            "hermes",
            &[MirroredCardInput {
                external_key: "t-1".into(),
                column_name: cols[1].name.clone(),
                title: "One Updated".into(),
                description: None, // preserves "First"
                assignees: None,   // preserves ["rimuru"]
                priority: None,
                agent_pulse: Some("needs_review".into()),
                pulse_note: Some("Ready for review".into()),
            }],
            true,
        )
        .expect("snap2");
    assert_eq!(snap2.created, 0);
    assert_eq!(snap2.updated, 1);
    assert_eq!(snap2.archived, 1);

    let open = store.list_board_cards(board.id).expect("open");
    assert_eq!(open.len(), 1);
    assert_eq!(open[0].title, "One Updated");
    assert_eq!(open[0].description.as_deref(), Some("First"));
    assert_eq!(open[0].assignees, vec!["rimuru"]);
    assert_eq!(open[0].agent_pulse.as_deref(), Some("needs_review"));
    assert!(open[0].completed_at.is_none());

    let archived = store.list_archived_board_cards(board.id).expect("archived");
    assert_eq!(archived.len(), 1);
    assert_eq!(archived[0].external_key.as_deref(), Some("t-2"));

    // Upserting archived t-2 restores it.
    let (restored, created) = store
        .upsert_mirrored_card(
            board.id,
            "hermes",
            &MirroredCardInput {
                external_key: "t-2".into(),
                column_name: cols[0].name.clone(),
                title: "Two Restored".into(),
                description: None,
                assignees: None,
                priority: None,
                agent_pulse: Some("idle".into()),
                pulse_note: None,
            },
        )
        .expect("restore");
    assert!(!created);
    assert!(restored.archived_at.is_none());
    assert_eq!(restored.position, 0);

    let _ = std::fs::remove_file(&path);
}

#[test]
fn sync_codec_board_assignee_roundtrip_and_remote_validation() {
    let path = temp_db_path("sync-assignee");
    let store = Store::open(&path).expect("open");
    enable_sync_account(&store, "dev-1");

    let custom = store
        .create_board_assignee("Alex", Some("person"))
        .expect("create");
    let outbox = store.list_outbox_batch(50).expect("outbox");
    assert!(outbox
        .iter()
        .any(|d| d.entity_type == "board_assignee" && d.op == "upsert"));

    // Remote board_assignee upsert, tombstone, and resurrection.
    let remote_sid = "assignee-remote-001".to_string();
    let payload = serde_json::json!({
        "slug": "ops-lead",
        "display_name": "Ops Lead",
        "kind": "role"
    });
    assert_eq!(
        store
            .apply_remote_delta(&DecryptedRemoteDelta {
                delta_id: "da-1".into(),
                entity_type: EntityType::BoardAssignee.as_str().into(),
                entity_sync_id: remote_sid.clone(),
                op: "upsert".into(),
                hlc: "1765320000000:000001:peer".into(),
                base_hlc: None,
                device_name: "Laptop".into(),
                payload: Some(payload.clone()),
            })
            .expect("apply upsert"),
        ApplyOutcome::Applied
    );
    assert!(store
        .list_board_assignees()
        .expect("list")
        .iter()
        .any(|a| a.slug == "ops-lead"));

    assert_eq!(
        store
            .apply_remote_delta(&DecryptedRemoteDelta {
                delta_id: "da-2".into(),
                entity_type: "board_assignee".into(),
                entity_sync_id: remote_sid.clone(),
                op: "tombstone".into(),
                hlc: "1765320001000:000001:peer".into(),
                base_hlc: None,
                device_name: "Laptop".into(),
                payload: None,
            })
            .expect("tombstone"),
        ApplyOutcome::Applied
    );
    assert!(!store
        .list_board_assignees()
        .expect("list after tomb")
        .iter()
        .any(|a| a.slug == "ops-lead"));

    assert_eq!(
        store
            .apply_remote_delta(&DecryptedRemoteDelta {
                delta_id: "da-3".into(),
                entity_type: "board_assignee".into(),
                entity_sync_id: remote_sid,
                op: "upsert".into(),
                hlc: "1765320002000:000001:peer".into(),
                base_hlc: None,
                device_name: "Laptop".into(),
                payload: Some(payload),
            })
            .expect("resurrect"),
        ApplyOutcome::Applied
    );
    assert!(store
        .list_board_assignees()
        .expect("list after res")
        .iter()
        .any(|a| a.slug == "ops-lead"));

    // Invalid remote kind rejected.
    assert!(store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "da-bad".into(),
            entity_type: "board_assignee".into(),
            entity_sync_id: "assignee-bad-001".into(),
            op: "upsert".into(),
            hlc: "1765320003000:000001:peer".into(),
            base_hlc: None,
            device_name: "Laptop".into(),
            payload: Some(serde_json::json!({
                "slug": "bad",
                "display_name": "Bad",
                "kind": "agent"
            })),
        })
        .is_err());

    // Delete in Sync mode soft-deletes and enqueues tombstone.
    store.delete_board_assignee(custom.id).expect("soft delete");
    let outbox2 = store.list_outbox_batch(100).expect("outbox2");
    assert!(outbox2
        .iter()
        .any(|d| d.entity_type == "board_assignee" && d.op == "tombstone"));

    let _ = std::fs::remove_file(&path);
}
