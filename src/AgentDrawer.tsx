import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Bot,
  Compass,
  ExternalLink,
  Paperclip,
  Pin,
  RotateCcw,
  Search,
  Send,
  Server,
  ShieldAlert,
  Square,
  X,
} from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { useDeskToast } from "@/components/ui/toast";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { BoardDropPicker } from "./conclave/BoardDropPicker";
import { ChatMessageBody } from "./conclave/ChatMessageBody";
import {
  INITIAL_PROMPT_HISTORY,
  matchSlashCommands,
  stepPromptHistory,
  type PromptHistoryState,
} from "./conclave/composerHelpers";
import { contextLine, useDeskScope, useStoreRefresh } from "./conclave/deskScope";
import {
  defaultCardTitleFromReply,
  inferAgentCapabilities,
  inferHostLabel,
  readHomelabHosts,
} from "./conclave/homelabModel";
import { LiveTurnBubble } from "./conclave/LiveTurnBubble";
import { MessageActionBar } from "./conclave/MessageActionBar";
import { QueuedPromptsBar } from "./conclave/QueuedPromptsBar";
import { newSessionId, scopeForPath } from "./conclave/scope";
import { SessionBadge } from "./conclave/SessionBadge";
import { useTurnRegistry } from "./conclave/turnRegistry";
import { TurnRecordDisclosure } from "./conclave/TurnRecordDisclosure";
import { useSmartAutoScroll } from "./conclave/useSmartAutoScroll";
import {
  useDesk,
  errorMessage,
  type AgentSummary,
  type ScopedMessage,
  type ScopedThread,
} from "./desk";
import { CustodesCrest, FactionCorners, isCustodesSkin } from "./faction/FactionSeam";
import { emitLyceumEditorAction, LYCEUM_DEFAULT_AGENT_KEY } from "./lyceum/lyceumModel";
import { useLook } from "./look";

const LIBRARY_DEFAULT_AGENT_KEY = "desk-library-default-agent";

