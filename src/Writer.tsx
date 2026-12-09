import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import {
  BookOpen,
  Bot,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  Hash,
  History,
  Link2,
  ListTree,
  Lock,
  PanelLeft,
  PanelRight,
  Pin,
  PinOff,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeskToast } from "@/components/ui/toast";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { isoDate } from "./calendar/calendarModel";
import {
  useDraftConflictHandler,
  useOpenAgentDrawer,
  usePublishScope,
  useStoreRefresh,
} from "./conclave/deskScope";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  desk,
  deskBridge,
  errorMessage,
  type BoardColumn,
  type BoardRecord,
  type DraftRecord,
  type MountedVault,
  type ResearchBrowserMode,
  type VaultFileEntry,
  type VaultSearchHit,
} from "./desk";
import { FactionCorners, isCustodesSkin } from "./faction/FactionSeam";
import { emitFocusChanged } from "./focus/focusModel";
import { useLook, wornName } from "./look";
import {
  CodeMirrorEditor,
  type CodeMirrorEditorHandle,
} from "./lyceum/CodeMirrorEditor";
import {
  buildFolderTree,
  computeBacklinks,
  computeWritingStats,
  docKey,
  extractHeadings,
  LYCEUM_EDITOR_ACTION_EVENT,
  NOTE_TEMPLATES,
  parseFrontmatter,
  parseLyceumEditorAction,
  readDocSnapshots,
  readPinnedDocKeys,
  recombineFrontmatter,
  renderTemplate,
  saveDocSnapshot,
  stripForCleanMarkdown,
  writePinnedDocKeys,
  type DocRef,
  type DocSnapshot,
  type FolderNode,
  type IndexDoc,
  type TreeItem,
  type WorkspacePreset,
} from "./lyceum/lyceumModel";
import { ProseCompareModal } from "./lyceum/ProseCompareModal";
import { Markdown, setFenceLanguage } from "./markdown";

type PaneMode = "live" | "read" | "source";
type LeftTab = "files" | "search" | "tags";
type RightTab = "outline" | "backlinks" | "history";

type DocBuffer = {
  key: string;
  ref: DocRef;
  title: string;
  body: string; // Body stripped of YAML frontmatter for vault notes; raw body for drafts
  rawFrontmatter: string | null; // Preserved verbatim on vault notes
  properties: Array<{ key: string; value: string }>;
  folder: string;
  tagsText: string;
  readOnly: boolean;
  vaultName: string | null;
  mtimeMs: number | null;
  dirty: boolean;
  saving: boolean;
  savedTitle: string;
  savedBody: string;
  savedFolder: string;
  savedTagsText: string;
};

type PaneState = {
  id: string;
  tabs: string[]; // docKeys
  activeKey: string | null;
  mode: PaneMode;
  focusDim: boolean;
};

type ConflictState = {
  key: string;
  heading: string;
  subtitle: string;
  incomingLabel: string;
  incomingTitle: string;
  incomingBody: string;
  incomingRawFrontmatter: string | null;
  incomingMtimeMs: number | null;
};

