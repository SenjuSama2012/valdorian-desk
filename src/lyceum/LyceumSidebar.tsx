import { useState, type RefObject } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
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
} from "lucide-react";
import { DeskContextMenuWrapper, type DeskContextAction } from "@/components/ui/context-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeskToast } from "@/components/ui/toast";
import { useOpenAgentDrawer } from "@/conclave/deskScope";
import { isoDate } from "@/calendar/calendarModel";
import { errorMessage, useDesk, type DraftRecord, type MountedVault, type VaultSearchHit } from "@/desk";
import { formatEntityLink } from "@/desk/entityLinks";
import { FactionCorners } from "@/faction/FactionSeam";
import type { PaintId } from "@/look";
import {
  NOTE_TEMPLATES,
  renderTemplate,
  type DocRef,
  type FolderNode,
  type TreeItem,
} from "./lyceumModel";

export type LeftTab = "files" | "search" | "tags";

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
};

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
}: LyceumSidebarProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(() => new Set());
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);

  function treeItemContextActions(item: TreeItem): DeskContextAction[] {
    const deskLink =
      item.ref.kind === "vault"
        ? formatEntityLink({
            kind: "note",
            vaultId: item.ref.vaultId,
            relPath: item.ref.relPath,
          })
        : `/lyceum?draft=${item.ref.draftId}`;
    return [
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
              onClick={() => onChangeLeftTab(tab.id)}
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
                onClick={() => onCreateNewNote()}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <FilePlus2 size={12} aria-hidden="true" />
                New Note
              </button>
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
            ) : treeItems.length === 0 ? (
              <p className="px-1 text-muted-foreground">No notes in this view yet.</p>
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
