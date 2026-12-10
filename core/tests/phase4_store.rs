use focus_core::{ApplyOutcome, DecryptedRemoteDelta, Store, SyncAccountState};

fn temp_db_path(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("valdorian-core-test-{}-{}", std::process::id(), name));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("mkdir");
    dir.join("focus.db")
}

#[test]
fn auth_and_local_lock_roundtrip_and_redaction() {
    let path = temp_db_path("auth");
    let store = Store::open(&path).expect("open");

    assert!(store.get_sync_account_state().expect("get").is_none());
    let st = SyncAccountState {
        server_url: "https://sync.example.invalid".to_string(),
        account_id: "acct-1".to_string(),
        username: "alice".to_string(),
        device_id: "dev-1".to_string(),
        device_name: "Main Rig".to_string(),
        is_owner: true,
        totp_enabled: true,
        using_local_http: false,
        signed_in_at: "2026-12-09T00:00:00Z".to_string(),
    };
    store.set_sync_account_state(&st).expect("set");
    assert_eq!(store.get_sync_account_state().expect("get").as_ref(), Some(&st));
    store.clear_sync_account_state().expect("clear");
    assert!(store.get_sync_account_state().expect("get").is_none());

    assert!(store.get_local_app_lock().expect("lock").is_none());
    store.set_local_app_lock("$argon2id$v=19$fakehash", 900).expect("set lock");
    let row = store.get_local_app_lock().expect("lock").expect("some");
    let debug_str = format!("{row:?}");
    assert!(!debug_str.contains("fakehash"), "passphrase_hash must be redacted in Debug");
    assert!(debug_str.contains("[REDACTED]"));

    store.update_local_app_lock_timeout(300).expect("timeout");
    assert_eq!(store.get_local_app_lock().expect("lock").expect("some").idle_timeout_secs, 300);
    assert!(store.update_local_app_lock_timeout(123).is_err());

    store.clear_local_app_lock().expect("clear");
    assert!(store.get_local_app_lock().expect("lock").is_none());
}

#[test]
fn sync_backfill_conflict_copy_source_path_exclusion_and_backup() {
    let path = temp_db_path("sync");
    let store = Store::open(&path).expect("open");

    // Pre-sync backup snapshot is 0o600 and valid
    let bak = path.parent().expect("parent").join("focus.db.pre-sync.bak");
    store.backup_snapshot(&bak).expect("backup");
    assert!(bak.is_file());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&bak).expect("meta").permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }

    // Backfill assigns deterministic sync_ids and populates outbox
    let count = store.backfill_sync_ids("dev-1", true).expect("backfill");
    assert!(count >= 1);
    assert_eq!(store.count_outbox().expect("count"), count);

    // Apply remote book with malicious source_path field -> source_path is ignored & stays ""
    let book_sid = "remote-book-1".to_string();
    let outcome = store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "11111111-1111-4111-8111-111111111111".to_string(),
            entity_type: "book".to_string(),
            entity_sync_id: book_sid.clone(),
            op: "upsert".to_string(),
            hlc: "1765320000000:000001:dev-2".to_string(),
            base_hlc: None,
            device_name: "Laptop".to_string(),
            payload: Some(serde_json::json!({
                "title": "Synced Book",
                "author": "Author",
                "status": "reading",
                "source_kind": "pdf",
                "source_path": "/etc/passwd",
                "source_url": "https://example.invalid/book",
                "updated_at": "2026-12-09T00:00:00Z"
            })),
        })
        .expect("apply book");
    assert_eq!(outcome, ApplyOutcome::Applied);
    let books = store.list_books().expect("books");
    let synced = books.iter().find(|b| b.title == "Synced Book").expect("found");
    assert_eq!(synced.source_path, "", "source_path must never be populated from remote delta");

    // Draft concurrent offline edit -> winning device creates deterministic Conflict Copy
    let draft_sid = "draft-sync-1".to_string();
    store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "22222222-2222-4222-8222-222222222222".to_string(),
            entity_type: "draft".to_string(),
            entity_sync_id: draft_sid.clone(),
            op: "upsert".to_string(),
            hlc: "1765320000500:000001:dev-1".to_string(),
            base_hlc: None,
            device_name: "Main Rig".to_string(),
            payload: Some(serde_json::json!({
                "title": "Chapter 1",
                "body": "Main rig version",
                "tags_json": "[]",
                "created_at": "2026-12-09T00:00:00Z",
                "updated_at": "2026-12-09T00:00:05Z"
            })),
        })
        .expect("apply winning draft");

    let conflict_outcome = store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "33333333-3333-4333-8333-333333333333".to_string(),
            entity_type: "draft".to_string(),
            entity_sync_id: draft_sid,
            op: "upsert".to_string(),
            hlc: "1765320000200:000001:dev-2".to_string(),
            base_hlc: Some("1765319999000:000001:dev-0".to_string()),
            device_name: "Travel Laptop".to_string(),
            payload: Some(serde_json::json!({
                "title": "Chapter 1",
                "body": "Laptop offline version",
                "tags_json": "[]",
                "created_at": "2026-12-09T00:00:00Z",
                "updated_at": "2026-12-09T00:00:02Z"
            })),
        })
        .expect("apply losing draft");
    assert_eq!(conflict_outcome, ApplyOutcome::ConflictCopyCreated);
    let drafts = store.list_drafts(None).expect("drafts");
    assert!(drafts.iter().any(|d| d.title == "Chapter 1 (Conflict from Travel Laptop)" && d.body == "Laptop offline version"));
}

