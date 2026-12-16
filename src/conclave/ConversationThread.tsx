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
import { ArrowDown, Search, Send, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DeskContextMenuWrapper, type DeskContextAction } from "@/components/ui/context-menu";
import { useDeskToast } from "@/components/ui/toast";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { errorMessage, useDesk } from "@/desk";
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

  const clearAllErrors = useCallback(() => {
    setInternalError(null);
    onClearError?.();
    if (targetKey) {
      clearTurnError();
    }
  }, [onClearError, targetKey, clearTurnError]);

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
        const queued = enqueuePrompt(trimmed, composerPlugin?.contextPrefix ?? null);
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
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-[10px] text-muted-foreground">
                    {busy ? "Esc to stop · Enter queues follow-up" : "Shift+Enter newline · ↑ recall"}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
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
