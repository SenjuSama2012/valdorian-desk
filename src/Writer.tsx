import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { X } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { isSafeNoteRelPath, parseEntityLinkTarget, resolveEntityLinkRoute } from "@/desk/entityLinks";
import { useRoomUiActions, useRoomUiSelector } from "@/desk/roomUiState";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  readLyceumWordGoals,
  setLyceumWordGoalEntry,
  writeLyceumWordGoals,
} from "@/desk/tierCHelpers";
import { consumePendingWorkspaceModeAction } from "@/desk/workspaceModes";
import { useDeskToast } from "@/components/ui/toast";
import { useHasBlockingModal } from "@/hooks/use-global-shortcuts";
import {
  useDraftConflictHandler,
  useOpenAgentDrawer,
  usePublishActiveLyceumDoc,
  usePublishDeskContext,
  usePublishScope,
  useStoreRefresh,
} from "./conclave/deskScope";
import { errorMessage, useDesk, type BoardRecord, type DraftRecord, type MountedVault } from "./desk";
import { hasFactionSkin } from "./faction/FactionSeam";
import { useLook, wornName } from "./look";
import type { CodeMirrorEditorHandle } from "./lyceum/CodeMirrorEditor";
import {
  linkUnlinkedMentionInDoc,
  openOrCreateDailyNote,
  runSelectionAction,
} from "./lyceum/lyceumActions";
import { LyceumEditorPanes } from "./lyceum/LyceumEditorPanes";
import { LyceumInspectorRail, type RightTab } from "./lyceum/LyceumInspectorRail";
import type { CiteCandidate } from "./lyceum/CodeMirrorEditor";
import {
  deriveCitationKey,
  formatReferenceLine,
  sanitizeCitationKey,
  upsertMarkdownReference,
} from "./lyceum/citations";
import { defaultSplitRatios, loadSplitRatios, saveSplitRatios } from "./lyceum/lyceumLayout";
import {
  LyceumModals,
  type DeleteVaultItemTarget,
  type VaultActionDialogState,
} from "./lyceum/LyceumModals";
import {
  buildFolderTree,
  computeBacklinks,
  docKey,
  extractHeadings,
  LYCEUM_EDITOR_ACTION_EVENT,
  NOTE_TEMPLATES,
  parseLyceumEditorAction,
  readDocSnapshots,
  readPinnedDocKeys,
  recombineFrontmatter,
  renderTemplate,
  reorderMarkdownHeadingSection,
  saveDocSnapshot,
  stripForCleanMarkdown,
  writePinnedDocKeys,
  type DocSnapshot,
  type WorkspacePreset,
} from "./lyceum/lyceumModel";
import {
  exportBufferAsMarkdown,
  isWikiLinkResolved,
  resolveWikiLinkTarget,
  selectAllDraftTags,
  selectAllIndexDocs,
  selectDeskSearchHits,
  selectTreeItems,
  selectWikiCandidates,
} from "./lyceum/lyceumSelectors";
import { LyceumSidebar, type LeftTab } from "./lyceum/LyceumSidebar";
import { LyceumToolbar } from "./lyceum/LyceumToolbar";
import { createLyceumWorkspace, type LyceumWorkspace } from "./lyceum/lyceumWorkspace";
import { ProseCompareModal } from "./lyceum/ProseCompareModal";
import { ResearchBrowserPane } from "./lyceum/ResearchBrowserPane";
import { useLyceumVaultSync } from "./lyceum/useLyceumVaultSync";
import { useResearchBrowser } from "./lyceum/useResearchBrowser";
import { SnippetManagerModal } from "./lyceum/SnippetManagerModal";
import {
  buildSeriesGroups,
  compileSeriesManuscript,
  upsertYamlScalarInFrontmatter,
  type SeriesGroup,
} from "./lyceum/seriesModel";
import {
  readVoiceAssignments,
  remapVoiceAssignmentKeys,
  writeVoiceAssignments,
} from "./lyceum/voiceAssignments";
import type { MarginaliaAnchor } from "./lyceum/marginaliaAnchor";
import type { LyceumSnippet } from "./desk";
import { parseFrontmatter } from "./lyceum/lyceumModel";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { createPortal } from "react-dom";
import type { TransclusionLookup } from "./markdown/transclusion";
import { PackagingDrawer } from "./lyceum/PackagingDrawer";
import { parseWikiLinkRaw, sanitizeWikiSpawnPath } from "./lyceum/wikilinkModel";

