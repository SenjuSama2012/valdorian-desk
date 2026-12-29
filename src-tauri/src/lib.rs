mod audiobook;
mod auth;
mod calibre_browser;
mod commands;
mod coordinator;
mod diagnostics;
mod docked_webview;
mod epub_export;
mod forgejo;
mod hermes;
mod host_ops;
mod library_adler;
mod library_files;
pub mod linux_graphics;
mod lyceum_assets;
mod mcp;
mod media;
mod net_guard;
mod research_browser;
mod sync_crypto;
mod sync_engine;
mod tray;
mod turn_engine;
mod vault_watcher;
mod vaults;

use std::path::Path;
use std::sync::{Arc, Mutex};

use tauri::{Emitter, Manager};
use valdorian_desk::Desk;

struct HostStateInner {
    store: Mutex<focus_core::Store>,
    read_store: Option<Mutex<focus_core::Store>>,
    app_data_dir: Option<std::path::PathBuf>,
    active_runs: Arc<turn_engine::ActiveRunRegistry>,
    app_lock: Arc<auth::AppLockState>,
    sync_write_notify: Option<Arc<tokio::sync::Notify>>,
    adler: Option<Arc<library_adler::LibraryAdlerStore>>,
    mcp_trust: Option<Arc<mcp::McpTrustStore>>,
    vaults: Option<Arc<vaults::VaultRegistry>>,
}

#[derive(Clone)]
pub struct HostState(Arc<HostStateInner>);

impl HostState {
    pub fn open(dir: &Path) -> Result<Self, String> {
        let db_path = dir.join("focus.db");
        let store = focus_core::Store::open(&db_path)?;
        if let Err(err) = store.prune_mcp_audit_log_older_than(10_000) {
            eprintln!("warn: failed to prune mcp_audit_log on startup: {err}");
        }
        let read_store = focus_core::Store::open_readonly(&db_path)?;
        Ok(Self(Arc::new(HostStateInner {
            store: Mutex::new(store),
            read_store: Some(Mutex::new(read_store)),
            app_data_dir: Some(dir.to_path_buf()),
            active_runs: turn_engine::ActiveRunRegistry::new(),
            app_lock: Arc::new(auth::AppLockState::new(false)),
            sync_write_notify: None,
            adler: None,
            mcp_trust: None,
            vaults: None,
        })))
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) fn new(store: focus_core::Store) -> Self {
        Self(Arc::new(HostStateInner {
            store: Mutex::new(store),
            read_store: None,
            app_data_dir: None,
            active_runs: turn_engine::ActiveRunRegistry::new(),
            app_lock: Arc::new(auth::AppLockState::new(false)),
            sync_write_notify: None,
            adler: None,
            mcp_trust: None,
            vaults: None,
        }))
    }

    pub(crate) fn with_app_lock(self, app_lock: Arc<auth::AppLockState>) -> Self {
        let mut inner = match Arc::try_unwrap(self.0) {
            Ok(inner) => inner,
            Err(_) => unreachable!("with_app_lock must be called before cloning HostState"),
        };
        inner.app_lock = app_lock;
        Self(Arc::new(inner))
    }

    pub(crate) fn with_sync_notify(self, notify: Arc<tokio::sync::Notify>) -> Self {
        let mut inner = match Arc::try_unwrap(self.0) {
            Ok(inner) => inner,
            Err(_) => unreachable!("with_sync_notify must be called before cloning HostState"),
        };
        inner.sync_write_notify = Some(notify);
        Self(Arc::new(inner))
    }

    pub(crate) fn with_adler(self, adler: Arc<library_adler::LibraryAdlerStore>) -> Self {
        let mut inner = match Arc::try_unwrap(self.0) {
            Ok(inner) => inner,
            Err(_) => unreachable!("with_adler must be called before cloning HostState"),
        };
        inner.adler = Some(adler);
        Self(Arc::new(inner))
    }

    pub(crate) fn with_mcp_trust(self, mcp_trust: Arc<mcp::McpTrustStore>) -> Self {
        let mut inner = match Arc::try_unwrap(self.0) {
            Ok(inner) => inner,
            Err(_) => unreachable!("with_mcp_trust must be called before cloning HostState"),
        };
        inner.mcp_trust = Some(mcp_trust);
        Self(Arc::new(inner))
    }

    pub(crate) fn with_vaults(self, vaults: Arc<vaults::VaultRegistry>) -> Self {
        let mut inner = match Arc::try_unwrap(self.0) {
            Ok(inner) => inner,
            Err(_) => unreachable!("with_vaults must be called before cloning HostState"),
        };
        inner.vaults = Some(vaults);
        Self(Arc::new(inner))
    }

    pub(crate) fn active_runs(&self) -> Arc<turn_engine::ActiveRunRegistry> {
        Arc::clone(&self.0.active_runs)
    }

    pub(crate) fn adler(&self) -> Option<Arc<library_adler::LibraryAdlerStore>> {
        self.0.adler.as_ref().map(Arc::clone)
    }

    pub(crate) fn mcp_trust(&self) -> Option<Arc<mcp::McpTrustStore>> {
        self.0.mcp_trust.as_ref().map(Arc::clone)
    }