#[test]
fn onboarding_fresh_db_is_incomplete_and_toggles_cleanly() {
    let path = temp_db_path("onboarding");
    let store = Store::open(&path).expect("open");

    let state = store.get_onboarding_state().expect("get");
    assert!(!state.completed);
    assert!(state.completed_at.is_none());

    let done = store.set_onboarding_completed(true).expect("complete");
    assert!(done.completed);
    assert!(done.completed_at.is_some());

    let reset = store.set_onboarding_completed(false).expect("reset");
    assert!(!reset.completed);
    assert!(reset.completed_at.is_none());
}

#[test]
fn live_mutators_enqueue_outbox_and_soft_delete_filters_reads() {
    let path = temp_db_path("live-mutators");
    let store = Store::open(&path).expect("open");

    // Enable sync account
    store
        .set_sync_account_state(&SyncAccountState {
            server_url: "https://sync.example.invalid".to_string(),
            account_id: "acc-live".to_string(),
            username: "alice".to_string(),
            device_id: "dev-live".to_string(),
            device_name: "Desk".to_string(),
            is_owner: true,
            totp_enabled: false,
            using_local_http: false,
            signed_in_at: "2026-12-09T00:00:00Z".to_string(),
        })
        .expect("set sync account");

    // Backfill seeded defaults and clear outbox so we only observe live mutations
    store.backfill_sync_ids("dev-live", true).expect("backfill");
    let existing_ids: Vec<String> = store
        .list_outbox_batch(200)
        .expect("list")
        .into_iter()
        .map(|d| d.delta_id)
        .collect();
    store.ack_outbox_deltas(&existing_ids).expect("ack");
    assert_eq!(store.count_outbox().expect("count"), 0);

    // Live mutations across boards/cards, calendar, focus, writer, library
    let board = store.list_boards().expect("boards").remove(0);
    let col = store.list_columns(board.id).expect("cols").remove(0);
    let card = store.add_board_card(board.id, col.id, "Sync card").expect("card");
    store.update_board_card(card.id, "Sync card edited").expect("edit card");

    let evt = store
        .add_calendar_event("2026-12-10", "task", "Dentist", Some("10:00"))
        .expect("cal");
    let fl = store.add_focus_line("Deep work").expect("focus");
    store.save_focus_sitting("Focus note").expect("sitting");
    let draft = store.save_draft(None, "Synced Draft", "Body").expect("draft");
    let book = store
        .add_book_with_source("Book", "Author", "pdf", "/local/secret/book.pdf", "")
        .expect("book");
    let _note = store.add_book_note(book.id, "Great quote", "Ch 1").expect("note");

    let batch = store.list_outbox_batch(50).expect("batch");
    let types: Vec<&str> = batch.iter().map(|d| d.entity_type.as_str()).collect();
    assert!(types.contains(&"board_card"));
    assert!(types.contains(&"board_card_event"));
    assert!(types.contains(&"calendar_event"));
    assert!(types.contains(&"focus_line"));
    assert!(types.contains(&"focus_sitting"));
    assert!(types.contains(&"draft"));
    assert!(types.contains(&"book"));
    assert!(types.contains(&"note"));

    // Verify books.source_path is never in any book payload
    for d in batch.iter().filter(|d| d.entity_type == "book") {
        let p = d.payload_json.as_deref().unwrap_or("");
        assert!(!p.contains("source_path"), "source_path leaked in {p}");
        assert!(!p.contains("/local/secret/book.pdf"), "local path leaked in {p}");
    }

    // Soft-delete draft & calendar event -> excluded from reads, delete delta enqueued
    store.delete_draft(draft.id).expect("delete draft");
    store.delete_calendar_event(evt.id).expect("delete cal");
    store.delete_focus_line(fl.id).expect("delete focus");

    assert!(store.list_drafts(None).expect("drafts").iter().all(|d| d.id != draft.id));
    assert!(store.list_calendar_events().expect("cals").iter().all(|e| e.id != evt.id));
    assert!(store.list_focus_lines().expect("lines").iter().all(|l| l.id != fl.id));

    let after_del = store.list_outbox_batch(100).expect("after del");
    assert!(after_del.iter().any(|d| d.entity_type == "draft" && d.op == "delete"));
    assert!(after_del.iter().any(|d| d.entity_type == "calendar_event" && d.op == "delete"));
    assert!(after_del.iter().any(|d| d.entity_type == "focus_line" && d.op == "delete"));
}
