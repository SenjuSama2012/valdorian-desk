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
    assert!(after_del.iter().any(|d| d.entity_type == "draft" && d.op == "tombstone"));
    assert!(after_del.iter().any(|d| d.entity_type == "calendar_event" && d.op == "tombstone"));
    assert!(after_del.iter().any(|d| d.entity_type == "focus_line" && d.op == "tombstone"));
}

fn enable_sync_account(store: &Store, device_id: &str) {
    store
        .set_sync_account_state(&SyncAccountState {
            server_url: "https://sync.example.invalid".to_string(),
            account_id: "acct-sync-codec".to_string(),
            username: "alice".to_string(),
            device_id: device_id.to_string(),
            device_name: format!("Device-{device_id}"),
            is_owner: true,
            totp_enabled: false,
            using_local_http: false,
            signed_in_at: "2026-12-10T00:00:00Z".to_string(),
        })
        .expect("set sync account");
}

fn transfer_outbox(src: &Store, dst: &Store) -> usize {
    let mut transferred = 0usize;
    loop {
        let batch = src.list_outbox_batch(200).expect("list outbox");
        if batch.is_empty() {
            break;
        }
        let ids: Vec<String> = batch.iter().map(|d| d.delta_id.clone()).collect();
        for item in batch {
            let payload = item
                .payload_json
                .as_deref()
                .map(|s| serde_json::from_str(s).expect("valid payload json"));
            let _outcome = dst
                .apply_remote_delta(&DecryptedRemoteDelta {
                    delta_id: item.delta_id,
                    entity_type: item.entity_type,
                    entity_sync_id: item.entity_sync_id,
                    op: item.op,
                    hlc: item.hlc,
                    base_hlc: item.base_hlc,
                    device_name: "Store A".to_string(),
                    payload,
                })
                .expect("apply remote delta");
            transferred += 1;
        }
        src.ack_outbox_deltas(&ids).expect("ack outbox");
    }
    transferred
}

