//! Authoritative cross-store Desk mutation seam on `HostState`.
//! Guarantees single-lock `Local App Lock` enforcement + optional `before_delete`/`after_delete`
//! hooks (for MCP TOCTOU recheck & audit) + `sync_write_notify` + post-commit Adler sidecar
//! prune or `TurnEngine` cancellation + `/stop`.

use std::sync::Arc;

use focus_core::Store;

use crate::HostState;
use crate::hermes::HermesGateway;
use crate::turn_engine;

impl HostState {
    /// Guarded `delete_book`: enforces `Local App Lock`, executes `before_delete` + SQLite
    /// `delete_book` + `after_delete` under one `Mutex<Store>` lock, triggers `sync_write_notify`,
    /// and runs best-effort Adler sidecar cleanup (never rolling back SQLite on sidecar IO error).
    pub(crate) fn delete_book_guarded<T, E, FBefore, FAfter>(
        &self,
        id: i64,
        before_delete: FBefore,
        after_delete: FAfter,
    ) -> Result<T, E>
    where
        E: From<String>,
        FBefore: FnOnce(&Store) -> Result<(), E>,
        FAfter: FnOnce(&Store) -> Result<T, E>,
    {
        self.require_unlocked().map_err(E::from)?;
        let out = self
            .lock_store(|store| {
                self.require_unlocked().map_err(E::from)?;
                before_delete(store)?;
                store.delete_book(id).map_err(E::from)?;
                after_delete(store)
            })
            .map_err(E::from)??;
        self.notify_sync_write();
        if let Some(adler) = self.adler() {
            if let Err(err) = adler.delete_book(id) {
                eprintln!(
                    "adler sidecar delete_book cleanup failed for book {id}: {}",
                    crate::diagnostics::redact_secrets(&err)
                );
            }
        }
        Ok(out)
    }

    pub(crate) fn delete_book(&self, id: i64) -> Result<(), String> {
        self.delete_book_guarded(id, |_| Ok::<(), String>(()), |_| Ok(()))
    }

    /// Guarded `delete_book_note`: single-lock SQLite delete + `sync_write_notify` + Adler prune.
    pub(crate) fn delete_book_note_guarded<T, E, FBefore, FAfter>(
        &self,
        id: i64,
        before_delete: FBefore,
        after_delete: FAfter,
    ) -> Result<T, E>
    where
        E: From<String>,
        FBefore: FnOnce(&Store) -> Result<(), E>,
        FAfter: FnOnce(&Store) -> Result<T, E>,
    {
        self.require_unlocked().map_err(E::from)?;
        let out = self
            .lock_store(|store| {
                self.require_unlocked().map_err(E::from)?;
                before_delete(store)?;
                store.delete_book_note(id).map_err(E::from)?;
                after_delete(store)
            })
            .map_err(E::from)??;
        self.notify_sync_write();
        if let Some(adler) = self.adler() {
            if let Err(err) = adler.prune_mark_meta(&format!("note:{id}")) {
                eprintln!(
                    "adler sidecar prune_mark_meta failed for note {id}: {}",
                    crate::diagnostics::redact_secrets(&err)
                );
            }
        }
        Ok(out)
    }

    pub(crate) fn delete_book_note(&self, id: i64) -> Result<(), String> {
        self.delete_book_note_guarded(id, |_| Ok::<(), String>(()), |_| Ok(()))
    }

    /// Guarded `delete_book_highlight`: single-lock SQLite delete + `sync_write_notify` + Adler prune.
    pub(crate) fn delete_book_highlight_guarded<T, E, FBefore, FAfter>(
        &self,
        id: i64,
        before_delete: FBefore,
        after_delete: FAfter,
    ) -> Result<T, E>
    where
        E: From<String>,
        FBefore: FnOnce(&Store) -> Result<(), E>,
        FAfter: FnOnce(&Store) -> Result<T, E>,
    {
        self.require_unlocked().map_err(E::from)?;
        let out = self
            .lock_store(|store| {
                self.require_unlocked().map_err(E::from)?;
                before_delete(store)?;
                store.delete_book_highlight(id).map_err(E::from)?;
                after_delete(store)
            })
            .map_err(E::from)??;
        self.notify_sync_write();
        if let Some(adler) = self.adler() {
            if let Err(err) = adler.prune_mark_meta(&format!("highlight:{id}")) {
                eprintln!(
                    "adler sidecar prune_mark_meta failed for highlight {id}: {}",
                    crate::diagnostics::redact_secrets(&err)
                );
            }
        }
        Ok(out)
    }

