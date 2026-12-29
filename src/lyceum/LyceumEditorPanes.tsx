import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  Lock,
  Package,
  Save,
  Send,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { BoardTargetPicker } from "@/boards/BoardTargetPicker";
import type { BoardRecord, MountedVault } from "@/desk";
import { WritingSprintChip } from "@/focus/SprintDeltaChip";
import {
  computeWordGoalPercent,
  computeWritingPace,
  readLyceumWordGoals,
  sanitizeWordGoalKey,
  setLyceumWordGoalEntry,
  writeLyceumWordGoals,
} from "@/desk/tierCHelpers";
import { FactionWatermark } from "@/faction/FactionSeam";
import { useLook } from "@/look";
import { Markdown, setFenceLanguage } from "@/markdown";
import type { AssetContext } from "@/markdown/parser";
import type { TransclusionLookup } from "@/markdown/transclusion";
import type { LyceumSnippet } from "@/desk";
import type { PaperSurfaceId } from "@/desk/roomUiState";
import { assetUrl, getSurfaceEntry } from "@/lib/assetManifest";
import { PaperSurfacePopover } from "./PaperSurfacePopover";
import { ReadabilityChip } from "./ReadabilityChip";
import type { MarginaliaAnchor } from "./marginaliaAnchor";
import type { CiteCandidate, CodeMirrorEditorHandle } from "./CodeMirrorEditor";
import { LazyCodeMirrorEditor } from "./LazyCodeMirrorEditor";
import { OkfHoldingDraftBar } from "./OkfHoldingDraftBar";
import { PipelineStagePill } from "./PipelineStagePill";
import { adjustAdjacentSplitRatios, normalizeSplitRatios } from "./lyceumLayout";
import { computeWritingStats } from "./lyceumModel";
import type {
  DocBuffer,
  PaneMode,
  PaneState,
  PendingEditorAction,
  PendingScroll,
} from "./lyceumWorkspace";

export type LyceumEditorPanesProps = {
  custodes: boolean;
  isCompact: boolean;
  panes: readonly PaneState[];
  activePaneId: string;
  buffers: Readonly<Record<string, DocBuffer>>;
  splitRatios: readonly number[];
  boards: readonly BoardRecord[];
  vaults?: readonly MountedVault[];
  wikiCandidates: readonly string[];
  citeCandidates?: readonly CiteCandidate[];
  paperSurfaceByPane?: Readonly<Record<string, PaperSurfaceId>>;
  onChangePaperSurface?: (slotKey: string, next: PaperSurfaceId) => void;
  customSnippets?: readonly LyceumSnippet[];
  onOpenSnippetManager?: () => void;
  onUploadImage?: (buf: DocBuffer, file: File) => Promise<string | null>;
  transclusionLookup?: TransclusionLookup;
  onInsertCitationFootnote?: (docKey: string, key: string, referenceLine: string) => void;
  onOkfDraftCreated?: (
    target: { kind: "draft"; draftId: number } | { kind: "vault"; vaultId: string; relPath: string },
  ) => void;
  onPipelineNotify?: (message: string, tone: "success" | "error" | "info") => void;
  isWikiLinkResolved?: (rawTarget: string) => boolean;
  wikiVersion?: number | string;
  wordGoals?: Readonly<Record<string, number>>;
  onSaveWordGoal?: (goalKey: string, targetWords: number | null) => void;
  pendingEditorActions: Readonly<Record<string, PendingEditorAction>>;
  pendingScrolls: Readonly<Record<string, PendingScroll>>;
  onResizeSplitRatios: (nextRatios: number[]) => void;
  onSetActivePane: (paneId: string) => void;
  onSetActiveTab: (paneId: string, key: string) => void;
  onCloseTab: (paneId: string, key: string) => void;
  onClosePane: (paneId: string) => void;
  onSetPaneMode: (paneId: string, mode: PaneMode) => void;
  onToggleFocusDim: (paneId: string) => void;
  onUpdateBufferField: (
    key: string,
    patch: Partial<Pick<DocBuffer, "title" | "body" | "folder" | "tagsText">>,
  ) => void;
  onCreateNewNote: () => void;
  onOpenQuickSwitcher: () => void;
  onSaveCheckpoint: (buf: DocBuffer) => void;
  onCopyCleanMarkdown: (buf: DocBuffer) => void;
  onExportMarkdown: (buf: DocBuffer) => void;
  onOpenPackaging?: (buf: DocBuffer) => void;
  onPushDraftToBoard: (
    buf: DocBuffer,
    boardId: number,
    columnId: number,
  ) => Promise<void>;
  onPushBoardError: (message: string) => void;
  onAskHermes: (buf: DocBuffer) => void;
  onWikiLinkClick: (
    target: string,
    event?: Pick<ReactMouseEvent, "ctrlKey" | "metaKey">,
  ) => void;
  onExternalLinkClick: (href: string, shiftKey: boolean) => void;
  onSelectionAction: (
    paneId: string,
    buf: DocBuffer,
    action: "explain" | "tighten" | "expand" | "quote" | "focus",
    selectionText: string,
    surrounding: string,
    options?: { playbookMode?: boolean },
  ) => void;
  onCommentSelection?: (buf: DocBuffer, anchor: MarginaliaAnchor) => void;
  consumePendingAction: (paneId: string, docKey: string) => PendingEditorAction | null;
  consumePendingScroll: (paneId: string, docKey: string) => PendingScroll | null;
  onEditorHandleReady: (paneId: string, handle: CodeMirrorEditorHandle | null) => void;
};