#[test]
fn sync_codec_full_13_entity_two_store_roundtrip_and_tombstones() {
    let store_a = Store::open(&temp_db_path("codec-a")).expect("open A");
    let store_b = Store::open(&temp_db_path("codec-b")).expect("open B");
    enable_sync_account(&store_a, "dev-a");
    enable_sync_account(&store_b, "dev-b");

    // Verify set_sync_cursor does NOT prematurely mark initial_backfill = true
    store_a
        .set_sync_cursor(0, "2026-12-10T00:00:00Z", "")
        .expect("set cursor");
    assert!(
        !store_a.get_sync_cursor().expect("cursor").initial_backfill,
        "set_sync_cursor must leave initial_backfill = false until backfill_sync_ids runs"
    );

    // Backfill seeded defaults on A and sync to B
    store_a.backfill_sync_ids("dev-a", true).expect("backfill A");
    assert!(store_a.get_sync_cursor().expect("cursor").initial_backfill);
    let _ = store_b.backfill_sync_ids("dev-b", false).expect("backfill B");
    let _ = transfer_outbox(&store_a, &store_b);

    // 1. board_group
    let group = store_a.create_board_group("Operations").expect("group");
    // 2. board
    let board = store_a.create_board_in("Mission Board", Some(group.id)).expect("board");
    // 3. board_column
    let cols = store_a.list_columns(board.id).expect("cols");
    let col_a = &cols[0];
    let cols_after = store_a.create_column(board.id, "In Review").expect("col B");
    let col_b = cols_after.iter().find(|c| c.name == "In Review").expect("In Review");
    // 4. board_card (with description, priority, assignee, cadence)
    let card = store_a
        .add_board_card(board.id, col_a.id, "Deploy SyncCodec")
        .expect("card");
    store_a
        .set_board_card_description(card.id, "Full typed sync")
        .expect("desc");
    store_a
        .set_board_card_type(card.id, "advanced")
        .expect("type");
    store_a
        .set_board_card_priority(card.id, Some(2))
        .expect("prio");
    store_a
        .set_board_card_cadence(card.id, Some("day"))
        .expect("cadence");
    store_a
        .set_board_card_assignee(card.id, Some("frey"))
        .expect("assignee");
    // 5. board_card_event (column move triggers column_id <-> column_sync_id translation)
    store_a
        .move_board_card(card.id, col_b.id, Some(0))
        .expect("move card");
    // 6. card_diablo_line
    store_a
        .append_card_diablo_line(card.id, "assistant", "Ready for deployment")
        .expect("diablo line");
    // 7. calendar_event
    let cal = store_a
        .add_calendar_event("2026-12-12", "task", "Launch review", Some("14:00"))
        .expect("cal");
    // 8. focus_line
    let fl = store_a.add_focus_line("Verify 13 entities").expect("focus line");
    // 9. focus_sitting (pinned to card)
    store_a
        .set_focus_pinned_card(Some(card.id))
        .expect("pin card");
    store_a
        .save_focus_sitting("Focus sitting note")
        .expect("save sitting");
    // 10. draft (with folder + tags)
    let draft = store_a
        .save_draft_meta(
            None,
            "Architecture Notes",
            "Typed SyncCodec body",
            "Engineering",
            &["rust".to_string(), "sync".to_string()],
        )
        .expect("draft");
    // 11. book (with local source_path excluded, valid source_url kept)
    let book = store_a
        .add_book_with_source(
            "Designing Data-Intensive Applications",
            "Kleppmann",
            "url",
            "/private/local/ddia.pdf",
            "https://dataintensive.net/",
        )
        .expect("book");
    // 12. note
    let _note = store_a
        .add_book_note(book.id, "Replication invariants", "Ch 5")
        .expect("note");
    // 13. highlight
    let _hl = store_a
        .add_book_highlight(book.id, "Leaderless replication", "p. 177")
        .expect("highlight");

    let count = transfer_outbox(&store_a, &store_b);
    assert!(count >= 13, "expected at least 13 deltas, got {count}");

    // Verify all 13 entities arrived intact on Store B
    assert!(store_b.list_board_groups().expect("groups").iter().any(|g| g.name == "Operations"));
    let b_board = store_b
        .list_boards()
        .expect("boards")
        .into_iter()
        .find(|b| b.name == "Mission Board")
        .expect("Mission Board on B");
    let b_cols = store_b.list_columns(b_board.id).expect("cols B");
    let b_col_review = b_cols.iter().find(|c| c.name == "In Review").expect("In Review col on B");
    let b_cards = store_b.list_board_cards(b_board.id).expect("cards B");
    let b_card = b_cards.iter().find(|c| c.title == "Deploy SyncCodec").expect("card on B");
    assert_eq!(b_card.column_id, b_col_review.id);
    assert_eq!(b_card.description.as_deref(), Some("Full typed sync"));
    assert_eq!(b_card.priority, Some(2));
    assert_eq!(b_card.assignee.as_deref(), Some("frey"));
    assert_eq!(b_card.cadence.as_deref(), Some("day"));
    assert_eq!(b_card.card_type, "advanced");

    // Store::board_card public verb works
    let direct_card = store_b.board_card(b_card.id).expect("board_card");
    assert_eq!(direct_card.id, b_card.id);

    let b_events = store_b.list_card_events(b_card.id).expect("events B");
    assert!(
        b_events
            .iter()
            .any(|e| e.field == "column" && e.new_value.as_deref() == Some(&b_col_review.id.to_string())),
        "column move event must translate column_sync_id back to Store B's local column_id: {b_events:?}"
    );
    let b_diablo = store_b.list_card_diablo_lines(b_card.id).expect("diablo B");
    assert!(b_diablo.iter().any(|l| l.role == "assistant" && l.content == "Ready for deployment"));
    assert!(store_b.list_calendar_events().expect("cal B").iter().any(|e| e.text == "Launch review"));
    assert!(store_b.list_focus_lines().expect("fl B").iter().any(|l| l.text == "Verify 13 entities"));
    let b_sitting = store_b.focus_sitting().expect("sitting B");
    assert_eq!(b_sitting.body, "Focus sitting note");
    assert_eq!(b_sitting.pinned_card_id, Some(b_card.id));

    let b_draft = store_b
        .list_drafts(None)
        .expect("drafts B")
        .into_iter()
        .find(|d| d.title == "Architecture Notes")
        .expect("draft on B");
    assert_eq!(b_draft.folder, "Engineering");
    assert_eq!(b_draft.tags, vec!["rust", "sync"]);

    let b_book = store_b
        .list_books()
        .expect("books B")
        .into_iter()
        .find(|b| b.title == "Designing Data-Intensive Applications")
        .expect("book on B");
    assert_eq!(b_book.source_path, "");
    assert_eq!(b_book.source_url, "https://dataintensive.net/");

    let b_notes = store_b.list_book_notes(b_book.id).expect("notes B");
    assert!(b_notes.iter().any(|n| n.content == "Replication invariants"));
    let b_hls = store_b.list_book_highlights(b_book.id).expect("highlights B");
    assert!(b_hls.iter().any(|h| h.text == "Leaderless replication"));

    // Soft-delete on A propagates canonical tombstone to B
    store_a.delete_draft(draft.id).expect("del draft A");
    store_a.delete_calendar_event(cal.id).expect("del cal A");
    store_a.delete_focus_line(fl.id).expect("del fl A");
    store_a.delete_board(board.id).expect("del board A");
    let _ = transfer_outbox(&store_a, &store_b);
    assert!(store_b.list_drafts(None).expect("drafts B").iter().all(|d| d.title != "Architecture Notes"));
    assert!(store_b.list_calendar_events().expect("cal B").iter().all(|e| e.text != "Launch review"));
    assert!(store_b.list_focus_lines().expect("fl B").iter().all(|l| l.text != "Verify 13 entities"));
    assert!(
        store_b.board_card(b_card.id).is_err(),
        "Store::board_card must reject cards whose parent board is soft-deleted"
    );
}