function parseTagInput(raw: string): string[] {
  return raw
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

function slugFilename(title: string): string {
  const clean = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${clean.length > 0 ? clean : "draft"}.md`;
}

function draftToBuffer(item: DraftRecord): DocBuffer {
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

export function Writer() {
  const { paint } = useLook();
  const custodes = isCustodesSkin(paint);
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const [searchParams] = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Desk Drafts + Mounted Vaults
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [vaults, setVaults] = useState<MountedVault[]>([]);
  const [activeVaultId, setActiveVaultId] = useState<string>("desk"); // "desk" or vault.id
  const [vaultFiles, setVaultFiles] = useState<Record<string, VaultFileEntry[]>>({});
  const [loadingVault, setLoadingVault] = useState(false);

  // Shared per-docKey buffers
  const [buffers, setBuffers] = useState<Record<string, DocBuffer>>({});
  const buffersRef = useRef<Record<string, DocBuffer>>({});
  buffersRef.current = buffers;

  // Multi-Pane Workspace (1-3 panes)
  const [panes, setPanes] = useState<PaneState[]>([
    { id: "pane-1", tabs: [], activeKey: null, mode: "live", focusDim: false },
  ]);
  const [activePaneId, setActivePaneId] = useState<string>("pane-1");
  const panesRef = useRef(panes);
  panesRef.current = panes;
  const activePaneIdRef = useRef(activePaneId);
  activePaneIdRef.current = activePaneId;

  // Rails & Tabs
  const [isCompact, setIsCompact] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false,
  );
  const [leftOpen, setLeftOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );
  const [rightOpen, setRightOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1280 : true,
  );
  const [leftTab, setLeftTab] = useState<LeftTab>("files");

  useEffect(() => {
    const onResize = () => {
      const compact = window.innerWidth < 1024;
      setIsCompact(compact);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [rightTab, setRightTab] = useState<RightTab>("outline");
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(() => new Set());
  const [pinnedKeys, setPinnedKeys] = useState<string[]>(() => readPinnedDocKeys());
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [propsOpen, setPropsOpen] = useState(false);

  // Full-Text Search
  const [searchQuery, setSearchQuery] = useState("");
  const [vaultSearchHits, setVaultSearchHits] = useState<VaultSearchHit[]>([]);
  const [searchingVault, setSearchingVault] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Quick Switcher (Ctrl+O), Mount Vault modal, Template picker, Push to Board, Delete confirm
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [mountModalOpen, setMountModalOpen] = useState(false);
  const [mountName, setMountName] = useState("");
  const [mountPath, setMountPath] = useState("");
  const [mountReadOnly, setMountReadOnly] = useState(true);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);

  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [pushBoardId, setPushBoardId] = useState<number | null>(null);
  const [pushColumns, setPushColumns] = useState<BoardColumn[]>([]);
  const [pushColumnId, setPushColumnId] = useState<number | null>(null);
  const [pushPickerOpen, setPushPickerOpen] = useState(false);
  const [confirmDeleteDraft, setConfirmDeleteDraft] = useState<DraftRecord | null>(null);

  // Version Snapshots & Prose Comparison (shared for History + Conflicts)
  const [snapshotTick, setSnapshotTick] = useState(0);
  const [previewSnapshot, setPreviewSnapshot] = useState<DocSnapshot | null>(null);
  const [conflictModal, setConflictModal] = useState<ConflictState | null>(null);

  // Vault-wide backlink hits for active vault note
  const [vaultBacklinkHits, setVaultBacklinkHits] = useState<VaultSearchHit[]>([]);

  // Embedded Research Browser Dock
  const [researchOpen, setResearchOpen] = useState(false);
  const [researchUrl, setResearchUrl] = useState("https://en.wikipedia.org");
  const [researchInput, setResearchInput] = useState("https://en.wikipedia.org");
  const [researchMode, setResearchMode] = useState<ResearchBrowserMode | null>(null);
  const researchDockRef = useRef<HTMLDivElement>(null);

  // Editor refs per paneId
  const editorRefs = useRef<Map<string, CodeMirrorEditorHandle | null>>(new Map());
  const saveTimersRef = useRef<Map<string, number>>(new Map());

  const closeQuickSwitcher = useCallback(() => {
    setQuickSwitcherOpen(false);
    setQuickQuery("");
  }, []);
  const closeMountModal = useCallback(() => setMountModalOpen(false), []);

  useDismissLayer("lyceum-quick-switcher", DISMISS_PRIORITY.blockingModal, quickSwitcherOpen, closeQuickSwitcher);
  useDismissLayer("lyceum-mount-vault", DISMISS_PRIORITY.blockingModal, mountModalOpen, closeMountModal);

  const activePane = panes.find((p) => p.id === activePaneId) ?? panes[0];
  const activeKey = activePane?.activeKey ?? null;
  const activeBuffer = activeKey ? buffers[activeKey] ?? null : null;

  // Publish active scope to DeskScopeContext (for AgentDrawer)
  const referencePaneTitle = useMemo(() => {
    const other = panes.find((p) => p.id !== activePaneId && p.activeKey);
    if (!other?.activeKey) {
      return null;
    }
    return buffers[other.activeKey]?.title ?? null;
  }, [panes, activePaneId, buffers]);

  usePublishScope(
    activeBuffer
      ? {
          scopeType: "draft",
          scopeId:
            activeBuffer.ref.kind === "draft"
              ? String(activeBuffer.ref.draftId)
              : activeBuffer.key,
          label: [
            activeBuffer.title.trim() || "Untitled",
            activeBuffer.vaultName
              ? `(${activeBuffer.vaultName}${activeBuffer.readOnly ? " · Read-Only" : ""})`
              : "",
            referencePaneTitle ? `· Reference pane: ${referencePaneTitle}` : "",
          ]
            .filter(Boolean)
            .join(" "),
          dirty: activeBuffer.dirty,
        }
      : null,
  );

  // Save a single buffer immediately (used by debounce, tab close, unmount, checkpoint)
  const flushSaveBuffer = useCallback(
    async (key: string, forceOverwrite = false) => {
      const existingTimer = saveTimersRef.current.get(key);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        saveTimersRef.current.delete(key);
      }
      const buf = buffersRef.current[key];
      if (!buf || !buf.dirty || buf.readOnly) {
        return;
      }
      setBuffers((prev) => {
        const cur = prev[key];
        return cur ? { ...prev, [key]: { ...cur, saving: true } } : prev;
      });
      try {
        if (buf.ref.kind === "draft") {
          const saved = await desk.saveDraftMeta(
            buf.ref.draftId,
            buf.title,
            buf.body,
            buf.folder,
            parseTagInput(buf.tagsText),
          );
          setDrafts((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)]);
          setBuffers((prev) => {
            const cur = prev[key];
            if (!cur) return prev;
            const stillSame =
              cur.title === buf.title &&
              cur.body === buf.body &&
              cur.folder === buf.folder &&
              cur.tagsText === buf.tagsText;
            return {
              ...prev,
              [key]: {
                ...cur,
                saving: false,
                dirty: !stillSame,
                savedTitle: saved.title,
                savedBody: saved.body,
                savedFolder: saved.folder,
                savedTagsText: saved.tags.join(", "),
              },
            };
          });
        } else {
          const fullBody = recombineFrontmatter(buf.rawFrontmatter, buf.body);
          const saved = await desk.vaultWriteNote(
            buf.ref.vaultId,
            buf.ref.relPath,
            fullBody,
            forceOverwrite ? null : buf.mtimeMs,
          );
          setBuffers((prev) => {
            const cur = prev[key];
            if (!cur) return prev;
            const stillSame = cur.body === buf.body;
            return {
              ...prev,
              [key]: {
                ...cur,
                saving: false,
                dirty: !stillSame,
                mtimeMs: saved.mtime_ms,
                savedBody: buf.body,
              },
            };
          });
        }
      } catch (err: unknown) {
        const msg = errorMessage(err);
        setBuffers((prev) => {
          const cur = prev[key];
          return cur ? { ...prev, [key]: { ...cur, saving: false } } : prev;
        });
        if (msg.startsWith("CONFLICT:") && buf.ref.kind === "vault") {
          try {
            const disk = await desk.vaultReadNote(buf.ref.vaultId, buf.ref.relPath);
            const parsed = parseFrontmatter(disk.body);
            setConflictModal({
              key,
              heading: "External Vault File Change",
              subtitle: `"${buf.title}" was modified outside Valdorian Desk.`,
              incomingLabel: "Version on Disk",
              incomingTitle: disk.title,
              incomingBody: parsed.body,
              incomingRawFrontmatter: parsed.rawFrontmatter,
              incomingMtimeMs: disk.mtime_ms,
            });
          } catch (readErr: unknown) {
            setError(errorMessage(readErr));
          }
        } else {
          setError(msg);
          pushToast(msg, "error");
        }
      }
    },
    [pushToast],
  );

  const scheduleSave = useCallback(
    (key: string) => {
      const existing = saveTimersRef.current.get(key);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      const id = window.setTimeout(() => {
        saveTimersRef.current.delete(key);
        void flushSaveBuffer(key);
      }, 450);
      saveTimersRef.current.set(key, id);
    },
    [flushSaveBuffer],
  );

  // Open a document in a target pane (or split into a new pane)
  const openDocument = useCallback(
    async (ref: DocRef, opts?: { split?: boolean; paneId?: string }) => {
      const key = docKey(ref);
      let buffer = buffersRef.current[key];

      if (!buffer) {
        if (ref.kind === "draft") {
          const existing = drafts.find((d) => d.id === ref.draftId);
          const loaded = existing ?? (await desk.getDraft(ref.draftId));
          buffer = draftToBuffer(loaded);
        } else {
          const vault = vaults.find((v) => v.id === ref.vaultId);
          if (!vault) {
            pushToast("Vault is no longer mounted.", "error");
            return;
          }
          const content = await desk.vaultReadNote(ref.vaultId, ref.relPath);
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
        setBuffers((prev) => ({ ...prev, [key]: loadedBuffer }));
      }

      const resolvedBuffer = buffer;
      const defaultMode: PaneMode = resolvedBuffer.readOnly ? "read" : "live";

      if (opts?.split && panesRef.current.length < 3) {
        const newId = `pane-${Date.now()}`;
        setPanes((prev) =>
          prev.length < 3
            ? [
                ...prev,
                { id: newId, tabs: [key], activeKey: key, mode: defaultMode, focusDim: false },
              ]
            : prev,
        );
        setActivePaneId(newId);
      } else {
        const requestedId = opts?.paneId ?? activePaneIdRef.current;
        setPanes((prev) => {
          const targetId = prev.some((p) => p.id === requestedId)
            ? requestedId
            : (prev[0]?.id ?? requestedId);
          return prev.map((pane) => {
            if (pane.id !== targetId) {
              return pane;
            }
            const tabs = pane.tabs.includes(key) ? pane.tabs : [...pane.tabs, key];
            return {
              ...pane,
              tabs,
              activeKey: key,
              mode: resolvedBuffer.readOnly
                ? "read"
                : pane.mode === "read" && !resolvedBuffer.readOnly
                  ? "live"
                  : pane.mode,
            };
          });
        });
      }
    },
    [drafts, vaults, pushToast],
  );

  // Initial load: drafts, vaults, boards
  const loadVaultFiles = useCallback(async (vaultId: string) => {
    setLoadingVault(true);
    try {
      const entries = await desk.vaultListFiles(vaultId);
      setVaultFiles((prev) => ({ ...prev, [vaultId]: entries }));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setLoadingVault(false);
    }
  }, []);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [draftList, mountedVaults, boardList] = await Promise.all([
        desk.listDrafts(""),
        desk.vaultListMounted(),
        desk.listBoards(),
      ]);
      setDrafts(draftList);
      setVaults(mountedVaults);
      setBoards(boardList);
      const firstBoard = boardList[0];
      if (firstBoard) {
        setPushBoardId((cur) => cur ?? firstBoard.id);
      }
      const requestedParam = searchParams.get("draft");
      const requestedId = requestedParam ? Number(requestedParam) : null;
      const chosen =
        (requestedId !== null && Number.isFinite(requestedId)
          ? draftList.find((d) => d.id === requestedId)
          : undefined) ?? draftList[0];
      if (chosen) {
        const buf = draftToBuffer(chosen);
        setBuffers((prev) => ({ ...prev, [buf.key]: prev[buf.key] ?? buf }));
        setPanes((prev) =>
          prev.map((p, idx) =>
            idx === 0 && p.tabs.length === 0 ? { ...p, tabs: [buf.key], activeKey: buf.key } : p,
          ),
        );
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Load vault files when switching to a mounted vault
  useEffect(() => {
    if (activeVaultId !== "desk" && !vaultFiles[activeVaultId]) {
      void loadVaultFiles(activeVaultId);
    }
  }, [activeVaultId, vaultFiles, loadVaultFiles]);

  // Load board columns for Push to Board picker
  useEffect(() => {
    if (pushBoardId === null) {
      setPushColumns([]);
      setPushColumnId(null);
      return;
    }
    let cancelled = false;
    desk
      .listColumns(pushBoardId)
      .then((cols) => {
        if (!cancelled) {
          setPushColumns(cols);
          setPushColumnId(cols[0]?.id ?? null);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pushBoardId]);

  // MCP draft conflict delegation across ALL open draft tabs
  useDraftConflictHandler((changedIds) => {
    void (async () => {
      try {
        const freshList = await desk.listDrafts("");
        setDrafts(freshList);
        for (const id of changedIds) {
          const key = docKey({ kind: "draft", draftId: id });
          const cur = buffersRef.current[key];
          if (!cur) continue;
          const incoming = freshList.find((d) => d.id === id);
          if (!incoming) continue;
          if (cur.dirty && (incoming.body !== cur.body || incoming.title !== cur.title)) {
            setConflictModal({
              key,
              heading: "Agent Updated This Draft",
              subtitle: `Hermes pushed an update to "${incoming.title || "Untitled"}" while you have unsaved edits.`,
              incomingLabel: "Incoming Agent Version",
              incomingTitle: incoming.title,
              incomingBody: incoming.body,
              incomingRawFrontmatter: null,
              incomingMtimeMs: null,
            });
          } else if (!cur.dirty) {
            setBuffers((prev) => ({ ...prev, [key]: draftToBuffer(incoming) }));
          }
        }
      } catch {
        // Ignore silent refresh error
      }
    })();
  });

  useStoreRefresh(() => {
    void desk.listDrafts("").then(setDrafts).catch(() => undefined);
  });

  // Flush dirty buffers & close embedded Research Browser on unmount
  useEffect(() => {
    return () => {
      for (const timerId of saveTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      saveTimersRef.current.clear();
      for (const buf of Object.values(buffersRef.current)) {
        if (!buf.dirty || buf.readOnly) continue;
        if (buf.ref.kind === "draft") {
          void desk
            .saveDraftMeta(buf.ref.draftId, buf.title, buf.body, buf.folder, parseTagInput(buf.tagsText))
            .catch(() => undefined);
        } else {
          const full = recombineFrontmatter(buf.rawFrontmatter, buf.body);
          void desk
            .vaultWriteNote(buf.ref.vaultId, buf.ref.relPath, full, buf.mtimeMs)
            .catch(() => undefined);
        }
      }
      void desk.researchBrowserClose().catch(() => undefined);
    };
  }, []);

  // Open Research Browser helper
  const openResearchUrl = useCallback(
    async (url: string, external?: boolean) => {
      let safeUrl = "";
      try {
        const parsed = new URL(url.trim());
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
        safeUrl = parsed.toString();
      } catch {
        return;
      }
      if (external) {
        if (deskBridge()) {
          try {
            const { openUrl } = await import("@tauri-apps/plugin-opener");
            await openUrl(safeUrl);
            return;
          } catch {
            // fall through
          }
        }
        window.open(safeUrl, "_blank", "noopener,noreferrer");
        return;
      }
      setResearchUrl(safeUrl);
      setResearchInput(safeUrl);
      setResearchOpen(true);
      window.requestAnimationFrame(() => {
        const rect = researchDockRef.current?.getBoundingClientRect();
        const x = rect ? rect.left : 600;
        const y = rect ? rect.top : 100;
        const w = rect && rect.width > 50 ? rect.width : 480;
        const h = rect && rect.height > 50 ? rect.height : 600;
        void desk
          .researchBrowserOpen(url, x, y, w, h)
          .then((mode) => {
            setResearchMode(mode);
            if (mode === "embedded") {
              const hasOverlay = Boolean(
                document.querySelector('[role="dialog"], aside[aria-label="Agent Drawer"]'),
              );
              if (hasOverlay) {
                void desk.researchBrowserSetVisible(false).catch(() => undefined);
              }
            }
          })
          .catch((err: unknown) => pushToast(errorMessage(err), "error"));
      });
    },
    [pushToast],
  );

  // Sync embedded Research Browser bounds & auto-hide during any DOM modal or AgentDrawer
  useEffect(() => {
    if (!researchOpen || researchMode !== "embedded") {
      return;
    }
    const syncBounds = () => {
      const rect = researchDockRef.current?.getBoundingClientRect();
      if (!rect) return;
      void desk
        .researchBrowserBounds(rect.left, rect.top, rect.width, rect.height)
        .catch(() => undefined);
    };
    const checkOverlay = () => {
      const hasOverlay =
        document.querySelector('[role="dialog"], aside[aria-label="Agent Drawer"]') !== null;
      void desk.researchBrowserSetVisible(!hasOverlay).catch(() => undefined);
    };

    syncBounds();
    checkOverlay();
    const ro = new ResizeObserver(syncBounds);
    if (researchDockRef.current) {
      ro.observe(researchDockRef.current);
    }
    const mo = new MutationObserver(checkOverlay);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", syncBounds);

    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", syncBounds);
    };
  }, [researchOpen, researchMode, leftOpen, rightOpen, panes.length]);

  // Listen for live Research Browser URL updates from Rust
  useEffect(() => {
    if (!deskBridge()) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<{ url?: string }>("desk://research-url", (event) => {
          const next = event.payload?.url;
          if (typeof next === "string" && next.length > 0) {
            setResearchUrl(next);
            setResearchInput(next);
          }
        }),
      )
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  // Listen for AgentDrawer co-authoring actions (Insert / Replace / Open Tab / Open Research)
  useEffect(() => {
    const onAction = (rawEvent: Event) => {
      if (!(rawEvent instanceof CustomEvent)) return;
      const action = parseLyceumEditorAction(rawEvent.detail);
      if (!action) return;

      if (action.kind === "open-research") {
        void openResearchUrl(action.url, action.external);
        return;
      }

      if (action.kind === "open-tab") {
        void (async () => {
          try {
            const created = await desk.saveDraftMeta(null, action.title || "Hermes Note", action.text, "", []);
            setDrafts((prev) => [created, ...prev]);
            await openDocument({ kind: "draft", draftId: created.id }, { split: panesRef.current.length < 2 });
            pushToast(`Opened "${created.title}" in new tab.`, "success");
          } catch (err: unknown) {
            pushToast(errorMessage(err), "error");
          }
        })();
        return;
      }

      const curPane = panesRef.current.find((p) => p.id === activePaneIdRef.current) ?? panesRef.current[0];
      const curKey = curPane?.activeKey ?? null;
      const curBuf = curKey ? buffersRef.current[curKey] ?? null : null;

      if (!curPane || !curBuf || curBuf.readOnly) {
        pushToast("Active pane is Read-Only — opening reply in a new draft tab.", "info");
        void (async () => {
          const created = await desk.saveDraftMeta(null, "Hermes Reply", action.text, "", []);
          setDrafts((prev) => [created, ...prev]);
          await openDocument({ kind: "draft", draftId: created.id });
        })();
        return;
      }

      if (curPane.mode === "read") {
        setPanes((prev) =>
          prev.map((p) => (p.id === curPane.id ? { ...p, mode: "live" } : p)),
        );
      }

      // Auto-snapshot before applying agent edit
      saveDocSnapshot(curBuf.key, "Before Hermes insert", curBuf.title, curBuf.body);
      setSnapshotTick((t) => t + 1);

      window.requestAnimationFrame(() => {
        const handle = editorRefs.current.get(curPane.id);
        if (handle) {
          if (action.kind === "replace") {
            handle.replaceSelection(action.text);
          } else {
            handle.insertAtCursor(`\n${action.text}\n`);
          }
        } else {
          setBuffers((prev) => {
            const latest = prev[curBuf.key];
            if (!latest) return prev;
            return {
              ...prev,
              [curBuf.key]: {
                ...latest,
                body: `${latest.body}\n\n${action.text}`,
                dirty: true,
              },
            };
          });
          scheduleSave(curBuf.key);
        }
      });
    };

    window.addEventListener(LYCEUM_EDITOR_ACTION_EVENT, onAction);
    return () => window.removeEventListener(LYCEUM_EDITOR_ACTION_EVENT, onAction);
  }, [openDocument, openResearchUrl, pushToast, scheduleSave]);

  // Global Lyceum shortcuts: Ctrl+O (Quick Switcher) & Ctrl+Shift+F (Full-Text Search)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "o") {
        event.preventDefault();
        setQuickSwitcherOpen(true);
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "f"
      ) {
        event.preventDefault();
        setLeftOpen(true);
        setLeftTab("search");
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Full-text vault search (debounced)
  useEffect(() => {
    if (leftTab !== "search" || activeVaultId === "desk" || searchQuery.trim().length < 2) {
      setVaultSearchHits([]);
      return;
    }
    let cancelled = false;
    setSearchingVault(true);
    const id = window.setTimeout(() => {
      void desk
        .vaultSearchFiles(activeVaultId, searchQuery.trim(), 40)
        .then((hits) => {
          if (!cancelled) setVaultSearchHits(hits);
        })
        .catch(() => {
          if (!cancelled) setVaultSearchHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingVault(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [leftTab, activeVaultId, searchQuery]);

  // Vault-wide backlink lookup for active vault note
  useEffect(() => {
    if (!activeBuffer || activeBuffer.ref.kind !== "vault" || activeBuffer.title.trim().length < 2) {
      setVaultBacklinkHits([]);
      return;
    }
    let cancelled = false;
    const vaultId = activeBuffer.ref.vaultId;
    const relPath = activeBuffer.ref.relPath;
    void desk
      .vaultSearchFiles(vaultId, activeBuffer.title.trim(), 30)
      .then((hits) => {
        if (!cancelled) {
          setVaultBacklinkHits(hits.filter((h) => h.rel_path !== relPath));
        }
      })
      .catch(() => {
        if (!cancelled) setVaultBacklinkHits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBuffer?.key, activeBuffer?.title]);

  // Derived data for tree, tags, outline, backlinks, snapshots, wiki candidates
  const activeVault = vaults.find((v) => v.id === activeVaultId) ?? null;

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of drafts) {
      for (const tag of d.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [drafts]);

  const treeItems: TreeItem[] = useMemo(() => {
    if (activeVaultId === "desk") {
      const filtered = selectedTag
        ? drafts.filter((d) => d.tags.includes(selectedTag))
        : drafts;
      return filtered.map((d) => ({
        key: docKey({ kind: "draft", draftId: d.id }),
        ref: { kind: "draft", draftId: d.id },
        title: d.title.trim() || "Untitled Draft",
        folder: d.folder,
        readOnly: false,
      }));
    }
    const files = vaultFiles[activeVaultId] ?? [];
    const ro = activeVault?.read_only ?? true;
    return files.map((f) => ({
      key: docKey({ kind: "vault", vaultId: activeVaultId, relPath: f.rel_path }),
      ref: { kind: "vault", vaultId: activeVaultId, relPath: f.rel_path },
      title: f.title,
      folder: f.folder,
      readOnly: ro,
    }));
  }, [activeVaultId, drafts, selectedTag, vaultFiles, activeVault]);

  const folderTree = useMemo(() => buildFolderTree(treeItems), [treeItems]);

  const wikiCandidates = useMemo(() => {
    const names = new Set<string>();
    for (const d of drafts) {
      if (d.title.trim()) names.add(d.title.trim());
    }
    for (const files of Object.values(vaultFiles)) {
      for (const f of files) {
        if (f.title.trim()) names.add(f.title.trim());
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [drafts, vaultFiles]);

  const allIndexDocs: IndexDoc[] = useMemo(() => {
    const map = new Map<string, IndexDoc>();
    for (const d of drafts) {
      const k = docKey({ kind: "draft", draftId: d.id });
      const live = buffers[k];
      map.set(k, {
        key: k,
        ref: { kind: "draft", draftId: d.id },
        title: live?.title ?? d.title,
        body: live?.body ?? d.body,
        readOnly: false,
      });
    }
    for (const buf of Object.values(buffers)) {
      if (buf.ref.kind === "vault") {
        map.set(buf.key, {
          key: buf.key,
          ref: buf.ref,
          title: buf.title,
          body: buf.body,
          readOnly: buf.readOnly,
        });
      }
    }
    return Array.from(map.values());
  }, [drafts, buffers]);

  const activeHeadings = useMemo(
    () => (activeBuffer ? extractHeadings(activeBuffer.body) : []),
    [activeBuffer],
  );

  const activeBacklinks = useMemo(() => {
    if (!activeBuffer) return { linked: [], unlinked: [] };
    return computeBacklinks(activeBuffer.title, allIndexDocs, activeBuffer.key);
  }, [activeBuffer, allIndexDocs]);

  const activeSnapshots = useMemo(() => {
    void snapshotTick;
    return activeBuffer ? readDocSnapshots(activeBuffer.key) : [];
  }, [activeBuffer, snapshotTick]);

  const quickItems = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const all: Array<{ key: string; ref: DocRef; title: string; subtitle: string; readOnly: boolean }> =
      drafts.map((d) => ({
        key: docKey({ kind: "draft", draftId: d.id }),
        ref: { kind: "draft", draftId: d.id },
        title: d.title.trim() || "Untitled Draft",
        subtitle: d.folder ? `Desk · ${d.folder}` : "Desk Drafts",
        readOnly: false,
      }));
    for (const v of vaults) {
      for (const f of vaultFiles[v.id] ?? []) {
        all.push({
          key: docKey({ kind: "vault", vaultId: v.id, relPath: f.rel_path }),
          ref: { kind: "vault", vaultId: v.id, relPath: f.rel_path },
          title: f.title,
          subtitle: `${v.name}${v.read_only ? " (RO)" : ""}${f.folder ? ` · ${f.folder}` : ""}`,
          readOnly: v.read_only,
        });
      }
    }
    if (!q) return all.slice(0, 25);
    return all
      .filter((item) => `${item.title} ${item.subtitle}`.toLowerCase().includes(q))
      .slice(0, 25);
  }, [drafts, vaults, vaultFiles, quickQuery]);

  // Actions
  function updateBufferField(
    key: string,
    patch: Partial<Pick<DocBuffer, "title" | "body" | "folder" | "tagsText">>,
  ) {
    setBuffers((prev) => {
      const cur = prev[key];
      if (!cur || cur.readOnly) return prev;
      return { ...prev, [key]: { ...cur, ...patch, dirty: true } };
    });
    scheduleSave(key);
  }

  async function createNewNote(title = "Untitled Draft", body = "") {
    setError(null);
    try {
      if (activeVault && !activeVault.read_only) {
        const rel = slugFilename(title);
        const created = await desk.vaultCreateNote(activeVault.id, rel, body);
        await loadVaultFiles(activeVault.id);
        await openDocument({ kind: "vault", vaultId: activeVault.id, relPath: created.rel_path });
        pushToast(`Created "${created.title}" in ${activeVault.name}.`, "success");
        return;
      }
      const created = await desk.saveDraftMeta(null, title, body, "", []);
      setDrafts((prev) => [created, ...prev]);
      await openDocument({ kind: "draft", draftId: created.id });
    } catch (err: unknown) {
      const msg = errorMessage(err);
      setError(msg);
      pushToast(msg, "error");
    }
  }

  async function openDailyNote() {
    const today = isoDate(new Date());
    const existing = drafts.find((d) => d.title.trim() === today);
    if (existing) {
      await openDocument({ kind: "draft", draftId: existing.id });
      return;
    }
    const dailyTemplate = NOTE_TEMPLATES[0];
    if (!dailyTemplate) {
      await createNewNote(today, `# ${today}\n\n`);
      return;
    }
    const tpl = renderTemplate(dailyTemplate, {
      title: today,
      date: today,
      time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
    });
    await createNewNote(tpl.title, tpl.body);
  }

  async function closeTab(paneId: string, key: string, skipFlush = false) {
    if (!skipFlush && buffersRef.current[key]?.dirty) {
      await flushSaveBuffer(key);
    }
    const next = panesRef.current
      .map((pane) => {
        if (pane.id !== paneId) return pane;
        const remaining = pane.tabs.filter((t) => t !== key);
        const nextActive =
          pane.activeKey === key ? remaining[remaining.length - 1] ?? null : pane.activeKey;
        return { ...pane, tabs: remaining, activeKey: nextActive };
      })
      .filter((pane, idx, arr) => arr.length === 1 || pane.tabs.length > 0 || idx === 0);
    setPanes(next);
    if (!next.some((p) => p.id === activePaneIdRef.current) && next[0]) {
      setActivePaneId(next[0].id);
    }
  }

  function applyPreset(preset: WorkspacePreset) {
    if (preset === "solo") {
      setLeftOpen(false);
      setRightOpen(false);
      setPanes((prev) => {
        const first = prev[0];
        return first ? [{ ...first, focusDim: true }] : prev;
      });
      return;
    }
    if (preset === "research-draft") {
      setLeftOpen(true);
      setRightOpen(false);
      setPanes((prev) => {
        const updated = prev.map((p) => ({ ...p, focusDim: false }));
        if (updated.length < 2) {
          updated.push({
            id: `pane-${Date.now()}`,
            tabs: [],
            activeKey: null,
            mode: "live",
            focusDim: false,
          });
        }
        return updated.slice(0, 2);
      });
      return;
    }
    // wiki-coauthor
    setLeftOpen(true);
    setRightOpen(true);
    setPanes((prev) => {
      const updated = prev.map((p) => ({ ...p, focusDim: false }));
      if (updated.length < 2) {
        updated.push({
          id: `pane-${Date.now()}`,
          tabs: [],
          activeKey: null,
          mode: "live",
          focusDim: false,
        });
      }
      return updated.slice(0, 2);
    });
    openAgentDrawer();
  }

  function togglePin(key: string) {
    const next = pinnedKeys.includes(key)
      ? pinnedKeys.filter((k) => k !== key)
      : [key, ...pinnedKeys];
    setPinnedKeys(next);
    writePinnedDocKeys(next);
  }

  async function handleMountVault(event: FormEvent) {
    event.preventDefault();
    if (!mountPath.trim()) return;
    try {
      const mounted = await desk.vaultMount(mountName.trim(), mountPath.trim(), mountReadOnly);
      setVaults((prev) => [...prev.filter((v) => v.id !== mounted.id), mounted]);
      setActiveVaultId(mounted.id);
      setMountModalOpen(false);
      setMountName("");
      setMountPath("");
      pushToast(`Mounted "${mounted.name}" (${mounted.read_only ? "Read-Only" : "Read-Write"}).`, "success");
      await loadVaultFiles(mounted.id);
    } catch (err: unknown) {
      pushToast(errorMessage(err), "error");
    }
  }

  async function pickVaultFolder() {
    if (!deskBridge()) {
      pushToast("Folder picker requires the desktop app.", "info");
      return;
    }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const chosen = await open({ directory: true, multiple: false, title: "Select Obsidian Vault Folder" });
      if (typeof chosen === "string") {
        setMountPath(chosen);
        if (!mountName.trim()) {
          const leaf = chosen.split(/[\\/]/).filter(Boolean).pop() ?? "Vault";
          setMountName(leaf);
        }
      }
    } catch (err: unknown) {
      pushToast(errorMessage(err), "error");
    }
  }

  async function handleWikiLinkClick(target: string, event?: MouseEvent) {
    const lower = target.trim().toLowerCase();
    const split = event?.ctrlKey || event?.metaKey;
    const matchedDraft = drafts.find((d) => d.title.trim().toLowerCase() === lower);
    if (matchedDraft) {
      await openDocument({ kind: "draft", draftId: matchedDraft.id }, { split });
      return;
    }
    for (const v of vaults) {
      const matchFile = (vaultFiles[v.id] ?? []).find((f) => f.title.toLowerCase() === lower);
      if (matchFile) {
        await openDocument({ kind: "vault", vaultId: v.id, relPath: matchFile.rel_path }, { split });
        return;
      }
    }
    pushToast(`No note named "${target}" yet — click New Draft to create it.`, "info");
  }

  async function handleSelectionAction(
    paneId: string,
    buf: DocBuffer,
    action: "explain" | "tighten" | "expand" | "quote" | "focus",
    selectionText: string,
    surrounding: string,
  ) {
    if (!selectionText) return;
    if (action === "focus") {
      try {
        await desk.addFocusLine(selectionText.slice(0, 180));
        emitFocusChanged();
        pushToast("Added selection to Focus.", "success");
      } catch (err: unknown) {
        pushToast(errorMessage(err), "error");
      }
      return;
    }
    if (action === "quote") {
      const quoteBlock = `\n> ${selectionText.replace(/\n/g, "\n> ")}\n> — [[${buf.title}]]\n`;
      const otherWritablePane = panes.find(
        (p) => p.id !== paneId && p.activeKey && !buffers[p.activeKey]?.readOnly,
      );
      if (otherWritablePane?.activeKey) {
        const handle = editorRefs.current.get(otherWritablePane.id);
        if (handle) {
          handle.insertAtCursor(quoteBlock);
        } else {
          const targetBuf = buffers[otherWritablePane.activeKey];
          if (targetBuf) {
            updateBufferField(targetBuf.key, { body: `${targetBuf.body}${quoteBlock}` });
          }
        }
        pushToast("Quoted into writing pane.", "success");
      } else {
        await createNewNote(`Notes on ${buf.title}`, quoteBlock.trimStart());
      }
      return;
    }
    const verb =
      action === "explain"
        ? "Explain this passage clearly and connect it to my knowledge base:"
        : action === "tighten"
          ? "Tighten and sharpen this passage while preserving my voice:"
          : "Expand this passage with deeper reasoning and examples:";
    openAgentDrawer(
      `From "${buf.title}":\n\n> ${selectionText}\n\nSurrounding context:\n${surrounding}\n\n${verb}`,
    );
  }

  function renderFolderNode(node: FolderNode, depth = 0) {
    return (
      <div key={node.path || "root"}>
        {node.children.map((child) => {
          const collapsed = collapsedFolders.has(child.path);
          return (
            <div key={child.path}>
              <button
                type="button"
                onClick={() =>
                  setCollapsedFolders((prev) => {
                    const next = new Set(prev);
                    if (next.has(child.path)) next.delete(child.path);
                    else next.add(child.path);
                    return next;
                  })
                }
                style={{ paddingLeft: `${depth * 10 + 6}px` }}
                className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs font-medium text-muted-foreground hover:bg-accent/40 hover:text-foreground"
              >
                {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                {collapsed ? <Folder size={12} /> : <FolderOpen size={12} />}
                <span className="truncate">{child.name}</span>
              </button>
              {!collapsed ? renderFolderNode(child, depth + 1) : null}
            </div>
          );
        })}
        {node.items.map((item) => {
          const isActive = item.key === activeKey;
          const isPinned = pinnedKeys.includes(item.key);
          const itemRef = item.ref;
          const draftObj =
            itemRef.kind === "draft" ? drafts.find((d) => d.id === itemRef.draftId) : undefined;
          return (
            <div
              key={item.key}
              style={{ paddingLeft: `${depth * 10 + 8}px` }}
              className={`group flex items-center justify-between gap-1 rounded px-1.5 py-1 text-xs ${
                isActive ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/40"
              }`}
            >
              <button
                type="button"
                onClick={(event) =>
                  void openDocument(item.ref, { split: event.ctrlKey || event.metaKey })
                }
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <FileText size={12} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{item.title}</span>
              </button>
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100">
                <button
                  type="button"
                  aria-label={isPinned ? `Unpin ${item.title}` : `Pin ${item.title}`}
                  onClick={() => togglePin(item.key)}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  {isPinned ? <PinOff size={11} /> : <Pin size={11} />}
                </button>
                {draftObj ? (
                  <button
                    type="button"
                    aria-label={`Delete ${item.title}`}
                    onClick={() => setConfirmDeleteDraft(draftObj)}
                    className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 size={11} />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  const lyceumLabel = wornName("Lyceum", "writing-desk", paint);

  return (
    <main className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Studio Bar */}
      <div
        className={`relative flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/85 px-3 py-2 text-xs ${
          custodes ? "custodes-framed" : ""
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="Toggle left sidebar"
            aria-pressed={leftOpen}
            onClick={() => setLeftOpen((v) => !v)}
            className="rounded border border-border bg-background p-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PanelLeft size={13} aria-hidden="true" />
          </button>
          <span className={`font-semibold ${custodes ? "custodes-masthead text-sm" : ""}`}>
            {lyceumLabel}
          </span>
          <div className="hidden items-center gap-1 pl-2 sm:inline-flex" role="group" aria-label="Workspace presets">
            <button
              type="button"
              onClick={() => applyPreset("solo")}
              className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
            >
              Solo Deep Write
            </button>
            <button
              type="button"
              onClick={() => applyPreset("research-draft")}
              className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
            >
              Research + Draft
            </button>
            <button
              type="button"
              onClick={() => applyPreset("wiki-coauthor")}
              className="rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
            >
              Wiki + Co-Author
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setQuickSwitcherOpen(true)}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent"
          >
            <Search size={12} aria-hidden="true" />
            <span>Quick Switch</span>
            <kbd className="hidden rounded border border-border px-1 font-mono text-[10px] text-muted-foreground md:inline">
              Ctrl+O
            </kbd>
          </button>
          <button
            type="button"
            onClick={() => void openDailyNote()}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent"
          >
            <CalendarDays size={12} aria-hidden="true" />
            Daily Note
          </button>
          <button
            type="button"
            disabled={panes.length >= 3}
            onClick={() =>
              setPanes((prev) =>
                prev.length >= 3
                  ? prev
                  : [
                      ...prev,
                      {
                        id: `pane-${Date.now()}`,
                        tabs: [],
                        activeKey: null,
                        mode: "live",
                        focusDim: false,
                      },
                    ],
              )
            }
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 hover:bg-accent disabled:opacity-40"
          >
            <Columns2 size={12} aria-hidden="true" />
            Split ({panes.length}/3)
          </button>
          <button
            type="button"
            aria-pressed={researchOpen}
            onClick={() => {
              if (researchOpen) {
                setResearchOpen(false);
                setResearchMode(null);
                void desk.researchBrowserClose().catch(() => undefined);
              } else {
                void openResearchUrl(researchUrl);
              }
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
              researchOpen
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:bg-accent"
            }`}
          >
            <Globe size={12} aria-hidden="true" />
            Research
          </button>
          <button
            type="button"
            aria-label="Toggle right inspector"
            aria-pressed={rightOpen}
            onClick={() => setRightOpen((v) => !v)}
            className="rounded border border-border bg-background p-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PanelRight size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
        >
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setError(null)}>
            <X size={12} />
          </button>
        </div>
      ) : null}

      {/* Main 3-Zone Studio Body */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Left Sidebar: Vaults · Tree · Search · Tags */}
        {leftOpen ? (
          <aside
            className={`flex w-64 max-w-[85vw] shrink-0 flex-col border-r border-border bg-card ${
              isCompact ? "absolute inset-y-0 left-0 z-20 shadow-xl" : "relative bg-card/75"
            }`}
            aria-label="Vaults and files"
          >
            <FactionCorners paint={paint} />
            {/* Vault Switcher */}
            <div className="space-y-1.5 border-b border-border p-2 text-xs">
              <div className="flex items-center gap-1">
                <select
                  aria-label="Active vault"
                  value={activeVaultId}
                  onChange={(event) => {
                    setActiveVaultId(event.target.value);
                    setSelectedTag(null);
                  }}
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs font-medium"
                >
                  <option value="desk">Desk Drafts (SQLite)</option>
                  {vaults.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} {v.read_only ? "[RO]" : "[RW]"}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  title="Mount local Obsidian vault"
                  aria-label="Mount local Obsidian vault"
                  onClick={() => setMountModalOpen(true)}
                  className="rounded border border-border bg-background p-1.5 hover:bg-accent"
                >
                  <FolderPlus size={13} aria-hidden="true" />
                </button>
              </div>
              {activeVault ? (
                <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
                  <button
                    type="button"
                    onClick={() =>
                      void desk
                        .vaultSetReadOnly(activeVault.id, !activeVault.read_only)
                        .then((updated) => {
                          setVaults((prev) =>
                            prev.map((v) => (v.id === updated.id ? updated : v)),
                          );
                          const affectedKeys = new Set<string>();
                          setBuffers((prev) => {
                            let changed = false;
                            const next: Record<string, DocBuffer> = {};
                            for (const [k, b] of Object.entries(prev)) {
                              if (b.ref.kind === "vault" && b.ref.vaultId === updated.id) {
                                affectedKeys.add(k);
                                next[k] = { ...b, readOnly: updated.read_only };
                                changed = true;
                              } else {
                                next[k] = b;
                              }
                            }
                            return changed ? next : prev;
                          });
                          if (updated.read_only) {
                            setPanes((prev) =>
                              prev.map((p) =>
                                p.activeKey && affectedKeys.has(p.activeKey)
                                  ? { ...p, mode: "read" }
                                  : p,
                              ),
                            );
                          }
                          pushToast(
                            `${updated.name} is now ${updated.read_only ? "Read-Only" : "Read-Write"}.`,
                            "info",
                          );
                        })
                        .catch((err: unknown) => pushToast(errorMessage(err), "error"))
                    }
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 hover:bg-accent"
                  >
                    {activeVault.read_only ? <Lock size={10} /> : <Unlock size={10} />}
                    {activeVault.read_only ? "Read-Only" : "Read-Write"}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Refresh vault"
                      onClick={() => void loadVaultFiles(activeVault.id)}
                      className="rounded p-1 hover:bg-accent"
                    >
                      <RefreshCw size={11} className={loadingVault ? "animate-spin" : undefined} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Unmount ${activeVault.name}`}
                      onClick={() => {
                        void (async () => {
                          const unmountId = activeVault.id;
                          const unmountKeys: string[] = [];
                          for (const buf of Object.values(buffersRef.current)) {
                            if (buf.ref.kind === "vault" && buf.ref.vaultId === unmountId) {
                              unmountKeys.push(buf.key);
                              if (buf.dirty) {
                                await flushSaveBuffer(buf.key);
                              }
                            }
                          }
                          const remaining = await desk.vaultUnmount(unmountId);
                          setVaults(remaining);
                          setActiveVaultId("desk");
                          if (unmountKeys.length > 0) {
                            const keySet = new Set(unmountKeys);
                            setBuffers((prev) => {
                              const next: Record<string, DocBuffer> = {};
                              for (const [k, b] of Object.entries(prev)) {
                                if (!keySet.has(k)) next[k] = b;
                              }
                              return next;
                            });
                            const nextPanes = panesRef.current
                              .map((p) => {
                                const remainingTabs = p.tabs.filter((t) => !keySet.has(t));
                                const nextActive =
                                  p.activeKey && keySet.has(p.activeKey)
                                    ? (remainingTabs[remainingTabs.length - 1] ?? null)
                                    : p.activeKey;
                                return { ...p, tabs: remainingTabs, activeKey: nextActive };
                              })
                              .filter((p, idx, arr) => arr.length === 1 || p.tabs.length > 0 || idx === 0);
                            setPanes(nextPanes);
                            if (!nextPanes.some((p) => p.id === activePaneIdRef.current) && nextPanes[0]) {
                              setActivePaneId(nextPanes[0].id);
                            }
                          }
                          pushToast(`Unmounted "${activeVault.name}".`, "info");
                        })();
                      }}
                      className="rounded px-1.5 py-0.5 text-destructive hover:bg-destructive/10"
                    >
                      Unmount
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Left Sidebar Mode Tabs */}
              <div className="grid grid-cols-3 gap-1 pt-0.5" role="tablist">
                {(
                  [
                    { id: "files", label: "Files" },
                    { id: "search", label: "Search" },
                    { id: "tags", label: "Tags" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={leftTab === tab.id}
                    onClick={() => setLeftTab(tab.id)}
                    className={`rounded px-2 py-1 text-center text-[11px] font-medium ${
                      leftTab === tab.id
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/40"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Left Sidebar Content */}
            <div className="min-h-0 flex-1 overflow-y-auto p-2 text-xs">
              {leftTab === "files" ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={activeVault?.read_only === true}
                      onClick={() => void createNewNote()}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
                    >
                      <FilePlus2 size={12} aria-hidden="true" />
                      New Note
                    </button>
                    <button
                      type="button"
                      disabled={activeVault?.read_only === true}
                      onClick={() => setTemplateMenuOpen((v) => !v)}
                      className="rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-40"
                    >
                      Template
                    </button>
                  </div>

                  {templateMenuOpen ? (
                    <div className="space-y-1 rounded border border-border bg-background p-1.5">
                      {NOTE_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setTemplateMenuOpen(false);
                            const rendered = renderTemplate(tpl, {
                              title: "Untitled",
                              date: isoDate(new Date()),
                              time: new Date().toLocaleTimeString("en-US", {
                                hour: "2-digit",
                                minute: "2-digit",
                              }),
                            });
                            void createNewNote(rendered.title, rendered.body);
                          }}
                          className="flex w-full rounded px-2 py-1 text-left text-[11px] hover:bg-accent"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {/* Pinned Docs */}
                  {pinnedKeys.length > 0 ? (
                    <div className="space-y-0.5">
                      <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Pinned
                      </div>
                      {treeItems
                        .filter((item) => pinnedKeys.includes(item.key))
                        .map((item) => (
                          <button
                            key={`pin-${item.key}`}
                            type="button"
                            onClick={() => void openDocument(item.ref)}
                            className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-accent/50"
                          >
                            <Pin size={11} className="shrink-0 text-primary" aria-hidden="true" />
                            <span className="truncate">{item.title}</span>
                          </button>
                        ))}
                    </div>
                  ) : null}

                  {/* Folder Tree */}
                  {loading ? (
                    <div className="space-y-2">
                      <Skeleton className="h-5 w-full" />
                      <Skeleton className="h-5 w-4/5" />
                      <Skeleton className="h-5 w-3/4" />
                    </div>
                  ) : treeItems.length === 0 ? (
                    <p className="px-1 text-muted-foreground">No notes in this view yet.</p>
                  ) : (
                    renderFolderNode(folderTree)
                  )}
                </div>
              ) : null}

              {leftTab === "search" ? (
                <div className="space-y-2">
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Full-text search… (Ctrl+Shift+F)"
                    aria-label="Full-text search across notes"
                    className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                  />
                  {searchQuery.trim().length < 2 ? (
                    <p className="text-muted-foreground">Type at least 2 characters to search.</p>
                  ) : activeVaultId === "desk" ? (
                    <ul className="space-y-1">
                      {drafts
                        .filter((d) =>
                          `${d.title} ${d.body} ${d.folder} ${d.tags.join(" ")}`
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                        )
                        .map((d) => (
                          <li key={d.id}>
                            <button
                              type="button"
                              onClick={() => void openDocument({ kind: "draft", draftId: d.id })}
                              className="w-full rounded border border-border/60 bg-background/60 p-2 text-left hover:bg-accent/50"
                            >
                              <div className="truncate font-medium">{d.title || "Untitled"}</div>
                              <div className="line-clamp-2 text-[11px] text-muted-foreground">
                                {d.body.slice(0, 120)}
                              </div>
                            </button>
                          </li>
                        ))}
                    </ul>
                  ) : searchingVault ? (
                    <p className="text-muted-foreground">Searching vault…</p>
                  ) : vaultSearchHits.length === 0 ? (
                    <p className="text-muted-foreground">No matches found.</p>
                  ) : (
                    <ul className="space-y-1">
                      {vaultSearchHits.map((hit) => (
                        <li key={`${hit.rel_path}:${hit.line}`}>
                          <button
                            type="button"
                            onClick={() =>
                              void openDocument({
                                kind: "vault",
                                vaultId: activeVaultId,
                                relPath: hit.rel_path,
                              })
                            }
                            className="w-full rounded border border-border/60 bg-background/60 p-2 text-left hover:bg-accent/50"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-medium">{hit.title}</span>
                              <span className="shrink-0 text-[10px] text-muted-foreground">
                                L{hit.line}
                              </span>
                            </div>
                            <div className="line-clamp-2 text-[11px] text-muted-foreground">
                              {hit.snippet}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              {leftTab === "tags" ? (
                <div className="space-y-2">
                  {selectedTag ? (
                    <button
                      type="button"
                      onClick={() => setSelectedTag(null)}
                      className="text-[11px] text-primary hover:underline"
                    >
                      Clear tag filter (#{selectedTag})
                    </button>
                  ) : null}
                  {allTags.length === 0 ? (
                    <p className="text-muted-foreground">No tags on Desk Drafts yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {allTags.map(([tag, count]) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            setActiveVaultId("desk");
                            setSelectedTag(tag);
                            setLeftTab("files");
                          }}
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent"
                        >
                          <Hash size={10} aria-hidden="true" />
                          <span>{tag}</span>
                          <span className="text-muted-foreground">({count})</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        ) : null}

        {/* Center Multi-Pane Tabbed Workspace */}
        <div className="flex min-w-0 flex-1 overflow-hidden">
          {(isCompact
            ? panes.filter((p) => p.id === activePaneId).length > 0
              ? panes.filter((p) => p.id === activePaneId)
              : panes.slice(0, 1)
            : panes
          ).map((pane, paneIndex) => {
            const buf = pane.activeKey ? buffers[pane.activeKey] ?? null : null;
            const isActivePane = pane.id === activePaneId;
            const stats = buf ? computeWritingStats(buf.body) : null;

            return (
              <section
                key={pane.id}
                onMouseDown={() => setActivePaneId(pane.id)}
                className={`flex min-w-0 flex-1 flex-col overflow-hidden ${
                  paneIndex > 0 ? "border-l border-border" : ""
                } ${isActivePane ? "" : "opacity-95"}`}
                aria-label={`Document pane ${paneIndex + 1}`}
              >
                {/* Pane Tab Strip */}
                <div className="flex items-center justify-between gap-1 border-b border-border bg-card/50 px-2 py-1 text-xs">
                  <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                    {pane.tabs.map((tabKey) => {
                      const tabBuf = buffers[tabKey];
                      const active = tabKey === pane.activeKey;
                      return (
                        <div
                          key={tabKey}
                          className={`flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 ${
                            active
                              ? "border-primary/60 bg-background font-medium text-foreground"
                              : "border-transparent text-muted-foreground hover:bg-accent/40"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setPanes((prev) =>
                                prev.map((p) =>
                                  p.id === pane.id ? { ...p, activeKey: tabKey } : p,
                                ),
                              )
                            }
                            className="flex max-w-36 items-center gap-1 truncate"
                          >
                            {tabBuf?.readOnly ? <Lock size={10} aria-hidden="true" /> : null}
                            <span className="truncate">
                              {tabBuf?.title.trim() || "Untitled"}
                            </span>
                            {tabBuf?.dirty ? (
                              <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-label="Unsaved" />
                            ) : null}
                          </button>
                          <button
                            type="button"
                            aria-label={`Close tab ${tabBuf?.title || "Untitled"}`}
                            onClick={() => void closeTab(pane.id, tabKey)}
                            className="rounded p-0.5 hover:bg-accent"
                          >
                            <X size={10} aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {panes.length > 1 ? (
                    <button
                      type="button"
                      aria-label="Close split pane"
                      onClick={() => {
                        const remaining = panesRef.current.filter((p) => p.id !== pane.id);
                        setPanes(remaining);
                        if (pane.id === activePaneIdRef.current && remaining[0]) {
                          setActivePaneId(remaining[0].id);
                        }
                      }}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <X size={12} />
                    </button>
                  ) : null}
                </div>

                {!buf ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                    <BookOpen size={24} className="opacity-40" aria-hidden="true" />
                    <p>The page is blank.</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void createNewNote()}
                        className="rounded bg-primary px-3 py-1 font-medium text-primary-foreground"
                      >
                        New Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickSwitcherOpen(true)}
                        className="rounded border border-border bg-background px-3 py-1 hover:bg-accent"
                      >
                        Quick Switch (Ctrl+O)
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Pane Document Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/30 px-4 py-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {buf.ref.kind === "draft" ? (
                          <input
                            value={buf.title}
                            onChange={(event) =>
                              updateBufferField(buf.key, { title: event.target.value })
                            }
                            aria-label="Draft title"
                            placeholder="Untitled Draft"
                            className={`min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none ${
                              custodes ? "custodes-masthead" : ""
                            }`}
                          />
                        ) : (
                          <h1
                            className={`truncate text-lg font-semibold ${
                              custodes ? "custodes-masthead" : ""
                            }`}
                          >
                            {buf.title}
                          </h1>
                        )}
                        {buf.readOnly ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--desk-cloth-ink)]">
                            <Lock size={10} aria-hidden="true" />
                            Read-Only
                          </span>
                        ) : null}
                      </div>

                      {/* Mode & Action Controls */}
                      <div className="flex flex-wrap items-center gap-1 text-[11px]">
                        <div className="inline-flex rounded border border-border bg-background p-0.5">
                          {(
                            [
                              { id: "live", label: "Live", icon: Sparkles },
                              { id: "read", label: "Read", icon: Eye },
                              { id: "source", label: "Source", icon: Code2 },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              disabled={buf.readOnly && m.id !== "read" && m.id !== "source"}
                              aria-pressed={pane.mode === m.id}
                              onClick={() =>
                                setPanes((prev) =>
                                  prev.map((p) => (p.id === pane.id ? { ...p, mode: m.id } : p)),
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                                pane.mode === m.id
                                  ? "bg-accent font-medium text-accent-foreground"
                                  : "text-muted-foreground hover:text-foreground"
                              } disabled:opacity-35`}
                            >
                              <m.icon size={11} aria-hidden="true" />
                              {m.label}
                            </button>
                          ))}
                        </div>

                        {pane.mode !== "read" ? (
                          <button
                            type="button"
                            aria-pressed={pane.focusDim}
                            onClick={() =>
                              setPanes((prev) =>
                                prev.map((p) =>
                                  p.id === pane.id ? { ...p, focusDim: !p.focusDim } : p,
                                ),
                              )
                            }
                            className={`rounded border px-1.5 py-0.5 ${
                              pane.focusDim
                                ? "border-primary bg-accent text-accent-foreground"
                                : "border-border bg-background text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            Dim
                          </button>
                        ) : null}

                        <button
                          type="button"
                          title="Save version checkpoint"
                          aria-label="Save version checkpoint"
                          onClick={() => {
                            saveDocSnapshot(buf.key, "Manual checkpoint", buf.title, buf.body);
                            setSnapshotTick((t) => t + 1);
                            pushToast("Saved version checkpoint.", "success");
                          }}
                          className="rounded border border-border bg-background p-1 hover:bg-accent"
                        >
                          <Save size={12} aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          title="Copy clean Markdown (strips frontmatter & wiki-links)"
                          aria-label="Copy clean Markdown"
                          onClick={() => {
                            const clean = stripForCleanMarkdown(
                              recombineFrontmatter(buf.rawFrontmatter, buf.body),
                            );
                            void navigator.clipboard
                              .writeText(clean)
                              .then(() => pushToast("Copied clean Markdown.", "success"))
                              .catch(() => pushToast("Clipboard unavailable.", "error"));
                          }}
                          className="rounded border border-border bg-background p-1 hover:bg-accent"
                        >
                          <Copy size={12} aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          title="Export .md"
                          aria-label="Export Markdown file"
                          onClick={() => {
                            void (async () => {
                              const content =
                                buf.title.trim().length > 0
                                  ? `# ${buf.title.trim()}\n\n${buf.body}`
                                  : buf.body;
                              const filename = slugFilename(buf.title);
                              if (deskBridge()) {
                                const { save } = await import("@tauri-apps/plugin-dialog");
                                const target = await save({
                                  defaultPath: filename,
                                  filters: [{ name: "Markdown", extensions: ["md"] }],
                                });
                                if (target) {
                                  await desk.exportDraftMarkdown(target, content);
                                  pushToast(`Exported ${filename}.`, "success");
                                }
                              } else {
                                const blob = new Blob([content], {
                                  type: "text/markdown;charset=utf-8",
                                });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement("a");
                                a.href = url;
                                a.download = filename;
                                a.click();
                                URL.revokeObjectURL(url);
                                pushToast(`Downloaded ${filename}.`, "success");
                              }
                            })();
                          }}
                          className="rounded border border-border bg-background p-1 hover:bg-accent"
                        >
                          <Download size={12} aria-hidden="true" />
                        </button>

                        {buf.ref.kind === "draft" && boards.length > 0 ? (
                          <button
                            type="button"
                            title="Push draft to Board"
                            aria-label="Push draft to Board"
                            onClick={() => setPushPickerOpen((v) => !v)}
                            className="rounded border border-border bg-background p-1 hover:bg-accent"
                          >
                            <Send size={12} aria-hidden="true" />
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() =>
                            openAgentDrawer(
                              `Lyceum note "${buf.title || "Untitled"}":\n\n${buf.body.slice(0, 900)}${buf.body.length > 900 ? "…" : ""}\n\nPlease review or help me work on this.`,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
                        >
                          <Bot size={12} aria-hidden="true" />
                          Hermes
                        </button>
                      </div>
                    </div>

                    {/* Push to Board inline bar (Desk Drafts) */}
                    {pushPickerOpen && isActivePane && buf.ref.kind === "draft" ? (
                      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2 text-xs">
                        <span>Push to Board:</span>
                        <select
                          aria-label="Target board"
                          value={pushBoardId ?? ""}
                          onChange={(e) => setPushBoardId(Number(e.target.value))}
                          className="rounded border border-border bg-background px-2 py-1"
                        >
                          {boards.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Target column"
                          value={pushColumnId ?? ""}
                          onChange={(e) => setPushColumnId(Number(e.target.value))}
                          className="rounded border border-border bg-background px-2 py-1"
                        >
                          {pushColumns.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            void (async () => {
                              if (pushBoardId === null || pushColumnId === null || buf.ref.kind !== "draft") return;
                              await flushSaveBuffer(buf.key);
                              const card = await desk.pushDraftToBoardColumn(
                                buf.ref.draftId,
                                pushBoardId,
                                pushColumnId,
                                true,
                              );
                              setPushPickerOpen(false);
                              pushToast(`Pushed "${card.title}" to ${card.board_name}.`, "success");
                            })();
                          }}
                          className="rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground"
                        >
                          Create Card
                        </button>
                        <button
                          type="button"
                          onClick={() => setPushPickerOpen(false)}
                          className="rounded border border-border px-2 py-1 hover:bg-accent"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : null}

                    {/* Collapsible Properties Strip (SQLite Folder/Tags for Drafts; YAML for Vaults) */}
                    {buf.ref.kind === "draft" || buf.properties.length > 0 ? (
                      <div className="border-b border-border/60 bg-card/20 px-4 py-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setPropsOpen((v) => !v)}
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          {propsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                          <span>
                            Properties
                            {buf.properties.length > 0 ? ` (${buf.properties.length})` : ""}
                          </span>
                        </button>
                        {propsOpen ? (
                          buf.ref.kind === "draft" ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 pb-1">
                              <input
                                value={buf.folder}
                                onChange={(e) =>
                                  updateBufferField(buf.key, { folder: e.target.value })
                                }
                                placeholder="Folder (e.g. Research/Notes)"
                                aria-label="Draft folder"
                                className="w-44 rounded border border-border bg-background px-2 py-0.5 text-xs"
                              />
                              <input
                                value={buf.tagsText}
                                onChange={(e) =>
                                  updateBufferField(buf.key, { tagsText: e.target.value })
                                }
                                placeholder="Tags (comma-separated)"
                                aria-label="Draft tags"
                                className="min-w-48 flex-1 rounded border border-border bg-background px-2 py-0.5 text-xs"
                              />
                            </div>
                          ) : (
                            <div className="mt-1.5 flex flex-wrap gap-1.5 pb-1">
                              {buf.properties.map((prop) => (
                                <span
                                  key={prop.key}
                                  className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                                >
                                  <strong className="text-muted-foreground">{prop.key}:</strong>{" "}
                                  {prop.value}
                                </span>
                              ))}
                            </div>
                          )
                        ) : null}
                      </div>
                    ) : null}

                    {/* Main Editor or Reading Surface */}
                    {pane.mode === "read" ? (
                      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                        <div className="mx-auto max-w-[74ch]">
                          <Markdown
                            source={buf.body}
                            onLanguage={
                              buf.readOnly
                                ? undefined
                                : (lineIdx, lang) =>
                                    updateBufferField(buf.key, {
                                      body: setFenceLanguage(buf.body, lineIdx, lang),
                                    })
                            }
                            onToggleCheckbox={
                              buf.readOnly
                                ? undefined
                                : (lineIdx, checked) => {
                                    const lines = buf.body.replace(/\r\n/g, "\n").split("\n");
                                    const cur = lines[lineIdx];
                                    if (!cur) return;
                                    lines[lineIdx] = cur.replace(
                                      /^([-*]\s+\[)[ xX](\])/,
                                      `$1${checked ? "x" : " "}$2`,
                                    );
                                    updateBufferField(buf.key, { body: lines.join("\n") });
                                  }
                            }
                            onWikiLinkClick={(target, event) =>
                              void handleWikiLinkClick(target, event)
                            }
                            onLinkClick={(href, event) => {
                              event.preventDefault();
                              void openResearchUrl(href, event.shiftKey);
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <CodeMirrorEditor
                        ref={(inst) => {
                          editorRefs.current.set(pane.id, inst);
                        }}
                        paneId={pane.id}
                        docKey={buf.key}
                        value={buf.body}
                        livePreview={pane.mode === "live"}
                        focusDim={pane.focusDim}
                        readOnly={buf.readOnly}
                        wikiCandidates={wikiCandidates}
                        onChange={(nextBody) => updateBufferField(buf.key, { body: nextBody })}
                        onSelectionAction={(action, selText, surrounding) =>
                          void handleSelectionAction(pane.id, buf, action, selText, surrounding)
                        }
                      />
                    )}

                    {/* Quiet Pane Footer */}
                    <footer className="flex items-center justify-between gap-2 border-t border-border/70 bg-card/30 px-4 py-1 text-[11px] text-muted-foreground">
                      <span>
                        {stats ? `${stats.words} words · ${stats.readingMinutes} min read` : ""}
                      </span>
                      <span>
                        {buf.readOnly
                          ? `${buf.vaultName ?? "Vault"} · Read-Only`
                          : buf.saving
                            ? "Saving…"
                            : buf.dirty
                              ? "Unsaved changes"
                              : "Saved"}
                      </span>
                    </footer>
                  </>
                )}
              </section>
            );
          })}

          {/* Embedded Research Browser Dock Panel */}
          {researchOpen ? (
            <section
              className={`flex shrink-0 flex-col border-l border-border bg-card ${
                isCompact ? "absolute inset-0 z-20 w-full" : "w-[420px] max-w-[45vw]"
              }`}
              aria-label="Research Browser"
            >
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void openResearchUrl(researchInput.trim());
                }}
                className="flex items-center gap-1 border-b border-border p-1.5 text-xs"
              >
                <input
                  value={researchInput}
                  onChange={(e) => setResearchInput(e.target.value)}
                  aria-label="Research URL"
                  placeholder="https://..."
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  className="rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground"
                >
                  Go
                </button>
                <button
                  type="button"
                  title="Cite link in active draft"
                  onClick={() => {
                    const citation = `[${researchUrl}](${researchUrl})`;
                    if (activePane && activeBuffer && !activeBuffer.readOnly) {
                      const handle = editorRefs.current.get(activePane.id);
                      if (handle) handle.insertAtCursor(citation);
                      else updateBufferField(activeBuffer.key, { body: `${activeBuffer.body}\n${citation}` });
                      pushToast("Inserted citation link.", "success");
                    } else {
                      void createNewNote("Research Citation", citation);
                    }
                  }}
                  className="rounded border border-border bg-background px-1.5 py-1 text-[11px] hover:bg-accent"
                >
                  Cite
                </button>
                <button
                  type="button"
                  title="Open in system browser"
                  aria-label="Open in system browser"
                  onClick={() => void openResearchUrl(researchUrl, true)}
                  className="rounded border border-border bg-background p-1 hover:bg-accent"
                >
                  <ExternalLink size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Close Research Browser"
                  onClick={() => {
                    setResearchOpen(false);
                    setResearchMode(null);
                    void desk.researchBrowserClose().catch(() => undefined);
                  }}
                  className="rounded p-1 hover:bg-accent"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </form>
              {researchMode === "window" ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center text-xs text-muted-foreground">
                  <Globe size={20} className="opacity-50" aria-hidden="true" />
                  <p>Research Browser is open in a companion Valdorian Desk window.</p>
                  <p className="truncate font-mono text-[11px]">{researchUrl}</p>
                </div>
              ) : (
                <div ref={researchDockRef} className="min-h-0 flex-1 bg-background/50" />
              )}
            </section>
          ) : null}
        </div>

        {/* Right Collapsible Inspector Rail: Outline · Backlinks · History */}
        {rightOpen ? (
          <aside
            className={`flex w-64 max-w-[85vw] shrink-0 flex-col border-l border-border bg-card ${
              isCompact ? "absolute inset-y-0 right-0 z-20 shadow-xl" : "relative bg-card/75"
            }`}
            aria-label="Document inspector"
          >
            <FactionCorners paint={paint} />
            <div className="grid grid-cols-3 gap-1 border-b border-border p-2 text-xs" role="tablist">
              {(
                [
                  { id: "outline", label: "Outline", icon: ListTree },
                  { id: "backlinks", label: "Links", icon: Link2 },
                  { id: "history", label: "History", icon: History },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={rightTab === tab.id}
                  onClick={() => setRightTab(tab.id)}
                  className={`inline-flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium ${
                    rightTab === tab.id
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent/40"
                  }`}
                >
                  <tab.icon size={11} aria-hidden="true" />
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2.5 text-xs">
              {!activeBuffer ? (
                <p className="text-muted-foreground">Open a note to inspect it.</p>
              ) : rightTab === "outline" ? (
                activeHeadings.length === 0 ? (
                  <p className="text-muted-foreground">No headings yet (#, ##, ###).</p>
                ) : (
                  <ul className="space-y-1">
                    {activeHeadings.map((h) => (
                      <li key={`${h.line}-${h.slug}`}>
                        <button
                          type="button"
                          style={{ paddingLeft: `${(h.level - 1) * 10 + 4}px` }}
                          onClick={() => {
                            if (activePane) {
                              editorRefs.current.get(activePane.id)?.scrollToLine(h.line);
                            }
                          }}
                          className="w-full truncate rounded py-1 pr-1 text-left text-xs hover:bg-accent/50"
                        >
                          {h.text}
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : rightTab === "backlinks" ? (
                <div className="space-y-3">
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Linked Mentions ({activeBacklinks.linked.length})
                    </div>
                    {activeBacklinks.linked.length === 0 ? (
                      <p className="text-muted-foreground">No incoming [[wiki-links]].</p>
                    ) : (
                      <ul className="space-y-1">
                        {activeBacklinks.linked.map((hit) => (
                          <li key={hit.docKey}>
                            <button
                              type="button"
                              onClick={() => void openDocument(hit.ref)}
                              className="w-full rounded border border-border/60 bg-background/60 p-1.5 text-left hover:bg-accent/50"
                            >
                              <div className="truncate font-medium">{hit.title}</div>
                              <div className="line-clamp-2 text-[11px] text-muted-foreground">
                                {hit.snippet}
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Unlinked Mentions ({activeBacklinks.unlinked.length})
                    </div>
                    {activeBacklinks.unlinked.length === 0 ? (
                      <p className="text-muted-foreground">No unlinked mentions.</p>
                    ) : (
                      <ul className="space-y-1">
                        {activeBacklinks.unlinked.map((hit) => (
                          <li
                            key={hit.docKey}
                            className="rounded border border-border/60 bg-background/60 p-1.5"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <button
                                type="button"
                                onClick={() => void openDocument(hit.ref)}
                                className="truncate font-medium hover:underline"
                              >
                                {hit.title}
                              </button>
                              {!hit.readOnly ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetDoc = allIndexDocs.find((d) => d.key === hit.docKey);
                                    if (!targetDoc) return;
                                    const re = new RegExp(
                                      `\\b(${activeBuffer.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`,
                                      "i",
                                    );
                                    const nextBody = targetDoc.body.replace(re, "[[$1]]");
                                    if (buffers[hit.docKey]) {
                                      updateBufferField(hit.docKey, { body: nextBody });
                                    } else if (hit.ref.kind === "draft") {
                                      const hitDraftId = hit.ref.draftId;
                                      const orig = drafts.find((d) => d.id === hitDraftId);
                                      if (orig) {
                                        void desk
                                          .saveDraftMeta(orig.id, orig.title, nextBody, orig.folder, orig.tags)
                                          .then((saved) =>
                                            setDrafts((prev) =>
                                              prev.map((d) => (d.id === saved.id ? saved : d)),
                                            ),
                                          );
                                      }
                                    }
                                    pushToast(`Linked "${activeBuffer.title}" in ${hit.title}.`, "success");
                                  }}
                                  className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                                >
                                  Link
                                </button>
                              ) : null}
                            </div>
                            <div className="line-clamp-2 text-[11px] text-muted-foreground">
                              {hit.snippet}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {vaultBacklinkHits.length > 0 && activeBuffer.ref.kind === "vault" ? (
                    <div>
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Vault Mentions ({vaultBacklinkHits.length})
                      </div>
                      <ul className="space-y-1">
                        {vaultBacklinkHits.map((hit) => (
                          <li key={`${hit.rel_path}:${hit.line}`}>
                            <button
                              type="button"
                              onClick={() =>
                                activeBuffer.ref.kind === "vault" &&
                                void openDocument({
                                  kind: "vault",
                                  vaultId: activeBuffer.ref.vaultId,
                                  relPath: hit.rel_path,
                                })
                              }
                              className="w-full rounded border border-border/60 bg-background/60 p-1.5 text-left hover:bg-accent/50"
                            >
                              <div className="truncate font-medium">{hit.title}</div>
                              <div className="line-clamp-2 text-[11px] text-muted-foreground">
                                {hit.snippet}
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      saveDocSnapshot(
                        activeBuffer.key,
                        "Manual checkpoint",
                        activeBuffer.title,
                        activeBuffer.body,
                      );
                      setSnapshotTick((t) => t + 1);
                      pushToast("Checkpoint saved.", "success");
                    }}
                    className="w-full rounded border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-accent"
                  >
                    + Save Checkpoint Now
                  </button>
                  {activeSnapshots.length === 0 ? (
                    <p className="text-muted-foreground">
                      No checkpoints yet. Checkpoints are saved automatically before agent edits.
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {activeSnapshots.map((snap) => (
                        <li key={snap.id}>
                          <button
                            type="button"
                            onClick={() => setPreviewSnapshot(snap)}
                            className="w-full rounded border border-border/60 bg-background/60 p-2 text-left hover:bg-accent/50"
                          >
                            <div className="font-medium">{snap.label}</div>
                            <div className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                              <Clock size={10} aria-hidden="true" />
                              {new Date(snap.createdAt).toLocaleString()}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </aside>
        ) : null}
      </div>

      {/* Quick Switcher Modal (Ctrl+O) */}
      {quickSwitcherOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Quick Switcher"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeQuickSwitcher();
          }}
        >
          <div className="w-full max-w-lg overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-xl">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <Search size={14} className="text-muted-foreground" aria-hidden="true" />
              <input
                autoFocus
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && quickItems[0]) {
                    e.preventDefault();
                    void openDocument(quickItems[0].ref, { split: e.ctrlKey || e.metaKey });
                    closeQuickSwitcher();
                  }
                }}
                placeholder="Jump to any draft or vault note… (Ctrl+Enter to split)"
                aria-label="Quick switcher filter"
                className="flex-1 bg-transparent text-sm outline-none"
              />
              <button type="button" aria-label="Close quick switcher" onClick={closeQuickSwitcher}>
                <X size={14} />
              </button>
            </div>
            <ul className="max-h-72 overflow-y-auto p-1.5 text-xs">
              {quickItems.length === 0 ? (
                <li className="p-3 text-center text-muted-foreground">No matching notes.</li>
              ) : (
                quickItems.map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={(event) => {
                        void openDocument(item.ref, { split: event.ctrlKey || event.metaKey });
                        closeQuickSwitcher();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left hover:bg-accent"
                    >
                      <span className="truncate font-medium">{item.title}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {item.subtitle}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      ) : null}

      {/* Mount Local Obsidian Vault Modal */}
      {mountModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Mount local Obsidian vault"
        >
          <form
            onSubmit={(event) => void handleMountVault(event)}
            className="w-full max-w-md space-y-3 rounded-[var(--desk-radius)] border border-border bg-card p-4 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Mount Local Obsidian Vault</h2>
              <button type="button" aria-label="Close" onClick={closeMountModal}>
                <X size={14} />
              </button>
            </div>
            <div className="space-y-1">
              <label htmlFor="vault-path" className="font-medium">
                Folder Path
              </label>
              <div className="flex gap-1.5">
                <input
                  id="vault-path"
                  value={mountPath}
                  onChange={(e) => setMountPath(e.target.value)}
                  placeholder="/home/user/Obsidian/KarpathyWiki"
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void pickVaultFolder()}
                  className="rounded border border-border bg-background px-2.5 py-1.5 hover:bg-accent"
                >
                  Browse…
                </button>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="vault-name" className="font-medium">
                Display Name
              </label>
              <input
                id="vault-name"
                value={mountName}
                onChange={(e) => setMountName(e.target.value)}
                placeholder="Karpathy Wiki"
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 rounded border border-border bg-background/60 p-2">
              <input
                type="checkbox"
                checked={mountReadOnly}
                onChange={(e) => setMountReadOnly(e.currentTarget.checked)}
              />
              <span>
                <strong>Lock Read-Only</strong> (recommended for agent-managed wikis; enforced by
                Rust backend)
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeMountModal}
                className="rounded border border-border px-3 py-1.5 hover:bg-accent"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!mountPath.trim()}
                className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-40"
              >
                Mount Vault
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Shared Prose Comparison Modal — Version History Preview */}
      {previewSnapshot && activeBuffer ? (
        <ProseCompareModal
          heading="Version Checkpoint Preview"
          subtitle={`${previewSnapshot.label} · ${new Date(previewSnapshot.createdAt).toLocaleString()}`}
          currentTitle={activeBuffer.title}
          currentBody={activeBuffer.body}
          incomingLabel="Saved Checkpoint"
          incomingTitle={previewSnapshot.title}
          incomingBody={previewSnapshot.body}
          applyLabel="Restore Checkpoint (Saves Current First)"
          keepLabel="Close"
          onApply={() => {
            if (activeBuffer.readOnly) {
              pushToast("Cannot restore onto a Read-Only vault note.", "error");
              setPreviewSnapshot(null);
              return;
            }
            saveDocSnapshot(
              activeBuffer.key,
              "Before restore",
              activeBuffer.title,
              activeBuffer.body,
            );
            setSnapshotTick((t) => t + 1);
            updateBufferField(activeBuffer.key, {
              title: activeBuffer.ref.kind === "draft" ? previewSnapshot.title : activeBuffer.title,
              body: previewSnapshot.body,
            });
            setPreviewSnapshot(null);
            pushToast("Checkpoint restored.", "success");
          }}
          onKeep={() => setPreviewSnapshot(null)}
        />
      ) : null}

      {/* Shared Prose Comparison Modal — MCP / Disk Conflict */}
      {(() => {
        const conflictBuf = conflictModal ? buffers[conflictModal.key] : undefined;
        if (!conflictModal || !conflictBuf) return null;
        return (
          <ProseCompareModal
            heading={conflictModal.heading}
            subtitle={conflictModal.subtitle}
            currentTitle={conflictBuf.title}
            currentBody={conflictBuf.body}
            incomingLabel={conflictModal.incomingLabel}
            incomingTitle={conflictModal.incomingTitle}
            incomingBody={conflictModal.incomingBody}
            onApply={() => {
              const cur = buffers[conflictModal.key];
              if (!cur) {
                setConflictModal(null);
                return;
              }
              saveDocSnapshot(cur.key, "Before applying incoming edit", cur.title, cur.body);
              setSnapshotTick((t) => t + 1);
              setBuffers((prev) => ({
                ...prev,
                [cur.key]: {
                  ...cur,
                  title: cur.ref.kind === "draft" ? conflictModal.incomingTitle : cur.title,
                  body: conflictModal.incomingBody,
                  rawFrontmatter: conflictModal.incomingRawFrontmatter ?? cur.rawFrontmatter,
                  mtimeMs: conflictModal.incomingMtimeMs ?? cur.mtimeMs,
                  dirty: false,
                  savedBody: conflictModal.incomingBody,
                },
              }));
              setConflictModal(null);
              pushToast("Applied incoming version (your previous version was checkpointed).", "success");
            }}
            onKeep={() => {
              const targetKey = conflictModal.key;
              setConflictModal(null);
              void flushSaveBuffer(targetKey, true);
            }}
          />
        );
      })()}

      {/* Confirm Delete Desk Draft */}
      {confirmDeleteDraft ? (
        <ConfirmDialog
          title={`Delete “${confirmDeleteDraft.title || "Untitled Draft"}”?`}
          body="This removes the draft from Lyceum."
          confirmLabel="Delete"
          onCancel={() => setConfirmDeleteDraft(null)}
          onConfirm={() => {
            const target = confirmDeleteDraft;
            setConfirmDeleteDraft(null);
            void (async () => {
              try {
                const k = docKey({ kind: "draft", draftId: target.id });
                const pendingTimer = saveTimersRef.current.get(k);
                if (pendingTimer !== undefined) {
                  window.clearTimeout(pendingTimer);
                  saveTimersRef.current.delete(k);
                }
                await desk.deleteDraft(target.id);
                setDrafts((prev) => prev.filter((d) => d.id !== target.id));
                setBuffers((prev) => {
                  const next = { ...prev };
                  delete next[k];
                  return next;
                });
                for (const pane of panesRef.current) {
                  if (pane.tabs.includes(k)) {
                    await closeTab(pane.id, k, true);
                  }
                }
                pushToast(`Deleted "${target.title || "Untitled Draft"}".`, "info");
              } catch (err: unknown) {
                pushToast(errorMessage(err), "error");
              }
            })();
          }}
        />
      ) : null}
    </main>
  );
}