type DragState = {
  dividerIndex: number;
  startX: number;
  startRatios: number[];
  containerWidth: number;
};

export function LyceumEditorPanes({
  custodes,
  isCompact,
  panes,
  activePaneId,
  buffers,
  splitRatios,
  boards,
  vaults = [],
  wikiCandidates,
  citeCandidates = [],
  paperSurfaceByPane = {},
  onChangePaperSurface,
  customSnippets = [],
  onOpenSnippetManager,
  onUploadImage,
  transclusionLookup,
  onInsertCitationFootnote,
  onOkfDraftCreated,
  onPipelineNotify,
  isWikiLinkResolved,
  wikiVersion = 0,
  wordGoals: controlledWordGoals,
  onSaveWordGoal,
  pendingEditorActions,
  pendingScrolls,
  onResizeSplitRatios,
  onSetActivePane,
  onSetActiveTab,
  onCloseTab,
  onClosePane,
  onSetPaneMode,
  onToggleFocusDim,
  onUpdateBufferField,
  onCreateNewNote,
  onOpenQuickSwitcher,
  onSaveCheckpoint,
  onCopyCleanMarkdown,
  onExportMarkdown,
  onOpenPackaging,
  onPushDraftToBoard,
  onPushBoardError,
  onAskHermes,
  onWikiLinkClick,
  onExternalLinkClick,
  onSelectionAction,
  onCommentSelection,
  consumePendingAction,
  consumePendingScroll,
  onEditorHandleReady,
}: LyceumEditorPanesProps) {
  const { paint, perfCompat } = useLook();
  const [propsOpenByPane, setPropsOpenByPane] = useState<Readonly<Record<string, boolean>>>({});
  const [pushPickerOpen, setPushPickerOpen] = useState(false);
  const [localWordGoals, setLocalWordGoals] = useState<Record<string, number>>(() =>
    controlledWordGoals ? {} : readLyceumWordGoals(),
  );
  const wordGoals = controlledWordGoals ?? localWordGoals;
  const [editingGoalPaneId, setEditingGoalPaneId] = useState<string | null>(null);
  const [goalInputText, setGoalInputText] = useState("");
  const [paceTickMs, setPaceTickMs] = useState<number>(() => Date.now());
  const sessionStartsRef = useRef<Map<string, { startWords: number; startedAt: number }>>(
    new Map(),
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const readScrollRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());

  // Consume pending #Heading scroll requests in Read mode (scoped to pane container)
  useEffect(() => {
    for (const pane of panes) {
      if (pane.mode !== "read" || !pane.activeKey) continue;
      const pending = pendingScrolls[pane.id];
      if (!pending || pending.targetDocKey !== pane.activeKey) continue;
      const consumed = consumePendingScroll(pane.id, pane.activeKey);
      if (!consumed) continue;
      const scrollHost = readScrollRefs.current.get(pane.id);
      const targetEl = scrollHost?.querySelector(`#md-heading-${Math.max(0, consumed.line - 1)}`);
      if (targetEl instanceof HTMLElement) {
        targetEl.scrollIntoView({ block: "start" });
      }
    }
  }, [panes, pendingScrolls, consumePendingScroll]);

  const visiblePanes = isCompact
    ? panes.filter((p) => p.id === activePaneId).length > 0
      ? panes.filter((p) => p.id === activePaneId)
      : panes.slice(0, 1)
    : panes;

  useEffect(() => {
    const nowMs = Date.now();
    for (const pane of visiblePanes) {
      const buf = pane.activeKey ? (buffers[pane.activeKey] ?? null) : null;
      if (!buf) {
        continue;
      }
      const gKey = sanitizeWordGoalKey(buf.ref);
      if (gKey && !sessionStartsRef.current.has(gKey)) {
        sessionStartsRef.current.set(gKey, {
          startWords: computeWritingStats(buf.body).words,
          startedAt: nowMs,
        });
      }
    }
  }, [visiblePanes, buffers]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPaceTickMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  function openGoalEditor(paneId: string, existingGoal: number | undefined) {
    setEditingGoalPaneId(paneId);
    setGoalInputText(existingGoal !== undefined ? String(existingGoal) : "1500");
  }

  function saveGoalEditor(goalKey: string | null) {
    if (goalKey) {
      const parsed = Number.parseInt(goalInputText.trim(), 10);
      const nextTarget =
        Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 1_000_000 ? parsed : null;
      if (onSaveWordGoal) {
        onSaveWordGoal(goalKey, nextTarget);
      } else {
        const updated = writeLyceumWordGoals(setLyceumWordGoalEntry(localWordGoals, goalKey, nextTarget));
        setLocalWordGoals(updated);
      }
    }
    setEditingGoalPaneId(null);
    setGoalInputText("");
  }

  function clearGoalEditor(goalKey: string | null) {
    if (goalKey) {
      if (onSaveWordGoal) {
        onSaveWordGoal(goalKey, null);
      } else {
        const updated = writeLyceumWordGoals(setLyceumWordGoalEntry(localWordGoals, goalKey, null));
        setLocalWordGoals(updated);
      }
    }
    setEditingGoalPaneId(null);
    setGoalInputText("");
  }

  const normalizedRatios = normalizeSplitRatios(splitRatios, visiblePanes.length);

  function handleDividerPointerDown(
    dividerIndex: number,
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    const container = containerRef.current;
    if (!container) return;
    const width = container.getBoundingClientRect().width;
    if (width <= 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      dividerIndex,
      startX: event.clientX,
      startRatios: normalizedRatios,
      containerWidth: width,
    };
  }

  function handleDividerPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaPercent = ((event.clientX - drag.startX) / drag.containerWidth) * 100;
    const next = adjustAdjacentSplitRatios(drag.startRatios, drag.dividerIndex, deltaPercent);
    onResizeSplitRatios(next);
  }

  function handleDividerPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleDividerKeyDown(
    dividerIndex: number,
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onResizeSplitRatios(adjustAdjacentSplitRatios(normalizedRatios, dividerIndex, -2));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onResizeSplitRatios(adjustAdjacentSplitRatios(normalizedRatios, dividerIndex, 2));
    }
  }

  return (
    <div ref={containerRef} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {visiblePanes.map((pane, paneIndex) => {
        const buf = pane.activeKey ? (buffers[pane.activeKey] ?? null) : null;
        const isActivePane = pane.id === activePaneId;
        const isPropsOpen = propsOpenByPane[pane.id] === true;
        const stats = buf ? computeWritingStats(buf.body) : null;
        const ratio = normalizedRatios[paneIndex] ?? 100 / Math.max(1, visiblePanes.length);

        return (
          <Fragment key={pane.id}>
            {paneIndex > 0 && !isCompact ? (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize panes ${paneIndex} and ${paneIndex + 1}`}
                aria-valuemin={25}
                aria-valuemax={75}
                aria-valuenow={Math.round(normalizedRatios[paneIndex - 1] ?? 50)}
                tabIndex={0}
                onPointerDown={(e) => handleDividerPointerDown(paneIndex - 1, e)}
                onPointerMove={handleDividerPointerMove}
                onPointerUp={handleDividerPointerUp}
                onPointerCancel={handleDividerPointerUp}
                onKeyDown={(e) => handleDividerKeyDown(paneIndex - 1, e)}
                className="w-1.5 shrink-0 cursor-col-resize bg-border/70 transition-colors hover:bg-primary/60 focus-visible:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            ) : null}

            <section
              onMouseDown={() => onSetActivePane(pane.id)}
              style={
                isCompact
                  ? undefined
                  : { flexGrow: ratio, flexShrink: 1, flexBasis: 0 }
              }
              className={`flex min-w-0 flex-col overflow-hidden ${
                isCompact ? "flex-1" : ""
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
                          onClick={() => onSetActiveTab(pane.id, tabKey)}
                          className="flex max-w-36 items-center gap-1 truncate"
                        >
                          {tabBuf?.readOnly ? <Lock size={10} aria-hidden="true" /> : null}
                          <span className="truncate">
                            {tabBuf?.title.trim() || "Untitled"}
                          </span>
                          {tabBuf?.dirty ? (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-primary"
                              aria-label="Unsaved"
                            />
                          ) : null}
                        </button>
                        <button
                          type="button"
                          aria-label={`Close tab ${tabBuf?.title || "Untitled"}`}
                          onClick={() => onCloseTab(pane.id, tabKey)}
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
                    onClick={() => onClosePane(pane.id)}
                    className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X size={12} />
                  </button>
                ) : null}
              </div>

              {!buf ? (
                <div className="relative flex flex-1 flex-col items-center justify-center gap-2 overflow-hidden p-6 text-center text-xs text-muted-foreground">
                  <FactionWatermark paint={paint} roomId="writing-desk" />
                  <BookOpen size={24} className="relative z-10 opacity-40" aria-hidden="true" />
                  <p className="relative z-10">The page is blank.</p>
                  <div className="relative z-10 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onCreateNewNote}
                      className="rounded bg-primary px-3 py-1 font-medium text-primary-foreground"
                    >
                      New Draft
                    </button>
                    <button
                      type="button"
                      onClick={onOpenQuickSwitcher}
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
                            onUpdateBufferField(buf.key, { title: event.target.value })
                          }
                          aria-label="Draft title"
                          placeholder="Untitled Draft"
                          className={`min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none ${
                            custodes ? "faction-masthead" : ""
                          }`}
                        />
                      ) : (
                        <h1
                          className={`truncate text-lg font-semibold ${
                            custodes ? "faction-masthead" : ""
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
                      {buf.detached ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-destructive">
                          Removed on disk
                        </span>
                      ) : null}
                    </div>

                    {/* Mode & Action Controls */}
                    <div className="flex flex-wrap items-center gap-1 text-[11px]">
                      <PipelineStagePill
                        docKind={buf.ref.kind}
                        docRef={
                          buf.ref.kind === "draft"
                            ? String(buf.ref.draftId)
                            : `${buf.ref.vaultId}:${buf.ref.relPath}`
                        }
                        docTitle={buf.title || "Untitled"}
                        docExcerpt={buf.body.slice(0, 500)}
                        boards={boards}
                        onNotify={onPipelineNotify}
                      />
                      <WritingSprintChip
                        docKind={buf.ref.kind}
                        docRef={
                          buf.ref.kind === "draft"
                            ? String(buf.ref.draftId)
                            : `${buf.ref.vaultId}:${buf.ref.relPath}`
                        }
                        title={buf.title || "Untitled"}
                        currentWords={computeWritingStats(buf.body).words}
                      />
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
                            onClick={() => onSetPaneMode(pane.id, m.id)}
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
                          onClick={() => onToggleFocusDim(pane.id)}
                          className={`rounded border px-1.5 py-0.5 ${
                            pane.focusDim
                              ? "border-primary bg-accent text-accent-foreground"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Dim
                        </button>
                      ) : null}

                      <PaperSurfacePopover
                        value={
                          Object.prototype.hasOwnProperty.call(paperSurfaceByPane, String(paneIndex))
                            ? (paperSurfaceByPane[String(paneIndex)] ?? "clean-matte")
                            : "clean-matte"
                        }
                        onSelect={(next) => onChangePaperSurface?.(String(paneIndex), next)}
                      />

                      <button
                        type="button"
                        title="Save version checkpoint"
                        aria-label="Save version checkpoint"
                        onClick={() => onSaveCheckpoint(buf)}
                        className="rounded border border-border bg-background p-1 hover:bg-accent"
                      >
                        <Save size={12} aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        title="Copy clean Markdown (strips frontmatter & wiki-links)"
                        aria-label="Copy clean Markdown"
                        onClick={() => onCopyCleanMarkdown(buf)}
                        className="rounded border border-border bg-background p-1 hover:bg-accent"
                      >
                        <Copy size={12} aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        title="Export .md"
                        aria-label="Export Markdown file"
                        onClick={() => onExportMarkdown(buf)}
                        className="rounded border border-border bg-background p-1 hover:bg-accent"
                      >
                        <Download size={12} aria-hidden="true" />
                      </button>

                      {onOpenPackaging ? (
                        <button
                          type="button"
                          onClick={() => onOpenPackaging(buf)}
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[11px] hover:bg-accent"
                        >
                          <Package size={12} aria-hidden="true" />
                          Package
                        </button>
                      ) : null}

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
                        onClick={() => onAskHermes(buf)}
                        className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
                      >
                        <Bot size={12} aria-hidden="true" />
                        Hermes
                      </button>
                    </div>
                  </div>

                  {/* First Principles OKF v0.3 Holding 1-Click Drafting */}
                  {buf.ref.kind === "vault" &&
                  vaults.some(
                    (v) =>
                      buf.ref.kind === "vault" &&
                      v.id === buf.ref.vaultId &&
                      v.kind === "okf_first_principles",
                  ) ? (
                    <OkfHoldingDraftBar
                      vaultId={buf.ref.vaultId}
                      relPath={buf.ref.relPath}
                      writableVaults={vaults.filter((v) => !v.read_only)}
                      onDraftCreated={(target) => onOkfDraftCreated?.(target)}
                      onNotify={(msg, tone) => onPipelineNotify?.(msg, tone)}
                    />
                  ) : null}

                  {/* Push to Board inline bar (Desk Drafts) */}
                  {pushPickerOpen && isActivePane && buf.ref.kind === "draft" ? (
                    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2 text-xs">
                      <span>Push to Board:</span>
                      <BoardTargetPicker
                        boards={boards}
                        layout="inline"
                        boardAriaLabel="Target board"
                        columnAriaLabel="Target column"
                        submitLabel="Create Card"
                        onSubmit={async (targetBoardId, targetColumnId) => {
                          await onPushDraftToBoard(buf, targetBoardId, targetColumnId);
                          setPushPickerOpen(false);
                        }}
                        onError={onPushBoardError}
                      />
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
                        aria-expanded={isPropsOpen}
                        onClick={() =>
                          setPropsOpenByPane((prev) => ({
                            ...prev,
                            [pane.id]: prev[pane.id] !== true,
                          }))
                        }
                        className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                      >
                        {isPropsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                        <span>
                          Properties
                          {buf.properties.length > 0 ? ` (${buf.properties.length})` : ""}
                        </span>
                      </button>
                      {isPropsOpen ? (
                        buf.ref.kind === "draft" ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 pb-1">
                            <input
                              value={buf.folder}
                              onChange={(e) =>
                                onUpdateBufferField(buf.key, { folder: e.target.value })
                              }
                              placeholder="Folder (e.g. Research/Notes)"
                              aria-label="Draft folder"
                              className="w-44 rounded border border-border bg-background px-2 py-0.5 text-xs"
                            />
                            <input
                              value={buf.tagsText}
                              onChange={(e) =>
                                onUpdateBufferField(buf.key, { tagsText: e.target.value })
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
                  {(() => {
                    const slotKey = String(paneIndex);
                    const panePaper: PaperSurfaceId = Object.prototype.hasOwnProperty.call(
                      paperSurfaceByPane,
                      slotKey,
                    )
                      ? (paperSurfaceByPane[slotKey] ?? "clean-matte")
                      : "clean-matte";
                    const surfaceEntry =
                      !perfCompat && panePaper !== "clean-matte"
                        ? getSurfaceEntry(panePaper)
                        : null;
                    const surfaceHref = surfaceEntry ? assetUrl(surfaceEntry.path) : "";
                    return (
                      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                        {surfaceHref ? (
                          <>
                            <div
                              aria-hidden="true"
                              className="desk-paper-surface pointer-events-none absolute inset-0 opacity-[0.18] dark:opacity-[0.10]"
                              style={{
                                backgroundImage: `url("${surfaceHref}")`,
                                backgroundRepeat: "repeat",
                                backgroundSize:
                                  panePaper === "ruled-linen"
                                    ? "auto var(--editor-line-height, 1.7em)"
                                    : "512px 512px",
                              }}
                            />
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0"
                              style={{
                                backgroundColor:
                                  "color-mix(in oklch, var(--desk-surface) 88%, transparent)",
                              }}
                            />
                          </>
                        ) : null}
                        <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
                  {pane.mode === "read" ? (
                    <div
                      ref={(el) => {
                        readScrollRefs.current.set(pane.id, el);
                      }}
                      className="min-h-0 flex-1 overflow-y-auto px-6 py-4"
                    >
                      <div className="mx-auto max-w-[74ch]">
                        <Markdown
                          source={buf.body}
                          headingIds
                          assetContext={
                            buf.ref.kind === "draft"
                              ? ({ kind: "draft", draftId: buf.ref.draftId } satisfies AssetContext)
                              : ({ kind: "vault", vaultId: buf.ref.vaultId } satisfies AssetContext)
                          }
                          transclusionLookup={transclusionLookup}
                          isWikiLinkResolved={isWikiLinkResolved}
                          onLanguage={
                            buf.readOnly
                              ? undefined
                              : (lineIdx, lang) =>
                                  onUpdateBufferField(buf.key, {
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
                                  onUpdateBufferField(buf.key, { body: lines.join("\n") });
                                }
                          }
                          onWikiLinkClick={(target, event) => onWikiLinkClick(target, event)}
                          onLinkClick={(href, event) => {
                            event.preventDefault();
                            onExternalLinkClick(href, event.shiftKey);
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <LazyCodeMirrorEditor
                      paneId={pane.id}
                      docKey={buf.key}
                      docTitle={buf.title}
                      value={buf.body}
                      livePreview={pane.mode === "live"}
                      focusDim={pane.focusDim}
                      readOnly={buf.readOnly}
                      wikiCandidates={wikiCandidates}
                      citeCandidates={citeCandidates}
                      customSnippets={customSnippets}
                      onOpenSnippetManager={onOpenSnippetManager}
                      onUploadImage={
                        onUploadImage ? (file) => onUploadImage(buf, file) : undefined
                      }
                      onInsertCitationFootnote={(key, referenceLine) =>
                        onInsertCitationFootnote?.(buf.key, key, referenceLine)
                      }
                      isWikiLinkResolved={isWikiLinkResolved}
                      wikiVersion={wikiVersion}
                      onWikiLinkClick={(target, opts) => {
                        onWikiLinkClick(target, { ctrlKey: opts.split, metaKey: opts.split });
                      }}
                      onChange={(nextBody) => onUpdateBufferField(buf.key, { body: nextBody })}
                      onSelectionAction={(action, selText, surrounding, opts) =>
                        onSelectionAction(pane.id, buf, action, selText, surrounding, opts)
                      }
                      onCommentSelection={
                        onCommentSelection ? (anchor) => onCommentSelection(buf, anchor) : undefined
                      }
                      pendingActionNonce={pendingEditorActions[pane.id]?.nonce ?? 0}
                      consumePendingAction={consumePendingAction}
                      pendingScrollNonce={pendingScrolls[pane.id]?.nonce ?? 0}
                      consumePendingScroll={consumePendingScroll}
                      onHandleReady={onEditorHandleReady}
                    />
                  )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Quiet Pane Footer with Writing Session Goal & Pace Meter (#140) */}
                  {(() => {
                    const goalKey = sanitizeWordGoalKey(buf.ref);
                    const targetWords =
                      goalKey && Object.prototype.hasOwnProperty.call(wordGoals, goalKey)
                        ? wordGoals[goalKey]
                        : undefined;
                    const sessionStart = goalKey ? sessionStartsRef.current.get(goalKey) : undefined;
                    const wpm =
                      stats && sessionStart
                        ? computeWritingPace(
                            stats.words,
                            sessionStart.startWords,
                            paceTickMs - sessionStart.startedAt,
                          )
                        : null;
                    const goalPct =
                      stats && targetWords !== undefined
                        ? computeWordGoalPercent(stats.words, targetWords)
                        : null;
                    const isEditingGoal = editingGoalPaneId === pane.id;

                    return (
                      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/30 px-4 py-1 text-[11px] text-muted-foreground">
                        <div className="flex flex-wrap items-center gap-2">
                          {isEditingGoal ? (
                            <form
                              className="inline-flex items-center gap-1"
                              onSubmit={(event) => {
                                event.preventDefault();
                                saveGoalEditor(goalKey);
                              }}
                            >
                              <label htmlFor={`word-goal-${pane.id}`} className="sr-only">
                                Word goal target
                              </label>
                              <input
                                id={`word-goal-${pane.id}`}
                                type="number"
                                min={1}
                                max={1_000_000}
                                autoFocus
                                value={goalInputText}
                                onChange={(event) => setGoalInputText(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Escape") {
                                    event.stopPropagation();
                                    setEditingGoalPaneId(null);
                                  }
                                }}
                                placeholder="Words"
                                className="w-20 rounded border border-primary bg-background px-1.5 py-0.5 text-[11px] text-foreground outline-none"
                              />
                              <button
                                type="submit"
                                className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground"
                              >
                                Set
                              </button>
                              {targetWords !== undefined ? (
                                <button
                                  type="button"
                                  onClick={() => clearGoalEditor(goalKey)}
                                  className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] hover:bg-accent hover:text-foreground"
                                >
                                  Clear
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setEditingGoalPaneId(null)}
                                className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] hover:bg-accent hover:text-foreground"
                              >
                                Cancel
                              </button>
                            </form>
                          ) : stats && targetWords !== undefined && goalPct !== null ? (
                            <button
                              type="button"
                              onClick={() => openGoalEditor(pane.id, targetWords)}
                              title="Click to edit or clear word goal"
                              className="inline-flex items-center gap-1.5 rounded-full border border-primary/50 bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-foreground shadow-2xs transition-colors hover:border-primary hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <Target size={12} className="shrink-0 text-primary" aria-hidden="true" />
                              <span className="tabular-nums">
                                {stats.words.toLocaleString()} / {targetWords.toLocaleString()} words ·{" "}
                                {goalPct}%
                              </span>
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-14 overflow-hidden rounded-full bg-background/80 ring-1 ring-border/70"
                              >
                                <span
                                  className="block h-full rounded-full bg-primary transition-[width] duration-300"
                                  style={{ width: `${goalPct}%` }}
                                />
                              </span>
                            </button>
                          ) : stats ? (
                            <>
                              <span className="tabular-nums">
                                {stats.words.toLocaleString()} words · {stats.readingMinutes} min read
                              </span>
                              {goalKey ? (
                                <button
                                  type="button"
                                  onClick={() => openGoalEditor(pane.id, undefined)}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-foreground shadow-2xs transition-colors hover:border-primary/60 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Target size={11} className="shrink-0 text-primary" aria-hidden="true" />
                                  Word goal
                                </button>
                              ) : null}
                            </>
                          ) : null}

                          {wpm !== null ? (
                            <span
                              title="Live writing session pace"
                              className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                            >
                              {wpm} wpm
                            </span>
                          ) : null}

                          <ReadabilityChip body={buf.body} />
                        </div>

                        <span>
                          {buf.detached
                            ? "Removed on disk"
                            : buf.readOnly
                              ? `${buf.vaultName ?? "Vault"} · Read-Only`
                              : buf.saving
                                ? "Saving…"
                                : buf.dirty
                                  ? "Unsaved changes"
                                  : "Saved"}
                        </span>
                      </footer>
                    );
                  })()}
                </>
              )}
            </section>
          </Fragment>
        );
      })}
    </div>
  );
}