    pub(crate) fn vaults(&self) -> Option<Arc<vaults::VaultRegistry>> {
        self.0.vaults.as_ref().map(Arc::clone)
    }

    pub(crate) fn app_data_dir(&self) -> Option<&Path> {
        self.0.app_data_dir.as_deref()
    }

    pub(crate) fn notify_sync_write(&self) {
        if let Some(ref notify) = self.0.sync_write_notify {
            notify.notify_one();
        }
    }

    pub(crate) fn is_locked(&self) -> bool {
        self.0.app_lock.is_locked()
    }

    pub(crate) fn set_locked(&self, locked: bool) {
        self.0.app_lock.set_locked(locked);
    }

    pub(crate) async fn try_unlock(
        &self,
        passphrase: String,
        stored_hash: String,
    ) -> auth::UnlockOutcomeDto {
        self.0.app_lock.try_unlock(passphrase, stored_hash).await
    }

    pub(crate) async fn verify_passphrase_with_cooldown(
        &self,
        passphrase: String,
        stored_hash: String,
    ) -> Result<(), String> {
        self.0
            .app_lock
            .verify_passphrase_with_cooldown(passphrase, stored_hash)
            .await
    }

    pub(crate) fn app_lock(&self) -> &Arc<auth::AppLockState> {
        &self.0.app_lock
    }

    pub(crate) fn require_unlocked(&self) -> Result<(), String> {
        self.0.app_lock.require_unlocked()
    }

    pub fn with_store<T>(
        &self,
        f: impl FnOnce(&focus_core::Store) -> Result<T, String>,
    ) -> Result<T, String> {
        self.0.app_lock.require_unlocked()?;
        let res = self.lock_store(|store| {
            self.0.app_lock.require_unlocked()?;
            f(store)
        })??;
        if !self.is_locked() {
            self.notify_sync_write();
        }
        Ok(res)
    }

    /// Run a strictly read-only SQLite operation against the dedicated WAL read connection
    /// (falling back to the writer connection for in-memory test stores) without waking sync.
    pub fn with_store_read<T>(
        &self,
        f: impl FnOnce(&focus_core::Store) -> Result<T, String>,
    ) -> Result<T, String> {
        self.0.app_lock.require_unlocked()?;
        self.lock_read_store(|store| {
            self.0.app_lock.require_unlocked()?;
            f(store)
        })?
    }

    /// Run a local-only unsynced SQLite write (e.g. `mcp_audit_log`) without waking the sync loop.
    pub fn with_store_local_write<T>(
        &self,
        f: impl FnOnce(&focus_core::Store) -> Result<T, String>,
    ) -> Result<T, String> {
        self.0.app_lock.require_unlocked()?;
        self.lock_store(|store| {
            self.0.app_lock.require_unlocked()?;
            f(store)
        })?
    }

    /// Off-main-thread `with_store` with double-checked `AppLock` (pre-spawn + post-lock).
    pub async fn with_store_async<T, F>(&self, f: F) -> Result<T, String>
    where
        T: Send + 'static,
        F: FnOnce(&focus_core::Store) -> Result<T, String> + Send + 'static,
    {
        self.0.app_lock.require_unlocked()?;
        let cloned = self.clone();
        tauri::async_runtime::spawn_blocking(move || cloned.with_store(f))
            .await
            .map_err(|_| "Background workspace task failed.".to_string())?
    }

    /// Off-main-thread `with_store_read` with double-checked `AppLock` (pre-spawn + post-lock).
    pub async fn with_store_read_async<T, F>(&self, f: F) -> Result<T, String>
    where
        T: Send + 'static,
        F: FnOnce(&focus_core::Store) -> Result<T, String> + Send + 'static,
    {
        self.0.app_lock.require_unlocked()?;
        let cloned = self.clone();
        tauri::async_runtime::spawn_blocking(move || cloned.with_store_read(f))
            .await
            .map_err(|_| "Background workspace task failed.".to_string())?
    }

    /// Off-main-thread `with_store_local_write` with double-checked `AppLock`.
    pub async fn with_store_local_write_async<T, F>(&self, f: F) -> Result<T, String>
    where
        T: Send + 'static,
        F: FnOnce(&focus_core::Store) -> Result<T, String> + Send + 'static,
    {
        self.0.app_lock.require_unlocked()?;
        let cloned = self.clone();
        tauri::async_runtime::spawn_blocking(move || cloned.with_store_local_write(f))
            .await
            .map_err(|_| "Background workspace task failed.".to_string())?
    }

    pub(crate) fn with_store_bypass_lock<T>(
        &self,
        f: impl FnOnce(&focus_core::Store) -> Result<T, String>,
    ) -> Result<T, String> {
        self.lock_store(f)?
    }

    pub(crate) fn lock_store<T>(
        &self,
        f: impl FnOnce(&focus_core::Store) -> T,
    ) -> Result<T, String> {
        let store = self
            .0
            .store
            .lock()
            .map_err(|_| "Local workspace store lock error.".to_string())?;
        Ok(f(&store))
    }

    pub(crate) fn lock_read_store<T>(
        &self,
        f: impl FnOnce(&focus_core::Store) -> T,
    ) -> Result<T, String> {
        let target = self.0.read_store.as_ref().unwrap_or(&self.0.store);
        let store = target
            .lock()
            .map_err(|_| "Local workspace store lock error.".to_string())?;
        Ok(f(&store))
    }
}

