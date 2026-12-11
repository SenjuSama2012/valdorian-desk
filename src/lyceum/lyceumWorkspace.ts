import {
  errorMessage,
  type DeskHost,
  type DraftRecord,
  type MountedVault,
  type VaultChangedPayload,
  type VaultFileEntry,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  docKey,
  parseFrontmatter,
  recombineFrontmatter,
  saveDocSnapshot,
  type DocRef,
  type WorkspacePreset,
} from "./lyceumModel";

export type PaneMode = "live" | "read" | "source";

export type DocBuffer = {
  key: string;
  ref: DocRef;
  title: string;
  body: string;
  rawFrontmatter: string | null;
  properties: Array<{ key: string; value: string }>;
  folder: string;
  tagsText: string;
  readOnly: boolean;
  vaultName: string | null;
  mtimeMs: number | null;
  dirty: boolean;
  detached?: boolean;
  saving: boolean;
  savedTitle: string;
  savedBody: string;
  savedFolder: string;
  savedTagsText: string;
};

export type PaneState = {
  id: string;
  tabs: string[];
  activeKey: string | null;
  mode: PaneMode;
  focusDim: boolean;
};

export type ConflictState = {
  key: string;
  heading: string;
  subtitle: string;
  incomingLabel: string;
  incomingTitle: string;
  incomingBody: string;
  incomingRawFrontmatter: string | null;
  incomingProperties: Array<{ key: string; value: string }>;
  incomingMtimeMs: number | null;
};

export type PendingEditorAction = {
  paneId: string;
  targetDocKey: string;
  kind: "insert" | "replace";
  text: string;
  nonce: number;
};

export type PendingScroll = {
  paneId: string;
  targetDocKey: string;
  line: number;
  nonce: number;
};

export type LyceumWorkspaceState = {
  loading: boolean;
  error: string | null;
  drafts: DraftRecord[];
  vaults: MountedVault[];
  activeVaultId: string;
  vaultFiles: Record<string, VaultFileEntry[]>;
  loadingVault: boolean;
  buffers: Record<string, DocBuffer>;
  panes: PaneState[];
  activePaneId: string;
  conflicts: Record<string, ConflictState>;
  pendingEditorActions: Record<string, PendingEditorAction>;
  pendingScrolls: Record<string, PendingScroll>;
};

export type LyceumWorkspaceOptions = {
  host: DeskHost;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (id: unknown) => void;
  debounceMs?: number;
  onToast?: (message: string, tone: "info" | "success" | "error") => void;
  onSnapshotSaved?: () => void;
};

type SaveOutcome = "saved" | "skipped" | "conflict" | "error";

