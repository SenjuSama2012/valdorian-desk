import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ArrowDown, Check, CloudOff, Info, Pencil, RotateCcw, Search, Send, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { computeAnchoredPopoverPosition, type AnchoredPopoverPosition } from "./ModelSwitcher";
import { DeskContextMenuWrapper, type DeskContextAction } from "@/components/ui/context-menu";
import { useDeskToast } from "@/components/ui/toast";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  errorMessage,
  useDesk,
  type AgentSummary,
  type OfflineOutboxItem,
  type OfflineOutboxScopeKind,
} from "@/desk";
import {
  isNetworkOrUnreachableError,
  normalizeGatewayOrigin,
  notifyOfflineOutboxChanged,
  OFFLINE_OUTBOX_CHANGED_EVENT,
  useOptionalHomelabHealth,
} from "./homelabHealth";
import { deriveAgentStatus } from "./homelabModel";
import { BoardDropPicker } from "./BoardDropPicker";
import { ChatMessageBody } from "./ChatMessageBody";
import {
  allocateHighlightBudgets,
  buildChatDraftStorageKey,
  buildConversationDismissIds,
  computeSendFailureDraftRestore,
  filterTranscriptItems,
  formatSearchMatchCount,
  INITIAL_PROMPT_HISTORY,
  isNearBottom,
  isNewSessionBoundaryMessage,
  matchSlashCommands,
  readChatDraft,
  stepPromptHistory,
  writeChatDraft,
  type LocalSlashCommand,
  type PromptHistoryState,
  type SlashCommand,
  type TranscriptItem,
} from "./conversationModel";
import { LiveTurnBubble } from "./LiveTurnBubble";
import { MessageActionBar } from "./MessageActionBar";
import { QueuedPromptsBar } from "./QueuedPromptsBar";
import { useTurnTarget, type TurnTarget } from "./turnRegistry";
import { TurnRecordDisclosure } from "./TurnRecordDisclosure";

export type DraftRequest = {
  text: string;
  nonce: number;
  cursor?: number;
};

export type SendOutcome = {
  ok: boolean;
  persisted?: boolean;
};

export type ComposerPlugin = {
  contextPrefix?: string | null;
  getContextPrefix?: () => string | null;
  onDraftChange?: (draft: string, cursor: number) => void;
  /** Runs before slash/history/Enter handling. Return `true` if the event was handled. */
  onKeyDown?: (event: ReactKeyboardEvent<HTMLTextAreaElement>, draft: string) => boolean;
  banner?: ReactNode;
  renderPopover?: () => ReactNode;
  footerSlot?: ReactNode;
  headerSlot?: ReactNode;
  placeholder?: string;
  busyPlaceholder?: string;
  disabled?: boolean;
};

export type ConversationThreadProps = {
  items: TranscriptItem[];
  target: TurnTarget | null;
  agentId?: number | null;
  readOnly?: boolean;
  emptyState?: ReactNode;
  draftRequest?: DraftRequest | null;
  searchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  error?: string | null;
  onClearError?: () => void;
  errorAction?: ReactNode;
  boardDropVariant?: "popover" | "inline";
  onBoardCardSaved?: (boardId: number, cardId: number | null, boardName: string) => void;
  onSend: (rawText: string) => Promise<SendOutcome>;
  onSlashCommand: (cmd: "new" | "retry" | "clear") => Promise<void>;
  composerPlugin?: ComposerPlugin;
  renderMessageActions?: (item: TranscriptItem) => ReactNode;
  getMessageContextActions?: (item: TranscriptItem) => readonly DeskContextAction[];
  onLinkClick?: (href: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onPreview?: (lang: string, content: string) => void;
  density?: "drawer" | "room";
  custodes?: boolean;
  ariaLabel?: string;
  defaultSpeaker?: string;
};

function useSmartAutoScroll(deps: readonly unknown[]) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const detachedRef = useRef(false);
  const [detached, setDetached] = useState(false);

  const onScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const near = isNearBottom(el.scrollHeight, el.scrollTop, el.clientHeight);
    const nextDetached = !near;
    if (detachedRef.current !== nextDetached) {
      detachedRef.current = nextDetached;
      setDetached(nextDetached);
    }
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    el.scrollTop = el.scrollHeight;
    detachedRef.current = false;
    setDetached(false);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || detachedRef.current) {
      return;
    }
    el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { containerRef, detached, onScroll, scrollToBottom };
}