export function Writer() {
  const desk = useDesk();
  const { paint } = useLook();
  const custodes = hasFactionSkin(paint);
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const hasBlockingModal = useHasBlockingModal();

  const [snapshotTick, setSnapshotTick] = useState(0);
  const [wordGoals, setWordGoals] = useState<Record<string, number>>(() => readLyceumWordGoals());
  const wordGoalsRef = useRef(wordGoals);
  wordGoalsRef.current = wordGoals;
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const lyceumActiveVaultId = useRoomUiSelector((s) => s.lyceumActiveVaultId);
  const lyceumSessionByStorage = useRoomUiSelector((s) => s.lyceumSessionByStorage);
  const lyceumTreeSort = useRoomUiSelector((s) => s.lyceumTreeSort);
  const lyceumSidebarWidthPx = useRoomUiSelector((s) => s.lyceumSidebarWidthPx);
  const lyceumCollapsedFolders = useRoomUiSelector((s) => s.lyceumCollapsedFolders);
  const lyceumPaperByPane = useRoomUiSelector((s) => s.lyceumPaperByPane);
  const {
    setLyceumSidebarWidthPx,
    setLyceumActiveVaultId,
    toggleLyceumFolderCollapsed,
    setLyceumFoldersCollapsedBulk,
    setLyceumTreeSort,
    setLyceumSessionForStorage,
    setLyceumPaperForPane,
  } = useRoomUiActions();

  const setLyceumSessionRef = useRef(setLyceumSessionForStorage);
  setLyceumSessionRef.current = setLyceumSessionForStorage;

  const workspaceRef = useRef<LyceumWorkspace | null>(null);
  if (workspaceRef.current === null) {
    workspaceRef.current = createLyceumWorkspace({
      host: desk,
      initialActiveVaultId: lyceumActiveVaultId,
      initialSessions: lyceumSessionByStorage,
      onSessionChange: (storageKey, session) =>
        setLyceumSessionRef.current(storageKey, session),
      onToast: (msg, tone) => pushToastRef.current(msg, tone),
      onSnapshotSaved: () => setSnapshotTick((t) => t + 1),
      onDocKeysRemapped: (pairs) => {
        if (pairs.length === 0) return;
        const map = new Map<string, string>(pairs);
        setPinnedKeys((prev) => {
          let changed = false;
          const next = prev.map((k) => {
            const mapped = map.get(k);
            if (mapped) {
              changed = true;
              return mapped;
            }
            return k;
          });
          if (!changed) return prev;
          writePinnedDocKeys(next);
          return next;
        });
        const currentGoals = wordGoalsRef.current;
        let goalsChanged = false;
        const nextGoals: Record<string, number> = {};
        for (const [k, v] of Object.entries(currentGoals)) {
          const mapped = map.get(k);
          if (mapped) {
            nextGoals[mapped] = v;
            goalsChanged = true;
          } else {
            nextGoals[k] = v;
          }
        }
        if (goalsChanged) {
          const persisted = writeLyceumWordGoals(nextGoals);
          wordGoalsRef.current = persisted;
          setWordGoals(persisted);
        }
        const remaps = pairs.map(([fromKey, toKey]) => ({ fromKey, toKey }));
        const currentVoices = readVoiceAssignments();
        const nextVoices = remapVoiceAssignmentKeys(currentVoices, remaps);
        writeVoiceAssignments(nextVoices);
      },
    });
  }
  const workspace = workspaceRef.current;
  const wsState = useSyncExternalStore(workspace.subscribe, workspace.getState);
  const {
    loading,
    error,
    drafts,
    vaults,
    activeVaultId,
    vaultFiles,
    vaultFolders,
    loadingVault,
    buffers,
    panes,
    activePaneId,
    conflicts,
    pendingEditorActions,
    pendingScrolls,
  } = wsState;

  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false,
  );
  const [leftOpen, setLeftOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1280 : true,
  );
  const [leftTab, setLeftTab] = useState<LeftTab>("files");
  const [snippets, setSnippets] = useState<LyceumSnippet[]>([]);
  const [snippetsLoading, setSnippetsLoading] = useState(false);
  const [snippetsError, setSnippetsError] = useState<string | null>(null);
  const [snippetModalOpen, setSnippetModalOpen] = useState(false);
  const [marginaliaRefreshNonce, setMarginaliaRefreshNonce] = useState(0);
  const [commentDraft, setCommentDraft] = useState<{
    docKind: "draft" | "vault";
    docRef: string;
    anchor: MarginaliaAnchor;
    body: string;
  } | null>(null);
  const [commentSaving, setCommentSaving] = useState(false);
  const [packagingTarget, setPackagingTarget] = useState<{ title: string; body: string } | null>(
    null,
  );
  const [rightTab, setRightTab] = useState<RightTab>("outline");
  const [pinnedKeys, setPinnedKeys] = useState<string[]>(() => readPinnedDocKeys());
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [splitRatios, setSplitRatios] = useState<number[]>(() => loadSplitRatios(panes.length));
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [mountModalOpen, setMountModalOpen] = useState(false);
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [confirmDeleteDraft, setConfirmDeleteDraft] = useState<DraftRecord | null>(null);
  const [confirmDeleteVaultItem, setConfirmDeleteVaultItem] =
    useState<DeleteVaultItemTarget | null>(null);
  const [vaultActionDialog, setVaultActionDialog] = useState<VaultActionDialogState | null>(null);
  const [treeFilterQuery, setTreeFilterQuery] = useState("");
  const [previewSnapshot, setPreviewSnapshot] = useState<DocSnapshot | null>(null);
  const [teachBackVeiled, setTeachBackVeiled] = useState(false);
  const [sourcesRefreshNonce, setSourcesRefreshNonce] = useState(0);
  const [citeCandidates, setCiteCandidates] = useState<CiteCandidate[]>([]);
  const [pendingReplaceDiff, setPendingReplaceDiff] = useState<{
    docKey: string;
    title: string;
    currentBody: string;
    incomingBody: string;
    vaultId: string | null;
    relPath: string | null;
    expectedMtimeMs: number | null;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const studioBodyRef = useRef<HTMLDivElement>(null);
  const editorRefs = useRef<Map<string, CodeMirrorEditorHandle | null>>(new Map());
  const layoutRafRef = useRef<number | null>(null);

  const bumpLayoutEpochRaf = useCallback(() => {
    if (layoutRafRef.current !== null) return;
    layoutRafRef.current = window.requestAnimationFrame(() => {
      layoutRafRef.current = null;
      setLayoutEpoch((n) => n + 1);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (layoutRafRef.current !== null) window.cancelAnimationFrame(layoutRafRef.current);
    };
  }, []);

  useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth < 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const research = useResearchBrowser({
    desk,
    layoutEpoch,
    studioBodyRef,
    bumpLayoutEpochRaf,
    onToast: pushToast,
  });

  useEffect(() => {
    if (research.open) bumpLayoutEpochRaf();
  }, [leftOpen, rightOpen, research.open, error, bumpLayoutEpochRaf]);

  const activePane = panes.find((p) => p.id === activePaneId) ?? panes[0];
  const activeKey = activePane?.activeKey ?? null;
  const activeBuffer = activeKey ? (buffers[activeKey] ?? null) : null;
  const activeVault = vaults.find((v) => v.id === activeVaultId) ?? null;

  useEffect(() => {
    let cancelled = false;
    setSnippetsLoading(true);
    setSnippetsError(null);
    desk
      .listLyceumSnippets()
      .then((rows) => {
        if (!cancelled) setSnippets(rows);
      })
      .catch((err) => {
        if (!cancelled) setSnippetsError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setSnippetsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [desk]);

  const seriesGroups = useMemo(
    () => buildSeriesGroups(drafts, buffers, wordGoals),
    [drafts, buffers, wordGoals],
  );

  const transclusionLookup = useMemo<TransclusionLookup>(() => {
    return (rawTarget: string) => {
      const target = rawTarget.trim().toLowerCase();
      if (!target) return null;
      const matchedDraft = drafts.find((d) => d.title.trim().toLowerCase() === target);
      if (matchedDraft) {
        const buf = buffers[`draft:${matchedDraft.id}`];
        return {
          key: `draft:${matchedDraft.id}`,
          title: buf ? buf.title : matchedDraft.title,
          body: buf ? buf.body : matchedDraft.body,
        };
      }
      for (const buf of Object.values(buffers)) {
        if (buf.ref.kind === "vault") {
          if (
            buf.title.trim().toLowerCase() === target ||
            buf.ref.relPath.toLowerCase() === target ||
            buf.ref.relPath.toLowerCase() === `${target}.md`
          ) {
            return { key: buf.key, title: buf.title, body: buf.body };
          }
        }
      }
      return null;
    };
  }, [drafts, buffers]);

  const handleUploadImageAsset = useCallback(
    async (buf: (typeof buffers)[string], file: File): Promise<string | null> => {
      if (buf.readOnly) {
        pushToast("This note is Read-Only. Image drops are disabled.", "error");
        return null;
      }
      if (file.size > 10 * 1024 * 1024) {
        pushToast("Image exceeds the 10 MiB limit.", "error");
        return null;
      }
      if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
        pushToast("SVG image drops are blocked for security. Use PNG, JPEG, GIF, or WebP.", "error");
        return null;
      }
      try {
        const bytes = await file.arrayBuffer();
        const targetKind = buf.ref.kind;
        const targetId = buf.ref.kind === "draft" ? String(buf.ref.draftId) : buf.ref.vaultId;
        const saved = await desk.lyceumSaveImageAsset(targetKind, targetId, bytes);
        pushToast("Attached image.", "success");
        return saved.rel_path;
      } catch (err) {
        pushToast(errorMessage(err), "error");
        return null;
      }
    },
    [desk, pushToast],
  );

  const handleReorderSeriesMember = useCallback(
    (group: SeriesGroup, index: number, delta: -1 | 1) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= group.members.length) return;
      const reordered = [...group.members];
      const [moved] = reordered.splice(index, 1);
      if (!moved) return;
      reordered.splice(targetIdx, 0, moved);
      reordered.forEach((member, idx) => {
        if (member.readOnly) return;
        const nextOrder = String(idx + 1);
        const existingBuf = buffers[member.docKey];
        if (member.ref.kind === "vault") {
          if (!existingBuf) return;
          const nextRaw = upsertYamlScalarInFrontmatter(
            existingBuf.rawFrontmatter ?? "",
            "series_order",
            nextOrder,
          );
          const { properties } = parseFrontmatter(`${nextRaw}\n`);
          workspace.editBuffer(existingBuf.key, { rawFrontmatter: nextRaw, properties });
        } else {
          const sourceBody = existingBuf ? existingBuf.body : member.body;
          const { rawFrontmatter, body } = parseFrontmatter(sourceBody);
          const nextFm = upsertYamlScalarInFrontmatter(rawFrontmatter ?? "", "series_order", nextOrder);
          const nextBody = `${nextFm}\n\n${body}`;
          if (existingBuf) {
            workspace.editBuffer(existingBuf.key, { body: nextBody });
          } else {
            const memberRef = member.ref;
            if (memberRef.kind === "draft") {
              const orig = drafts.find((d) => d.id === memberRef.draftId);
              if (orig) {
                void desk
                  .saveDraftMeta(orig.id, orig.title, nextBody, orig.folder, orig.tags)
                  .then(() => workspace.handleMcpDraftChanged([orig.id]));
              }
            }
          }
        }
      });
    },
    [buffers, drafts, workspace, desk],
  );

  const handleSubmitCommentDraft = useCallback(async () => {
    if (!commentDraft || !commentDraft.body.trim()) return;
    setCommentSaving(true);
    try {
      await desk.addLyceumMarginalia({
        doc_kind: commentDraft.docKind,
        doc_ref: commentDraft.docRef,
        quote_text: commentDraft.anchor.quote_text,
        prefix_context: commentDraft.anchor.prefix_context,
        suffix_context: commentDraft.anchor.suffix_context,
        body: commentDraft.body.trim(),
      });
      setCommentDraft(null);
      setRightOpen(true);
      setRightTab("sources");
      setMarginaliaRefreshNonce((n) => n + 1);
      pushToast("Saved margin note.", "success");
    } catch (err) {
      pushToast(errorMessage(err), "error");
    } finally {
      setCommentSaving(false);
    }
  }, [commentDraft, desk, pushToast]);

  useDismissLayer(
    "lyceum-comment-modal",
    DISMISS_PRIORITY.blockingModal,
    commentDraft !== null,
    () => setCommentDraft(null),
    { occludesWebview: true },
  );

  const { vaultSearchHits, searchingVault, vaultBacklinkHits } = useLyceumVaultSync({
    desk,
    workspace,
    activeVaultId,
    vaults,
    vaultFilesLoaded: Boolean(vaultFiles[activeVaultId]),
    leftTab,
    searchQuery,
    activeBuffer,
  });

  const referencePaneTitle = useMemo(() => {
    const other = panes.find((p) => p.id !== activePaneId && p.activeKey);
    return other?.activeKey ? (buffers[other.activeKey]?.title ?? null) : null;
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

  useEffect(() => {
    const requestedParam = searchParams.get("draft");
    const requestedId = requestedParam ? Number(requestedParam) : null;
    const rawNote = searchParams.get("note");
    const rawVault = searchParams.get("vault")?.trim() || null;
    void Promise.all([
      workspace.loadInitial({
        draftId: requestedId,
        noteRelPath: rawNote && isSafeNoteRelPath(rawNote) ? rawNote : null,
        noteVaultId: rawVault,
      }),
      desk.listBoards().then(setBoards).catch(() => undefined),
    ]);
  }, [desk, searchParams, workspace]);

  useDraftConflictHandler((changedIds) => void workspace.handleMcpDraftChanged(changedIds));
  useStoreRefresh(() => void workspace.handleMcpDraftChanged([]), ["drafts"]);
  useEffect(() => () => void workspace.flushDirtyBuffers(), [workspace]);

  useEffect(() => {
    const onAction = (rawEvent: Event) => {
      if (!(rawEvent instanceof CustomEvent)) return;
      const action = parseLyceumEditorAction(rawEvent.detail);
      if (!action) return;
      if (action.kind === "open-research") {
        void research.openUrl(action.url, { external: action.external });
        return;
      }
      if (action.kind === "replace" && activeBuffer) {
        if (activeBuffer.readOnly) {
          pushToast("Cannot replace prose in a Read-Only vault note.", "error");
          return;
        }
        setPendingReplaceDiff({
          docKey: activeBuffer.key,
          title: activeBuffer.title || "Untitled",
          currentBody: activeBuffer.body,
          incomingBody: action.text,
          vaultId: activeBuffer.ref.kind === "vault" ? activeBuffer.ref.vaultId : null,
          relPath: activeBuffer.ref.kind === "vault" ? activeBuffer.ref.relPath : null,
          expectedMtimeMs: activeBuffer.ref.kind === "vault" ? (activeBuffer.mtimeMs ?? null) : null,
        });
        return;
      }
      void workspace.queueAgentAction(action);
    };
    window.addEventListener(LYCEUM_EDITOR_ACTION_EVENT, onAction);
    return () => window.removeEventListener(LYCEUM_EDITOR_ACTION_EVENT, onAction);
  }, [workspace, research.openUrl, activeBuffer, pushToast]);

  const requestedAction = searchParams.get("action");
  useEffect(() => {
    if (requestedAction !== "teach-back") {
      return;
    }
    setRightOpen(true);
    setRightTab("teachback");
    setTeachBackVeiled(true);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("action");
        return next;
      },
      { replace: true },
    );
  }, [requestedAction, setSearchParams]);

  useEffect(() => {
    const triggerResearchBrowser = () => {
      if (!research.open) {
        void research.openUrl(research.url);
      }
    };
    const pending = consumePendingWorkspaceModeAction();
    if (pending?.action === "open-research-browser") {
      triggerResearchBrowser();
    }
    const onWorkspaceModeAction = (rawEvent: Event) => {
      if (!(rawEvent instanceof CustomEvent)) return;
      const detail: unknown = rawEvent.detail;
      if (
        typeof detail === "object" &&
        detail !== null &&
        "action" in detail &&
        detail.action === "open-research-browser"
      ) {
        consumePendingWorkspaceModeAction();
        triggerResearchBrowser();
      }
    };
    window.addEventListener("valdorian:workspace-mode-action", onWorkspaceModeAction);
    return () => {
      window.removeEventListener("valdorian:workspace-mode-action", onWorkspaceModeAction);
    };
  }, [research.open, research.openUrl, research.url]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasBlockingModal()) return;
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
  }, [hasBlockingModal]);

  const deskSearchHits = useMemo(
    () => (leftTab === "search" ? selectDeskSearchHits(drafts, buffers, searchQuery) : []),
    [leftTab, drafts, buffers, searchQuery],
  );
  const allTags = useMemo(() => selectAllDraftTags(drafts), [drafts]);
  const treeItems = useMemo(
    () => selectTreeItems(activeVaultId, activeVault, drafts, selectedTag, vaultFiles),
    [activeVaultId, activeVault, drafts, selectedTag, vaultFiles],
  );
  const folderTree = useMemo(
    () =>
      buildFolderTree(
        treeItems,
        activeVaultId !== "desk" ? (vaultFolders[activeVaultId] ?? []) : [],
        lyceumTreeSort,
        treeFilterQuery,
      ),
    [treeItems, activeVaultId, vaultFolders, lyceumTreeSort, treeFilterQuery],
  );
  const wikiCandidates = useMemo(() => selectWikiCandidates(drafts, vaultFiles), [drafts, vaultFiles]);
  const wikiVersion = useMemo(() => {
    const draftSig = drafts.map((d) => `${d.id}:${d.title}`).join("|");
    const vaultSig = vaults
      .map((v) => `${v.id}:${(vaultFiles[v.id] ?? []).map((f) => f.rel_path).join(",")}`)
      .join("|");
    return `${activeVaultId}::${draftSig}::${vaultSig}`;
  }, [activeVaultId, drafts, vaults, vaultFiles]);
  const checkWikiLinkResolved = useCallback(
    (rawTarget: string) =>
      isWikiLinkResolved(rawTarget, drafts, vaults, vaultFiles, activeVaultId),
    [drafts, vaults, vaultFiles, activeVaultId],
  );
  const allIndexDocs = useMemo(() => selectAllIndexDocs(drafts, buffers), [drafts, buffers]);
  const activeHeadings = useMemo(
    () => (activeBuffer ? extractHeadings(activeBuffer.body) : []),
    [activeBuffer],
  );
  const activeBacklinks = useMemo(
    () =>
      activeBuffer
        ? computeBacklinks(
            activeBuffer.title,
            allIndexDocs,
            activeBuffer.key,
            activeBuffer.ref.kind === "vault" ? activeBuffer.ref.relPath : null,
          )
        : { linked: [], unlinked: [] },
    [activeBuffer, allIndexDocs],
  );
  const activeSnapshots = useMemo(() => {
    void snapshotTick;
    return activeBuffer ? readDocSnapshots(activeBuffer.key) : [];
  }, [activeBuffer, snapshotTick]);

  function handleResizeSplitRatios(next: number[]) {
    setSplitRatios(next);
    saveSplitRatios(next);
    bumpLayoutEpochRaf();
  }

  function applyPreset(preset: WorkspacePreset) {
    if (preset === "solo") {
      setLeftOpen(false);
      setRightOpen(false);
      workspace.applyPreset("solo");
      return;
    }
    setLeftOpen(true);
    setRightOpen(preset === "wiki-coauthor");
    workspace.applyPreset(preset);
    handleResizeSplitRatios(
      defaultSplitRatios(2, preset === "wiki-coauthor" ? "wiki-coauthor" : undefined),
    );
    if (preset === "wiki-coauthor") openAgentDrawer();
  }

  function handleOpenDailyNote() {
    void openOrCreateDailyNote({
      workspace,
      activeVaultId,
      activeVault,
      drafts,
      onToast: pushToast,
    });
  }

  async function handleUnmountVault(vault: MountedVault) {
    for (const buf of Object.values(workspace.getState().buffers)) {
      if (buf.ref.kind === "vault" && buf.ref.vaultId === vault.id && buf.dirty) {
        await workspace.flushBuffer(buf.key);
      }
    }
    const wasActive = activeVaultId === vault.id;
    await workspace.unmountVault(vault.id);
    if (wasActive) {
      setLyceumActiveVaultId("desk");
    }
    pushToast(`Unmounted "${vault.name}".`, "info");
  }

  const deepLinkOpenedRef = useRef<string | null>(null);
  useEffect(() => {
    const rawNote = searchParams.get("note");
    if (!rawNote || !isSafeNoteRelPath(rawNote)) {
      return;
    }
    const rawVault = searchParams.get("vault")?.trim() || vaults[0]?.id || "";
    if (!rawVault) {
      return;
    }
    const key = `${rawVault}:${rawNote}`;
    if (deepLinkOpenedRef.current === key) {
      return;
    }
    if (vaults.some((v) => v.id === rawVault)) {
      deepLinkOpenedRef.current = key;
      void workspace.openDocument({ kind: "vault", vaultId: rawVault, relPath: rawNote });
    }
  }, [searchParams, vaults, workspace]);

  async function scrollPaneToHeading(paneId: string, refKey: string, body: string, headingText: string) {
    const headings = extractHeadings(body);
    const needle = headingText.trim().toLowerCase();
    const match = headings.find(
      (h) => h.text.toLowerCase() === needle || h.slug.toLowerCase() === needle,
    );
    if (match) {
      workspace.queueScrollToLine(paneId, refKey, match.line);
    }
  }

  function handleWikiLinkClick(
    rawTarget: string,
    event?: Pick<ReactMouseEvent, "ctrlKey" | "metaKey">,
  ) {
    const split = Boolean(event?.ctrlKey || event?.metaKey);
    const parsed = parseWikiLinkRaw(rawTarget);

    // 1. Desk entity links (including aliased [[card:#12|Task]])
    const entity = parseEntityLinkTarget(parsed.target);
    if (entity) {
      if (entity.kind === "note") {
        const targetVaultId = entity.vaultId ?? vaults[0]?.id;
        if (targetVaultId && vaults.some((v) => v.id === targetVaultId)) {
          void workspace.openDocument(
            { kind: "vault", vaultId: targetVaultId, relPath: entity.relPath },
            { split },
          );
          return;
        }
      } else {
        const route = resolveEntityLinkRoute(parsed.target);
        if (route) {
          void navigate(route);
          return;
        }
      }
    }

    // 2. Intra-note [[#Heading]]
    if (parsed.target === "" && parsed.heading && activePane && activeBuffer) {
      void scrollPaneToHeading(activePane.id, activeBuffer.key, activeBuffer.body, parsed.heading);
      return;
    }

    // 3. Resolved note target
    const resolved = resolveWikiLinkTarget(rawTarget, drafts, vaults, vaultFiles, activeVaultId);
    if (resolved) {
      void workspace.openDocument(resolved, { split }).then(() => {
        const targetPaneId = workspace.getState().activePaneId;
        if (parsed.heading && targetPaneId) {
          const targetKey = docKey(resolved);
          const buf = workspace.getState().buffers[targetKey];
          if (buf) {
            void scrollPaneToHeading(targetPaneId, targetKey, buf.body, parsed.heading);
          }
        }
      });
      return;
    }

    // 4. Unresolved note — explicit user-click auto-spawn in active writable storage
    const activeNoteFolder =
      activeBuffer &&
      ((activeVaultId === "desk" && activeBuffer.ref.kind === "draft") ||
        (activeVaultId !== "desk" &&
          activeBuffer.ref.kind === "vault" &&
          activeBuffer.ref.vaultId === activeVaultId))
        ? activeBuffer.folder
        : "";
    const sanitized = sanitizeWikiSpawnPath(parsed.target, activeNoteFolder);
    if (!sanitized.ok) {
      pushToast(sanitized.reason, "error");
      return;
    }
    if (activeVaultId !== "desk" && activeVault?.read_only) {
      pushToast(
        `Vault is Read-Only — unlock it in the sidebar to auto-create "${sanitized.title}".`,
        "info",
      );
      return;
    }
    void workspace
      .createNoteInFolder(sanitized.folder, sanitized.title, `# ${sanitized.title}\n\n`, {
        exactFileName: true,
        split,
      })
      .then((ok) => {
        if (ok) {
          pushToast(`Created ${sanitized.relPath}`, "success");
        }
      });
  }

  function toastCopiedToVault(targetVaultId: string, relPath: string) {
    pushToast(`Copied to "${relPath}".`, "success", {
      actionLabel: "Open",
      onAction: () => {
        workspace.setActiveVault(targetVaultId);
        setLyceumActiveVaultId(targetVaultId);
        void workspace.openDocument({
          kind: "vault",
          vaultId: targetVaultId,
          relPath,
        });
      },
    });
  }

  async function handleSubmitVaultAction(
    action: VaultActionDialogState,
    value: string,
  ): Promise<boolean> {
    if (action.kind === "new-folder") {
      const cleanName = value.trim().replace(/^\/+|\/+$/g, "");
      if (!cleanName) return false;
      const relFolder = action.parentFolder ? `${action.parentFolder}/${cleanName}` : cleanName;
      return workspace.createVaultFolder(action.vaultId, relFolder);
    }
    if (action.kind === "new-note") {
      return workspace.createNoteInFolder(action.folder, value.trim() || "Untitled", "");
    }
    if (action.kind === "rename-note") {
      const cleanStem = value.trim().replace(/\.md$/i, "");
      if (!cleanStem) return false;
      const newRelPath = action.folder ? `${action.folder}/${cleanStem}.md` : `${cleanStem}.md`;
      return workspace.renameVaultNote(action.vaultId, action.oldRelPath, newRelPath);
    }
    if (action.kind === "rename-folder") {
      const cleanName = value.trim().replace(/^\/+|\/+$/g, "");
      if (!cleanName) return false;
      const newRelFolder = action.parentFolder ? `${action.parentFolder}/${cleanName}` : cleanName;
      return workspace.renameVaultFolder(action.vaultId, action.oldRelFolder, newRelFolder);
    }
    if (action.kind === "move-note") {
      const destFolder = value.trim().replace(/^\/+|\/+$/g, "");
      const newRelPath = destFolder ? `${destFolder}/${action.fileName}` : action.fileName;
      return workspace.renameVaultNote(action.vaultId, action.oldRelPath, newRelPath);
    }
    if (action.kind === "copy-to-vault") {
      const created = await workspace.copyDraftToVault(action.draftId, value);
      if (!created) return false;
      toastCopiedToVault(value, created.rel_path);
      return true;
    }
    return false;
  }

  const canClipToNote = Boolean(
    activePane && activeBuffer && !activeBuffer.readOnly && activePane.mode !== "read",
  );
  const clipDisabledReason = !activeBuffer
    ? "Open a note to clip"
    : activeBuffer.readOnly
      ? "Active note is Read-Only"
      : activePane?.mode === "read"
        ? "Switch to Live or Source mode to clip"
        : undefined;

  function handleClipToNote() {
    if (!activePane || !activeBuffer || activeBuffer.readOnly || activePane.mode === "read") return;
    const citation = research.buildCitation();
    if (!citation) return;
    const handle = editorRefs.current.get(activePane.id);
    if (handle) handle.insertAtCursor(citation);
    else workspace.editBuffer(activeBuffer.key, { body: `${activeBuffer.body}${citation}` });
    pushToast("Clipped citation to note.", "success");
  }

  function handleCreateTemplateNote(templateId: "axiom-canvas" | "decision-journal") {
    const template = NOTE_TEMPLATES.find((t) => t.id === templateId);
    if (!template) return;
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const rendered = renderTemplate(template, {
      title: templateId === "axiom-canvas" ? date : date,
      date,
      time,
    });
    void workspace.createNewNote({ title: rendered.title, body: rendered.body });
  }

  function handleAppendToActiveNote(markdown: string) {
    if (!activeBuffer) {
      pushToast("Open a note first.", "info");
      return;
    }
    if (activeBuffer.readOnly) {
      pushToast("Active note is Read-Only.", "error");
      return;
    }
    workspace.editBuffer(activeBuffer.key, {
      body: `${activeBuffer.body.trimEnd()}${markdown}`,
    });
    pushToast("Promoted insight to note.", "success");
  }

  const activeConflict =
    (activeBuffer ? conflicts[activeBuffer.key] : undefined) ?? Object.values(conflicts)[0];
  const conflictBuf = activeConflict ? buffers[activeConflict.key] : undefined;

  const activeDocTarget = useMemo<{ docKind: "draft" | "vault"; docRef: string } | null>(() => {
    if (!activeBuffer) return null;
    if (activeBuffer.ref.kind === "draft") {
      return { docKind: "draft", docRef: String(activeBuffer.ref.draftId) };
    }
    return {
      docKind: "vault",
      docRef: `${activeBuffer.ref.vaultId}:${activeBuffer.ref.relPath}`,
    };
  }, [activeBuffer]);

  useEffect(() => {
    let cancelled = false;
    const okfVaults = vaults.filter((v) => v.kind === "okf_first_principles");
    void Promise.all([
      desk.listBooks().catch(() => []),
      desk.libraryAdlerLoad().catch(() => null),
      activeDocTarget
        ? desk.listLyceumResearchItems(activeDocTarget.docKind, activeDocTarget.docRef).catch(() => [])
        : Promise.resolve([]),
      Promise.all(
        okfVaults.map((v) =>
          desk
            .vaultScanOkfIndex(v.id)
            .then((entries) => entries.map((e) => ({ vaultId: v.id, entry: e })))
            .catch(() => []),
        ),
      ),
    ]).then(([books, adlerSnap, sources, okfGroups]) => {
      if (cancelled) return;
      const items: CiteCandidate[] = [];
      for (const s of sources) {
        const key = deriveCitationKey(s);
        items.push({
          id: `src:${s.id}`,
          key,
          label: s.title,
          kind: "source",
          referenceLine: formatReferenceLine(s, "apa"),
          quoteText: s.excerpt || s.note || s.title,
          wikilink: s.url ? `[${s.title}](${s.url})` : `[^${key}]`,
        });
      }
      for (const b of books) {
        const key = sanitizeCitationKey(
          `${b.author.split(/\s+/)[0] || b.title.split(/\s+/)[0] || "book"}-${b.id}`,
          `book-${b.id}`,
        );
        const refLine = b.author ? `${b.author}. ${b.title}.` : `${b.title}.`;
        items.push({
          id: `book:${b.id}`,
          key,
          label: b.author ? `${b.title} — ${b.author}` : b.title,
          kind: "book",
          referenceLine: refLine,
          quoteText: b.title,
          wikilink: `[[book:${b.id}]]`,
        });
        const adler = adlerSnap?.books[String(b.id)];
        if (adler) {
          for (const term of adler.terms.slice(0, 25)) {
            items.push({
              id: `book-term:${b.id}:${term.id}`,
              key: sanitizeCitationKey(`${key}-term-${term.term}`, `book-${b.id}`),
              label: `${b.title} — Term: ${term.term}`,
              kind: "book",
              referenceLine: `${refLine}${term.location ? ` (${term.location})` : ""}`,
              quoteText: `${term.term}: ${term.meaning}`,
              wikilink: `[[book:${b.id}]]`,
            });
          }
          for (const arg of adler.arguments.slice(0, 25)) {
            items.push({
              id: `book-arg:${b.id}:${arg.id}`,
              key: sanitizeCitationKey(`${key}-arg-${arg.id}`, `book-${b.id}`),
              label: `${b.title} — Arg: ${arg.conclusion.slice(0, 48)}`,
              kind: "book",
              referenceLine: `${refLine}${arg.location ? ` (${arg.location})` : ""}`,
              quoteText: `${arg.premise} => ${arg.conclusion}`,
              wikilink: `[[book:${b.id}]]`,
            });
          }
        }
      }
      for (const group of okfGroups) {
        for (const { vaultId, entry } of group) {
          const slug = entry.rel_path.replace(/\.md$/i, "").split("/").pop() ?? "holding";
          const key = sanitizeCitationKey(`fp-${slug}`, "fp-holding");
          items.push({
            id: `fp:${vaultId}:${entry.rel_path}`,
            key,
            label: entry.title,
            kind: "fp",
            referenceLine: `${entry.title} (First Principles Holding${entry.standing ? `, ${entry.standing}` : ""}).`,
            quoteText: entry.title,
            wikilink: `[[fp:${vaultId}:${entry.rel_path}]]`,
          });
        }
      }
      setCiteCandidates(items);
    });
    return () => {
      cancelled = true;
    };
  }, [desk, vaults, activeDocTarget, sourcesRefreshNonce]);

  const handleInsertCitationFootnote = useCallback(
    (docKey: string, key: string, referenceLine: string) => {
      const buf = buffers[docKey];
      if (!buf || buf.readOnly) return;
      const result = upsertMarkdownReference(buf.body, key, referenceLine);
      if (result.markdown !== buf.body) {
        workspace.editBuffer(docKey, { body: result.markdown });
      }
    },
    [buffers, workspace],
  );

  usePublishActiveLyceumDoc(
    activeDocTarget
      ? {
          docKind: activeDocTarget.docKind,
          docRef: activeDocTarget.docRef,
          title: activeBuffer?.title || "Untitled",
        }
      : null,
  );

  usePublishDeskContext(() => {
    const activeEditor = activePane ? editorRefs.current.get(activePane.id) : null;
    const selection = activeEditor?.getSelection().text ?? "";
    return {
      noteTitle: activeBuffer?.title || "Untitled",
      noteBody: activeBuffer?.body ?? "",
      selection,
    };
  });

  const handleApplyReplaceDiff = useCallback(async () => {
    if (!pendingReplaceDiff) return;
    const diff = pendingReplaceDiff;
    if (diff.vaultId && diff.relPath && diff.expectedMtimeMs !== null) {
      try {
        const latest = await desk.vaultReadNote(diff.vaultId, diff.relPath);
        if (latest.mtime_ms !== diff.expectedMtimeMs) {
          pushToast(
            "This vault file changed on disk since you opened it. Resolve the conflict before applying.",
            "error",
          );
          setPendingReplaceDiff(null);
          return;
        }
      } catch (err: unknown) {
        pushToast(errorMessage(err), "error");
        setPendingReplaceDiff(null);
        return;
      }
    }
    saveDocSnapshot(diff.docKey, "Before Hermes rewrite", diff.title, diff.currentBody);
    setSnapshotTick((t) => t + 1);
    workspace.editBuffer(diff.docKey, { body: diff.incomingBody });
    setPendingReplaceDiff(null);
    pushToast("Applied rewrite (checkpoint saved).", "success");
  }, [pendingReplaceDiff, desk, workspace, pushToast]);

  return (
    <main className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <LyceumToolbar
        lyceumLabel={wornName("Lyceum", "writing-desk", paint)}
        custodes={custodes}
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        researchOpen={research.open}
        paneCount={panes.length}
        onToggleLeft={() => setLeftOpen((v) => !v)}
        onToggleRight={() => setRightOpen((v) => !v)}
        onApplyPreset={applyPreset}
        onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
        onOpenDailyNote={handleOpenDailyNote}
        onSplitPane={() => workspace.splitPane()}
        onToggleResearch={research.toggle}
      />

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
        >
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => workspace.setError(null)}>
            <X size={12} />
          </button>
        </div>
      ) : null}

      <div ref={studioBodyRef} className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {leftOpen ? (
          <LyceumSidebar
            paint={paint}
            isCompact={isCompact}
            loading={loading}
            loadingVault={loadingVault}
            vaults={vaults}
            activeVaultId={activeVaultId}
            activeVault={activeVault}
            activeKey={activeKey}
            drafts={drafts}
            treeItems={treeItems}
            folderTree={folderTree}
            pinnedKeys={pinnedKeys}
            allTags={allTags}
            selectedTag={selectedTag}
            leftTab={leftTab}
            searchQuery={searchQuery}
            searchInputRef={searchInputRef}
            deskSearchHits={deskSearchHits}
            vaultSearchHits={vaultSearchHits}
            searchingVault={searchingVault}
            onSelectVault={(id) => {
              workspace.setActiveVault(id);
              setLyceumActiveVaultId(id);
              setSelectedTag(null);
            }}
            onOpenMountModal={() => setMountModalOpen(true)}
            onToggleVaultReadOnly={(vault) => {
              void workspace.toggleVaultReadOnly(vault.id, !vault.read_only).then(() => {
                pushToast(
                  `${vault.name} is now ${!vault.read_only ? "Read-Only" : "Read-Write"}.`,
                  "info",
                );
              });
            }}
            onRefreshVault={(id) => void workspace.refreshVaultFiles(id)}
            onUnmountVault={(vault) => void handleUnmountVault(vault)}
            onChangeLeftTab={setLeftTab}
            onCreateNewNote={(title, body) => void workspace.createNewNote({ title, body })}
            onOpenDailyNote={handleOpenDailyNote}
            onOpenDocument={(ref, opts) => void workspace.openDocument(ref, opts)}
            onTogglePin={(key) => {
              const next = pinnedKeys.includes(key)
                ? pinnedKeys.filter((k) => k !== key)
                : [key, ...pinnedKeys];
              setPinnedKeys(next);
              writePinnedDocKeys(next);
            }}
            onRequestDeleteDraft={setConfirmDeleteDraft}
            onSearchQueryChange={setSearchQuery}
            onSelectTag={setSelectedTag}
            seriesGroups={seriesGroups}
            onReorderSeriesMember={handleReorderSeriesMember}
            onCompileSeriesDraft={(group) => {
              const compiled = compileSeriesManuscript(group);
              void workspace.createNewNote(compiled);
              pushToast(`Compiled "${group.slug}" into a new draft.`, "success");
            }}
            onCompileSeriesPackage={(group) => {
              const compiled = compileSeriesManuscript(group);
              setPackagingTarget(compiled);
            }}
            sidebarWidthPx={lyceumSidebarWidthPx}
            onSidebarWidthChange={setLyceumSidebarWidthPx}
            onSidebarResizeEnd={bumpLayoutEpochRaf}
            treeFilterQuery={treeFilterQuery}
            onTreeFilterChange={setTreeFilterQuery}
            treeSortMode={lyceumTreeSort}
            onToggleTreeSort={() =>
              setLyceumTreeSort(lyceumTreeSort === "alpha_asc" ? "mtime_desc" : "alpha_asc")
            }
            collapsedFoldersMap={lyceumCollapsedFolders}
            onToggleFolderCollapsed={toggleLyceumFolderCollapsed}
            onSetAllFoldersCollapsed={(paths, collapsed) =>
              setLyceumFoldersCollapsedBulk(activeVaultId, paths, collapsed)
            }
            onRequestNewFolder={(parentFolder) => {
              if (activeVaultId === "desk") return;
              setVaultActionDialog({ kind: "new-folder", vaultId: activeVaultId, parentFolder });
            }}
            onRequestNewNoteInFolder={(folder) => {
              setVaultActionDialog({ kind: "new-note", folder });
            }}
            onRequestRenameFolder={(folderPath, name) => {
              if (activeVaultId === "desk") return;
              const slash = folderPath.lastIndexOf("/");
              const parentFolder = slash >= 0 ? folderPath.slice(0, slash) : "";
              setVaultActionDialog({
                kind: "rename-folder",
                vaultId: activeVaultId,
                oldRelFolder: folderPath,
                currentName: name,
                parentFolder,
              });
            }}
            onRequestDeleteFolder={(folderPath) => {
              if (activeVaultId === "desk") return;
              setConfirmDeleteVaultItem({ kind: "folder", vaultId: activeVaultId, relPath: folderPath });
            }}
            onRequestRenameVaultNote={(relPath, title, folder) => {
              if (activeVaultId === "desk") return;
              setVaultActionDialog({
                kind: "rename-note",
                vaultId: activeVaultId,
                oldRelPath: relPath,
                currentStem: title,
                folder,
              });
            }}
            onRequestMoveVaultNote={(relPath, folder) => {
              if (activeVaultId === "desk") return;
              const slash = relPath.lastIndexOf("/");
              const fileName = slash >= 0 ? relPath.slice(slash + 1) : relPath;
              setVaultActionDialog({
                kind: "move-note",
                vaultId: activeVaultId,
                oldRelPath: relPath,
                currentFolder: folder,
                fileName,
              });
            }}
            onRequestDeleteVaultNote={(relPath) => {
              if (activeVaultId === "desk") return;
              setConfirmDeleteVaultItem({ kind: "note", vaultId: activeVaultId, relPath });
            }}
            onRevealInOs={(relPath) => {
              if (activeVaultId === "desk") return;
              void desk.vaultRevealInOs(activeVaultId, relPath).catch((err: unknown) => {
                pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
              });
            }}
            onRequestCopyDraftToVault={(draft) => {
              const rw = vaults.filter((v) => !v.read_only);
              if (rw.length === 1 && rw[0]) {
                const target = rw[0];
                void workspace.copyDraftToVault(draft.id, target.id).then((created) => {
                  if (!created) return;
                  toastCopiedToVault(target.id, created.rel_path);
                });
              } else if (rw.length >= 2) {
                setVaultActionDialog({
                  kind: "copy-to-vault",
                  draftId: draft.id,
                  draftTitle: draft.title || "Untitled",
                });
              }
            }}
            onCopyVaultNoteToDrafts={(vaultId, relPath) => {
              void workspace.copyVaultNoteToDrafts(vaultId, relPath).then((created) => {
                if (created) setLyceumActiveVaultId("desk");
              });
            }}
          />
        ) : null}

        <div className="relative flex min-w-0 flex-1 overflow-hidden">
          {teachBackVeiled && rightTab === "teachback" ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background/95 p-6 text-center backdrop-blur-md">
              <p className="text-sm font-semibold text-foreground">
                Feynman Teach-Back Veil Active
              </p>
              <p className="max-w-sm text-xs text-muted-foreground">
                Your note prose is hidden while you explain the concept from memory in the Teach-Back panel.
              </p>
              <button
                type="button"
                onClick={() => setTeachBackVeiled(false)}
                className="rounded border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                Unveil Note
              </button>
            </div>
          ) : null}
          <LyceumEditorPanes
            custodes={custodes}
            isCompact={isCompact}
            panes={panes}
            activePaneId={activePaneId}
            buffers={buffers}
            splitRatios={splitRatios}
            boards={boards}
            vaults={vaults}
            wikiCandidates={wikiCandidates}
            citeCandidates={citeCandidates}
            paperSurfaceByPane={lyceumPaperByPane}
            onChangePaperSurface={setLyceumPaperForPane}
            customSnippets={snippets}
            onOpenSnippetManager={() => setSnippetModalOpen(true)}
            onUploadImage={handleUploadImageAsset}
            transclusionLookup={transclusionLookup}
            onInsertCitationFootnote={handleInsertCitationFootnote}
            onOkfDraftCreated={(target) => {
              if (target.kind === "draft") {
                void workspace.openDocument({ kind: "draft", draftId: target.draftId });
              } else {
                void workspace.openDocument({
                  kind: "vault",
                  vaultId: target.vaultId,
                  relPath: target.relPath,
                });
              }
            }}
            onPipelineNotify={(msg, tone) => pushToast(msg, tone)}
            isWikiLinkResolved={checkWikiLinkResolved}
            wikiVersion={wikiVersion}
            wordGoals={wordGoals}
            onSaveWordGoal={(goalKey, targetWords) => {
              const updated = writeLyceumWordGoals(
                setLyceumWordGoalEntry(wordGoalsRef.current, goalKey, targetWords),
              );
              wordGoalsRef.current = updated;
              setWordGoals(updated);
            }}
            pendingEditorActions={pendingEditorActions}
            pendingScrolls={pendingScrolls}
            onResizeSplitRatios={handleResizeSplitRatios}
            onSetActivePane={workspace.setActivePane}
            onSetActiveTab={workspace.setActiveTab}
            onCloseTab={(paneId, key) => void workspace.closeTab(paneId, key)}
            onClosePane={workspace.closePane}
            onSetPaneMode={workspace.setPaneMode}
            onToggleFocusDim={workspace.toggleFocusDim}
            onUpdateBufferField={(key, patch) => workspace.editBuffer(key, patch)}
            onCreateNewNote={() => void workspace.createNewNote()}
            onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
            onSaveCheckpoint={(buf) => {
              saveDocSnapshot(buf.key, "Manual checkpoint", buf.title, buf.body);
              setSnapshotTick((t) => t + 1);
              pushToast("Saved version checkpoint.", "success");
            }}
            onCopyCleanMarkdown={(buf) => {
              const clean = stripForCleanMarkdown(recombineFrontmatter(buf.rawFrontmatter, buf.body));
              void navigator.clipboard
                .writeText(clean)
                .then(() => pushToast("Copied clean Markdown.", "success"))
                .catch(() => pushToast("Clipboard unavailable.", "error"));
            }}
            onExportMarkdown={(buf) => void exportBufferAsMarkdown(desk, buf, pushToast)}
            onOpenPackaging={(buf) => setPackagingTarget({ title: buf.title, body: buf.body })}
            onPushDraftToBoard={async (buf, boardId, columnId) => {
              if (buf.ref.kind !== "draft") return;
              await workspace.flushBuffer(buf.key);
              const card = await desk.pushDraftToBoardColumn(buf.ref.draftId, boardId, columnId, true);
              pushToast(`Pushed "${card.title}" to ${card.board_name}.`, "success");
            }}
            onPushBoardError={(msg) => pushToast(msg, "error")}
            onAskHermes={(buf) =>
              openAgentDrawer(
                `Help me review or edit "${buf.title || "Untitled"}". Use the Context Scope selector to choose how much note text to include.`,
              )
            }
            onWikiLinkClick={handleWikiLinkClick}
            onExternalLinkClick={(href, shiftKey) =>
              void research.openUrl(href, { external: shiftKey })
            }
            onSelectionAction={(paneId, buf, action, selectionText, surrounding, opts) =>
              void runSelectionAction({
                desk,
                workspace,
                panes,
                buffers,
                editorRefs: editorRefs.current,
                paneId,
                buf,
                action,
                selectionText,
                surrounding,
                playbookMode: opts?.playbookMode,
                openAgentDrawer,
                onToast: pushToast,
              })
            }
            onCommentSelection={(buf, anchor) => {
              setCommentDraft({
                docKind: buf.ref.kind,
                docRef:
                  buf.ref.kind === "draft"
                    ? String(buf.ref.draftId)
                    : `${buf.ref.vaultId}:${buf.ref.relPath}`,
                anchor,
                body: "",
              });
            }}
            consumePendingAction={workspace.consumePendingEditorAction}
            consumePendingScroll={workspace.consumePendingScroll}
            onEditorHandleReady={(id, inst) => {
              editorRefs.current.set(id, inst);
            }}
          />

          {research.open ? (
            <>
              {!isCompact ? (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Research Browser"
                  aria-valuemin={300}
                  aria-valuenow={research.widthPx}
                  tabIndex={0}
                  onPointerDown={research.onDividerPointerDown}
                  onPointerMove={research.onDividerPointerMove}
                  onPointerUp={research.onDividerPointerUp}
                  onPointerCancel={research.onDividerPointerUp}
                  onKeyDown={research.onDividerKeyDown}
                  className="w-1.5 shrink-0 cursor-col-resize bg-border/70 transition-colors hover:bg-primary/60 focus-visible:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              ) : null}
              <ResearchBrowserPane
                widthPx={research.widthPx}
                url={research.url}
                inputUrl={research.inputUrl}
                mode={research.mode}
                dockError={research.dockError}
                prefs={research.prefs}
                canClipToNote={canClipToNote}
                clipDisabledReason={clipDisabledReason}
                activeDocTarget={activeDocTarget}
                onSourceAdded={() => {
                  setSourcesRefreshNonce((n) => n + 1);
                  setRightTab("sources");
                  setRightOpen(true);
                }}
                dockRef={research.dockRef}
                onInputChange={research.setInputUrl}
                onNavigate={(nextUrl, forceWindow) =>
                  void research.openUrl(nextUrl, { forceWindow })
                }
                onOpenExternal={() => void research.openExternal()}
                onDismissError={research.dismissError}
                onNavAction={research.navAction}
                onClipToNote={handleClipToNote}
                onUpdatePrefs={research.updatePrefs}
                onClose={research.close}
                onNotifyError={(msg) => pushToast(msg, "error")}
                onNotifyInfo={(msg) => pushToast(msg, "info")}
              />
            </>
          ) : null}
        </div>

        {rightOpen ? (
          <LyceumInspectorRail
            paint={paint}
            isCompact={isCompact}
            rightTab={rightTab}
            activeBuffer={activeBuffer}
            boards={boards}
            activeHeadings={activeHeadings}
            activeBacklinks={activeBacklinks}
            vaultBacklinkHits={vaultBacklinkHits}
            activeSnapshots={activeSnapshots}
            teachBackVeiled={teachBackVeiled}
            onToggleTeachBackVeil={setTeachBackVeiled}
            onChangeRightTab={(nextTab) => {
              setRightTab(nextTab);
              if (nextTab !== "teachback") {
                setTeachBackVeiled(false);
              }
            }}
            onScrollToLine={(line) => {
              if (activePane && activeBuffer) {
                workspace.queueScrollToLine(activePane.id, activeBuffer.key, line);
              }
            }}
            onReorderHeading={(fromIndex, toIndex) => {
              if (!activeBuffer || activeBuffer.readOnly) {
                return;
              }
              const nextBody = reorderMarkdownHeadingSection(
                activeBuffer.body,
                fromIndex,
                toIndex,
              );
              if (nextBody !== activeBuffer.body) {
                workspace.editBuffer(activeBuffer.key, { body: nextBody });
              }
            }}
            onOpenDocument={(ref) => void workspace.openDocument(ref)}
            onLinkUnlinkedMention={(hit) => {
              if (!activeBuffer) return;
              linkUnlinkedMentionInDoc({
                desk,
                workspace,
                activeBuffer,
                hit,
                allIndexDocs,
                buffers,
                drafts,
                onToast: pushToast,
              });
            }}
            onSaveManualCheckpoint={() => {
              if (!activeBuffer) return;
              saveDocSnapshot(activeBuffer.key, "Manual checkpoint", activeBuffer.title, activeBuffer.body);
              setSnapshotTick((t) => t + 1);
              pushToast("Checkpoint saved.", "success");
            }}
            marginaliaRefreshNonce={marginaliaRefreshNonce}
            onJumpToMarginaliaRange={(from, to) => {
              if (!activePane) return;
              editorRefs.current.get(activePane.id)?.selectRange(from, to);
            }}
            onNotify={pushToast}
            onPreviewSnapshot={setPreviewSnapshot}
            onCreateTemplateNote={handleCreateTemplateNote}
            onAppendToActiveNote={handleAppendToActiveNote}
            sourcesRefreshNonce={sourcesRefreshNonce}
            onInsertCitationQuote={(quoteMd) => {
              if (!activePane || !activeBuffer || activeBuffer.readOnly) return;
              const editor = editorRefs.current.get(activePane.id);
              if (editor) {
                editor.insertAtCursor(`\n${quoteMd}\n`);
              } else {
                workspace.editBuffer(activeBuffer.key, {
                  body: `${activeBuffer.body}\n${quoteMd}\n`,
                });
              }
            }}
            onInsertCitationFootnote={(key, refLine) => {
              if (!activePane || !activeBuffer || activeBuffer.readOnly) return;
              const editor = editorRefs.current.get(activePane.id);
              if (editor) {
                editor.insertAtCursor(`[^${key}]`);
              }
              handleInsertCitationFootnote(activeBuffer.key, key, refLine);
            }}
          />
        ) : null}
      </div>

      <LyceumModals
        desk={desk}
        factionSkin={custodes}
        drafts={drafts}
        vaults={vaults}
        vaultFiles={vaultFiles}
        vaultFolders={vaultFolders}
        quickSwitcherOpen={quickSwitcherOpen}
        onCloseQuickSwitcher={() => setQuickSwitcherOpen(false)}
        onSelectQuickItem={(ref, split) => void workspace.openDocument(ref, { split })}
        mountModalOpen={mountModalOpen}
        onCloseMountModal={() => setMountModalOpen(false)}
        onMountVault={async (name, path, readOnly) =>
          Boolean(await workspace.mountVault(name, path, readOnly))
        }
        vaultActionDialog={vaultActionDialog}
        onCloseVaultActionDialog={() => setVaultActionDialog(null)}
        onSubmitVaultAction={handleSubmitVaultAction}
        confirmDeleteVaultItem={confirmDeleteVaultItem}
        onCancelDeleteVaultItem={() => setConfirmDeleteVaultItem(null)}
        onConfirmDeleteVaultItem={(target) => {
          setConfirmDeleteVaultItem(null);
          if (target.kind === "folder") {
            void workspace.deleteVaultFolder(target.vaultId, target.relPath);
          } else {
            void workspace.deleteVaultNote(target.vaultId, target.relPath);
          }
        }}
        previewSnapshot={previewSnapshot}
        activeBuffer={activeBuffer}
        onClosePreviewSnapshot={() => setPreviewSnapshot(null)}
        onRestoreSnapshot={(snap) => {
          if (!activeBuffer) return;
          if (activeBuffer.readOnly) {
            pushToast("Cannot restore onto a Read-Only vault note.", "error");
            setPreviewSnapshot(null);
            return;
          }
          saveDocSnapshot(activeBuffer.key, "Before restore", activeBuffer.title, activeBuffer.body);
          setSnapshotTick((t) => t + 1);
          workspace.editBuffer(activeBuffer.key, {
            title: activeBuffer.ref.kind === "draft" ? snap.title : activeBuffer.title,
            body: snap.body,
          });
          setPreviewSnapshot(null);
          pushToast("Checkpoint restored.", "success");
        }}
        activeConflict={activeConflict ?? null}
        conflictBuffer={conflictBuf ?? null}
        onResolveConflict={(key, choice) => void workspace.resolveConflict(key, choice)}
        onDismissConflict={workspace.dismissConflict}
        confirmDeleteDraft={confirmDeleteDraft}
        onCancelDeleteDraft={() => setConfirmDeleteDraft(null)}
        onConfirmDeleteDraft={(target) => {
          setConfirmDeleteDraft(null);
          void workspace.deleteDraft(target.id).then(() => {
            pushToast(`Deleted "${target.title || "Untitled Draft"}".`, "info");
          });
        }}
        onToast={pushToast}
      />

      {pendingReplaceDiff ? (
        <ProseCompareModal
          heading="Apply Hermes Rewrite"
          subtitle="Review the proposed replacement before updating your note. A version checkpoint is saved automatically."
          currentLabel="Current Note"
          currentTitle={pendingReplaceDiff.title}
          currentBody={pendingReplaceDiff.currentBody}
          incomingLabel="Proposed Rewrite"
          incomingTitle={pendingReplaceDiff.title}
          incomingBody={pendingReplaceDiff.incomingBody}
          applyLabel="Apply (Saves Checkpoint)"
          keepLabel="Cancel"
          assetContext={
            activeBuffer
              ? activeBuffer.ref.kind === "draft"
                ? { kind: "draft", draftId: activeBuffer.ref.draftId }
                : { kind: "vault", vaultId: activeBuffer.ref.vaultId }
              : undefined
          }
          onApply={() => void handleApplyReplaceDiff()}
          onKeep={() => setPendingReplaceDiff(null)}
        />
      ) : null}

      {snippetModalOpen ? (
        <SnippetManagerModal
          snippets={snippets}
          loading={snippetsLoading}
          error={snippetsError}
          onUpsert={async (input) => {
            const saved = await desk.upsertLyceumSnippet(input);
            setSnippets((prev) => {
              const exists = prev.some((s) => s.id === saved.id);
              return exists ? prev.map((s) => (s.id === saved.id ? saved : s)) : [...prev, saved];
            });
            pushToast(`Saved snippet /${saved.trigger}.`, "success");
          }}
          onDelete={async (id) => {
            await desk.deleteLyceumSnippet(id);
            setSnippets((prev) => prev.filter((s) => s.id !== id));
            pushToast("Deleted snippet.", "info");
          }}
          onClose={() => setSnippetModalOpen(false)}
        />
      ) : null}

      {commentDraft && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
              role="dialog"
              aria-modal="true"
              aria-label="Add margin note"
              onClick={(e) => {
                if (e.target === e.currentTarget) setCommentDraft(null);
              }}
            >
              <div className="flex max-h-[85vh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-card p-4 text-xs shadow-xl">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h2 className="text-sm font-semibold text-foreground">Add Margin Note</h2>
                  <button
                    type="button"
                    aria-label="Close margin note dialog"
                    onClick={() => setCommentDraft(null)}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
                <blockquote className="border-l-2 border-primary/50 pl-2 italic text-muted-foreground line-clamp-3">
                  “{commentDraft.anchor.quote_text}”
                </blockquote>
                <textarea
                  autoFocus
                  rows={4}
                  value={commentDraft.body}
                  onChange={(e) =>
                    setCommentDraft((prev) =>
                      prev ? { ...prev, body: e.target.value } : null,
                    )
                  }
                  placeholder="Write an editorial note (never modifies your Markdown prose)…"
                  className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCommentDraft(null)}
                    className="rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={commentSaving || !commentDraft.body.trim()}
                    onClick={() => void handleSubmitCommentDraft()}
                    className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {commentSaving ? "Saving…" : "Save Comment"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      {packagingTarget ? (
        <PackagingDrawer
          title={packagingTarget.title}
          body={packagingTarget.body}
          onClose={() => setPackagingTarget(null)}
          onNotify={pushToast}
        />
      ) : null}
    </main>
  );
}