export function parseTagInput(raw: string): string[] {
  return raw
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

export function slugFilename(title: string): string {
  const clean = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${clean.length > 0 ? clean : "draft"}.md`;
}

export function draftToBuffer(item: DraftRecord): DocBuffer {
  const tagsText = item.tags.join(", ");
  return {
    key: docKey({ kind: "draft", draftId: item.id }),
    ref: { kind: "draft", draftId: item.id },
    title: item.title,
    body: item.body,
    rawFrontmatter: null,
    properties: [],
    folder: item.folder,
    tagsText,
    readOnly: false,
    vaultName: null,
    mtimeMs: null,
    dirty: false,
    saving: false,
    savedTitle: item.title,
    savedBody: item.body,
    savedFolder: item.folder,
    savedTagsText: tagsText,
  };
}

export function createLyceumWorkspace(options: LyceumWorkspaceOptions) {
  const { host } = options;
  const debounceMs = options.debounceMs ?? 450;
  const defaultTimers = new Map<unknown, ReturnType<typeof setTimeout>>();
  const scheduleFn =
    options.schedule ??
    ((fn: () => void, ms: number) => {
      const token = Symbol("lyceum-save-timer");
      const timer = setTimeout(() => {
        defaultTimers.delete(token);
        fn();
      }, ms);
      defaultTimers.set(token, timer);
      return token;
    });
  const cancelFn =
    options.cancel ??
    ((id: unknown) => {
      const timer = defaultTimers.get(id);
      if (timer !== undefined) {
        clearTimeout(timer);
        defaultTimers.delete(id);
      }
    });

  let state: LyceumWorkspaceState = {
    loading: true,
    error: null,
    drafts: [],
    vaults: [],
    activeVaultId: "desk",
    vaultFiles: {},
    loadingVault: false,
    buffers: {},
    panes: [{ id: "pane-1", tabs: [], activeKey: null, mode: "live", focusDim: false }],
    activePaneId: "pane-1",
    conflicts: {},
    pendingEditorActions: {},
    pendingScrolls: {},
  };

  const listeners = new Set<() => void>();
  const saveTimers = new Map<string, unknown>();
  const inFlightSaves = new Map<string, Promise<SaveOutcome>>();
  const pendingResave = new Set<string>();
  let actionNonce = 0;
  let scrollNonce = 0;
  let paneSeq = 2;

  function emit() {
    for (const listener of listeners) {
      listener();
    }
  }

  function updateState(updater: (prev: LyceumWorkspaceState) => LyceumWorkspaceState) {
    state = updater(state);
    emit();
  }

  function clearPendingForDocKey(targetKey: string) {
    const nextActions: Record<string, PendingEditorAction> = {};
    let changedActions = false;
    for (const [paneId, act] of Object.entries(state.pendingEditorActions)) {
      if (act.targetDocKey === targetKey) {
        changedActions = true;
      } else {
        nextActions[paneId] = act;
      }
    }
    const nextScrolls: Record<string, PendingScroll> = {};
    let changedScrolls = false;
    for (const [paneId, scr] of Object.entries(state.pendingScrolls)) {
      if (scr.targetDocKey === targetKey) {
        changedScrolls = true;
      } else {
        nextScrolls[paneId] = scr;
      }
    }
    if (changedActions || changedScrolls) {
      updateState((prev) => ({
        ...prev,
        pendingEditorActions: changedActions ? nextActions : prev.pendingEditorActions,
        pendingScrolls: changedScrolls ? nextScrolls : prev.pendingScrolls,
      }));
    }
  }

  function clearPendingForPane(paneId: string) {
    if (!(paneId in state.pendingEditorActions) && !(paneId in state.pendingScrolls)) {
      return;
    }
    updateState((prev) => {
      const nextActions = { ...prev.pendingEditorActions };
      const nextScrolls = { ...prev.pendingScrolls };
      delete nextActions[paneId];
      delete nextScrolls[paneId];
      return {
        ...prev,
        pendingEditorActions: nextActions,
        pendingScrolls: nextScrolls,
      };
    });
  }

  function clearSaveTimer(key: string) {
    const existing = saveTimers.get(key);
    if (existing !== undefined) {
      cancelFn(existing);
      saveTimers.delete(key);
    }
  }

  function scheduleSave(key: string) {
    clearSaveTimer(key);
    const id = scheduleFn(() => {
      saveTimers.delete(key);
      void runSave(key);
    }, debounceMs);
    saveTimers.set(key, id);
  }

  async function executeSingleSave(
    key: string,
    overrideExpectedMtimeMs?: number | null,
    forceEvenIfClean = false,
  ): Promise<SaveOutcome> {
    clearSaveTimer(key);
    const buf = state.buffers[key];
    if (!buf || buf.readOnly) {
      return "skipped";
    }
    if (!buf.dirty && !forceEvenIfClean) {
      return "skipped";
    }

    updateState((prev) => {
      const cur = prev.buffers[key];
      if (!cur) return prev;
      return { ...prev, buffers: { ...prev.buffers, [key]: { ...cur, saving: true } } };
    });

    try {
      if (buf.ref.kind === "draft") {
        const saved = await host.saveDraftMeta(
          buf.ref.draftId,
          buf.title,
          buf.body,
          buf.folder,
          parseTagInput(buf.tagsText),
        );
        updateState((prev) => {
          const cur = prev.buffers[key];
          const nextDrafts = [saved, ...prev.drafts.filter((d) => d.id !== saved.id)];
          if (!cur) {
            return { ...prev, drafts: nextDrafts };
          }
          const stillSame =
            cur.title === buf.title &&
            cur.body === buf.body &&
            cur.folder === buf.folder &&
            cur.tagsText === buf.tagsText;
          return {
            ...prev,
            drafts: nextDrafts,
            buffers: {
              ...prev.buffers,
              [key]: {
                ...cur,
                saving: false,
                dirty: !stillSame,
                savedTitle: saved.title,
                savedBody: saved.body,
                savedFolder: saved.folder,
                savedTagsText: saved.tags.join(", "),
              },
            },
          };
        });
        return "saved";
      }

      const fullBody = recombineFrontmatter(buf.rawFrontmatter, buf.body);
      const expectedMtime =
        overrideExpectedMtimeMs !== undefined ? overrideExpectedMtimeMs : buf.mtimeMs;
      const saved = await host.vaultWriteNote(
        buf.ref.vaultId,
        buf.ref.relPath,
        fullBody,
        expectedMtime,
      );
      updateState((prev) => {
        const cur = prev.buffers[key];
        if (!cur) return prev;
        const stillSame = cur.body === buf.body && cur.rawFrontmatter === buf.rawFrontmatter;
        return {
          ...prev,
          buffers: {
            ...prev.buffers,
            [key]: {
              ...cur,
              saving: false,
              dirty: !stillSame,
              mtimeMs: saved.mtime_ms,
              savedBody: buf.body,
            },
          },
        };
      });
      return "saved";
    } catch (err: unknown) {
      const rawMsg = errorMessage(err);
      const cleanMsg = sanitizeDiagnosticsText(rawMsg);
      updateState((prev) => {
        const cur = prev.buffers[key];
        if (!cur) return prev;
        return { ...prev, buffers: { ...prev.buffers, [key]: { ...cur, saving: false } } };
      });

      if (rawMsg.startsWith("CONFLICT:") && buf.ref.kind === "vault") {
        try {
          const disk = await host.vaultReadNote(buf.ref.vaultId, buf.ref.relPath);
          const parsed = parseFrontmatter(disk.body);
          const conflict: ConflictState = {
            key,
            heading: "External Vault File Change",
            subtitle: `"${buf.title}" was modified outside Valdorian Desk.`,
            incomingLabel: "Version on Disk",
            incomingTitle: disk.title,
            incomingBody: parsed.body,
            incomingRawFrontmatter: parsed.rawFrontmatter,
            incomingProperties: parsed.properties,
            incomingMtimeMs: disk.mtime_ms,
          };
          updateState((prev) => ({
            ...prev,
            conflicts: { ...prev.conflicts, [key]: conflict },
          }));
        } catch (readErr: unknown) {
          const readMsg = sanitizeDiagnosticsText(errorMessage(readErr));
          updateState((prev) => ({ ...prev, error: readMsg }));
        }
        return "conflict";
      }

      updateState((prev) => ({ ...prev, error: cleanMsg }));
      options.onToast?.(cleanMsg, "error");
      return "error";
    }
  }

  function runSave(
    key: string,
    overrideExpectedMtimeMs?: number | null,
    forceEvenIfClean = false,
  ): Promise<SaveOutcome> {
    const existing = inFlightSaves.get(key);
    if (existing) {
      pendingResave.add(key);
      return existing;
    }

    const promise = (async (): Promise<SaveOutcome> => {
      const outcome = await executeSingleSave(key, overrideExpectedMtimeMs, forceEvenIfClean);
      inFlightSaves.delete(key);

      if (outcome === "saved") {
        const needsTrailing = pendingResave.has(key) || state.buffers[key]?.dirty === true;
        pendingResave.delete(key);
        if (needsTrailing && !state.conflicts[key]) {
          return runSave(key);
        }
      } else {
        // Clear pendingResave on CONFLICT or I/O error so we never loop!
        pendingResave.delete(key);
      }
      return outcome;
    })();

    inFlightSaves.set(key, promise);
    return promise;
  }

  async function flushBuffer(key: string): Promise<SaveOutcome> {
    clearSaveTimer(key);
    const inFlight = inFlightSaves.get(key);
    if (inFlight) {
      const firstOutcome = await inFlight;
      if (firstOutcome === "saved" && state.buffers[key]?.dirty) {
        return runSave(key);
      }
      return firstOutcome;
    }
    return runSave(key);
  }

  async function flushAll(): Promise<{ failedKeys: string[]; conflictedKeys: string[] }> {
    for (const key of Array.from(saveTimers.keys())) {
      clearSaveTimer(key);
    }
    const dirtyKeys = Object.values(state.buffers)
      .filter((b) => (b.dirty || inFlightSaves.has(b.key)) && !b.readOnly)
      .map((b) => b.key);

    const failedKeys: string[] = [];
    const conflictedKeys: string[] = [];

    const results = await Promise.all(
      dirtyKeys.map(async (key) => ({ key, outcome: await flushBuffer(key) })),
    );
    for (const { key, outcome } of results) {
      if (outcome === "conflict") {
        conflictedKeys.push(key);
      } else if (outcome === "error") {
        failedKeys.push(key);
      }
    }

    if (failedKeys.length > 0 || conflictedKeys.length > 0) {
      const summary = sanitizeDiagnosticsText(
        `Some Lyceum notes could not be saved before closing (${failedKeys.length} failed, ${conflictedKeys.length} conflicted).`,
      );
      options.onToast?.(summary, "error");
      void host
        .logFrontendError("ERROR", "lyceum:flush-all", summary, null)
        .catch(() => undefined);
    }

    return { failedKeys, conflictedKeys };
  }

  async function resolveConflict(key: string, choice: "apply-disk" | "keep-mine"): Promise<void> {
    const conflict = state.conflicts[key];
    const cur = state.buffers[key];
    if (!conflict || !cur) {
      return;
    }

    // Remove the conflict entry before resolving (keep-mine may re-populate it on a 3rd external edit!)
    updateState((prev) => {
      const nextConflicts = { ...prev.conflicts };
      delete nextConflicts[key];
      return { ...prev, conflicts: nextConflicts };
    });

    if (choice === "apply-disk") {
      saveDocSnapshot(key, "Before applying external version", cur.title, cur.body);
      options.onSnapshotSaved?.();
      clearSaveTimer(key);
      pendingResave.delete(key);
      updateState((prev) => {
        const latest = prev.buffers[key];
        if (!latest) return prev;
        const isDraft = latest.ref.kind === "draft";
        return {
          ...prev,
          buffers: {
            ...prev.buffers,
            [key]: {
              ...latest,
              title: isDraft ? conflict.incomingTitle : latest.title,
              body: conflict.incomingBody,
              // Directly assign incomingRawFrontmatter (allowing null to delete removed frontmatter!)
              rawFrontmatter: isDraft ? null : conflict.incomingRawFrontmatter,
              properties: isDraft ? [] : conflict.incomingProperties,
              mtimeMs: isDraft ? latest.mtimeMs : conflict.incomingMtimeMs,
              dirty: false,
              savedTitle: isDraft ? conflict.incomingTitle : latest.savedTitle,
              savedBody: conflict.incomingBody,
            },
          },
        };
      });
      options.onToast?.("Applied incoming version (checkpoint saved).", "success");
      return;
    }

    // "keep-mine": route through inFlightSaves using TOCTOU-safe incomingMtimeMs for Vault files!
    if (cur.ref.kind === "vault") {
      updateState((prev) => {
        const latest = prev.buffers[key];
        if (!latest) return prev;
        return {
          ...prev,
          buffers: {
            ...prev.buffers,
            [key]: { ...latest, dirty: true },
          },
        };
      });
      // Pass conflict.incomingMtimeMs (NEVER null for vault files) so a 3rd external edit triggers CONFLICT again
      await runSave(key, conflict.incomingMtimeMs, true);
    } else {
      updateState((prev) => {
        const latest = prev.buffers[key];
        if (!latest) return prev;
        return {
          ...prev,
          buffers: {
            ...prev.buffers,
            [key]: { ...latest, dirty: true },
          },
        };
      });
      await runSave(key, null, true);
    }
  }

  function dismissConflict(key: string) {
    if (!state.conflicts[key]) {
      return;
    }
    updateState((prev) => {
      const nextConflicts = { ...prev.conflicts };
      delete nextConflicts[key];
      return { ...prev, conflicts: nextConflicts };
    });
  }

  async function refreshVaultFiles(vaultId: string): Promise<void> {
    updateState((prev) => ({ ...prev, loadingVault: true }));
    try {
      const entries = await host.vaultListFiles(vaultId);
      updateState((prev) => ({
        ...prev,
        vaultFiles: { ...prev.vaultFiles, [vaultId]: entries },
        loadingVault: false,
      }));
    } catch (err: unknown) {
      updateState((prev) => ({
        ...prev,
        error: sanitizeDiagnosticsText(errorMessage(err)),
        loadingVault: false,
      }));
    }
  }

  async function loadInitial(initialDraftId?: number | null): Promise<void> {
    updateState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const [draftList, mountedVaults] = await Promise.all([
        host.listDrafts(""),
        host.vaultListMounted(),
      ]);
      const chosen =
        (initialDraftId != null && Number.isFinite(initialDraftId)
          ? draftList.find((d) => d.id === initialDraftId)
          : undefined) ?? draftList[0];

      updateState((prev) => {
        const nextBuffers = { ...prev.buffers };
        let nextPanes = prev.panes;
        if (chosen) {
          const buf = draftToBuffer(chosen);
          nextBuffers[buf.key] = prev.buffers[buf.key] ?? buf;
          nextPanes = prev.panes.map((p, idx) =>
            idx === 0 && p.tabs.length === 0 ? { ...p, tabs: [buf.key], activeKey: buf.key } : p,
          );
        }
        return {
          ...prev,
          loading: false,
          drafts: draftList,
          vaults: mountedVaults,
          buffers: nextBuffers,
          panes: nextPanes,
        };
      });
    } catch (err: unknown) {
      updateState((prev) => ({
        ...prev,
        loading: false,
        error: sanitizeDiagnosticsText(errorMessage(err)),
      }));
    }
  }

  async function openDocument(
    ref: DocRef,
    opts?: { split?: boolean; paneId?: string },
  ): Promise<void> {
    const key = docKey(ref);
    let buffer = state.buffers[key];

    if (!buffer) {
      if (ref.kind === "draft") {
        const existing = state.drafts.find((d) => d.id === ref.draftId);
        const loaded = existing ?? (await host.getDraft(ref.draftId));
        buffer = draftToBuffer(loaded);
      } else {
        const vault = state.vaults.find((v) => v.id === ref.vaultId);
        if (!vault) {
          options.onToast?.("Vault is no longer mounted.", "error");
          return;
        }
        const content = await host.vaultReadNote(ref.vaultId, ref.relPath);
        const parsed = parseFrontmatter(content.body);
        buffer = {
          key,
          ref,
          title: content.title,
          body: parsed.body,
          rawFrontmatter: parsed.rawFrontmatter,
          properties: parsed.properties,
          folder: ref.relPath.includes("/") ? ref.relPath.split("/").slice(0, -1).join("/") : "",
          tagsText: "",
          readOnly: vault.read_only,
          vaultName: vault.name,
          mtimeMs: content.mtime_ms,
          dirty: false,
          saving: false,
          savedTitle: content.title,
          savedBody: parsed.body,
          savedFolder: "",
          savedTagsText: "",
        };
      }
      const loadedBuffer = buffer;
      updateState((prev) => ({
        ...prev,
        buffers: { ...prev.buffers, [key]: loadedBuffer },
      }));
    }

    const resolved = buffer;
    const defaultMode: PaneMode = resolved.readOnly ? "read" : "live";

    if (opts?.split && state.panes.length < 3) {
      const newId = `pane-${paneSeq++}`;
      updateState((prev) => {
        if (prev.panes.length >= 3) return prev;
        return {
          ...prev,
          panes: [
            ...prev.panes,
            { id: newId, tabs: [key], activeKey: key, mode: defaultMode, focusDim: false },
          ],
          activePaneId: newId,
        };
      });
      return;
    }

    const requestedId = opts?.paneId ?? state.activePaneId;
    updateState((prev) => {
      const targetId = prev.panes.some((p) => p.id === requestedId)
        ? requestedId
        : (prev.panes[0]?.id ?? requestedId);
      return {
        ...prev,
        panes: prev.panes.map((pane) => {
          if (pane.id !== targetId) return pane;
          const tabs = pane.tabs.includes(key) ? pane.tabs : [...pane.tabs, key];
          return {
            ...pane,
            tabs,
            activeKey: key,
            mode: resolved.readOnly
              ? "read"
              : pane.mode === "read"
                ? "live"
                : pane.mode,
          };
        }),
      };
    });
  }

  async function createNewNote(opts?: {
    title?: string;
    body?: string;
    folder?: string;
    tags?: string[];
  }): Promise<void> {
    const title = opts?.title ?? "Untitled";
    const body = opts?.body ?? "";
    const folder = opts?.folder ?? "";
    const tags = opts?.tags ?? [];

    try {
      if (state.activeVaultId !== "desk") {
        const vault = state.vaults.find((v) => v.id === state.activeVaultId);
        if (!vault) {
          options.onToast?.("Vault is no longer mounted.", "error");
          return;
        }
        if (vault.read_only) {
          options.onToast?.("Vault is mounted Read-Only. Enable Write mode to create notes.", "info");
          return;
        }
        const filename = slugFilename(title);
        const relPath = folder.trim() ? `${folder.trim().replace(/^\/+|\/+$/g, "")}/${filename}` : filename;
        await host.vaultCreateNote(vault.id, relPath, body);
        await refreshVaultFiles(vault.id);
        await openDocument({ kind: "vault", vaultId: vault.id, relPath });
        return;
      }

      const created = await host.saveDraftMeta(null, title, body, folder, tags);
      updateState((prev) => ({
        ...prev,
        drafts: [created, ...prev.drafts.filter((d) => d.id !== created.id)],
      }));
      await openDocument({ kind: "draft", draftId: created.id });
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      updateState((prev) => ({ ...prev, error: msg }));
      options.onToast?.(msg, "error");
    }
  }

  async function deleteDraft(id: number): Promise<void> {
    const targetKey = docKey({ kind: "draft", draftId: id });
    clearSaveTimer(targetKey);
    pendingResave.delete(targetKey);
    clearPendingForDocKey(targetKey);

    try {
      await host.deleteDraft(id);
      updateState((prev) => {
        const nextBuffers = { ...prev.buffers };
        delete nextBuffers[targetKey];
        const nextConflicts = { ...prev.conflicts };
        delete nextConflicts[targetKey];
        const nextPanes = prev.panes.map((pane) => {
          const tabs = pane.tabs.filter((t) => t !== targetKey);
          const activeKey =
            pane.activeKey === targetKey ? (tabs[tabs.length - 1] ?? null) : pane.activeKey;
          return { ...pane, tabs, activeKey };
        });
        return {
          ...prev,
          drafts: prev.drafts.filter((d) => d.id !== id),
          buffers: nextBuffers,
          conflicts: nextConflicts,
          panes: nextPanes,
        };
      });
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      updateState((prev) => ({ ...prev, error: msg }));
      options.onToast?.(msg, "error");
    }
  }

  function editBuffer(
    key: string,
    patch: { body?: string; title?: string; folder?: string; tagsText?: string },
    opts?: { immediate?: boolean },
  ) {
    const existing = state.buffers[key];
    if (!existing || existing.readOnly) {
      return;
    }
    const nextBuf: DocBuffer = {
      ...existing,
      body: patch.body !== undefined ? patch.body : existing.body,
      title: patch.title !== undefined ? patch.title : existing.title,
      folder: patch.folder !== undefined ? patch.folder : existing.folder,
      tagsText: patch.tagsText !== undefined ? patch.tagsText : existing.tagsText,
      dirty: true,
    };
    updateState((prev) => ({
      ...prev,
      buffers: { ...prev.buffers, [key]: nextBuf },
    }));

    if (inFlightSaves.has(key)) {
      pendingResave.add(key);
      return;
    }
    if (opts?.immediate) {
      void runSave(key);
    } else {
      scheduleSave(key);
    }
  }

  async function handleMcpDraftChanged(changedIds: readonly number[]): Promise<void> {
    try {
      const freshList = await host.listDrafts("");
      updateState((prev) => ({ ...prev, drafts: freshList }));
      for (const id of changedIds) {
        const key = docKey({ kind: "draft", draftId: id });
        const cur = state.buffers[key];
        if (!cur) continue;
        const fresh = freshList.find((d) => d.id === id);
        if (!fresh) continue;
        if (fresh.body === cur.body && fresh.title === cur.title) {
          continue;
        }
        if (!cur.dirty) {
          updateState((prev) => ({
            ...prev,
            buffers: { ...prev.buffers, [key]: draftToBuffer(fresh) },
          }));
        } else {
          const conflict: ConflictState = {
            key,
            heading: "External Draft Update (MCP / Agent)",
            subtitle: `"${cur.title}" was updated while you had unsaved edits.`,
            incomingLabel: "Incoming Agent / MCP Version",
            incomingTitle: fresh.title,
            incomingBody: fresh.body,
            incomingRawFrontmatter: null,
            incomingProperties: [],
            incomingMtimeMs: null,
          };
          updateState((prev) => ({
            ...prev,
            conflicts: { ...prev.conflicts, [key]: conflict },
          }));
        }
      }
    } catch {
      // Ignore transient MCP refresh failures
    }
  }

  async function queueAgentAction(action: {
    kind: "insert" | "replace" | "open-tab";
    text: string;
    title?: string;
  }): Promise<void> {
    if (action.kind === "open-tab") {
      const created = await host.saveDraftMeta(
        null,
        action.title?.trim() || "Hermes Note",
        action.text,
        "",
        [],
      );
      updateState((prev) => ({
        ...prev,
        drafts: [created, ...prev.drafts.filter((d) => d.id !== created.id)],
      }));
      await openDocument({ kind: "draft", draftId: created.id });
      return;
    }

    const pane = state.panes.find((p) => p.id === state.activePaneId) ?? state.panes[0];
    const buf = pane?.activeKey ? (state.buffers[pane.activeKey] ?? null) : null;

    if (!pane || !buf || buf.readOnly) {
      options.onToast?.("Active pane is Read-Only — opening reply in a new draft tab.", "info");
      const created = await host.saveDraftMeta(null, "Hermes Reply", action.text, "", []);
      updateState((prev) => ({
        ...prev,
        drafts: [created, ...prev.drafts.filter((d) => d.id !== created.id)],
      }));
      await openDocument({ kind: "draft", draftId: created.id });
      return;
    }

    saveDocSnapshot(buf.key, "Before Hermes insert", buf.title, buf.body);
    options.onSnapshotSaved?.();

    const nextNonce = ++actionNonce;
    const pending: PendingEditorAction = {
      paneId: pane.id,
      targetDocKey: buf.key,
      kind: action.kind,
      text: action.text,
      nonce: nextNonce,
    };

    updateState((prev) => ({
      ...prev,
      panes:
        pane.mode === "read"
          ? prev.panes.map((p) => (p.id === pane.id ? { ...p, mode: "live" } : p))
          : prev.panes,
      pendingEditorActions: { ...prev.pendingEditorActions, [pane.id]: pending },
    }));
  }

  function consumePendingEditorAction(paneId: string, currentDocKey: string): PendingEditorAction | null {
    const pending = state.pendingEditorActions[paneId];
    if (!pending) {
      return null;
    }
    const pane = state.panes.find((p) => p.id === paneId);
    const buf = state.buffers[currentDocKey];
    if (
      !pane ||
      !buf ||
      buf.readOnly ||
      pane.activeKey !== pending.targetDocKey ||
      currentDocKey !== pending.targetDocKey
    ) {
      return null;
    }
    updateState((prev) => {
      const next = { ...prev.pendingEditorActions };
      delete next[paneId];
      return { ...prev, pendingEditorActions: next };
    });
    return pending;
  }

  function queueScrollToLine(paneId: string, targetDocKey: string, line: number) {
    const nextNonce = ++scrollNonce;
    updateState((prev) => ({
      ...prev,
      pendingScrolls: {
        ...prev.pendingScrolls,
        [paneId]: { paneId, targetDocKey, line, nonce: nextNonce },
      },
    }));
  }

  function consumePendingScroll(paneId: string, currentDocKey: string): PendingScroll | null {
    const pending = state.pendingScrolls[paneId];
    if (!pending || pending.targetDocKey !== currentDocKey) {
      return null;
    }
    updateState((prev) => {
      const next = { ...prev.pendingScrolls };
      delete next[paneId];
      return { ...prev, pendingScrolls: next };
    });
    return pending;
  }

  function splitPane() {
    if (state.panes.length >= 3) {
      return;
    }
    const active = state.panes.find((p) => p.id === state.activePaneId) ?? state.panes[0];
    const seedKey = active?.activeKey ?? null;
    const newId = `pane-${paneSeq++}`;
    updateState((prev) => ({
      ...prev,
      panes: [
        ...prev.panes,
        {
          id: newId,
          tabs: seedKey ? [seedKey] : [],
          activeKey: seedKey,
          mode: seedKey && prev.buffers[seedKey]?.readOnly ? "read" : "live",
          focusDim: false,
        },
      ],
      activePaneId: newId,
    }));
  }

  function closePane(paneId: string) {
    if (state.panes.length <= 1) {
      return;
    }
    clearPendingForPane(paneId);
    updateState((prev) => {
      const nextPanes = prev.panes.filter((p) => p.id !== paneId);
      const nextActive =
        prev.activePaneId === paneId ? (nextPanes[0]?.id ?? "pane-1") : prev.activePaneId;
      return { ...prev, panes: nextPanes, activePaneId: nextActive };
    });
  }

  async function closeTab(paneId: string, targetKey: string): Promise<void> {
    clearPendingForDocKey(targetKey);
    const openElsewhere = state.panes.some(
      (p) => p.id !== paneId && p.tabs.includes(targetKey),
    );
    if (!openElsewhere && state.buffers[targetKey]?.dirty) {
      await flushBuffer(targetKey);
    }
    updateState((prev) => ({
      ...prev,
      panes: prev.panes.map((pane) => {
        if (pane.id !== paneId) return pane;
        const tabs = pane.tabs.filter((t) => t !== targetKey);
        const activeKey =
          pane.activeKey === targetKey ? (tabs[tabs.length - 1] ?? null) : pane.activeKey;
        return { ...pane, tabs, activeKey };
      }),
    }));
  }

  function setActivePane(paneId: string) {
    if (state.activePaneId === paneId) return;
    updateState((prev) => ({ ...prev, activePaneId: paneId }));
  }

  function setActiveTab(paneId: string, targetKey: string) {
    clearPendingForPane(paneId);
    updateState((prev) => ({
      ...prev,
      activePaneId: paneId,
      panes: prev.panes.map((pane) =>
        pane.id === paneId ? { ...pane, activeKey: targetKey } : pane,
      ),
    }));
  }

  function setPaneMode(paneId: string, mode: PaneMode) {
    updateState((prev) => ({
      ...prev,
      panes: prev.panes.map((pane) => (pane.id === paneId ? { ...pane, mode } : pane)),
    }));
  }

  function toggleFocusDim(paneId?: string) {
    const targetId = paneId ?? state.activePaneId;
    updateState((prev) => ({
      ...prev,
      panes: prev.panes.map((pane) =>
        pane.id === targetId ? { ...pane, focusDim: !pane.focusDim } : pane,
      ),
    }));
  }

  function applyPreset(preset: WorkspacePreset) {
    if (preset === "solo") {
      updateState((prev) => {
        const first = prev.panes[0];
        return {
          ...prev,
          panes: first ? [{ ...first, focusDim: true }] : prev.panes,
          activePaneId: first?.id ?? prev.activePaneId,
        };
      });
      return;
    }
    updateState((prev) => {
      const updated = prev.panes.map((p) => ({ ...p, focusDim: false }));
      if (updated.length < 2) {
        updated.push({
          id: `pane-${paneSeq++}`,
          tabs: [],
          activeKey: null,
          mode: "live",
          focusDim: false,
        });
      }
      return {
        ...prev,
        panes: updated.slice(0, 2),
      };
    });
  }

  async function mountVault(
    name: string,
    rootPath: string,
    readOnly: boolean,
  ): Promise<MountedVault | null> {
    try {
      const mounted = await host.vaultMount(name, rootPath, readOnly);
      updateState((prev) => ({
        ...prev,
        vaults: [...prev.vaults.filter((v) => v.id !== mounted.id), mounted],
        activeVaultId: mounted.id,
      }));
      await refreshVaultFiles(mounted.id);
      options.onToast?.(`Mounted vault "${mounted.name}".`, "success");
      return mounted;
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      updateState((prev) => ({ ...prev, error: msg }));
      options.onToast?.(msg, "error");
      return null;
    }
  }

  async function unmountVault(vaultId: string): Promise<void> {
    try {
      const remaining = await host.vaultUnmount(vaultId);
      const vaultPrefix = `vault:${vaultId}:`;
      for (const key of Object.keys(state.buffers)) {
        if (key.startsWith(vaultPrefix)) {
          clearSaveTimer(key);
          pendingResave.delete(key);
          clearPendingForDocKey(key);
        }
      }
      updateState((prev) => {
        const nextBuffers: Record<string, DocBuffer> = {};
        for (const [k, b] of Object.entries(prev.buffers)) {
          if (!k.startsWith(vaultPrefix)) nextBuffers[k] = b;
        }
        const nextConflicts: Record<string, ConflictState> = {};
        for (const [k, c] of Object.entries(prev.conflicts)) {
          if (!k.startsWith(vaultPrefix)) nextConflicts[k] = c;
        }
        const nextVaultFiles = { ...prev.vaultFiles };
        delete nextVaultFiles[vaultId];
        const nextPanes = prev.panes.map((pane) => {
          const tabs = pane.tabs.filter((t) => !t.startsWith(vaultPrefix));
          const activeKey =
            pane.activeKey && pane.activeKey.startsWith(vaultPrefix)
              ? (tabs[tabs.length - 1] ?? null)
              : pane.activeKey;
          return { ...pane, tabs, activeKey };
        });
        return {
          ...prev,
          vaults: remaining,
          activeVaultId: prev.activeVaultId === vaultId ? "desk" : prev.activeVaultId,
          vaultFiles: nextVaultFiles,
          buffers: nextBuffers,
          conflicts: nextConflicts,
          panes: nextPanes,
        };
      });
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      updateState((prev) => ({ ...prev, error: msg }));
      options.onToast?.(msg, "error");
    }
  }

  function setActiveVault(vaultId: string) {
    updateState((prev) => ({ ...prev, activeVaultId: vaultId }));
  }

  async function toggleVaultReadOnly(vaultId: string, readOnly: boolean): Promise<void> {
    try {
      const updated = await host.vaultSetReadOnly(vaultId, readOnly);
      const vaultPrefix = `vault:${vaultId}:`;
      if (readOnly) {
        for (const key of Object.keys(state.buffers)) {
          if (key.startsWith(vaultPrefix)) {
            clearPendingForDocKey(key);
          }
        }
      }
      updateState((prev) => {
        const nextBuffers: Record<string, DocBuffer> = {};
        for (const [k, b] of Object.entries(prev.buffers)) {
          nextBuffers[k] = k.startsWith(vaultPrefix) ? { ...b, readOnly: updated.read_only } : b;
        }
        return {
          ...prev,
          vaults: prev.vaults.map((v) => (v.id === vaultId ? updated : v)),
          buffers: nextBuffers,
          panes: prev.panes.map((pane) => {
            if (updated.read_only && pane.activeKey?.startsWith(vaultPrefix)) {
              return { ...pane, mode: "read" };
            }
            return pane;
          }),
        };
      });
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      updateState((prev) => ({ ...prev, error: msg }));
      options.onToast?.(msg, "error");
    }
  }

  async function handleVaultChanged(payload: VaultChangedPayload): Promise<void> {
    if (!payload.vaultId) {
      return;
    }
    await refreshVaultFiles(payload.vaultId);
    const changedSet = new Set(payload.changedRelPaths);
    const candidateKeys = Object.keys(state.buffers).filter((key) => {
      const buf = state.buffers[key];
      if (!buf || buf.ref.kind !== "vault" || buf.ref.vaultId !== payload.vaultId) {
        return false;
      }
      if (inFlightSaves.has(key)) {
        return false;
      }
      return payload.overflow || changedSet.has(buf.ref.relPath);
    });

    for (const key of candidateKeys) {
      const pre = state.buffers[key];
      if (!pre || pre.ref.kind !== "vault" || inFlightSaves.has(key)) {
        continue;
      }
      const { vaultId, relPath } = pre.ref;
      try {
        const disk = await host.vaultReadNote(vaultId, relPath);
        // Post-await TOCTOU re-check against live state
        const latest = state.buffers[key];
        if (!latest || latest.ref.kind !== "vault" || inFlightSaves.has(key)) {
          continue;
        }
        if (latest.mtimeMs !== null && disk.mtime_ms === latest.mtimeMs) {
          continue;
        }
        const parsed = parseFrontmatter(disk.body);
        if (!latest.dirty) {
          updateState((prev) => {
            const cur = prev.buffers[key];
            if (!cur || cur.dirty) {
              return prev;
            }
            return {
              ...prev,
              buffers: {
                ...prev.buffers,
                [key]: {
                  ...cur,
                  title: disk.title,
                  body: parsed.body,
                  rawFrontmatter: parsed.rawFrontmatter,
                  properties: parsed.properties,
                  mtimeMs: disk.mtime_ms,
                  detached: false,
                  savedTitle: disk.title,
                  savedBody: parsed.body,
                },
              },
            };
          });
          options.onToast?.(`Updated "${disk.title}" from disk.`, "info");
        } else {
          updateState((prev) => ({
            ...prev,
            conflicts: {
              ...prev.conflicts,
              [key]: {
                key,
                heading: `External edit detected: ${latest.title}`,
                subtitle:
                  "This vault note changed on disk while you had unsaved local edits. Choose which version to keep.",
                incomingLabel: "External Disk Version",
                incomingTitle: disk.title,
                incomingBody: parsed.body,
                incomingRawFrontmatter: parsed.rawFrontmatter,
                incomingProperties: parsed.properties,
                incomingMtimeMs: disk.mtime_ms,
              },
            },
          }));
        }
      } catch {
        const latest = state.buffers[key];
        if (!latest || inFlightSaves.has(key)) {
          continue;
        }
        if (latest.dirty) {
          options.onToast?.(
            "This note was moved or removed on disk; your unsaved edits are still open.",
            "error",
          );
        } else {
          updateState((prev) => {
            const cur = prev.buffers[key];
            if (!cur || cur.dirty) {
              return prev;
            }
            return {
              ...prev,
              buffers: {
                ...prev.buffers,
                [key]: { ...cur, detached: true },
              },
            };
          });
          options.onToast?.(
            `"${latest.title}" was moved or removed on disk.`,
            "info",
          );
        }
      }
    }
  }

  function clearError() {
    updateState((prev) => ({ ...prev, error: null }));
  }

  function setError(msg: string | null) {
    updateState((prev) => ({ ...prev, error: msg ? sanitizeDiagnosticsText(msg) : null }));
  }

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    loadInitial,
    openDocument,
    createNewNote,
    deleteDraft,
    editBuffer,
    flushBuffer,
    flushAll,
    resolveConflict,
    dismissConflict,
    handleMcpDraftChanged,
    handleVaultChanged,
    queueAgentAction,
    consumePendingEditorAction,
    queueScrollToLine,
    consumePendingScroll,
    splitPane,
    closePane,
    closeTab,
    setActivePane,
    setActiveTab,
    setPaneMode,
    toggleFocusDim,
    applyPreset,
    mountVault,
    unmountVault,
    setActiveVault,
    refreshVaultFiles,
    toggleVaultReadOnly,
    clearError,
    setError,
  };
}

export type LyceumWorkspace = ReturnType<typeof createLyceumWorkspace>;