function ComposerShortcutHintButton() {
  const hintId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<AnchoredPopoverPosition | null>(null);

  const open = pinned || hovered || focused;

  useDismissLayer(
    `${hintId}-shortcuts`,
    DISMISS_PRIORITY.contextMenu,
    open,
    () => {
      setPinned(false);
      setHovered(false);
      setFocused(false);
    },
    { occludesWebview: true },
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) {
        return;
      }
      setPos(
        computeAnchoredPopoverPosition(
          el.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight },
          "up",
          { preferredWidth: 240, preferredMaxHeight: 220, align: "left" },
        ),
      );
    };
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setPinned(false);
      setHovered(false);
      setFocused(false);
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Composer keyboard shortcuts"
        aria-expanded={open}
        aria-controls={open ? `${hintId}-panel` : undefined}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={() => setPinned((prev) => !prev)}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--desk-radius)] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
      >
        <Info size={13} strokeWidth={1.6} aria-hidden="true" />
      </button>
      {open && pos && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              id={`${hintId}-panel`}
              role="dialog"
              aria-label="Composer keyboard shortcuts"
              style={{
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: pos.maxHeight,
              }}
              className="fixed z-[45] overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-popover p-2.5 text-[11px] text-popover-foreground shadow-lg"
            >
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Composer shortcuts
              </p>
              <ul className="space-y-1">
                <li className="flex items-center justify-between gap-2">
                  <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                    Enter
                  </kbd>
                  <span className="text-right text-muted-foreground">Send (or queue while busy)</span>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                    Shift+Enter
                  </kbd>
                  <span className="text-right text-muted-foreground">New line</span>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                    ↑
                  </kbd>
                  <span className="text-right text-muted-foreground">Recall previous prompt</span>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                    Esc
                  </kbd>
                  <span className="text-right text-muted-foreground">Stop active turn</span>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                    /
                  </kbd>
                  <span className="text-right text-muted-foreground">Slash commands</span>
                </li>
              </ul>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function ConversationThread({
  items,
  target,
  agentId = null,
  readOnly = false,
  emptyState,
  draftRequest = null,
  searchOpen: controlledSearchOpen,
  onSearchOpenChange,
  error: externalError = null,
  onClearError,
  errorAction,
  boardDropVariant = "inline",
  onBoardCardSaved,
  onSend,
  onSlashCommand,
  composerPlugin,
  renderMessageActions,
  getMessageContextActions,
  onLinkClick,
  onPreview,
  density = "room",
  custodes = false,
  ariaLabel = "Conversation transcript",
  defaultSpeaker = "Agent",
}: ConversationThreadProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const homelabHealth = useOptionalHomelabHealth();
  const instanceId = useId();
  const dismissIds = useMemo(() => buildConversationDismissIds(instanceId), [instanceId]);

  const {
    turn: activeTurn,
    queue: queuedPrompts,
    enqueue: enqueuePrompt,
    removeQueuedPrompt,
    updateQueuedPrompt,
    clearQueue,
    cancel: cancelTurn,
    respondApproval,
    clearError: clearTurnError,
  } = useTurnTarget(target);

  const targetKey = target ? `${target.kind}:${target.id}` : null;
  const targetKeyRef = useRef<string | null>(targetKey);
  targetKeyRef.current = targetKey;
  const draftStorageKey =
    targetKey && !readOnly ? buildChatDraftStorageKey(targetKey, agentId) : null;

  const busy = activeTurn?.busy === true;
  const live = activeTurn?.live ?? "";
  const reasoning = activeTurn?.reasoning ?? "";
  const tools = activeTurn?.tools ?? [];
  const statusText = activeTurn?.statusText ?? null;
  const pendingApproval = activeTurn?.pendingApproval ?? null;
  const startedAt = activeTurn?.startedAt ?? null;
  const liveSpeaker = activeTurn?.speaker || defaultSpeaker;

  const [draft, setDraft] = useState(() =>
    draftStorageKey ? readChatDraft(draftStorageKey) : "",
  );
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [prevDraftStorageKey, setPrevDraftStorageKey] = useState<string | null>(draftStorageKey);

  const [appliedDraftNonce, setAppliedDraftNonce] = useState<number>(0);
  const [pendingCursor, setPendingCursor] = useState<number | null>(null);
  const [uncontrolledSearchOpen, setUncontrolledSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [promptHistory, setPromptHistory] = useState<PromptHistoryState>(INITIAL_PROMPT_HISTORY);
  const [cardDropForId, setCardDropForId] = useState<number | null>(null);
  const [internalError, setInternalError] = useState<string | null>(null);
  const [optimisticItem, setOptimisticItem] = useState<{
    targetKey: string | null;
    item: TranscriptItem;
  } | null>(null);
  const [prevTargetKey, setPrevTargetKey] = useState<string | null>(targetKey);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [roomPrimaryAgentId, setRoomPrimaryAgentId] = useState<number | null>(null);
  const [offlineOutboxItems, setOfflineOutboxItems] = useState<OfflineOutboxItem[]>([]);
  const [outboxBusyId, setOutboxBusyId] = useState<number | null>(null);
  const [enqueueingOffline, setEnqueueingOffline] = useState(false);
  const [editingOutboxId, setEditingOutboxId] = useState<number | null>(null);
  const [editingOutboxText, setEditingOutboxText] = useState("");
  const [lastFailedPrompt, setLastFailedPrompt] = useState<{
    targetKey: string;
    prompt: string;
  } | null>(null);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const searchOpen =
    controlledSearchOpen !== undefined ? controlledSearchOpen : uncontrolledSearchOpen;

  const setSearchOpen = useCallback(
    (next: boolean) => {
      if (!next) {
        setSearchQuery("");
      }
      if (controlledSearchOpen === undefined) {
        setUncontrolledSearchOpen(next);
      }
      onSearchOpenChange?.(next);
    },
    [controlledSearchOpen, onSearchOpenChange],
  );

  const updateDraft = useCallback(
    (next: string) => {
      setDraft(next);
      if (draftStorageKey) {
        writeChatDraft(draftStorageKey, next);
      }
    },
    [draftStorageKey],
  );

  // Render-time reset of transient per-thread UI state when switching targets.
  if (targetKey !== prevTargetKey) {
    setPrevTargetKey(targetKey);
    setCardDropForId(null);
    setPromptHistory(INITIAL_PROMPT_HISTORY);
    setInternalError(null);
    setSlashIndex(0);
    setEditingOutboxId(null);
    setEditingOutboxText("");
    setLastFailedPrompt(null);
    if (optimisticItem && optimisticItem.targetKey !== targetKey) {
      setOptimisticItem(null);
    }
  }

  const hasPendingDraftRequest = Boolean(draftRequest && draftRequest.nonce !== appliedDraftNonce);

  // Render-time restore of sessionStorage draft when switching (targetKey, agentId).
  if (draftStorageKey !== prevDraftStorageKey) {
    setPrevDraftStorageKey(draftStorageKey);
    if (!hasPendingDraftRequest) {
      setDraft(draftStorageKey ? readChatDraft(draftStorageKey) : "");
    }
  }

  // Render-time sync of external draft handoffs (AgentDrawer initialPrompt, ChatRoom handoff/@mention).
  if (draftRequest && draftRequest.nonce !== appliedDraftNonce) {
    setAppliedDraftNonce(draftRequest.nonce);
    setDraft(draftRequest.text);
    setPromptHistory(INITIAL_PROMPT_HISTORY);
    setSlashIndex(0);
    setPendingCursor(draftRequest.cursor ?? draftRequest.text.length);
  }

  // Focus, cursor placement, and sessionStorage sync after an external draftRequest is applied.
  useEffect(() => {
    if (pendingCursor === null) {
      return;
    }
    if (draftStorageKey) {
      writeChatDraft(draftStorageKey, draftRef.current);
    }
    const el = composerRef.current;
    if (el) {
      el.focus();
      const clamped = Math.max(0, Math.min(pendingCursor, el.value.length));
      el.setSelectionRange(clamped, clamped);
    }
    setPendingCursor(null);
  }, [pendingCursor, draftStorageKey]);

  // Focus search input when search bar opens.
  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  const refreshOfflineOutbox = useCallback(() => {
    void desk
      .listOfflineOutbox()
      .then((rows) => setOfflineOutboxItems(rows))
      .catch(() => undefined);
  }, [desk]);

  const refreshAgents = useCallback(() => {
    void desk
      .listAgents()
      .then((rows) => setAgents(rows))
      .catch(() => undefined);
  }, [desk]);

  useEffect(() => {
    refreshOfflineOutbox();
    refreshAgents();
    const unsubStore = desk.subscribe("store-changed", () => {
      refreshOfflineOutbox();
      refreshAgents();
    });
    const onOutboxChanged = () => {
      refreshOfflineOutbox();
    };
    window.addEventListener(OFFLINE_OUTBOX_CHANGED_EVENT, onOutboxChanged);
    return () => {
      unsubStore();
      window.removeEventListener(OFFLINE_OUTBOX_CHANGED_EVENT, onOutboxChanged);
    };
  }, [desk, refreshOfflineOutbox, refreshAgents]);

  const roomTargetId = target?.kind === "room" ? target.id : null;
  useEffect(() => {
    if (roomTargetId === null || agentId !== null) {
      setRoomPrimaryAgentId(null);
      return;
    }
    let cancelled = false;
    void desk
      .roomAgentIds(roomTargetId)
      .then((ids) => {
        if (!cancelled) {
          setRoomPrimaryAgentId(ids[0] ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRoomPrimaryAgentId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, roomTargetId, agentId]);

  // Instance-scoped Esc dismiss layers: search (275) > activeTurnStop (250), boardDropPicker (400).
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
  }, [setSearchOpen]);
  const handleEscStop = useCallback(() => {
    if (busy) {
      void cancelTurn();
    }
  }, [busy, cancelTurn]);
  const closeCardDrop = useCallback(() => {
    setCardDropForId(null);
  }, []);

  useDismissLayer(dismissIds.boardDropPicker, DISMISS_PRIORITY.contextMenu, cardDropForId !== null, closeCardDrop);
  useDismissLayer(dismissIds.search, DISMISS_PRIORITY.searchBar, searchOpen, closeSearch);
  useDismissLayer(dismissIds.activeTurnStop, DISMISS_PRIORITY.activeTurnStop, busy, handleEscStop);

  const combinedItems = useMemo(() => {
    if (!optimisticItem || optimisticItem.targetKey !== targetKey) {
      return items;
    }
    return [...items, optimisticItem.item];
  }, [items, optimisticItem, targetKey]);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleItems = useMemo(
    () => filterTranscriptItems(combinedItems, searchQuery),
    [combinedItems, searchQuery],
  );

  const highlightBudgets = useMemo(
    () => allocateHighlightBudgets(visibleItems, searchQuery),
    [visibleItems, searchQuery],
  );

  const userPrompts = useMemo(
    () =>
      combinedItems
        .filter((item) => item.role === "user" && !isNewSessionBoundaryMessage(item))
        .map((item) => item.content),
    [combinedItems],
  );

  const lastAssistantId = useMemo(() => {
    for (let i = combinedItems.length - 1; i >= 0; i -= 1) {
      if (combinedItems[i]?.role === "assistant") {
        return combinedItems[i]?.id ?? null;
      }
    }
    return null;
  }, [combinedItems]);

  const slashCandidates = useMemo(
    () => (readOnly ? [] : matchSlashCommands(draft)),
    [draft, readOnly],
  );

  const { containerRef, detached, onScroll, scrollToBottom } = useSmartAutoScroll([
    combinedItems.length,
    live,
    reasoning,
    tools.length,
    pendingApproval?.approval_id,
    busy,
  ]);

  const rawError = internalError ?? externalError ?? activeTurn?.error ?? null;
  const displayError = rawError ? sanitizeDiagnosticsText(rawError) : null;

  const outboxScope = useMemo<{
    scopeKind: OfflineOutboxScopeKind;
    scopeId: string | null;
  } | null>(() => {
    if (!target) {
      return null;
    }
    if (target.kind === "agent") {
      return { scopeKind: "agent", scopeId: null };
    }
    if (target.kind === "room") {
      return { scopeKind: "room", scopeId: String(target.id) };
    }
    if (target.kind === "drawer") {
      return { scopeKind: "scoped", scopeId: String(target.id) };
    }
    return null;
  }, [target]);

  const effectiveAgentId =
    agentId ??
    (target?.kind === "agent"
      ? target.id
      : target?.kind === "room"
        ? roomPrimaryAgentId
        : null);

  const activeAgent = useMemo(
    () =>
      effectiveAgentId !== null
        ? (agents.find((candidate) => candidate.id === effectiveAgentId) ?? null)
        : null,
    [agents, effectiveAgentId],
  );

  const gatewayOffline = useMemo(() => {
    if (!activeAgent || !homelabHealth) {
      return false;
    }
    return deriveAgentStatus(activeAgent, homelabHealth.hosts, homelabHealth.hostProbes) === "offline";
  }, [activeAgent, homelabHealth]);

  const sendFailedOffline = isNetworkOrUnreachableError(rawError);

  const scopedOutboxItems = useMemo(() => {
    if (!target) {
      return [];
    }
    return offlineOutboxItems.filter((item) => {
      if (target.kind === "agent") {
        const activeId = agentId ?? target.id;
        return item.scope_kind === "agent" && item.agent_id === activeId;
      }
      if (target.kind === "room") {
        return item.scope_kind === "room" && item.scope_id === String(target.id);
      }
      if (target.kind === "drawer") {
        return item.scope_kind === "scoped" && item.scope_id === String(target.id);
      }
      return false;
    });
  }, [offlineOutboxItems, target, agentId]);

  const canQueueOffline = !readOnly && outboxScope !== null && effectiveAgentId !== null;
  const queueablePrompt =
    draft.trim().length > 0
      ? draft.trim()
      : lastFailedPrompt && lastFailedPrompt.targetKey === targetKey
        ? lastFailedPrompt.prompt
        : "";

  const isGatewayOriginOnline = useCallback(
    (origin: string): boolean => {
      if (!homelabHealth) {
        return false;
      }
      return homelabHealth.hosts.some((host) => {
        if (normalizeGatewayOrigin(host.hostUrl) !== origin) {
          return false;
        }
        return homelabHealth.hostProbes[host.id]?.ok === true;
      });
    },
    [homelabHealth],
  );

  const clearAllErrors = useCallback(() => {
    setInternalError(null);
    onClearError?.();
    if (targetKey) {
      clearTurnError();
    }
  }, [onClearError, targetKey, clearTurnError]);

  const handleQueueOfflineOutbox = useCallback(async () => {
    if (!canQueueOffline || !outboxScope || effectiveAgentId === null || enqueueingOffline) {
      return;
    }
    const promptToQueue = queueablePrompt.trim();
    if (promptToQueue.length === 0) {
      return;
    }
    setEnqueueingOffline(true);
    try {
      const hadDraft = draftRef.current.trim().length > 0;
      await desk.enqueueOfflineTurn(
        effectiveAgentId,
        outboxScope.scopeKind,
        outboxScope.scopeId,
        promptToQueue,
      );
      if (hadDraft) {
        updateDraft("");
        composerPlugin?.onDraftChange?.("", 0);
      }
      setLastFailedPrompt(null);
      clearAllErrors();
      refreshOfflineOutbox();
      notifyOfflineOutboxChanged();
      pushToast("Queued in Offline Outbox. Will auto-send when the gateway reconnects.", "info");
    } catch (err: unknown) {
      setInternalError(sanitizeDiagnosticsText(errorMessage(err)) || "Could not queue offline turn.");
    } finally {
      setEnqueueingOffline(false);
    }
  }, [
    canQueueOffline,
    outboxScope,
    effectiveAgentId,
    enqueueingOffline,
    queueablePrompt,
    desk,
    updateDraft,
    composerPlugin,
    clearAllErrors,
    refreshOfflineOutbox,
    pushToast,
  ]);

  const handleSaveOutboxEdit = useCallback(
    async (item: OfflineOutboxItem, nextPrompt: string) => {
      const trimmed = nextPrompt.trim();
      if (trimmed.length === 0 || item.status === "sending") {
        setEditingOutboxId(null);
        return;
      }
      setOutboxBusyId(item.id);
      try {
        const updated = await desk.updateOfflineOutboxPrompt(item.id, trimmed);
        setEditingOutboxId(null);
        setEditingOutboxText("");
        refreshOfflineOutbox();
        notifyOfflineOutboxChanged();
        if (updated.status === "queued" && isGatewayOriginOnline(updated.gateway_origin)) {
          void homelabHealth?.drainOutboxForOrigin(updated.gateway_origin);
        }
      } catch (err: unknown) {
        setInternalError(sanitizeDiagnosticsText(errorMessage(err)) || "Could not update outbox item.");
      } finally {
        setOutboxBusyId(null);
      }
    },
    [desk, refreshOfflineOutbox, isGatewayOriginOnline, homelabHealth],
  );

  const handleRetryOutboxItem = useCallback(
    async (item: OfflineOutboxItem) => {
      if (item.status !== "failed") {
        return;
      }
      setOutboxBusyId(item.id);
      try {
        await desk.updateOfflineOutboxStatus(item.id, "queued", null);
        refreshOfflineOutbox();
        notifyOfflineOutboxChanged();
        if (isGatewayOriginOnline(item.gateway_origin)) {
          void homelabHealth?.drainOutboxForOrigin(item.gateway_origin);
        }
      } catch (err: unknown) {
        setInternalError(sanitizeDiagnosticsText(errorMessage(err)) || "Could not re-queue item.");
      } finally {
        setOutboxBusyId(null);
      }
    },
    [desk, refreshOfflineOutbox, isGatewayOriginOnline, homelabHealth],
  );

  const handleCancelOutboxItem = useCallback(
    async (item: OfflineOutboxItem) => {
      if (item.status === "sending") {
        return;
      }
      setOutboxBusyId(item.id);
      try {
        await desk.deleteOfflineOutboxItem(item.id);
        if (editingOutboxId === item.id) {
          setEditingOutboxId(null);
          setEditingOutboxText("");
        }
        refreshOfflineOutbox();
        notifyOfflineOutboxChanged();
      } catch (err: unknown) {
        setInternalError(sanitizeDiagnosticsText(errorMessage(err)) || "Could not cancel outbox item.");
      } finally {
        setOutboxBusyId(null);
      }
    },
    [desk, editingOutboxId, refreshOfflineOutbox],
  );

  const resolvedLinkClick = useCallback(
    (href: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (onLinkClick) {
        onLinkClick(href, event);
        return;
      }
      event.preventDefault();
      void desk.openExternalUrl(href);
    },
    [onLinkClick, desk],
  );

  const executeLocalSlashCommand = useCallback(
    async (cmd: LocalSlashCommand) => {
      if (busy || readOnly) {
        return;
      }
      updateDraft("");
      setPromptHistory(INITIAL_PROMPT_HISTORY);
      setSlashIndex(0);
      setInternalError(null);
      const shortCmd = cmd.slice(1);
      if (shortCmd === "new" || shortCmd === "retry" || shortCmd === "clear") {
        try {
          await onSlashCommand(shortCmd);
        } catch (err: unknown) {
          setInternalError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      }
    },
    [busy, readOnly, updateDraft, onSlashCommand],
  );

  const submitDraft = useCallback(
    async (rawText: string) => {
      if (readOnly || !targetKey || composerPlugin?.disabled) {
        return;
      }
      const trimmed = rawText.trim();
      if (trimmed.length === 0) {
        return;
      }
      if (trimmed === "/new" || trimmed === "/retry" || trimmed === "/clear") {
        if (!busy) {
          await executeLocalSlashCommand(trimmed);
        }
        return;
      }

      clearAllErrors();

      if (busy) {
        const freshContextPrefix = composerPlugin?.getContextPrefix
          ? composerPlugin.getContextPrefix()
          : (composerPlugin?.contextPrefix ?? null);
        const queued = enqueuePrompt(trimmed, freshContextPrefix);
        if (!queued) {
          const msg = "Follow-up queue is full (maximum 10 queued prompts).";
          setInternalError(msg);
          pushToast(msg, "error");
          return;
        }
        updateDraft("");
        setPromptHistory(INITIAL_PROMPT_HISTORY);
        setSlashIndex(0);
        composerPlugin?.onDraftChange?.("", 0);
        return;
      }

      const sendTargetKey = targetKey;
      const optimisticId = -Date.now();
      updateDraft("");
      setPromptHistory(INITIAL_PROMPT_HISTORY);
      setSlashIndex(0);
      composerPlugin?.onDraftChange?.("", 0);
      setOptimisticItem({
        targetKey: sendTargetKey,
        item: {
          id: optimisticId,
          role: "user",
          speaker: "You",
          content: trimmed,
          createdAt: new Date().toISOString(),
        },
      });

      let outcome: SendOutcome;
      try {
        outcome = await onSend(rawText);
      } catch (err: unknown) {
        const cleanErr = sanitizeDiagnosticsText(errorMessage(err)) || "Send failed.";
        setInternalError(cleanErr);
        outcome = { ok: false, persisted: false };
      } finally {
        setOptimisticItem((current) =>
          current && current.item.id === optimisticId ? null : current,
        );
      }

      if (!outcome.ok) {
        setLastFailedPrompt({ targetKey: sendTargetKey, prompt: trimmed });
      } else {
        setLastFailedPrompt(null);
      }

      const restored = computeSendFailureDraftRestore({
        outcome,
        targetUnchanged: targetKeyRef.current === sendTargetKey,
        currentDraft: draftRef.current,
        rawDraft: rawText,
      });
      if (restored !== null) {
        updateDraft(restored);
      }
    },
    [
      readOnly,
      targetKey,
      composerPlugin,
      busy,
      executeLocalSlashCommand,
      clearAllErrors,
      enqueuePrompt,
      pushToast,
      updateDraft,
      onSend,
    ],
  );

  const executeSlashCommand = useCallback(
    async (cmd: SlashCommand) => {
      if (readOnly) {
        return;
      }
      if (cmd === "/new" || cmd === "/retry" || cmd === "/clear") {
        await executeLocalSlashCommand(cmd);
        return;
      }
      await submitDraft(cmd);
    },
    [readOnly, executeLocalSlashCommand, submitDraft],
  );

  const handleStopAndClearQueue = useCallback(() => {
    clearQueue();
    if (busy) {
      void cancelTurn();
    }
  }, [clearQueue, busy, cancelTurn]);

  const isDrawer = density === "drawer";
  const composerDisabled = readOnly || target === null || composerPlugin?.disabled === true;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          setSearchOpen(true);
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        }
      }}
    >
      {/* In-Thread Search Bar */}
      {searchOpen ? (
        <div className="flex items-center gap-1.5 border-b border-border bg-muted/40 px-4 py-1.5">
          <Search size={12} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            placeholder="Search messages in this thread…"
            aria-label="Search in thread"
            className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          {normalizedSearch.length > 0 ? (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              {formatSearchMatchCount(visibleItems.length)}
            </span>
          ) : null}
          <button
            type="button"
            aria-label="Close search"
            onClick={closeSearch}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Sanitized Error Banner */}
      {displayError ? (
        <div
          role="alert"
          className={
            isDrawer
              ? "mx-3 mt-2.5 flex items-start justify-between gap-2 rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              : "flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 text-xs text-destructive"
          }
        >
          <span className="break-words">{displayError}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            {canQueueOffline && sendFailedOffline && queueablePrompt.length > 0 ? (
              <button
                type="button"
                disabled={enqueueingOffline}
                onClick={() => void handleQueueOfflineOutbox()}
                className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-900 transition-colors hover:bg-amber-500/25 disabled:opacity-50 dark:text-amber-200"
              >
                <CloudOff size={11} aria-hidden="true" />
                <span>{enqueueingOffline ? "Queueing…" : "Queue in Offline Outbox"}</span>
              </button>
            ) : null}
            {errorAction}
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={clearAllErrors}
              className="rounded p-0.5 hover:bg-destructive/15"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Transcript Feed */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          onScroll={onScroll}
          className={
            isDrawer
              ? "h-full space-y-3 overflow-y-auto px-4 py-3 text-xs"
              : "h-full space-y-3 overflow-y-auto px-4 py-4"
          }
          aria-label={ariaLabel}
        >
          {visibleItems.length === 0 && live.length === 0 && !busy ? (
            normalizedSearch.length > 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No messages match your search.
              </p>
            ) : (
              emptyState ?? null
            )
          ) : null}

          {visibleItems.map((item) => {
            if (item.role === "system") {
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-2 py-1 text-[10px] text-muted-foreground"
                >
                  <span className="h-px flex-1 bg-border" />
                  <span>{item.content}</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              );
            }
            if (isNewSessionBoundaryMessage(item)) {
              return (
                <div
                  key={item.id}
                  role="separator"
                  aria-label="New Session"
                  className="flex items-center gap-2 py-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
                >
                  <span className="h-px flex-1 bg-border/80" />
                  <span className="rounded-full border border-border/70 bg-muted/50 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    New Session
                  </span>
                  <span className="h-px flex-1 bg-border/80" />
                </div>
              );
            }
            const isUser = item.role === "user";
            const hasTurnRecord =
              !isUser &&
              ((item.reasoning?.trim().length ?? 0) > 0 ||
                (item.toolCalls?.length ?? 0) > 0 ||
                Boolean(item.stopped) ||
                (typeof item.promptTokens === "number" && item.promptTokens > 0) ||
                (typeof item.completionTokens === "number" && item.completionTokens > 0));
            const hasResponseBody = item.content.trim().length > 0;
            const maxHighlightMarks =
              normalizedSearch.length > 0 ? (highlightBudgets.get(item.id) ?? 0) : undefined;
            const bubbleClass = isDrawer
              ? isUser
                ? custodes
                  ? "max-w-[92%] rounded-[var(--desk-radius)] border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-3 py-2 text-xs text-[var(--desk-cloth-ink)] shadow-xs"
                  : "max-w-[92%] rounded-[var(--desk-radius)] border border-primary/35 bg-primary/10 px-3 py-2 text-xs text-foreground shadow-xs"
                : "w-full rounded-[var(--desk-radius)] border border-border bg-background/85 px-3 py-2 text-xs text-foreground shadow-xs"
              : isUser
                ? readOnly
                  ? "max-w-[85%] rounded-[var(--desk-radius)] bg-primary/80 px-3 py-2 text-primary-foreground"
                  : "max-w-[85%] rounded-[var(--desk-radius)] bg-primary px-3 py-2 text-primary-foreground"
                : readOnly
                  ? "max-w-[85%] rounded-[var(--desk-radius)] border border-border bg-card/80 px-3 py-2 text-foreground"
                  : "max-w-[85%] rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2 text-foreground";

            const messageCard = (
              <div
                key={item.id}
                className={`group flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}
              >
                <div
                  className={
                    isDrawer
                      ? "flex w-full items-center justify-between gap-2 px-1"
                      : "flex items-center gap-2 px-1"
                  }
                >
                  <span
                    className={
                      isDrawer
                        ? "text-[10px] font-medium text-muted-foreground"
                        : "text-[11px] font-semibold text-muted-foreground"
                    }
                  >
                    {isUser ? "You" : item.speaker}
                  </span>
                  {!readOnly ? (
                    <div className="relative flex items-center gap-1">
                      <MessageActionBar
                        role={item.role}
                        content={item.content}
                        canRetry={!isUser && item.id === lastAssistantId}
                        busy={busy}
                        onRetry={!isUser ? () => void executeSlashCommand("/retry") : undefined}
                        onEditInComposer={
                          isUser
                            ? () => {
                                updateDraft(item.content);
                                composerRef.current?.focus();
                              }
                            : undefined
                        }
                        onSendToCard={
                          !isUser
                            ? () =>
                                setCardDropForId((current) =>
                                  current === item.id ? null : item.id,
                                )
                            : undefined
                        }
                        extraActions={renderMessageActions ? renderMessageActions(item) : null}
                      />
                      {boardDropVariant === "popover" && cardDropForId === item.id ? (
                        <BoardDropPicker
                          content={item.content}
                          variant="popover"
                          onCancel={closeCardDrop}
                          onSaved={(boardId, cardId, boardName) => {
                            setCardDropForId(null);
                            if (onBoardCardSaved) {
                              onBoardCardSaved(boardId, cardId, boardName);
                            } else {
                              pushToast(`Sent card to ${boardName}.`, "success");
                            }
                          }}
                          onError={(msg) => setInternalError(sanitizeDiagnosticsText(msg))}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className={bubbleClass}>
                  {!isUser ? (
                    <TurnRecordDisclosure
                      reasoning={item.reasoning}
                      toolCalls={item.toolCalls ?? undefined}
                      promptTokens={item.promptTokens}
                      completionTokens={item.completionTokens}
                      elapsedMs={item.elapsedMs}
                      stopped={item.stopped}
                    />
                  ) : null}
                  {hasTurnRecord && hasResponseBody ? (
                    <div
                      role="separator"
                      aria-label="Response"
                      className="my-2 flex items-center gap-2"
                    >
                      <span className="flex-1 border-t border-border/60" />
                      <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        Response
                      </span>
                      <span className="flex-1 border-t border-border/60" />
                    </div>
                  ) : null}
                  <ChatMessageBody
                    content={item.content}
                    highlightQuery={searchQuery}
                    maxHighlightMarks={maxHighlightMarks}
                    onLinkClick={resolvedLinkClick}
                    onPreview={onPreview}
                  />
                </div>

                {boardDropVariant === "inline" && cardDropForId === item.id ? (
                  <BoardDropPicker
                    content={item.content}
                    variant="inline"
                    onCancel={closeCardDrop}
                    onSaved={(boardId, cardId, boardName) => {
                      setCardDropForId(null);
                      if (onBoardCardSaved) {
                        onBoardCardSaved(boardId, cardId, boardName);
                      } else {
                        pushToast(`Added card to ${boardName}.`, "success");
                      }
                    }}
                    onError={(msg) => setInternalError(sanitizeDiagnosticsText(msg))}
                  />
                ) : null}
              </div>
            );

            if (getMessageContextActions) {
              return (
                <DeskContextMenuWrapper key={item.id} actions={getMessageContextActions(item)}>
                  {messageCard}
                </DeskContextMenuWrapper>
              );
            }
            return messageCard;
          })}

          {/* Live streaming bubble */}
          {busy ? (
            <div className={isDrawer ? undefined : "max-w-[85%]"}>
              <LiveTurnBubble
                speaker={liveSpeaker}
                live={live}
                reasoning={reasoning}
                tools={tools}
                statusText={statusText}
                pendingApproval={pendingApproval}
                onRespondApproval={
                  pendingApproval
                    ? (decision) =>
                        respondApproval(
                          pendingApproval.run_id,
                          pendingApproval.approval_id,
                          decision,
                        ).then(() => undefined)
                    : undefined
                }
                startedAt={startedAt}
                onPreview={onPreview}
              />
            </div>
          ) : null}
        </div>

        {detached ? (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full border border-border bg-popover px-3 py-1 text-[11px] font-medium text-popover-foreground shadow-md hover:bg-accent"
          >
            <ArrowDown size={11} aria-hidden="true" />
            <span>New output</span>
          </button>
        ) : null}
      </div>

      {/* Composer (hidden when readOnly) */}
      {!readOnly ? (
        <div
          className={
            isDrawer
              ? "relative border-t border-border bg-background/60 p-3"
              : "relative border-t border-border bg-card/75 px-4 py-3"
          }
        >
          {targetKey ? (
            <QueuedPromptsBar
              prompts={queuedPrompts}
              paused={!busy}
              onUpdate={(id, next) => updateQueuedPrompt(id, next)}
              onRemove={(id) => removeQueuedPrompt(id)}
              onStopAndClearQueue={handleStopAndClearQueue}
            />
          ) : null}

          {/* Proactive Offline Gateway Notice + 1-click Queue */}
          {canQueueOffline && gatewayOffline ? (
            <div
              role="status"
              className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--desk-radius)] border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CloudOff size={12} className="shrink-0" aria-hidden="true" />
                <span>Gateway offline — prompts can be queued to auto-send on reconnect.</span>
              </span>
              <button
                type="button"
                disabled={enqueueingOffline || queueablePrompt.length === 0}
                onClick={() => void handleQueueOfflineOutbox()}
                className="inline-flex shrink-0 items-center gap-1 rounded-[var(--desk-radius)] border border-amber-500/50 bg-background/80 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-45"
              >
                <CloudOff size={11} aria-hidden="true" />
                <span>{enqueueingOffline ? "Queueing…" : "Queue in Offline Outbox"}</span>
              </button>
            </div>
          ) : null}

          {/* Inline Offline Outbox Items for this conversation scope */}
          {scopedOutboxItems.length > 0 ? (
            <div
              className="mb-1.5 space-y-1 rounded-[var(--desk-radius)] border border-border/80 bg-muted/40 p-2"
              aria-label="Offline Outbox"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CloudOff size={10} aria-hidden="true" />
                  <span>
                    Offline Outbox ({scopedOutboxItems.length}) · Auto-sends when gateway is online
                  </span>
                </span>
              </div>
              <div className="flex flex-col gap-1">
                {scopedOutboxItems.map((item) => {
                  const isEditing = editingOutboxId === item.id;
                  const isSending = item.status === "sending";
                  const isFailed = item.status === "failed";
                  const rowBusy = outboxBusyId === item.id;
                  const badgeClass = isSending
                    ? "border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-200"
                    : isFailed
                      ? "border-destructive/40 bg-destructive/15 text-destructive"
                      : "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200";
                  const badgeLabel = isSending ? "Sending…" : isFailed ? "Failed" : "Queued";
                  const cleanError = item.last_error
                    ? sanitizeDiagnosticsText(item.last_error)
                    : null;

                  if (isEditing) {
                    return (
                      <div key={item.id} className="flex items-center gap-1">
                        <input
                          type="text"
                          aria-label="Edit offline outbox prompt"
                          value={editingOutboxText}
                          autoFocus
                          disabled={rowBusy}
                          onChange={(event) => setEditingOutboxText(event.currentTarget.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void handleSaveOutboxEdit(item, editingOutboxText);
                            } else if (event.key === "Escape") {
                              event.preventDefault();
                              setEditingOutboxId(null);
                              setEditingOutboxText("");
                            }
                          }}
                          className="min-w-0 flex-1 rounded border border-primary bg-background px-2 py-0.5 text-[11px] text-foreground outline-none"
                        />
                        <button
                          type="button"
                          aria-label="Save offline outbox prompt"
                          disabled={rowBusy || editingOutboxText.trim().length === 0}
                          onClick={() => void handleSaveOutboxEdit(item, editingOutboxText)}
                          className="rounded p-1 text-primary hover:bg-accent disabled:opacity-40"
                        >
                          <Check size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel editing offline outbox prompt"
                          disabled={rowBusy}
                          onClick={() => {
                            setEditingOutboxId(null);
                            setEditingOutboxText("");
                          }}
                          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                        >
                          <X size={11} aria-hidden="true" />
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1 rounded border border-border/70 bg-background/80 px-2 py-1 text-[11px] text-foreground"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span
                            className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${badgeClass}`}
                          >
                            {badgeLabel}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{item.prompt}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {isFailed ? (
                            <button
                              type="button"
                              title="Retry offline turn"
                              aria-label="Retry offline turn"
                              disabled={rowBusy}
                              onClick={() => void handleRetryOutboxItem(item)}
                              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-primary hover:bg-accent disabled:opacity-40"
                            >
                              <RotateCcw size={10} aria-hidden="true" />
                              <span>Retry</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            title="Edit offline prompt"
                            aria-label="Edit offline prompt"
                            disabled={isSending || rowBusy}
                            onClick={() => {
                              setEditingOutboxId(item.id);
                              setEditingOutboxText(item.prompt);
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                          >
                            <Pencil size={10} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            title="Cancel offline prompt"
                            aria-label="Cancel offline prompt"
                            disabled={isSending || rowBusy}
                            onClick={() => void handleCancelOutboxItem(item)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-40"
                          >
                            <X size={11} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {isFailed && cleanError ? (
                        <p className="truncate text-[10px] text-destructive" title={cleanError}>
                          {cleanError}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {composerPlugin?.banner ?? null}

          {/* Slash (/) command autocomplete popup */}
          {slashCandidates.length > 0 ? (
            <div
              role="listbox"
              aria-label="Slash commands"
              className={
                isDrawer
                  ? "absolute right-3 bottom-full left-3 z-30 mb-1 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover p-1 shadow-lg"
                  : "absolute bottom-full left-3 z-30 mb-1 w-72 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover p-1 shadow-lg"
              }
            >
              {slashCandidates.map((item, idx) => {
                const disabled = busy && item.disabledWhileBusy;
                return (
                  <button
                    key={item.command}
                    type="button"
                    role="option"
                    disabled={disabled}
                    aria-selected={idx === slashIndex}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      if (!disabled) {
                        void executeSlashCommand(item.command);
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs disabled:opacity-40 ${
                      idx === slashIndex
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-popover-foreground hover:bg-accent/60"
                    }`}
                  >
                    <span className="font-mono font-semibold">{item.label}</span>
                    <span className="truncate text-[10px] text-muted-foreground">
                      {disabled ? "Unavailable while streaming" : item.description}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {composerPlugin?.renderPopover?.() ?? null}
          {composerPlugin?.headerSlot ?? null}

          <form
            className={isDrawer ? undefined : "flex items-end gap-2"}
            onSubmit={(event) => {
              event.preventDefault();
              void submitDraft(draft);
            }}
          >
            {isDrawer ? (
              <div className="flex flex-col gap-2">
                <textarea
                  ref={composerRef}
                  rows={2}
                  value={draft}
                  disabled={composerDisabled}
                  onChange={(event) => {
                    const next = event.currentTarget.value;
                    const cursor = event.currentTarget.selectionStart ?? next.length;
                    updateDraft(next);
                    setSlashIndex(0);
                    if (promptHistory.index !== -1) {
                      setPromptHistory(INITIAL_PROMPT_HISTORY);
                    }
                    composerPlugin?.onDraftChange?.(next, cursor);
                  }}
                  onKeyDown={(event) => {
                    if (composerPlugin?.onKeyDown?.(event, draft)) {
                      return;
                    }
                    if (slashCandidates.length > 0) {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setSlashIndex((i) => (i + 1) % slashCandidates.length);
                        return;
                      }
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setSlashIndex(
                          (i) => (i - 1 + slashCandidates.length) % slashCandidates.length,
                        );
                        return;
                      }
                      if (event.key === "Enter" || event.key === "Tab") {
                        event.preventDefault();
                        const chosen = slashCandidates[slashIndex] ?? slashCandidates[0];
                        if (chosen && !(busy && chosen.disabledWhileBusy)) {
                          void executeSlashCommand(chosen.command);
                        }
                        return;
                      }
                    }
                    if (event.key === "ArrowUp" && event.currentTarget.selectionStart === 0) {
                      const stepped = stepPromptHistory("up", draft, promptHistory, userPrompts);
                      if (stepped) {
                        event.preventDefault();
                        updateDraft(stepped.draft);
                        setPromptHistory(stepped.state);
                        return;
                      }
                    }
                    if (event.key === "ArrowDown" && promptHistory.index !== -1) {
                      const stepped = stepPromptHistory("down", draft, promptHistory, userPrompts);
                      if (stepped) {
                        event.preventDefault();
                        updateDraft(stepped.draft);
                        setPromptHistory(stepped.state);
                        return;
                      }
                    }
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      if (!composerDisabled && draft.trim().length > 0) {
                        void submitDraft(draft);
                      }
                    }
                  }}
                  placeholder={
                    busy
                      ? (composerPlugin?.busyPlaceholder ?? "Queue follow-up… (Enter to queue)")
                      : (composerPlugin?.placeholder ?? "Message… (/ for commands, Enter to send)")
                  }
                  aria-label="Message"
                  className="max-h-32 min-h-[56px] w-full resize-y rounded-[var(--desk-radius)] border border-border bg-background px-3 py-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary disabled:opacity-50"
                />
                <div className="flex min-w-0 items-center justify-between gap-1.5">
                  <ComposerShortcutHintButton />
                  <div className="flex min-w-0 shrink items-center gap-1.5">
                    {composerPlugin?.footerSlot ?? null}
                    {busy ? (
                      <>
                        <Button
                          type="submit"
                          size="sm"
                          variant="secondary"
                          disabled={composerDisabled || draft.trim().length === 0}
                          className="h-7 gap-1 px-2 text-xs"
                        >
                          <Send size={11} aria-hidden="true" />
                          Queue
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => void cancelTurn()}
                          className="h-7 gap-1 px-2.5 text-xs"
                        >
                          <Square size={11} aria-hidden="true" />
                          Stop
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="submit"
                        size="sm"
                        disabled={composerDisabled || draft.trim().length === 0}
                        className="h-7 gap-1 px-3 text-xs"
                      >
                        <Send size={11} aria-hidden="true" />
                        Send
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <textarea
                  ref={composerRef}
                  rows={2}
                  value={draft}
                  disabled={composerDisabled}
                  placeholder={
                    busy
                      ? (composerPlugin?.busyPlaceholder ??
                        "Queue a follow-up… (Enter to queue, Esc to stop)")
                      : (composerPlugin?.placeholder ??
                        "Message Hermes or type / for commands… (Enter to send, Shift+Enter newline)")
                  }
                  aria-label="Message"
                  onChange={(event) => {
                    const next = event.currentTarget.value;
                    const cursor = event.currentTarget.selectionStart ?? next.length;
                    updateDraft(next);
                    setSlashIndex(0);
                    if (promptHistory.index !== -1) {
                      setPromptHistory(INITIAL_PROMPT_HISTORY);
                    }
                    composerPlugin?.onDraftChange?.(next, cursor);
                  }}
                  onKeyDown={(event) => {
                    if (composerPlugin?.onKeyDown?.(event, draft)) {
                      return;
                    }
                    if (slashCandidates.length > 0) {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setSlashIndex((i) => (i + 1) % slashCandidates.length);
                        return;
                      }
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setSlashIndex(
                          (i) => (i - 1 + slashCandidates.length) % slashCandidates.length,
                        );
                        return;
                      }
                      if (event.key === "Enter" || event.key === "Tab") {
                        event.preventDefault();
                        const chosen = slashCandidates[slashIndex] ?? slashCandidates[0];
                        if (chosen && !(busy && chosen.disabledWhileBusy)) {
                          void executeSlashCommand(chosen.command);
                        }
                        return;
                      }
                    }
                    if (event.key === "ArrowUp" && event.currentTarget.selectionStart === 0) {
                      const stepped = stepPromptHistory("up", draft, promptHistory, userPrompts);
                      if (stepped) {
                        event.preventDefault();
                        updateDraft(stepped.draft);
                        setPromptHistory(stepped.state);
                        return;
                      }
                    }
                    if (event.key === "ArrowDown" && promptHistory.index !== -1) {
                      const stepped = stepPromptHistory("down", draft, promptHistory, userPrompts);
                      if (stepped) {
                        event.preventDefault();
                        updateDraft(stepped.draft);
                        setPromptHistory(stepped.state);
                        return;
                      }
                    }
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      if (!composerDisabled && draft.trim().length > 0) {
                        void submitDraft(draft);
                      }
                    }
                  }}
                  className="min-h-10 max-h-36 min-w-0 flex-1 resize-y rounded-[var(--desk-radius)] border border-border bg-background px-3 py-2 text-xs text-foreground shadow-xs outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary/25 disabled:opacity-50"
                />
                <div className="flex shrink-0 items-end gap-1.5">
                  {composerPlugin?.footerSlot ? (
                    <div className="flex items-center gap-1.5">{composerPlugin.footerSlot}</div>
                  ) : null}
                  {busy ? (
                    <div className="flex shrink-0 flex-col gap-1">
                      <button
                        type="submit"
                        disabled={composerDisabled || draft.trim().length === 0}
                        className="inline-flex items-center justify-center gap-1 rounded-[var(--desk-radius)] border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground disabled:opacity-40"
                      >
                        <Send size={12} aria-hidden="true" />
                        Queue
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center justify-center gap-1 rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/15"
                        onClick={() => void cancelTurn()}
                      >
                        <Square size={12} aria-hidden="true" />
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      type="submit"
                      disabled={composerDisabled || draft.trim().length === 0}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[var(--desk-radius)] bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-40"
                    >
                      <Send size={13} strokeWidth={1.75} aria-hidden="true" />
                      Send
                    </button>
                  )}
                </div>
              </>
            )}
          </form>
        </div>
      ) : null}
    </div>
  );
}