    pub(crate) fn delete_book_highlight(&self, id: i64) -> Result<(), String> {
        self.delete_book_highlight_guarded(id, |_| Ok::<(), String>(()), |_| Ok(()))
    }

    /// Guarded `delete_agent`: executes `before_delete` + SQLite `delete_agent` + `after_delete`
    /// under one `Mutex<Store>` lock FIRST, and ONLY on `Ok` notifies `sync_write_notify`,
    /// cancels active `TurnEngine` runs, and spawns best-effort `/stop`.
    pub(crate) fn delete_agent_guarded<T, E, FBefore, FAfter>(
        &self,
        id: i64,
        gateway: Option<Arc<dyn HermesGateway>>,
        before_delete: FBefore,
        after_delete: FAfter,
    ) -> Result<T, E>
    where
        E: From<String>,
        FBefore: FnOnce(&Store) -> Result<(), E>,
        FAfter: FnOnce(&Store) -> Result<T, E>,
    {
        self.require_unlocked().map_err(E::from)?;
        let out = self
            .lock_store(|store| {
                self.require_unlocked().map_err(E::from)?;
                before_delete(store)?;
                store.delete_agent(id).map_err(E::from)?;
                after_delete(store)
            })
            .map_err(E::from)??;
        self.notify_sync_write();
        if let Some(trust) = self.mcp_trust() {
            if let Err(err) = trust.revoke_agent_token(id) {
                eprintln!(
                    "mcp trust revoke_agent_token failed for agent {id}: {}",
                    crate::diagnostics::redact_secrets(&err)
                );
            }
        }
        let targets = self.active_runs().cancel_runs_for_agent(id);
        turn_engine::spawn_best_effort_stops(gateway, targets);
        Ok(out)
    }

    pub(crate) fn delete_agent(
        &self,
        id: i64,
        gateway: Option<Arc<dyn HermesGateway>>,
    ) -> Result<(), String> {
        self.delete_agent_guarded(id, gateway, |_| Ok::<(), String>(()), |_| Ok(()))
    }

    /// Guarded `delete_room`: executes `before_delete` + SQLite `delete_room` + `after_delete`
    /// under one `Mutex<Store>` lock FIRST, and ONLY on `Ok` notifies `sync_write_notify`,
    /// cancels active `TurnEngine` runs for `room:{id}`, and spawns best-effort `/stop`.
    pub(crate) fn delete_room_guarded<T, E, FBefore, FAfter>(
        &self,
        id: i64,
        gateway: Option<Arc<dyn HermesGateway>>,
        before_delete: FBefore,
        after_delete: FAfter,
    ) -> Result<T, E>
    where
        E: From<String>,
        FBefore: FnOnce(&Store) -> Result<(), E>,
        FAfter: FnOnce(&Store) -> Result<T, E>,
    {
        self.require_unlocked().map_err(E::from)?;
        let out = self
            .lock_store(|store| {
                self.require_unlocked().map_err(E::from)?;
                before_delete(store)?;
                store.delete_room(id).map_err(E::from)?;
                after_delete(store)
            })
            .map_err(E::from)??;
        self.notify_sync_write();
        let targets = self
            .active_runs()
            .cancel_runs_for_target(&format!("room:{id}"));
        turn_engine::spawn_best_effort_stops(gateway, targets);
        Ok(out)
    }

    pub(crate) fn delete_room(
        &self,
        id: i64,
        gateway: Option<Arc<dyn HermesGateway>>,
    ) -> Result<(), String> {
        self.delete_room_guarded(id, gateway, |_| Ok::<(), String>(()), |_| Ok(()))
    }
}
