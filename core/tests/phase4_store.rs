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