pub(crate) struct HermesState(Mutex<Option<Arc<dyn hermes::HermesGateway>>>);

impl HermesState {
    pub(crate) fn port(&self) -> Result<Arc<dyn hermes::HermesGateway>, String> {
        let guard = self.0.lock().map_err(|err| err.to_string())?;
        guard
            .as_ref()
            .ok_or_else(|| "Hermes client not configured".to_string())
            .cloned()
    }

    pub(crate) fn maybe_port(&self) -> Result<Option<Arc<dyn hermes::HermesGateway>>, String> {
        let guard = self.0.lock().map_err(|err| err.to_string())?;
        Ok(guard.clone())
    }
}

/// A door as it crosses between the glass and the host.

pub fn run() -> Result<(), tauri::Error> {
    let builder = tauri::Builder::default()
        .register_uri_scheme_protocol("desk-audio", audiobook::handle_desk_audio_protocol)
        .register_uri_scheme_protocol("desk-asset", lyceum_assets::handle_desk_asset_protocol)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Mutex::new(Desk::open()))
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let diag = diagnostics::DiagnosticsLog::open(&dir);
            {
                let panic_diag = diagnostics::DiagnosticsLog::open(&dir);
                let panic_dir = dir.clone();
                let app_version = app.package_info().version.to_string();
                let prev_hook = std::panic::take_hook();
                std::panic::set_hook(Box::new(move |panic_info| {
                    let location = panic_info
                        .location()
                        .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
                        .unwrap_or_else(|| "unknown".to_string());
                    let payload = if let Some(s) = panic_info.payload().downcast_ref::<&str>() {
                        (*s).to_string()
                    } else if let Some(s) = panic_info.payload().downcast_ref::<String>() {
                        s.clone()
                    } else {
                        "non-string panic payload".to_string()
                    };
                    let detail = format!("Rust panic at {location}: {payload}");
                    let report = diagnostics::CrashReportDto {
                        id: uuid::Uuid::new_v4().to_string(),
                        kind: diagnostics::CrashKind::RustPanic,
                        occurred_at: diagnostics::utc_stamp(),
                        app_version: app_version.clone(),
                        os: std::env::consts::OS.to_string(),
                        slot: None,
                        reason: Some(location),
                        detail: detail.clone(),
                        is_webkit_crash: false,
                        prompt_recovery: true,
                    };
                    let _ = diagnostics::write_crash_report(&panic_dir, &report);
                    panic_diag.record("ERROR", "panic", &detail);
                    prev_hook(panic_info);
                }));
            }
            diag.record("INFO", "boot", "Valdorian Desk host starting.");
            let state = HostState::open(&dir).map_err(|err| {
                diag.record("ERROR", "store", &format!("HostState::open failed: {err}"));
                std::io::Error::other(err)
            })?;
            let hermes_port: Option<Arc<dyn hermes::HermesGateway>> = match hermes::HermesClient::from_env() {
                Ok(client) => {
                    diag.record("INFO", "hermes", "Hermes client configured from environment.");
                    Some(Arc::new(client) as Arc<dyn hermes::HermesGateway>)
                }
                Err(err) => {
                    diag.record("WARN", "hermes", &format!("Hermes client not configured: {err}"));
                    None
                }
            };

            let initial_locked = state
                .with_store_bypass_lock(|s| s.get_local_app_lock())
                .ok()
                .flatten()
                .is_some();
            let app_lock = Arc::new(auth::AppLockState::new(initial_locked));
            let sync_state = sync_engine::SyncEngineState::new();
            let write_notify = sync_state.write_notifier();
            let focus_notify = sync_state.focus_notifier();
            let adler_store = Arc::new(library_adler::LibraryAdlerStore::open(&dir, Some(&diag)));
            let mcp_trust = Arc::new(mcp::McpTrustStore::open(&dir, Some(&diag)));
            let vault_registry = Arc::new(vaults::VaultRegistry::open(&dir, Some(&diag)));
            let forgejo_badges = Arc::new(forgejo::ForgejoBadgeState::new(dir.clone()));
            let tray_file = tray::read_tray_settings(&dir, Some(&diag));
            let tray_state = Arc::new(tray::TrayState::new(tray_file.close_to_tray));
            // Startup recovery: never silently double-send interrupted 'sending' outbox rows (#64).
            if let Ok(recovered) = state.with_store_bypass_lock(|s| s.recover_stale_sending_outbox_items()) {
                if recovered > 0 {
                    diag.record("INFO", "outbox", &format!("Recovered {recovered} interrupted offline outbox item(s) to failed."));
                }
            }
            let state = state
                .with_app_lock(app_lock.clone())
                .with_sync_notify(write_notify.clone())
                .with_adler(Arc::clone(&adler_store))
                .with_mcp_trust(Arc::clone(&mcp_trust))
                .with_vaults(Arc::clone(&vault_registry));
            let proposal_engine = mcp::ProposalEngine::new(
                state.clone(),
                Arc::new(mcp::TauriDeskEvents(app.handle().clone())) as Arc<dyn mcp::DeskEvents>,
                Arc::new(std::time::SystemTime::now),
            );
            app.manage(diag);
            app.manage(state);
            app.manage(app_lock);
            app.manage(auth::AuthClientState::new());
            app.manage(sync_state);
            app.manage(HermesState(Mutex::new(hermes_port.clone())));
            app.manage(proposal_engine);
            app.manage(mcp::McpRuntime::new());
            app.manage(mcp_trust);
            app.manage(vault_registry);
            app.manage(vault_watcher::VaultWatcherState::new());
            app.manage(adler_store);
            app.manage(forgejo_badges);
            app.manage(tray_state);

            // Spawn background E2EE sync loop (2s write debounce + 30s poll + window focus)
            {
                let sync_handle = app.handle().clone();
                let wn = write_notify.clone();
                let fn_ = focus_notify.clone();
                tauri::async_runtime::spawn(async move {
                    let mut poll_ticker = tokio::time::interval(std::time::Duration::from_secs(30));
                    poll_ticker.tick().await;
                    loop {
                        let triggered_by_write = tokio::select! {
                            _ = wn.notified() => true,
                            _ = fn_.notified() => false,
                            _ = poll_ticker.tick() => false,
                        };
                        if triggered_by_write {
                            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                        }
                        let lock = sync_handle.state::<Arc<auth::AppLockState>>();
                        if lock.is_locked() {
                            continue;
                        }
                        let host = sync_handle.state::<HostState>();
                        let auth = sync_handle.state::<auth::AuthClientState>();
                        let sync = sync_handle.state::<sync_engine::SyncEngineState>();
                        let acct = match host.with_store_bypass_lock(|s| s.get_sync_account_state()) {
                            Ok(Some(a)) => a,
                            _ => continue,
                        };
                        if sync.load_key_if_present(&acct.account_id).is_none() {
                            continue;
                        }
                        if triggered_by_write {
                            let pending = host
                                .with_store_bypass_lock(|s| s.count_outbox())
                                .unwrap_or(0);
                            if pending == 0 {
                                continue;
                            }
                        }
                        let Ok(app_dir) = sync_handle.path().app_data_dir() else {
                            continue;
                        };
                        let res = sync
                            .run_sync_cycle(
                                &auth,
                                &|f| host.with_store_bypass_lock(|s| f(s)),
                                &app_dir,
                                false,
                            )
                            .await;
                        if let Ok(changed) = res {
                            if !lock.is_locked() {
                                let _ = sync_handle.emit("desk://sync-updated", ());
                                if changed {
                                    let _ = sync_handle.emit("desk://store-changed", ());
                                }
                            }
                        }
                    }
                });
            }

            // Use a unified Window + primary child webview ("main") on all platforms (Linux, macOS,
            // Windows) so child webviews (Lyceum Research Browser & Library Calibre-Web) attach
            // without runtime GtkFixed reparenting.
            let main_win = tauri::window::WindowBuilder::new(app, "main")
                .title("Valdorian Desk")
                .inner_size(1440.0, 900.0)
                .build()?;
            let init_logical = main_win
                .inner_size()
                .ok()
                .zip(main_win.scale_factor().ok())
                .map(|(phys, scale)| phys.to_logical::<f64>(scale))
                .filter(|size| size.width > 0.0 && size.height > 0.0)
                .unwrap_or_else(|| tauri::LogicalSize::new(1440.0, 900.0));
            let main_webview = main_win.add_child(
                tauri::webview::WebviewBuilder::new("main", tauri::WebviewUrl::default())
                    .auto_resize(),
                tauri::LogicalPosition::new(0.0, 0.0),
                init_logical,
            )?;

            docked_webview::attach_web_process_recovery(app.handle(), &main_webview, "main");
            tray::setup_tray(app);

            if let Some(port) = hermes_port {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    coordinator::backfill_missing_models(&handle.state::<HostState>(), port).await;
                });
            }

            let handle = app.handle().clone();
            if let Err(err) = mcp::start(&handle) {
                eprintln!("MCP listener did not start: {err}");
                handle
                    .state::<diagnostics::DiagnosticsLog>()
                    .record("ERROR", "mcp", &format!("MCP listener did not start: {err}"));
                mcp::emit_listener_error(&handle, &err);
            } else {
                handle
                    .state::<diagnostics::DiagnosticsLog>()
                    .record("INFO", "mcp", "Embedded Desk MCP listener started.");
            }

            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Focused(true) => {
                window.state::<sync_engine::SyncEngineState>().notify_focus();
            }
            tauri::WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                let minimize_to_tray = window
                    .app_handle()
                    .try_state::<Arc<tray::TrayState>>()
                    .is_some_and(|tray_state| tray_state.should_minimize_on_close());
                let _ = research_browser::close_research_browser(window.app_handle());
                let _ = calibre_browser::close_calibre_browser(window.app_handle());
                if minimize_to_tray {
                    if let Some(tray_state) =
                        window.app_handle().try_state::<Arc<tray::TrayState>>()
                    {
                        tray_state.set_hidden_at_ms(tray::now_epoch_ms());
                    }
                    api.prevent_close();
                    let _ = window.hide();
                    let _ = window
                        .app_handle()
                        .emit_to("main", "desk://minimized-to-tray", ());
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::look,
            commands::system::click,
            commands::system::home,
            commands::library::list_books,
            commands::library::add_book,
            commands::library::list_book_notes,
            commands::library::add_book_note,
            commands::library::list_book_highlights,
            commands::library::add_book_highlight,
            commands::conclave::list_chat_threads,
            commands::conclave::create_chat_thread,
            commands::conclave::chat_lines,
            commands::conclave::send_chat,
            commands::boards::list_boards,
            commands::boards::list_board_groups,
            commands::boards::create_board_group,
            commands::boards::delete_board_group,
            commands::boards::rename_board_group,
            commands::boards::move_board_group,
            commands::boards::list_board_templates,
            commands::boards::create_board_template,
            commands::boards::delete_board_template,
            commands::boards::list_board_assignees,
            commands::boards::list_assignee_roster,
            commands::boards::create_board_assignee,
            commands::boards::delete_board_assignee,
            commands::boards::rename_board,
            commands::boards::copy_board,
            commands::boards::duplicate_board,
            commands::boards::bulk_update_board_cards,
            commands::boards::create_board,
            commands::boards::create_board_with_columns,
            commands::boards::move_board,
            commands::boards::delete_board,
            commands::boards::list_columns,
            commands::boards::rename_column,
            commands::boards::create_column,
            commands::boards::delete_column,
            commands::boards::list_board_cards,
            commands::boards::get_board_snapshot,
            commands::boards::add_board_card,
            commands::boards::add_board_card_with_details,
            commands::boards::move_board_card,
            commands::boards::move_board_card_to_board,
            commands::boards::place_board_card,
            commands::boards::set_board_card_assignees,
            commands::boards::add_board_card_assignee,
            commands::boards::remove_board_card_assignee,
            commands::boards::place_board_card_with_assignees,
            commands::boards::list_assigned_cards,
            commands::boards::move_column,
            commands::boards::set_column_accent,
            commands::boards::update_board_card,
            commands::boards::delete_board_card,
            commands::lyceum::latest_draft,
            commands::lyceum::save_draft,
            commands::boards::push_draft_to_board,
            commands::calendar::list_calendar_events,
            commands::calendar::list_calendar_events_range,
            commands::calendar::add_calendar_event,
            commands::calendar::update_calendar_event,
            commands::calendar::delete_calendar_event,
            commands::boards::list_dated_board_cards,
            commands::boards::set_board_card_date,
            commands::boards::set_board_card_time,
            commands::boards::set_board_card_description,
            commands::boards::set_board_card_type,
            commands::boards::set_board_card_completed,
            commands::boards::set_board_card_cadence,
            commands::boards::set_board_card_assignee,
            commands::boards::set_board_card_priority,
            commands::boards::set_board_card_diablo_mark,
            commands::boards::confirm_diablo_card,
            commands::boards::list_card_diablo_lines,
            commands::boards::reply_diablo_card,
            commands::boards::set_board_card_reminder,
            commands::boards::dismiss_board_card_reminder,
            commands::boards::due_board_cards,
            commands::boards::list_card_events,
            commands::boards::list_archived_board_cards,
            commands::boards::archive_board_card,
            commands::boards::restore_board_card,
            commands::conclave::list_agents,
            commands::conclave::list_rooms,
            commands::conclave::create_room,
            commands::conclave::room_agent_ids,
            commands::conclave::add_room_agent,
            commands::conclave::remove_room_agent,
            commands::conclave::room_thread,
            commands::conclave::room_say,
            commands::conclave::update_agent,
            commands::conclave::add_agent,
            commands::conclave::save_gateway_api_key,
            commands::conclave::delete_agent,
            commands::conclave::probe_hermes_gateway,
            commands::conclave::probe_hermes_profile,
            commands::conclave::hermes_list_agents,
            commands::conclave::agent_chat,
            commands::conclave::agent_thread,
            commands::conclave::hermes_send_message,
            commands::calendar::calendar_ask_diablo,
            commands::calendar::hermes_new_session,
            commands::conclave::hermes_dry_run,
            commands::system::update_status,
            commands::system::set_update_channel,
            commands::system::check_for_update,
            commands::system::install_update,
            commands::system::rollback_update,
            commands::system::get_pending_crash_report,
            commands::system::dismiss_crash_report,
            commands::boards::list_queued_diablo_cards,
            commands::conclave::open_scoped_thread,
            commands::conclave::scoped_messages,
            commands::conclave::scoped_thread,
            commands::conclave::set_scoped_session,
            commands::conclave::stream_scoped_turn,
            commands::calendar::settle_talk_midnight,
            commands::conclave::stream_agent_chat,
            commands::conclave::cancel_agent_turn,
            commands::conclave::hermes_respond_approval,
            commands::conclave::list_active_turns,
            commands::conclave::clear_scoped_messages,
            commands::conclave::clear_agent_messages,
            commands::conclave::clear_room_messages,
            commands::conclave::rename_room,
            commands::conclave::delete_room,
            commands::conclave::set_room_agent_session,
            commands::conclave::list_room_seats,
            commands::conclave::set_agent_session,
            commands::system::mcp_approve,
            commands::system::mcp_deny,
            commands::conclave::reorder_room_agents,
            commands::system::desk_settings,
            commands::system::set_desk_settings,
            commands::system::rebind_mcp_listener,
            commands::system::mcp_listener_error,
            commands::system::detect_mesh_bind_ips,
            commands::system::connect_local_hermes_mcp,
            commands::system::read_mcp_token_for_copy,
            commands::system::create_mcp_pairing_code,
            commands::focus::list_focus_lines,
            commands::focus::add_focus_line,
            commands::focus::set_focus_line_done,
            commands::focus::update_focus_line,
            commands::focus::delete_focus_line,
            commands::focus::reorder_focus_lines,
            commands::focus::focus_sitting,
            commands::focus::save_focus_sitting,
            commands::focus::append_focus_sitting_line,
            commands::focus::set_focus_pinned_card,
            commands::focus::graduate_focus_line,
            commands::focus::import_focus_legacy,
            commands::lyceum::list_drafts,
            commands::lyceum::list_draft_summaries,
            commands::lyceum::get_draft,
            commands::lyceum::get_draft_by_sync_id,
            commands::lyceum::save_draft_meta,
            commands::lyceum::delete_draft,
            commands::lyceum::push_draft_to_board_column,
            commands::lyceum::list_lyceum_research_items,
            commands::lyceum::add_lyceum_research_item,
            commands::lyceum::update_lyceum_research_item,
            commands::lyceum::delete_lyceum_research_item,
            commands::lyceum::list_lyceum_voice_profiles,
            commands::lyceum::upsert_lyceum_voice_profile,
            commands::lyceum::delete_lyceum_voice_profile,
            commands::lyceum::list_lyceum_snippets,
            commands::lyceum::upsert_lyceum_snippet,
            commands::lyceum::delete_lyceum_snippet,
            commands::lyceum::list_lyceum_marginalia,
            commands::lyceum::add_lyceum_marginalia,
            commands::lyceum::update_lyceum_marginalia,
            commands::lyceum::delete_lyceum_marginalia,
            commands::lyceum::lyceum_save_image_asset,
            commands::lyceum::export_draft_markdown,
            commands::lyceum::export_draft_html,
            commands::lyceum::export_draft_png,
            commands::lyceum::export_draft_epub,
            commands::boards::set_board_card_linked_doc,
            commands::boards::list_cards_for_linked_doc,
            commands::boards::spawn_card_for_doc,
            commands::library::add_book_with_source,
            commands::library::update_book,
            commands::library::delete_book,
            commands::library::search_library,
            commands::library::update_book_note,
            commands::library::delete_book_note,
            commands::library::update_book_highlight,
            commands::library::delete_book_highlight,
            commands::library::read_book_file,
            commands::system::log_frontend_error,
            commands::system::log_slow_ipc,
            commands::system::read_desk_logs,
            commands::system::clear_desk_logs,
            commands::system::desk_log_path,
            commands::focus::media_status,
            commands::focus::media_control,
            commands::focus::list_audio_devices,
            commands::focus::media_volume_get,
            commands::focus::media_volume_set,
            commands::focus::media_volume_toggle_mute,
            commands::focus::list_ambient_loops,
            commands::focus::open_ambient_loops_folder,
            commands::lyceum::vault_list_mounted,
            commands::lyceum::vault_mount,
            commands::lyceum::vault_set_read_only,
            commands::lyceum::vault_unmount,
            commands::lyceum::vault_scan_okf_index,
            commands::lyceum::vault_read_okf_holding_packet,
            commands::lyceum::research_fetch_url_metadata,
            commands::lyceum::vault_list_files,
            commands::lyceum::vault_list_folders,
            commands::lyceum::vault_create_folder,
            commands::lyceum::vault_rename_note,
            commands::lyceum::vault_rename_folder,
            commands::lyceum::vault_delete_note,
            commands::lyceum::vault_delete_folder,
            commands::lyceum::vault_reveal_in_os,
            commands::lyceum::vault_read_note,
            commands::lyceum::vault_write_note,
            commands::lyceum::vault_create_note,
            commands::lyceum::vault_search_files,
            commands::lyceum::vault_scan_review_dates,
            commands::lyceum::vault_watch_start,
            commands::lyceum::vault_watch_stop,
            commands::lyceum::research_browser_open,
            commands::lyceum::research_browser_nav,
            commands::lyceum::research_browser_bounds,
            commands::lyceum::research_browser_set_visible,
            commands::lyceum::research_browser_park,
            commands::lyceum::research_browser_close,
            commands::library::library_adler_load,
            commands::library::library_adler_save_book,
            commands::library::library_adler_delete_book,
            commands::library::library_attach_audiobook,
            commands::library::library_detach_audiobook,
            commands::library::library_audiobook_save_progress,
            commands::library::library_calibre_save_config,
            commands::library::library_export_dossier_file,
            commands::library::calibre_browser_open,
            commands::library::calibre_browser_nav,
            commands::library::calibre_browser_bounds,
            commands::library::calibre_browser_set_visible,
            commands::library::calibre_browser_park,
            commands::library::calibre_browser_close,
            commands::auth::auth_get_status,
            commands::auth::auth_register,
            commands::auth::auth_login,
            commands::auth::auth_verify_totp,
            commands::auth::auth_logout,
            commands::auth::auth_totp_begin,
            commands::auth::auth_totp_confirm,
            commands::auth::auth_totp_disable,
            commands::auth::auth_list_devices,
            commands::auth::auth_revoke_device,
            commands::auth::auth_create_invite,
            commands::auth::local_lock_enable,
            commands::auth::local_lock_change_passphrase,
            commands::auth::local_lock_update_timeout,
            commands::auth::local_lock_disable,
            commands::auth::local_lock_lock_now,
            commands::auth::local_lock_unlock,
            commands::auth::sync_get_status,
            commands::auth::sync_generate_recovery_key,
            commands::auth::sync_import_recovery_key,
            commands::auth::sync_now,
            commands::auth::onboarding_get_state,
            commands::auth::onboarding_complete,
            commands::auth::onboarding_reset,
            commands::system::mcp_trust_get_policy,
            commands::system::mcp_trust_set_global_tier,
            commands::system::mcp_trust_create_agent_token,
            commands::system::mcp_trust_revoke_agent_token,
            commands::system::mcp_trust_create_external_token,
            commands::system::mcp_trust_revoke_external_token,
            commands::system::mcp_trust_set_allow_vault_read,
            commands::system::list_pending_mcp_proposals,
            commands::system::list_mcp_audit_log,
            commands::system::list_mcp_audit_actors,
            commands::system::get_forgejo_badge_config,
            commands::system::set_forgejo_badge_config,
            commands::system::clear_forgejo_badge_config,
            commands::system::fetch_forgejo_ref_status,
            commands::system::set_board_card_forgejo_ref,
            commands::system::enqueue_offline_turn,
            commands::system::list_offline_outbox,
            commands::system::update_offline_outbox_prompt,
            commands::system::claim_next_offline_outbox_item,
            commands::system::update_offline_outbox_status,
            commands::system::delete_offline_outbox_item,
            commands::system::open_docked_slot_external,
            commands::conclave::agent_telemetry_summary,
            commands::conclave::stream_council_turn,
            commands::conclave::set_agent_model_and_effort,
            commands::conclave::reorder_agents,
            commands::conclave::update_gateway_agents_env_path,
            commands::mastery::mastery_list_items,
            commands::mastery::mastery_list_due_items,
            commands::mastery::mastery_upsert_item,
            commands::mastery::mastery_record_review,
            commands::mastery::mastery_delete_item,
            commands::library::library_undo_detach_audiobook,
            commands::library::library_audiobook_add_bookmark,
            commands::library::library_audiobook_delete_bookmark,
            commands::system::get_linux_graphics_mode,
            commands::system::set_linux_graphics_mode,
            commands::system::restart_desk_app,
            commands::system::set_app_zoom,
            commands::system::detect_dictation_companion,
            tray::get_tray_settings,
            tray::set_tray_settings,
            tray::quit_app
        ]);
    let app = builder.build(tauri::generate_context!())?;
    app.run(|app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            docked_webview::set_app_exiting(true);
            if let Some(host) = app_handle.try_state::<HostState>() {
                if let Some(adler) = host.adler() {
                    adler.set_shutting_down(true);
                    let _ = adler.flush_blocking();
                }
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod host_tests {
    use std::path::PathBuf;
    use std::sync::Mutex;

    use valdorian_desk::{Desk, Door};

    use super::{HermesState, HostState};
    use crate::commands::system::{GlassDoor, View};

    fn unique_temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("focus-host-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn add_board_card_persists() {
        let dir = unique_temp_dir("add-board-card-persists");
        let state = HostState::open(&dir).expect("host state");
        let first = state
            .with_store(|store| store.list_boards())
            .expect("boards")
            .remove(0);
        let today = state
            .with_store(|store| store.list_columns(first.id))
            .expect("columns")
            .remove(0);
        state
            .with_store(|store| store.rename_column(today.id, "Prep"))
            .expect("rename");
        let cards = state
            .with_store(|store| {
                store.add_board_card(first.id, today.id, "Pay the bill")?;
                store.list_board_cards(first.id)
            })
            .expect("add");
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].column_id, today.id);
        assert_eq!(cards[0].title, "Pay the bill");
        assert_eq!(cards[0].card_type, "simple");
        state
            .with_store(|store| store.set_board_card_date(cards[0].id, Some("2026-12-01")))
            .expect("date");
        assert!(state
            .with_store(|store| store.dated_board_cards())
            .expect("hidden")
            .is_empty());
        state
            .with_store(|store| store.set_board_card_type(cards[0].id, "advanced"))
            .expect("advanced");
        let second = state
            .with_store(|store| store.create_board("Kitchen"))
            .expect("second");
        let kitchen = state
            .with_store(|store| store.list_columns(second.id))
            .expect("kitchen");
        assert_eq!(kitchen[0].name, "Today");
        state
            .with_store(|store| store.add_board_card(second.id, kitchen[0].id, "Stock"))
            .expect("stock");
        assert_eq!(
            state
                .with_store(|store| store.list_board_cards(first.id))
                .expect("first")
                .len(),
            1
        );
        let dated = state
            .with_store(|store| store.dated_board_cards())
            .expect("dated");
        assert_eq!(dated.len(), 1);
        assert_eq!(dated[0].title, "Pay the bill");
        assert_eq!(dated[0].board_name, "Board");
        let completed = state
            .with_store(|store| {
                let card = store.set_board_card_completed(dated[0].id, true)?;
                store.list_board_cards(card.board_id)
            })
            .expect("complete");
        assert!(completed
            .iter()
            .any(|card| card.id == dated[0].id && card.completed_at.is_some()));
        assert_eq!(
            state
                .with_store(|store| store.dated_board_cards())
                .expect("still dated")
                .len(),
            1
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn with_store_surfaces_errors() {
        let dir = unique_temp_dir("with-store-errors");
        let state = HostState::open(&dir).expect("host state");
        let err = state
            .with_store(|store| store.rename_board(-999, "Nope"))
            .expect_err("missing board should error");
        assert!(!err.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn hermes_state_returns_error_when_unconfigured() {
        let state = HermesState(Mutex::new(None));
        let err = match state.port() {
            Ok(_) => panic!("expected unconfigured error"),
            Err(err) => err,
        };
        assert_eq!(err, "Hermes client not configured");
    }

    #[test]
    fn brain_view_tracks_click_and_home() {
        let mut desk = Desk::open();
        match View::of(&desk) {
            View::Home { doors, .. } => assert_eq!(doors.len(), 6),
            other => panic!("expected Home view, got {other:?}"),
        }
        let door: Door = GlassDoor::Calendar.into();
        desk.click(door);
        match View::of(&desk) {
            View::Calendar { piles, .. } => assert_eq!(piles.len(), 3),
            other => panic!("expected Calendar view, got {other:?}"),
        }
        desk.home();
        assert!(matches!(View::of(&desk), View::Home { .. }));
    }

    #[test]
    fn appimage_backup_and_rollback_roundtrip() {
        let dir = unique_temp_dir("appimage-rollback");
        let appimage = dir.join("valdorian-desk.AppImage");
        std::fs::write(&appimage, b"v0.1.0-binary").expect("write original");
        let backup = crate::commands::system::backup_appimage_before_update(&appimage).expect("backup");
        assert_eq!(backup, dir.join("valdorian-desk.AppImage.prev"));
        std::fs::write(&appimage, b"v0.2.0-broken").expect("overwrite with bad update");
        crate::commands::system::restore_appimage_rollback(&appimage).expect("rollback");
        assert_eq!(std::fs::read(&appimage).expect("read restored"), b"v0.1.0-binary");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_default_update_url_uses_env_override_when_non_empty() {
        assert_eq!(
            crate::commands::system::resolve_default_update_url(None),
            crate::commands::system::FORGEJO_LATEST_URL
        );
        assert_eq!(
            crate::commands::system::resolve_default_update_url(Some("")),
            crate::commands::system::FORGEJO_LATEST_URL
        );
        assert_eq!(
            crate::commands::system::resolve_default_update_url(Some("   ")),
            crate::commands::system::FORGEJO_LATEST_URL
        );
        assert_eq!(
            crate::commands::system::resolve_default_update_url(Some("  https://updates.example/latest.json  ")),
            "https://updates.example/latest.json"
        );
    }

    #[test]
    fn with_store_rejects_when_app_is_locked() {
        let dir = unique_temp_dir("host-locked");
        let lock = std::sync::Arc::new(crate::auth::AppLockState::new(true));
        let host = HostState::open(&dir).expect("open host").with_app_lock(lock.clone());
        let err = host
            .with_store(|s| s.list_boards())
            .expect_err("locked host must reject store access");
        assert_eq!(err, "App is locked");
        lock.set_locked(false);
        assert!(host.with_store(|s| s.list_boards()).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn with_store_read_and_local_write_enforce_lock_and_skip_sync_notify() {
        let dir = unique_temp_dir("host-read-local");
        let lock = std::sync::Arc::new(crate::auth::AppLockState::new(true));
        let notify = std::sync::Arc::new(tokio::sync::Notify::new());
        let host = HostState::open(&dir)
            .expect("open host")
            .with_app_lock(lock.clone())
            .with_sync_notify(notify.clone());

        assert!(host.with_store_read(|s| s.list_boards()).is_err());
        assert!(host
            .with_store_local_write(|s| s.record_mcp_audit("t", "{}", "ok", None))
            .is_err());

        lock.set_locked(false);
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .expect("rt");
        rt.block_on(async {
            assert!(host.with_store_read(|s| s.list_boards()).is_ok());
            assert!(host
                .with_store_local_write(|s| s.record_mcp_audit("t", "{}", "ok", None))
                .is_ok());
            let notified = tokio::time::timeout(
                std::time::Duration::from_millis(50),
                notify.notified(),
            )
            .await;
            assert!(notified.is_err(), "read/local_write must not wake sync loop");

            assert!(host.with_store(|s| s.list_boards()).is_ok());
            let notified = tokio::time::timeout(
                std::time::Duration::from_millis(100),
                notify.notified(),
            )
            .await;
            assert!(notified.is_ok(), "with_store must wake sync loop");
        });
        let _ = std::fs::remove_dir_all(&dir);
    }
}