#[test]
fn sync_codec_security_url_validation_deferred_drain_and_no_format_sql() {
    let store = Store::open(&temp_db_path("codec-sec")).expect("open");

    // 1. Strict books.source_url validation
    let valid_urls = ["", "https://example.com/book.epub", "http://books.example.org:8080/a"];
    for url in valid_urls {
        assert!(focus_core::is_valid_source_url(url), "expected valid: {url}");
    }
    let bad_urls = [
        "javascript:alert(1)",
        "file:///etc/passwd",
        "http://localhost/book",
        "http://sub.localhost/book",
        "http://example.com./book",
        "http://user:pass@example.com/book",
        "http://127.0.0.1:8080/book",
        "http://169.254.169.254/latest/meta-data",
        "http://0.0.0.0/book",
        "http://255.255.255.255/book",
        "http://[::1]/book",
        "http://[fc00::1]/book",
        "http://[fe80::1]/book",
        "http://[::ffff:127.0.0.1]/book",
        "https://example.com/\nheader",
    ];
    for url in bad_urls {
        assert!(!focus_core::is_valid_source_url(url), "expected rejected: {url}");
    }

    // 2. Conflict Copy entity_sync_id stays bounded <= 58 bytes even across nested conflicts
    let mut sid = "draft-root-uuid-1234567890".to_string();
    for i in 0..5 {
        sid = focus_core::derive_conflict_sync_id(&sid, &format!("delta-{i:010}-abcdef"));
        assert!(sid.len() <= 58, "conflict sync_id exceeded 58 bytes: {sid}");
    }

    // 3. Legacy op == "delete" is accepted on apply and normalized
    let draft_sid = "legacy-del-draft".to_string();
    store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa".to_string(),
            entity_type: "draft".to_string(),
            entity_sync_id: draft_sid.clone(),
            op: "upsert".to_string(),
            hlc: "1765320000100:000001:dev-1".to_string(),
            base_hlc: None,
            device_name: "Legacy".to_string(),
            payload: Some(serde_json::json!({ "title": "Legacy", "body": "Hi" })),
        })
        .expect("upsert");
    store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb".to_string(),
            entity_type: "draft".to_string(),
            entity_sync_id: draft_sid,
            op: "delete".to_string(),
            hlc: "1765320000200:000001:dev-1".to_string(),
            base_hlc: None,
            device_name: "Legacy".to_string(),
            payload: None,
        })
        .expect("legacy delete");
    assert!(store.list_drafts(None).expect("drafts").iter().all(|d| d.title != "Legacy"));

    // 4. Deferred drain handles > 100 rows across multi-level hierarchy in fixed-point passes
    store.backfill_sync_ids("dev-1", false).expect("seed general group sync_id");
    let board_sid = "deferred-board-1";
    let col_sid = "deferred-col-1";
    for i in 0..115 {
        let outcome = store
            .apply_remote_delta(&DecryptedRemoteDelta {
                delta_id: format!("card-delta-{i:04}-1111-1111"),
                entity_type: "board_card".to_string(),
                entity_sync_id: format!("deferred-card-{i:04}"),
                op: "upsert".to_string(),
                hlc: format!("1765320001{i:03}:000001:dev-2"),
                base_hlc: None,
                device_name: "Peer".to_string(),
                payload: Some(serde_json::json!({
                    "board_sync_id": board_sid,
                    "column_sync_id": col_sid,
                    "title": format!("Deferred Card {i}"),
                    "priority": "high",
                    "assignee": "",
                    "lane": "Today"
                })),
            })
            .expect("defer card");
        assert_eq!(outcome, ApplyOutcome::DeferredMissingParent);
    }
    // Defer the column before the board arrives
    let col_out = store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "col-delta-0001-1111-1111".to_string(),
            entity_type: "board_column".to_string(),
            entity_sync_id: col_sid.to_string(),
            op: "upsert".to_string(),
            hlc: "1765320000900:000001:dev-2".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "board_sync_id": board_sid,
                "name": "Deferred Col",
                "position": 0
            })),
        })
        .expect("defer col");
    assert_eq!(col_out, ApplyOutcome::DeferredMissingParent);

    // Now the board arrives -> fixed-point drain resolves column AND all 115 cards!
    let board_out = store
        .apply_remote_delta(&DecryptedRemoteDelta {
            delta_id: "board-delta-0001-1111-1111".to_string(),
            entity_type: "board".to_string(),
            entity_sync_id: board_sid.to_string(),
            op: "upsert".to_string(),
            hlc: "1765320000800:000001:dev-2".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "name": "Deferred Board",
                "position": 1
            })),
        })
        .expect("apply board");
    assert_eq!(board_out, ApplyOutcome::Applied);

    let b = store
        .list_boards()
        .expect("boards")
        .into_iter()
        .find(|b| b.name == "Deferred Board")
        .expect("board exists");
    let cards = store.list_board_cards(b.id).expect("cards");
    assert_eq!(cards.len(), 115, "all 115 deferred cards must drain past old LIMIT 100");
    assert_eq!(cards[0].priority, Some(1), "legacy 'high' priority maps to 1");
    assert_eq!(cards[0].assignee, None, "invalid assignee normalizes to None");

    // 5. Static source check: zero format! SQL interpolation in sync.rs, sync_codec.rs, cards.rs
    let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    for rel in ["src/db/sync.rs", "src/db/sync_codec.rs", "src/db/cards.rs"] {
        let src = std::fs::read_to_string(manifest_dir.join(rel)).expect("read source");
        assert!(
            !src.contains("format!(\"SELECT")
                && !src.contains("format!(\"UPDATE")
                && !src.contains("format!(\"DELETE")
                && !src.contains("format!(\"INSERT")
                && !src.contains("format!(\"{CARD_SQL}"),
            "dynamic format! SQL found in {rel}"
        );
    }
}