export function AgentDrawer({
  roomTitle,
  pathname,
  initialPrompt,
  preferredAgentName,
  onConsumePrompt,
  onConsumePreferredAgent,
  onClose,
}: {
  roomTitle: string;
  pathname: string;
  initialPrompt?: string | null;
  preferredAgentName?: string | null;
  onConsumePrompt?: () => void;
  onConsumePreferredAgent?: () => void;
  onClose: () => void;
}) {
  const desk = useDesk();
  const { paint } = useLook();
  const custodes = isCustodesSkin(paint);
  const inLyceum = pathname.startsWith("/lyceum");
  const inLibrary = pathname.startsWith("/library");
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();

  const registry = useTurnRegistry();
  const {
    turnsByTarget,
    queuesByTarget,
    revisionByTarget,
    activeTurns,
    drawerTarget,
    followRoom,
    setDrawerTarget,
    setFollowRoom,
    clearTurnError,
    bumpRevision,
    focusTarget,
    enqueuePrompt,
    removeQueuedPrompt,
    updateQueuedPrompt,
    dispatchScopedTurn,
    cancelTurn,
    respondApproval,
  } = registry;

  const [hosts] = useState(() => readHomelabHosts(localStorage));
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [agentId, setAgentId] = useState<number | null>(() => drawerTarget?.agentId ?? null);
  const [syncedDrawerThreadId, setSyncedDrawerThreadId] = useState<number | null>(
    () => drawerTarget?.threadId ?? null,
  );
  const [thread, setThread] = useState<ScopedThread | null>(null);
  const [messages, setMessages] = useState<ScopedMessage[]>([]);
  const [draft, setDraft] = useState(initialPrompt ?? "");
  const [localError, setLocalError] = useState<string | null>(null);
  const [cardDropForId, setCardDropForId] = useState<number | null>(null);
  const [includeContext, setIncludeContext] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [promptHistory, setPromptHistory] = useState<PromptHistoryState>(INITIAL_PROMPT_HISTORY);
  const [handoffNonce, setHandoffNonce] = useState(0);

  // Render-time sync when drawerTarget switches externally (e.g. Active Threads or Approval Toast).
  if (drawerTarget && drawerTarget.threadId !== syncedDrawerThreadId) {
    setSyncedDrawerThreadId(drawerTarget.threadId);
    if (drawerTarget.agentId !== agentId) {
      setAgentId(drawerTarget.agentId);
    }
  }

  const activeThreadIdRef = useRef<number | null>(null);
  activeThreadIdRef.current = thread?.id ?? null;

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const published = useDeskScope();
  const liveRoomScope = published ?? { ...scopeForPath(pathname), dirty: false };

  // When followRoom is false (default sticky), keep pinned drawerTarget's scope across room changes!
  const effectiveScope = useMemo(() => {
    if (followRoom || !drawerTarget) {
      return {
        scopeType: liveRoomScope.scopeType,
        scopeId: liveRoomScope.scopeId,
        label: liveRoomScope.scopeId === "global" ? roomTitle : liveRoomScope.label,
        dirty: liveRoomScope.dirty,
      };
    }
    const sameLiveScope =
      drawerTarget.scopeType === liveRoomScope.scopeType &&
      drawerTarget.scopeId === liveRoomScope.scopeId;
    return {
      scopeType: drawerTarget.scopeType,
      scopeId: drawerTarget.scopeId,
      label: sameLiveScope
        ? liveRoomScope.scopeId === "global"
          ? roomTitle
          : liveRoomScope.label
        : drawerTarget.roomTitle,
      dirty: sameLiveScope ? liveRoomScope.dirty : false,
    };
  }, [followRoom, drawerTarget, liveRoomScope, roomTitle]);

  const targetKey = thread ? `drawer:${thread.id}` : null;
  const activeTurn = targetKey ? turnsByTarget[targetKey] ?? null : null;
  const busy = activeTurn?.busy === true;
  const live = activeTurn?.live ?? "";
  const reasoning = activeTurn?.reasoning ?? "";
  const tools = activeTurn?.tools ?? [];
  const statusText = activeTurn?.statusText ?? null;
  const pendingApproval = activeTurn?.pendingApproval ?? null;
  const usage = activeTurn?.usage ?? null;
  const startedAt = activeTurn?.startedAt ?? null;
  const revision = targetKey ? revisionByTarget[targetKey] ?? 0 : 0;
  const queuedPrompts = targetKey ? queuesByTarget[targetKey] ?? [] : [];
  const error = localError ?? activeTurn?.error ?? null;

  const agent = agents.find((item) => item.id === agentId) ?? null;

  // Esc stops the active stream before dismissing the Agent Drawer (priority 250 > 200).
  const handleEscStop = useCallback(() => {
    if (targetKey && busy) {
      void cancelTurn(targetKey);
    }
  }, [busy, cancelTurn, targetKey]);
  useDismissLayer("drawer-active-turn-stop", DISMISS_PRIORITY.activeTurnStop, busy, handleEscStop);

  // Explicit handoff prompt (e.g. "Ask Hermes to Deploy" / "Hand to Agent") switches drawer
  // to the caller's live scope while letting any previously streaming drawer thread keep running.
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim().length > 0) {
      setDraft(initialPrompt);
      setHandoffNonce((n) => n + 1);
      onConsumePrompt?.();
    }
  }, [initialPrompt, onConsumePrompt]);

  const selectAgent = useCallback(
    (nextId: number) => {
      setAgentId(nextId);
      const storageKey = inLyceum
        ? LYCEUM_DEFAULT_AGENT_KEY
        : inLibrary
          ? LIBRARY_DEFAULT_AGENT_KEY
          : null;
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, String(nextId));
        } catch {
          // ignore storage errors
        }
      }
    },
    [inLyceum, inLibrary],
  );

  const loadAgents = useCallback(async () => {
    try {
      const rows = await desk.listAgents();
      setAgents(rows);
      setAgentId((current) => {
        if (current !== null && rows.some((item) => item.id === current)) {
          return current;
        }
        const storageKey = inLyceum
          ? LYCEUM_DEFAULT_AGENT_KEY
          : inLibrary
            ? LIBRARY_DEFAULT_AGENT_KEY
            : null;
        if (storageKey) {
          try {
            const saved = Number(localStorage.getItem(storageKey));
            if (Number.isFinite(saved) && rows.some((item) => item.id === saved)) {
              return saved;
            }
          } catch {
            // ignore storage errors
          }
        }
        return rows[0]?.id ?? null;
      });
    } catch (err: unknown) {
      setLocalError(errorMessage(err));
    }
  }, [inLyceum, inLibrary]);

  useEffect(() => {
    if (!preferredAgentName || preferredAgentName.trim().length === 0 || agents.length === 0) {
      return;
    }
    const target = preferredAgentName.trim().toLowerCase();
    const matched =
      agents.find((item) => item.name.trim().toLowerCase() === target) ??
      agents.find((item) => item.name.trim().toLowerCase().includes(target));
    if (matched) {
      setAgentId(matched.id);
    }
    onConsumePreferredAgent?.();
  }, [preferredAgentName, agents, onConsumePreferredAgent]);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  useStoreRefresh(() => {
    void loadAgents();
  }, ["agents"]);

  // Open or switch the scoped thread. When handoffNonce increments, target liveRoomScope explicitly.
  const targetScopeType = handoffNonce > 0 ? liveRoomScope.scopeType : effectiveScope.scopeType;
  const targetScopeId = handoffNonce > 0 ? liveRoomScope.scopeId : effectiveScope.scopeId;
  const targetRoomLabel =
    handoffNonce > 0
      ? liveRoomScope.scopeId === "global"
        ? roomTitle
        : liveRoomScope.label
      : effectiveScope.label;

  useEffect(() => {
    if (agentId === null) {
      return;
    }
    let cancelled = false;
    desk
      .openScopedThread(targetScopeType, targetScopeId, agentId)
      .then(async (opened) => {
        const lines = await desk.scopedMessages(opened.id);
        if (!cancelled) {
          setThread(opened);
          setMessages(lines);
          setCardDropForId(null);
          setDrawerTarget({
            scopeType: targetScopeType,
            scopeId: targetScopeId,
            roomTitle: targetRoomLabel,
            agentId,
            threadId: opened.id,
          });
          if (handoffNonce > 0) {
            setHandoffNonce(0);
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLocalError(errorMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, targetScopeType, targetScopeId, handoffNonce]);

  // Reload SQLite messages whenever the TurnRegistry completes a step/turn for this thread.
  useEffect(() => {
    if (!thread || revision === 0) {
      return;
    }
    let cancelled = false;
    Promise.all([desk.scopedMessages(thread.id), desk.scopedThread(thread.id)])
      .then(([lines, refreshed]) => {
        if (!cancelled) {
          setMessages(lines);
          setThread(refreshed);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [thread?.id, revision]);

  const { containerRef, detached, onScroll, scrollToBottom } = useSmartAutoScroll([
    messages.length,
    live,
    reasoning,
    tools.length,
    pendingApproval?.approval_id,
    busy,
  ]);

  const userPrompts = useMemo(
    () => messages.filter((m) => m.role === "user").map((m) => m.content),
    [messages],
  );

  const slashCandidates = useMemo(() => matchSlashCommands(draft), [draft]);

  const buildPayload = useCallback(
    (text: string): string => {
      if (text === "/new session" || !includeContext || effectiveScope.scopeId === "global") {
        return text;
      }
      return `${contextLine({
        scopeType: effectiveScope.scopeType,
        scopeId: effectiveScope.scopeId,
        label: effectiveScope.label,
      })}\n\n${text}`;
    },
    [effectiveScope, includeContext],
  );

  async function runClearMessages() {
    if (!thread || busy) {
      return;
    }
    setLocalError(null);
    try {
      await desk.clearScopedMessages(thread.id);
      setMessages([]);
      if (targetKey) {
        bumpRevision(targetKey);
      }
      pushToast("Cleared local drawer messages (Hermes session kept).", "info");
    } catch (err: unknown) {
      setLocalError(errorMessage(err));
    }
  }

  async function runNewSession() {
    if (!thread || busy) {
      return;
    }
    setLocalError(null);
    try {
      const next = await desk.setScopedSession(thread.id, newSessionId());
      setThread(next);
      await dispatchScopedTurn({
        threadId: thread.id,
        content: "/new session",
        label: `${agent?.name ?? "Agent"} · ${effectiveScope.label}`,
        speaker: agent?.name ?? "Agent",
      });
    } catch (err: unknown) {
      setLocalError(errorMessage(err));
    }
  }

  async function runRetryLatest() {
    if (!thread || busy) {
      return;
    }
    setLocalError(null);
    if (targetKey) {
      clearTurnError(targetKey);
    }
    await dispatchScopedTurn({
      threadId: thread.id,
      content: "",
      label: `${agent?.name ?? "Agent"} · ${effectiveScope.label}`,
      speaker: agent?.name ?? "Agent",
      skipUserAppend: true,
    });
  }

  async function executeSlashCommand(cmd: "/new" | "/retry" | "/clear") {
    if (busy) {
      return;
    }
    setDraft("");
    setPromptHistory(INITIAL_PROMPT_HISTORY);
    if (cmd === "/new") {
      await runNewSession();
    } else if (cmd === "/retry") {
      await runRetryLatest();
    } else if (cmd === "/clear") {
      await runClearMessages();
    }
  }

  async function send(content: string) {
    if (!thread || !targetKey) {
      return;
    }
    const text = content.trim();
    if (text.length === 0) {
      return;
    }
    if (text === "/new" || text === "/retry" || text === "/clear") {
      if (!busy) {
        await executeSlashCommand(text);
      }
      return;
    }

    const payload = buildPayload(text);
    setDraft("");
    setPromptHistory(INITIAL_PROMPT_HISTORY);
    setLocalError(null);
    clearTurnError(targetKey);

    if (busy) {
      enqueuePrompt(targetKey, text, payload);
      return;
    }

    const activeThread = thread;
    const optimisticId = -Date.now();
    const optimisticMessage: ScopedMessage = {
      id: optimisticId,
      thread_id: activeThread.id,
      role: "user",
      content: text,
      created_at: new Date().toISOString(),
    };
    setMessages((current) => [...current, optimisticMessage]);

    const contextPrefix =
      includeContext && effectiveScope.scopeId !== "global"
        ? contextLine({
            scopeType: effectiveScope.scopeType,
            scopeId: effectiveScope.scopeId,
            label: effectiveScope.label,
          })
        : null;

    const lines = await dispatchScopedTurn({
      threadId: activeThread.id,
      content: payload,
      label: `${agent?.name ?? "Agent"} · ${effectiveScope.label}`,
      speaker: agent?.name ?? "Agent",
      contextPrefix,
    });
    if (activeThreadIdRef.current !== activeThread.id) {
      // User switched to another thread mid-stream; background thread refreshes via revisionByTarget.
      return;
    }
    if (lines) {
      setMessages(lines);
      const refreshed = await desk.scopedThread(activeThread.id).catch(() => null);
      if (refreshed && activeThreadIdRef.current === activeThread.id) {
        setThread(refreshed);
      }
    } else {
      setMessages((current) => current.filter((item) => item.id !== optimisticId));
    }
  }

  const promptTokens = usage?.prompt ?? thread?.prompt_tokens ?? 0;
  const completionTokens = usage?.completion ?? thread?.completion_tokens ?? 0;
  const spoken = messages.filter((message) => message.role !== "system");
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === "assistant") {
        return messages[i]?.id ?? null;
      }
    }
    return null;
  }, [messages]);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleMessages = useMemo(() => {
    if (normalizedSearch.length === 0) {
      return messages;
    }
    return messages.filter(
      (m) =>
        m.role !== "system" &&
        (m.content.toLowerCase().includes(normalizedSearch) ||
          (m.reasoning?.toLowerCase().includes(normalizedSearch) ?? false)),
    );
  }, [messages, normalizedSearch]);

  const contextBadge = effectiveScope.label;
  const hostLabel = agent ? inferHostLabel(agent.endpoint, hosts) : null;
  const capabilities = agent ? inferAgentCapabilities(agent) : [];

  return (
    <aside
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
          event.preventDefault();
          setSearchOpen(true);
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        }
      }}
      className={`relative flex w-[410px] max-w-[92vw] shrink-0 flex-col border-l border-border bg-card text-card-foreground shadow-xl ${
        custodes ? "custodes-framed" : ""
      }`}
      aria-label="Agent Drawer"
    >
      <FactionCorners paint={paint} />

      {/* Header */}
      <header className="flex flex-col gap-2 border-b border-border px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {custodes ? (
              <CustodesCrest className="h-5 w-10 shrink-0 text-[var(--desk-gold)]" />
            ) : (
              <Bot size={16} strokeWidth={1.6} className="shrink-0 text-primary" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <h2
                className={`truncate text-xs font-semibold text-foreground ${
                  custodes ? "custodes-masthead" : ""
                }`}
              >
                {custodes ? "Vox-Link" : "Agent Drawer"}
              </h2>
              <p className="truncate text-[11px] text-muted-foreground">
                {contextBadge} · {effectiveScope.scopeType}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Agent Drawer"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--desk-radius)] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={onClose}
          >
            <X size={15} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title={
              followRoom
                ? "Following room switches automatically (click to pin active chat)"
                : "Sticky conversation pinned across rooms (click to follow room switches)"
            }
            aria-pressed={followRoom}
            onClick={() => setFollowRoom(!followRoom)}
            className={`inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border px-2 text-[10px] transition-colors ${
              followRoom
                ? "border-primary/50 bg-primary/10 font-medium text-primary"
                : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            {followRoom ? (
              <Compass size={11} aria-hidden="true" />
            ) : (
              <Pin size={11} aria-hidden="true" />
            )}
            <span>{followRoom ? "Follow" : "Pinned"}</span>
          </button>
          <button
            type="button"
            title="Search in thread (Ctrl+F)"
            aria-label="Search in thread"
            aria-pressed={searchOpen}
            onClick={() => {
              setSearchOpen((prev) => {
                const next = !prev;
                if (next) {
                  window.setTimeout(() => searchInputRef.current?.focus(), 0);
                } else {
                  setSearchQuery("");
                }
                return next;
              });
            }}
            className={`inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border px-2 text-[10px] transition-colors ${
              searchOpen
                ? "border-primary/50 bg-primary/10 font-medium text-primary"
                : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            <Search size={11} aria-hidden="true" />
            <span>Search</span>
          </button>
          <button
            type="button"
            title="Open full Conclave (Chat)"
            aria-label="Open full Conclave"
            onClick={() => {
              onClose();
              void navigate("/chat");
            }}
            className="inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <ExternalLink size={11} strokeWidth={1.6} aria-hidden="true" />
            <span>{custodes ? "Conclave" : "Chat"}</span>
          </button>
          <button
            type="button"
            title="Start new session"
            aria-label="New session"
            disabled={busy || thread === null}
            onClick={() => void runNewSession()}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            <RotateCcw size={11} strokeWidth={1.6} aria-hidden="true" />
            <span>New</span>
          </button>
        </div>
      </header>

      {/* Active Background Threads Strip */}
      {activeTurns.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-border bg-primary/5 px-4 py-1.5"
          aria-label="Active background threads"
        >
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Active:
          </span>
          {activeTurns.map((turn) => {
            const isCurrent = turn.targetKey === targetKey;
            const needsApproval = turn.pendingApproval !== null;
            return (
              <button
                key={turn.targetKey}
                type="button"
                onClick={() => focusTarget(turn.targetKey)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  needsApproval
                    ? "border-amber-500/70 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                    : isCurrent
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-card text-foreground hover:bg-accent"
                }`}
              >
                {needsApproval ? (
                  <ShieldAlert size={10} aria-hidden="true" />
                ) : (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
                )}
                <span className="max-w-[140px] truncate">{turn.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* In-Thread Search Bar */}
      {searchOpen ? (
        <div className="flex items-center gap-1.5 border-b border-border bg-muted/40 px-4 py-1.5">
          <Search size={12} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.currentTarget.value)}
            placeholder="Search messages in this thread…"
            aria-label="Search in thread"
            className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          {normalizedSearch.length > 0 ? (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              {visibleMessages.length} {visibleMessages.length === 1 ? "match" : "matches"}
            </span>
          ) : null}
          <button
            type="button"
            aria-label="Close search"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery("");
            }}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Hermes Agent Selector, Host & Capabilities */}
      <div className="space-y-2 border-b border-border bg-background/40 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <select
            aria-label="Agent"
            value={agentId ?? ""}
            onChange={(event) => {
              const next = Number(event.currentTarget.value);
              if (Number.isInteger(next)) {
                selectAgent(next);
              }
            }}
            className="min-w-0 flex-1 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground outline-none focus:border-primary"
          >
            {agents.length === 0 ? (
              <option value="">No Hermes agents configured</option>
            ) : (
              agents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {inferHostLabel(item.endpoint, hosts)}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            title="Manage Hermes Homelab gateways & agents"
            onClick={() => {
              onClose();
              void navigate("/settings?section=hermes");
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-card px-2 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Server size={11} strokeWidth={1.6} aria-hidden="true" />
            <span>Homelab</span>
          </button>
        </div>

        {agents.length > 1 && agents.length <= 5 ? (
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Quick agent switch">
            {agents.map((item) => {
              const active = item.id === agentId;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={`${item.name} (${inferHostLabel(item.endpoint, hosts)})${item.role ? ` — ${item.role}` : ""}`}
                  onClick={() => selectAgent(item.id)}
                  className={
                    active
                      ? custodes
                        ? "rounded-[var(--desk-radius)] border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-2 py-0.5 text-[11px] font-semibold text-[var(--desk-cloth-ink)] shadow-xs"
                        : "rounded-[var(--desk-radius)] border border-primary bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground shadow-xs"
                      : "rounded-[var(--desk-radius)] border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                  }
                >
                  {item.name}
                </button>
              );
            })}
          </div>
        ) : null}

        {agent ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {hostLabel ? (
              <span className="rounded-[var(--desk-radius)] border border-border bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                {hostLabel}
              </span>
            ) : null}
            {capabilities.map((cap) => (
              <span
                key={cap}
                className="rounded-[var(--desk-radius)] border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
              >
                {cap}
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <SessionBadge
            label={agent?.name ?? "Agent"}
            model={agent?.model ?? null}
            turns={spoken.length}
            promptTokens={promptTokens}
            completionTokens={completionTokens}
          />
        </div>
      </div>

      {/* Error Banner */}
      {error ? (
        <div
          role="alert"
          className="mx-3 mt-2.5 flex items-start justify-between gap-2 rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span className="break-words">{error}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                void navigate("/settings?section=hermes");
              }}
              className="underline underline-offset-2 hover:opacity-80"
            >
              Homelab
            </button>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => {
                setLocalError(null);
                if (targetKey) {
                  clearTurnError(targetKey);
                }
              }}
              className="rounded p-0.5 hover:bg-destructive/15"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Transcript */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          onScroll={onScroll}
          className="h-full space-y-3 overflow-y-auto px-4 py-3 text-xs"
          aria-label="Drawer transcript"
        >
          {visibleMessages.length === 0 && live.length === 0 && !busy ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center text-muted-foreground">
              <Bot size={22} strokeWidth={1.4} className="opacity-50" aria-hidden="true" />
              <p className="text-xs font-medium text-foreground">
                {normalizedSearch.length > 0
                  ? "No messages match your search"
                  : agent
                    ? `Speak with ${agent.name}`
                    : "Ask a Hermes agent"}
              </p>
              {normalizedSearch.length === 0 ? (
                <p className="max-w-[260px] text-[11px] text-muted-foreground">
                  Messages here route directly to{" "}
                  <span className="font-medium text-foreground">{hostLabel ?? "Hermes"}</span>.
                  Conversations stay running in the background while you switch rooms.
                </p>
              ) : null}
            </div>
          ) : null}

          {visibleMessages.map((message) => {
            if (message.role === "system") {
              return (
                <div
                  key={message.id}
                  className="flex items-center gap-2 py-1 text-[10px] text-muted-foreground"
                >
                  <span className="h-px flex-1 bg-border" />
                  <span>{message.content}</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              );
            }
            const isUser = message.role === "user";
            return (
              <div
                key={message.id}
                className={`group flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}
              >
                <div className="flex w-full items-center justify-between gap-2 px-1">
                  <span className="text-[10px] font-medium text-muted-foreground">
                    {isUser ? "You" : agent?.name ?? "Agent"}
                  </span>
                  <MessageActionBar
                    role={message.role}
                    content={message.content}
                    canRetry={!isUser && message.id === lastAssistantId}
                    busy={busy}
                    onRetry={() => void runRetryLatest()}
                    onEditInComposer={
                      isUser
                        ? () => {
                            setDraft(message.content);
                            composerRef.current?.focus();
                          }
                        : undefined
                    }
                    onSendToCard={
                      !isUser
                        ? () =>
                            setCardDropForId((current) =>
                              current === message.id ? null : message.id,
                            )
                        : undefined
                    }
                    extraActions={
                      !isUser && inLyceum ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              emitLyceumEditorAction({ kind: "insert", text: message.content })
                            }
                            className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                          >
                            Insert
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              emitLyceumEditorAction({ kind: "replace", text: message.content })
                            }
                            className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              emitLyceumEditorAction({
                                kind: "open-tab",
                                title: defaultCardTitleFromReply(message.content),
                                text: message.content,
                              })
                            }
                            className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                          >
                            Open Tab
                          </button>
                        </>
                      ) : null
                    }
                  />
                </div>
                <div
                  className={
                    isUser
                      ? custodes
                        ? "max-w-[92%] rounded-[var(--desk-radius)] border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-3 py-2 text-xs text-[var(--desk-cloth-ink)] shadow-xs"
                        : "max-w-[92%] rounded-[var(--desk-radius)] border border-primary/35 bg-primary/10 px-3 py-2 text-xs text-foreground shadow-xs"
                      : "w-full rounded-[var(--desk-radius)] border border-border bg-background/85 px-3 py-2 text-xs text-foreground shadow-xs"
                  }
                >
                  {!isUser ? (
                    <TurnRecordDisclosure
                      reasoning={message.reasoning}
                      toolCalls={message.tool_calls}
                      promptTokens={message.prompt_tokens}
                      completionTokens={message.completion_tokens}
                      elapsedMs={message.elapsed_ms}
                      stopped={message.stopped}
                    />
                  ) : null}
                  <ChatMessageBody
                    content={message.content}
                    highlightQuery={searchQuery}
                    onLinkClick={
                      !isUser && inLyceum
                        ? (href, event) => {
                            event.preventDefault();
                            emitLyceumEditorAction({
                              kind: "open-research",
                              url: href,
                              external: event.shiftKey,
                            });
                          }
                        : undefined
                    }
                  />
                </div>

                {cardDropForId === message.id ? (
                  <BoardDropPicker
                    content={message.content}
                    variant="inline"
                    onCancel={() => setCardDropForId(null)}
                    onSaved={(_boardId, _cardId, boardName) => {
                      pushToast(`Added card to ${boardName}.`, "success");
                      setCardDropForId(null);
                    }}
                    onError={setLocalError}
                  />
                ) : null}
              </div>
            );
          })}

          {busy ? (
            <LiveTurnBubble
              speaker={activeTurn?.speaker || agent?.name || "Agent"}
              live={live}
              reasoning={reasoning}
              tools={tools}
              statusText={statusText}
              pendingApproval={pendingApproval}
              onRespondApproval={
                targetKey ? (decision) => respondApproval(targetKey, decision) : undefined
              }
              startedAt={startedAt}
            />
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

      {/* Composer */}
      <div className="relative border-t border-border bg-background/50 p-3">
        {targetKey ? (
          <QueuedPromptsBar
            prompts={queuedPrompts}
            paused={!busy}
            onUpdate={(id, next) => updateQueuedPrompt(targetKey, id, next)}
            onRemove={(id) => removeQueuedPrompt(targetKey, id)}
          />
        ) : null}

        {/* Slash (/) command autocomplete popup */}
        {slashCandidates.length > 0 ? (
          <div
            role="listbox"
            aria-label="Slash commands"
            className="absolute right-3 bottom-full left-3 z-30 mb-1 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover p-1 shadow-lg"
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

        {/* Detachable Room Context Chip */}
        {effectiveScope.scopeId !== "global" ? (
          <div className="mb-1.5 flex items-center gap-1.5">
            {includeContext ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                <Paperclip size={10} aria-hidden="true" />
                <span className="max-w-[230px] truncate">Context: {contextBadge}</span>
                <button
                  type="button"
                  aria-label="Detach room context"
                  onClick={() => setIncludeContext(false)}
                  className="rounded-full p-0.5 hover:bg-primary/20"
                >
                  <X size={10} aria-hidden="true" />
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setIncludeContext(true)}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
              >
                <Paperclip size={10} aria-hidden="true" />
                <span>Attach {contextBadge} context</span>
              </button>
            )}
          </div>
        ) : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
        >
          <div className="flex flex-col gap-2">
            <textarea
              ref={composerRef}
              rows={2}
              value={draft}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                setSlashIndex(0);
                if (promptHistory.index !== -1) {
                  setPromptHistory(INITIAL_PROMPT_HISTORY);
                }
              }}
              onKeyDown={(event) => {
                if (slashCandidates.length > 0) {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSlashIndex((i) => (i + 1) % slashCandidates.length);
                    return;
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSlashIndex((i) => (i - 1 + slashCandidates.length) % slashCandidates.length);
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
                    setDraft(stepped.draft);
                    setPromptHistory(stepped.state);
                    return;
                  }
                }
                if (event.key === "ArrowDown" && promptHistory.index !== -1) {
                  const stepped = stepPromptHistory("down", draft, promptHistory, userPrompts);
                  if (stepped) {
                    event.preventDefault();
                    setDraft(stepped.draft);
                    setPromptHistory(stepped.state);
                    return;
                  }
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (thread !== null && draft.trim().length > 0) {
                    void send(draft);
                  }
                }
              }}
              placeholder={
                busy
                  ? `Queue follow-up for ${agent?.name ?? "Agent"}… (Enter to queue)`
                  : agent
                    ? `Message ${agent.name}… (/ for commands, Enter to send)`
                    : "Message…"
              }
              aria-label="Message"
              disabled={thread === null}
              className="max-h-32 min-h-[56px] w-full resize-y rounded-[var(--desk-radius)] border border-border bg-background px-3 py-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary disabled:opacity-50"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-muted-foreground">
                {busy ? "Esc to stop · Enter queues follow-up" : "Shift+Enter newline · ↑ recall"}
              </span>
              <div className="flex items-center gap-1.5">
                {busy ? (
                  <>
                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      disabled={thread === null || draft.trim().length === 0}
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <Send size={11} aria-hidden="true" />
                      Queue
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => targetKey && void cancelTurn(targetKey)}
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
                    disabled={thread === null || draft.trim().length === 0}
                    className="h-7 gap-1 px-3 text-xs"
                  >
                    <Send size={11} aria-hidden="true" />
                    Send
                  </Button>
                )}
              </div>
            </div>
          </div>
        </form>
      </div>
    </aside>
  );
}
