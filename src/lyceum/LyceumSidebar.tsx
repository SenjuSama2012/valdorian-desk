import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import {
  ArrowDownAZ,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  ChevronsDownUp,
  ChevronsUpDown,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Hash,
  Lock,
  Pin,
  PinOff,
  RefreshCw,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { DeskContextMenuWrapper, type DeskContextAction } from "@/components/ui/context-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeskToast } from "@/components/ui/toast";
import { useOpenAgentDrawer } from "@/conclave/deskScope";
import { isoDate } from "@/calendar/calendarModel";
import { errorMessage, useDesk, type DraftRecord, type MountedVault, type OkfEntrySummary, type VaultSearchHit } from "@/desk";
import { formatEntityLink } from "@/desk/entityLinks";
import {
  LYCEUM_SIDEBAR_WIDTH_DEFAULT,
  clampLyceumSidebarWidth,
  type LyceumTreeSortMode,
} from "@/desk/roomUiState";
import { FactionCorners } from "@/faction/FactionSeam";
import type { PaintId } from "@/look";
import {
  NOTE_TEMPLATES,
  renderTemplate,
  type DocRef,
  type FolderNode,
  type TreeItem,
} from "./lyceumModel";
import { SeriesSidebarPanel } from "./SeriesSidebarPanel";
import type { SeriesGroup, SeriesMember } from "./seriesModel";

export type LeftTab = "files" | "series" | "search" | "tags";

export type DeskSearchHit = {
  draftId: number;
  title: string;
  snippet: string;
  folder: string;
  dirty: boolean;
};

export type CombinedVaultSearchHit = VaultSearchHit & {
  vaultId: string;
  vaultName: string;
};

export type LyceumSidebarProps = {
  paint: PaintId;
  isCompact: boolean;
  loading: boolean;
  loadingVault: boolean;
  vaults: readonly MountedVault[];
  activeVaultId: string;
  activeVault: MountedVault | null;
  activeKey: string | null;
  drafts: readonly DraftRecord[];
  treeItems: readonly TreeItem[];
  folderTree: FolderNode;
  pinnedKeys: readonly string[];
  allTags: readonly [string, number][];
  selectedTag: string | null;
  leftTab: LeftTab;
  searchQuery: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  deskSearchHits: readonly DeskSearchHit[];
  vaultSearchHits: readonly CombinedVaultSearchHit[];
  searchingVault: boolean;
  onSelectVault: (vaultId: string) => void;
  onOpenMountModal: () => void;
  onToggleVaultReadOnly: (vault: MountedVault) => void;
  onRefreshVault: (vaultId: string) => void;
  onUnmountVault: (vault: MountedVault) => void;
  onChangeLeftTab: (tab: LeftTab) => void;
  onCreateNewNote: (title?: string, body?: string) => void;
  onOpenDailyNote: () => void;
  onOpenDocument: (ref: DocRef, opts?: { split?: boolean }) => void;
  onTogglePin: (key: string) => void;
  onRequestDeleteDraft: (draft: DraftRecord) => void;
  onSearchQueryChange: (query: string) => void;
  onSelectTag: (tag: string | null) => void;
  seriesGroups?: readonly SeriesGroup[];
  onReorderSeriesMember?: (group: SeriesGroup, index: number, delta: -1 | 1) => void;
  onCompileSeriesDraft?: (group: SeriesGroup) => void;
  onCompileSeriesPackage?: (group: SeriesGroup) => void;
  sidebarWidthPx?: number;
  onSidebarWidthChange?: (widthPx: number) => void;
  onSidebarResizeEnd?: () => void;
  treeFilterQuery?: string;
  onTreeFilterChange?: (q: string) => void;
  treeSortMode?: LyceumTreeSortMode;
  onToggleTreeSort?: () => void;
  collapsedFoldersMap?: Readonly<Record<string, boolean>>;
  onToggleFolderCollapsed?: (folderKey: string) => void;
  onSetAllFoldersCollapsed?: (folderPaths: readonly string[], collapsed: boolean) => void;
  onRequestNewFolder?: (parentFolder: string) => void;
  onRequestNewNoteInFolder?: (folder: string) => void;
  onRequestRenameFolder?: (folderPath: string, name: string) => void;
  onRequestDeleteFolder?: (folderPath: string) => void;
  onRequestRenameVaultNote?: (relPath: string, title: string, folder: string) => void;
  onRequestMoveVaultNote?: (relPath: string, folder: string) => void;
  onRequestDeleteVaultNote?: (relPath: string) => void;
  onRevealInOs?: (relPath: string | null) => void;
  onRequestCopyDraftToVault?: (draft: DraftRecord) => void;
  onCopyVaultNoteToDrafts?: (vaultId: string, relPath: string) => void;
};

function collectFolderPaths(node: FolderNode, out: string[] = []): string[] {
  for (const child of node.children) {
    out.push(child.path);
    collectFolderPaths(child, out);
  }
  return out;
}

export function LyceumSidebar({
  paint,
  isCompact,
  loading,
  loadingVault,
  vaults,
  activeVaultId,
  activeVault,
  activeKey,
  drafts,
  treeItems,
  folderTree,
  pinnedKeys,
  allTags,
  selectedTag,
  leftTab,
  searchQuery,
  searchInputRef,
  deskSearchHits,
  vaultSearchHits,
  searchingVault,
  onSelectVault,
  onOpenMountModal,
  onToggleVaultReadOnly,
  onRefreshVault,
  onUnmountVault,
  onChangeLeftTab,
  onCreateNewNote,
  onOpenDailyNote,
  onOpenDocument,
  onTogglePin,
  onRequestDeleteDraft,
  onSearchQueryChange,
  onSelectTag,
  seriesGroups = [],
  onReorderSeriesMember,
  onCompileSeriesDraft,
  onCompileSeriesPackage,
  sidebarWidthPx = LYCEUM_SIDEBAR_WIDTH_DEFAULT,
  onSidebarWidthChange,
  onSidebarResizeEnd,
  treeFilterQuery = "",
  onTreeFilterChange,
  treeSortMode = "alpha_asc",
  onToggleTreeSort,
  collapsedFoldersMap = {},
  onToggleFolderCollapsed,
  onSetAllFoldersCollapsed,
  onRequestNewFolder,
  onRequestNewNoteInFolder,
  onRequestRenameFolder,
  onRequestDeleteFolder,
  onRequestRenameVaultNote,
  onRequestMoveVaultNote,
  onRequestDeleteVaultNote,
  onRevealInOs,
  onRequestCopyDraftToVault,
  onCopyVaultNoteToDrafts,
}: LyceumSidebarProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [okfIndex, setOkfIndex] = useState<OkfEntrySummary[]>([]);
  const [okfLoading, setOkfLoading] = useState(false);
  const [okfError, setOkfError] = useState<string | null>(null);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const isOkfVault = activeVault?.kind === "okf_first_principles";

  useEffect(() => {
    if (!activeVault || activeVault.kind !== "okf_first_principles") {
      setOkfIndex([]);
      setOkfError(null);
      setOkfLoading(false);
      return;
    }
    let cancelled = false;
    setOkfLoading(true);
    setOkfError(null);
    void desk
      .vaultScanOkfIndex(activeVault.id)
      .then((entries) => {
        if (!cancelled) {
          setOkfIndex(entries);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setOkfError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setOkfLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, activeVault?.id, activeVault?.kind]);

  const okfByRelPath = useMemo(() => {
    const map = new Map<string, OkfEntrySummary>();
    for (const entry of okfIndex) {
      map.set(entry.rel_path, entry);
    }
    return map;
  }, [okfIndex]);

  function okfStandingBadge(relPath: string): { label: string; className: string } | null {
    const entry = okfByRelPath.get(relPath);
    if (!entry) return null;
    if (entry.is_principle) {
      return {
        label: "Principle",
        className: "border-primary/40 bg-primary/15 text-foreground",
      };
    }
    const lower = (entry.standing ?? "").toLowerCase();
    if (lower.includes("press")) {
      return { label: "Pressed", className: "border-primary/30 bg-primary/10 text-foreground" };
    }
    if (entry.doc_type.toLowerCase() === "source") {
      return { label: "Source", className: "border-border bg-muted text-muted-foreground" };
    }
    if (lower.includes("review") || entry.foundation_changed_lantern) {
      return { label: "Under Review", className: "border-amber-500/40 bg-amber-500/10 text-foreground" };
    }
    return null;
  }

  const isVaultView = activeVaultId !== "desk" && activeVault !== null;
  const isVaultWritable = isVaultView && !activeVault.read_only;
  const hasWritableVault = vaults.some((v) => !v.read_only);
  const allFolderPaths = collectFolderPaths(folderTree);
  const hasAnyCollapsed = allFolderPaths.some(
    (p) => collapsedFoldersMap[`${activeVaultId}:${p}`] === true,
  );
  const filterActive = treeFilterQuery.trim().length > 0;

  function handleResizePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!onSidebarWidthChange || isCompact) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startX: event.clientX, startWidth: sidebarWidthPx };
  }

  function handleResizePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current || !onSidebarWidthChange) return;
    const delta = event.clientX - dragRef.current.startX;
    const next = clampLyceumSidebarWidth(dragRef.current.startWidth + delta, window.innerWidth);
    onSidebarWidthChange(next);
  }

  function handleResizePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }
    onSidebarResizeEnd?.();
  }

  function folderContextActions(node: FolderNode): DeskContextAction[] {
    const actions: DeskContextAction[] = [];
    if (!isVaultView || isVaultWritable) {
      actions.push({
        id: "new-note-here",
        label: "New Note Here",
        onSelect: () => onRequestNewNoteInFolder?.(node.path),
      });
    }
    if (isVaultWritable) {
      actions.push({
        id: "new-subfolder",
        label: "New Subfolder",
        onSelect: () => onRequestNewFolder?.(node.path),
      });
      actions.push({
        id: "rename-folder",
        label: "Rename Folder",
        onSelect: () => onRequestRenameFolder?.(node.path, node.name),
      });
    }
    if (isVaultView && desk.isDesktop) {
      actions.push({
        id: "reveal-folder",
        label: "Reveal in File Manager",
        onSelect: () => onRevealInOs?.(node.path),
      });
    }
    if (isVaultWritable) {
      actions.push({
        id: "delete-folder",
        label: "Delete Empty Folder",
        onSelect: () => onRequestDeleteFolder?.(node.path),
      });
    }
    return actions;
  }

  function treeItemContextActions(item: TreeItem): DeskContextAction[] {
    const deskLink =
      item.ref.kind === "vault"
        ? formatEntityLink({
            kind: "note",
            vaultId: item.ref.vaultId,
            relPath: item.ref.relPath,
          })
        : `/lyceum?draft=${item.ref.draftId}`;
    const actions: DeskContextAction[] = [
      {
        id: "open-split",
        label: "Open in Split",
        onSelect: () => onOpenDocument(item.ref, { split: true }),
      },
      {
        id: "copy-link",
        label: "Copy Desk Link",
        onSelect: () => {
          void navigator.clipboard?.writeText(deskLink);
          pushToast(`Copied ${deskLink}`, "info");
        },
      },
      {
        id: "pin-focus",
        label: "Pin to Focus",
        onSelect: () => {
          void desk.addFocusLine(`${item.title} ${deskLink}`).then(
            () => pushToast(`Pinned "${item.title}" to Focus.`, "success"),
            (err: unknown) => pushToast(errorMessage(err), "error"),
          );
        },
      },
      {
        id: "send-hermes",
        label: "Send to Hermes",
        onSelect: () => {
          openAgentDrawer(`Help me with note ${deskLink} ("${item.title}").`);
        },
      },
    ];

    if (item.ref.kind === "vault") {
      const ref = item.ref;
      if (!item.readOnly) {
        actions.push({
          id: "rename-vault-note",
          label: "Rename",
          onSelect: () => onRequestRenameVaultNote?.(ref.relPath, item.title, item.folder),
        });
        actions.push({
          id: "move-vault-note",
          label: "Move to Folder…",
          onSelect: () => onRequestMoveVaultNote?.(ref.relPath, item.folder),
        });
      }
      actions.push({
        id: "copy-to-drafts",
        label: "Copy to Desk Drafts",
        onSelect: () => onCopyVaultNoteToDrafts?.(ref.vaultId, ref.relPath),
      });
      if (desk.isDesktop) {
        actions.push({
          id: "reveal-note",
          label: "Reveal in File Manager",
          onSelect: () => onRevealInOs?.(ref.relPath),
        });
      }
      if (!item.readOnly) {
        actions.push({
          id: "delete-vault-note",
          label: "Delete",
          onSelect: () => onRequestDeleteVaultNote?.(ref.relPath),
        });
      }
    } else {
      const draftId = item.ref.draftId;
      const draftObj = drafts.find((d) => d.id === draftId);
      if (draftObj && hasWritableVault) {
        actions.push({
          id: "copy-to-vault",
          label: "Copy to Vault…",
          onSelect: () => onRequestCopyDraftToVault?.(draftObj),
        });
      }
      if (draftObj) {
        actions.push({
          id: "delete-draft",
          label: "Delete",
          onSelect: () => onRequestDeleteDraft(draftObj),
        });
      }
    }
    return actions;
  }

  function renderFolderNode(node: FolderNode, depth = 0) {
    return (
      <div key={node.path || "root"}>
        {node.children.map((child) => {
          const folderKey = `${activeVaultId}:${child.path}`;
          const collapsed = !filterActive && collapsedFoldersMap[folderKey] === true;
          const isEmpty = child.children.length === 0 && child.items.length === 0;
          return (
            <div key={child.path}>
              <DeskContextMenuWrapper actions={folderContextActions(child)}>
                <button
                  type="button"
                  aria-expanded={!collapsed}
                  onClick={() => onToggleFolderCollapsed?.(folderKey)}
                  style={{ paddingLeft: `${depth * 10 + 6}px` }}
                  className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs font-medium hover:bg-accent/40 hover:text-foreground ${
                    isEmpty ? "text-muted-foreground/75" : "text-muted-foreground"
                  }`}
                >
                  {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                  {collapsed ? <Folder size={12} /> : <FolderOpen size={12} />}
                  <span className="truncate">{child.name}</span>
                </button>
              </DeskContextMenuWrapper>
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
            <DeskContextMenuWrapper key={item.key} actions={treeItemContextActions(item)}>
              <div
                style={{ paddingLeft: `${depth * 10 + 8}px` }}
                className={`group flex items-center justify-between gap-1 rounded px-1.5 py-1 text-xs ${
                  isActive ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/40"
                }`}
              >
                <button
                  type="button"
                  onClick={(event) =>
                    onOpenDocument(item.ref, { split: event.ctrlKey || event.metaKey })
                  }
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  <FileText size={12} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{item.title}</span>
                  {isOkfVault && item.ref.kind === "vault" ? (() => {
                    const badge = okfStandingBadge(item.ref.relPath);
                    return badge ? (
                      <span
                        className={`ml-auto shrink-0 rounded border px-1 py-0 text-[9px] font-medium ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    ) : null;
                  })() : null}
                </button>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                  <button
                    type="button"
                    aria-label={isPinned ? `Unpin ${item.title}` : `Pin ${item.title}`}
                    onClick={() => onTogglePin(item.key)}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    {isPinned ? <PinOff size={11} /> : <Pin size={11} />}
                  </button>
                  {draftObj ? (
                    <button
                      type="button"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => onRequestDeleteDraft(draftObj)}
                      className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 size={11} />
                    </button>
                  ) : null}
                </div>
              </div>
            </DeskContextMenuWrapper>
          );
        })}
      </div>
    );
  }

  const trimmedQuery = searchQuery.trim();
  const hasAnySearchResults = deskSearchHits.length > 0 || vaultSearchHits.length > 0;

  return (
    <aside
      style={!isCompact ? { width: `${sidebarWidthPx}px` } : undefined}
      className={`flex shrink-0 flex-col border-r border-border bg-card ${
        isCompact ? "absolute inset-y-0 left-0 z-20 w-64 max-w-[85vw] shadow-xl" : "relative bg-card/75"
      }`}
      aria-label="Vaults and files"
    >
      {!isCompact && onSidebarWidthChange ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize vault explorer sidebar"
          aria-valuenow={sidebarWidthPx}
          aria-valuemin={220}
          aria-valuemax={480}
          tabIndex={0}
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={handleResizePointerUp}
          onDoubleClick={() => {
            onSidebarWidthChange(LYCEUM_SIDEBAR_WIDTH_DEFAULT);
            onSidebarResizeEnd?.();
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              onSidebarWidthChange(clampLyceumSidebarWidth(sidebarWidthPx - 16, window.innerWidth));
              onSidebarResizeEnd?.();
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              onSidebarWidthChange(clampLyceumSidebarWidth(sidebarWidthPx + 16, window.innerWidth));
              onSidebarResizeEnd?.();
            }
          }}
          className="absolute inset-y-0 -right-1 z-20 w-2 cursor-col-resize hover:bg-primary/25 focus-visible:bg-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      ) : null}
      <FactionCorners paint={paint} />
      {/* Vault Switcher */}
      <div className="space-y-1.5 border-b border-border p-2 text-xs">
        <div className="flex items-center gap-1">
          <select
            aria-label="Active vault"
            value={activeVaultId}
            onChange={(event) => onSelectVault(event.target.value)}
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
            onClick={onOpenMountModal}
            className="rounded border border-border bg-background p-1.5 hover:bg-accent"
          >
            <FolderPlus size={13} aria-hidden="true" />
          </button>
        </div>

        {activeVault ? (
          <div className="space-y-1">
            {isOkfVault ? (
              <div className="flex items-center justify-between gap-1 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                <span>OKF v0.3 · {activeVault.read_only ? "Read-Only" : "Read-Write"}</span>
                {okfLoading ? (
                  <span className="text-muted-foreground">Scanning…</span>
                ) : (
                  <span className="text-muted-foreground">{okfIndex.length} entries</span>
                )}
              </div>
            ) : null}
            {isOkfVault && okfError ? (
              <p className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive">
                OKF scan unavailable
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
            <button
              type="button"
              onClick={() => onToggleVaultReadOnly(activeVault)}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 hover:bg-accent"
            >
              {activeVault.read_only ? <Lock size={10} /> : <Unlock size={10} />}
              {activeVault.read_only ? "Read-Only" : "Read-Write"}
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Refresh vault"
                onClick={() => onRefreshVault(activeVault.id)}
                className="rounded p-1 hover:bg-accent"
              >
                <RefreshCw size={11} className={loadingVault ? "animate-spin" : undefined} />
              </button>
              <button
                type="button"
                aria-label={`Unmount ${activeVault.name}`}
                onClick={() => onUnmountVault(activeVault)}
                className="rounded px-1.5 py-0.5 text-destructive hover:bg-destructive/10"
              >
                Unmount
              </button>
            </div>
            </div>
          </div>
        ) : null}

        {/* Left Sidebar Mode Tabs */}
        <div className="grid grid-cols-4 gap-1 pt-0.5" role="tablist">
          {(
            [
              { id: "files", label: "Files" },
              { id: "series", label: "Series" },
              { id: "search", label: "Search" },
              { id: "tags", label: "Tags" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={leftTab === tab.id}
              onClick={() => onChangeLeftTab(tab.id)}
              className={`truncate rounded px-1 py-1 text-center text-[11px] font-medium ${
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
        {leftTab === "series" ? (
          <SeriesSidebarPanel
            groups={seriesGroups}
            activeKey={activeKey}
            onOpenMember={(member: SeriesMember) => onOpenDocument(member.ref)}
            onReorderMember={(group, index, delta) => onReorderSeriesMember?.(group, index, delta)}
            onCompileDraft={(group) => onCompileSeriesDraft?.(group)}
            onCompileToPackage={(group) => onCompileSeriesPackage?.(group)}
          />
        ) : leftTab === "files" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={activeVault?.read_only === true}
                title={
                  activeVault?.read_only === true
                    ? "Vault is Read-Only — unlock write mode to create notes"
                    : "Create a new note"
                }
                onClick={() => onCreateNewNote()}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <FilePlus2 size={12} aria-hidden="true" />
                New Note
              </button>
              {isVaultWritable ? (
                <button
                  type="button"
                  title="New folder"
                  aria-label="New folder"
                  onClick={() => onRequestNewFolder?.("")}
                  className="rounded border border-border bg-background p-1.5 hover:bg-accent"
                >
                  <FolderPlus size={12} aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                title="Open or create today's Daily Note"
                aria-label="Open Daily Note"
                onClick={onOpenDailyNote}
                className="rounded border border-border bg-background p-1.5 hover:bg-accent"
              >
                <CalendarDays size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={activeVault?.read_only === true}
                title={
                  activeVault?.read_only === true
                    ? "Vault is Read-Only — unlock write mode to insert templates"
                    : "Create a note from a template"
                }
                onClick={() => setTemplateMenuOpen((v) => !v)}
                className="rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-40"
              >
                Template
              </button>
            </div>

            {onTreeFilterChange ? (
              <div className="flex items-center gap-1">
                <div className="relative min-w-0 flex-1">
                  <input
                    type="search"
                    value={treeFilterQuery}
                    onChange={(e) => onTreeFilterChange(e.target.value)}
                    placeholder="Filter files…"
                    aria-label="Filter files and folders"
                    className="w-full rounded border border-border bg-background px-2 py-1 pr-6 text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  {filterActive ? (
                    <button
                      type="button"
                      aria-label="Clear filter"
                      onClick={() => onTreeFilterChange("")}
                      className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                    >
                      <X size={10} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  title={treeSortMode === "mtime_desc" ? "Sorted by Modified (click for A–Z)" : "Sorted A–Z (click for Modified)"}
                  aria-label="Toggle file sort order"
                  onClick={() => onToggleTreeSort?.()}
                  className="rounded border border-border bg-background p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  {treeSortMode === "mtime_desc" ? (
                    <Clock size={12} aria-hidden="true" />
                  ) : (
                    <ArrowDownAZ size={12} aria-hidden="true" />
                  )}
                </button>
                {allFolderPaths.length > 0 ? (
                  <button
                    type="button"
                    title={hasAnyCollapsed ? "Expand all folders" : "Collapse all folders"}
                    aria-label={hasAnyCollapsed ? "Expand all folders" : "Collapse all folders"}
                    onClick={() => onSetAllFoldersCollapsed?.(allFolderPaths, !hasAnyCollapsed)}
                    className="rounded border border-border bg-background p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    {hasAnyCollapsed ? (
                      <ChevronsUpDown size={12} aria-hidden="true" />
                    ) : (
                      <ChevronsDownUp size={12} aria-hidden="true" />
                    )}
                  </button>
                ) : null}
              </div>
            ) : null}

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
                      onCreateNewNote(rendered.title, rendered.body);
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
                      onClick={() => onOpenDocument(item.ref)}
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
            ) : folderTree.children.length === 0 && folderTree.items.length === 0 ? (
              <p className="px-1 text-muted-foreground">
                {filterActive ? "No matching notes or folders." : "No notes in this view yet."}
              </p>
            ) : (
              renderFolderNode(folderTree)
            )}
          </div>
        ) : null}

        {leftTab === "search" ? (
          <div className="space-y-2.5">
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchQueryChange(event.target.value)}
              placeholder="Search Desk & Vaults… (Ctrl+Shift+F)"
              aria-label="Full-text search across Desk drafts and vaults"
              className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
            />
            {trimmedQuery.length < 2 ? (
              <p className="text-muted-foreground">
                Type at least 2 characters to search Desk Drafts and mounted vaults.
              </p>
            ) : (
              <div className="space-y-3">
                {deskSearchHits.length > 0 ? (
                  <div className="space-y-1">
                    <div className="px-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Desk Drafts ({deskSearchHits.length})
                    </div>
                    <ul className="space-y-1">
                      {deskSearchHits.map((hit) => (
                        <li key={`desk-${hit.draftId}`}>
                          <button
                            type="button"
                            onClick={(event) =>
                              onOpenDocument(
                                { kind: "draft", draftId: hit.draftId },
                                { split: event.ctrlKey || event.metaKey },
                              )
                            }
                            className="w-full rounded border border-border/60 bg-background/60 p-2 text-left hover:bg-accent/50"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-medium">
                                {hit.title || "Untitled"}
                              </span>
                              <span className="shrink-0 rounded border border-border bg-card px-1 py-0.5 text-[9px] font-semibold uppercase text-muted-foreground">
                                Desk Draft
                              </span>
                            </div>
                            {hit.snippet ? (
                              <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                                {hit.snippet}
                              </div>
                            ) : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {searchingVault ? (
                  <p className="text-muted-foreground">Searching vault files…</p>
                ) : vaultSearchHits.length > 0 ? (
                  <div className="space-y-1">
                    <div className="px-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Vault Notes ({vaultSearchHits.length})
                    </div>
                    <ul className="space-y-1">
                      {vaultSearchHits.map((hit) => (
                        <li key={`${hit.vaultId}:${hit.rel_path}:${hit.line}`}>
                          <button
                            type="button"
                            onClick={(event) =>
                              onOpenDocument(
                                {
                                  kind: "vault",
                                  vaultId: hit.vaultId,
                                  relPath: hit.rel_path,
                                },
                                { split: event.ctrlKey || event.metaKey },
                              )
                            }
                            className="w-full rounded border border-border/60 bg-background/60 p-2 text-left hover:bg-accent/50"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-medium">{hit.title}</span>
                              <div className="flex shrink-0 items-center gap-1">
                                <span className="rounded border border-primary/40 bg-primary/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-foreground">
                                  Vault · {hit.vaultName}
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  L{hit.line}
                                </span>
                              </div>
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                              {hit.snippet}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {!searchingVault && !hasAnySearchResults ? (
                  <p className="text-muted-foreground">No matches found.</p>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

        {leftTab === "tags" ? (
          <div className="space-y-2">
            {selectedTag ? (
              <button
                type="button"
                onClick={() => onSelectTag(null)}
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
                      onSelectVault("desk");
                      onSelectTag(tag);
                      onChangeLeftTab("files");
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
  );
}