#[test]
fn focus_sitting_missing_pinned_card_falls_back_to_null_on_finalize() {
    let path = temp_db_path("focus-orphan");
    let store = Store::open(&path).expect("open");
    let delta = DecryptedRemoteDelta {
        delta_id: "fs-orphan-1".to_string(),
        entity_type: "focus_sitting".to_string(),
        entity_sync_id: "singleton:focus_sitting:1".to_string(),
        op: "upsert".to_string(),
        hlc: "2026-12-10T12:00:00.000Z:0001:devA".to_string(),
        base_hlc: None,
        device_name: "DevA".to_string(),
        payload: Some(serde_json::json!({
            "body": "Orphan pinned sitting",
            "pinned_card_sync_id": "permanently-pruned-card-uuid",
            "updated_at": "2026-12-10T12:00:00Z"
        })),
    };

    // Initially deferred in case the board_card arrives later in the same pull batch
    let outcome = store.apply_remote_delta(&delta).expect("apply");
    assert_eq!(outcome, ApplyOutcome::DeferredMissingParent);

    // Once pull completes, finalize_deferred_deltas falls back to pinned_card_id = NULL
    let finalized = store.finalize_deferred_deltas().expect("finalize");
    assert_eq!(finalized, 1);

    let sitting = store.focus_sitting().expect("load sitting");
    assert_eq!(sitting.body, "Orphan pinned sitting");
    assert_eq!(sitting.pinned_card_id, None);
}


#[test]
fn board_card_event_accepts_plain_column_names_and_translates_uuid_and_seed_column_ids() {
    let path = temp_db_path("card-event-columns");
    let store = Store::open(&path).expect("open");
    store.backfill_sync_ids("devA", true).expect("backfill");

    let boards = store.list_boards().expect("boards");
    let board = &boards[0];
    let cols = store.list_columns(board.id).expect("cols");
    let col0 = &cols[0];
    let col1 = &cols[1];
    let card = store
        .add_board_card(board.id, col0.id, "Test column events")
        .expect("add card");
    store.backfill_sync_ids("devA", true).expect("backfill card");

    // Fetch card sync_id via outbox or direct SQLite inspection
    let conn = rusqlite::Connection::open(&path).expect("raw conn");
    let card_sync_id: String = conn
        .query_row(
            "SELECT sync_id FROM board_cards WHERE id = ?1",
            [card.id],
            |r| r.get(0),
        )
        .expect("card sync_id");
    let col1_sync_id: String = conn
        .query_row(
            "SELECT sync_id FROM board_columns WHERE id = ?1",
            [col1.id],
            |r| r.get(0),
        )
        .expect("col1 sync_id");
    assert!(
        col1_sync_id.starts_with("seed:col:"),
        "expected seeded column sync_id, got {col1_sync_id}"
    );

    // 1. Plain column display names (like "Backlog" -> "Done") apply immediately without deferring.
    let plain_delta = DecryptedRemoteDelta {
        delta_id: "evt-plain-1".to_string(),
        entity_type: "board_card_event".to_string(),
        entity_sync_id: "evt-plain-sync-1".to_string(),
        op: "upsert".to_string(),
        hlc: "2026-12-16T12:00:00.000Z:0001:devB".to_string(),
        base_hlc: None,
        device_name: "DevB".to_string(),
        payload: Some(serde_json::json!({
            "card_sync_id": card_sync_id,
            "at": "2026-12-16T12:00:00Z",
            "field": "column",
            "old_value": "Backlog",
            "new_value": "Done",
            "actor": "desk"
        })),
    };
    assert_eq!(
        store.apply_remote_delta(&plain_delta).expect("apply plain"),
        ApplyOutcome::Applied
    );
    assert_eq!(store.count_sync_deferred().expect("deferred 0"), 0);

    // 2. Seeded column sync_id (`seed:col:*`) translates to local column id when present.
    let seed_delta = DecryptedRemoteDelta {
        delta_id: "evt-seed-1".to_string(),
        entity_type: "board_card_event".to_string(),
        entity_sync_id: "evt-seed-sync-1".to_string(),
        op: "upsert".to_string(),
        hlc: "2026-12-16T12:00:01.000Z:0001:devB".to_string(),
        base_hlc: None,
        device_name: "DevB".to_string(),
        payload: Some(serde_json::json!({
            "card_sync_id": card_sync_id,
            "at": "2026-12-16T12:00:01Z",
            "field": "column",
            "old_value": col1_sync_id,
            "new_value": col1_sync_id,
            "actor": "desk"
        })),
    };
    assert_eq!(
        store.apply_remote_delta(&seed_delta).expect("apply seed"),
        ApplyOutcome::Applied
    );

    // 3. Missing UUID or missing `seed:col:*` column still defers cleanly.
    let missing_uuid_delta = DecryptedRemoteDelta {
        delta_id: "evt-uuid-missing".to_string(),
        entity_type: "board_card_event".to_string(),
        entity_sync_id: "evt-uuid-missing-sync".to_string(),
        op: "upsert".to_string(),
        hlc: "2026-12-16T12:00:02.000Z:0001:devB".to_string(),
        base_hlc: None,
        device_name: "DevB".to_string(),
        payload: Some(serde_json::json!({
            "card_sync_id": card_sync_id,
            "at": "2026-12-16T12:00:02Z",
            "field": "column",
            "old_value": "00000000-0000-4000-8000-000000000099",
            "new_value": "Done",
            "actor": "desk"
        })),
    };
    assert_eq!(
        store
            .apply_remote_delta(&missing_uuid_delta)
            .expect("defer missing uuid"),
        ApplyOutcome::DeferredMissingParent
    );
    assert_eq!(store.count_sync_deferred().expect("deferred 1"), 1);

    // 4. Pre-existing stuck plain-name row in sync_deferred drains via finalize_deferred_deltas().
    conn.execute(
        "INSERT INTO sync_deferred (delta_id, entity_type, entity_sync_id, op, hlc, base_hlc, device_name, payload_json, deferred_at)
         VALUES ('evt-stuck-1', 'board_card_event', 'evt-stuck-sync-1', 'upsert', '2026-12-16T12:00:03.000Z:0001:devB', NULL, 'DevB', ?1, '2026-12-16T12:00:03Z')",
        [serde_json::json!({
            "card_sync_id": card_sync_id,
            "at": "2026-12-16T12:00:03Z",
            "field": "column",
            "old_value": "In Progress",
            "new_value": "Done",
            "actor": "desk"
        })
        .to_string()],
    )
    .expect("insert pre-existing stuck row");
    assert_eq!(store.count_sync_deferred().expect("deferred 2"), 2);

    let drained = store.finalize_deferred_deltas().expect("finalize");
    assert_eq!(drained, 1, "only the plain-name stuck row should drain");
    assert_eq!(
        store.count_sync_deferred().expect("deferred 1 remaining"),
        1
    );
}
