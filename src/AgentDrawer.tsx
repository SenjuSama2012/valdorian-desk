import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  ExternalLink,
  Plus,
  RotateCcw,
  Send,
  Server,
  Square,
  X,
} from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { useDeskToast } from "@/components/ui/toast";
import { BoardDropPicker } from "./conclave/BoardDropPicker";
import { ChatMessageBody } from "./conclave/ChatMessageBody";
import { LiveTurnBubble } from "./conclave/LiveTurnBubble";
import { SessionBadge } from "./conclave/SessionBadge";
import { contextLine, useDeskScope, useStoreRefresh } from "./conclave/deskScope";
import {
  defaultCardTitleFromReply,
  inferAgentCapabilities,
  inferHostLabel,
  readHomelabHosts,
} from "./conclave/homelabModel";
import { newSessionId, scopeForPath } from "./conclave/scope";
import { useTurnStream } from "./conclave/useTurnStream";
import {
  desk,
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
  const { paint } = useLook();
  const custodes = isCustodesSkin(paint);
  const inLyceum = pathname.startsWith("/lyceum");
  const inLibrary = pathname.startsWith("/library");
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();

  const [hosts] = useState(() => readHomelabHosts(localStorage));
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [agentId, setAgentId] = useState<number | null>(null);
  const [thread, setThread] = useState<ScopedThread | null>(null);
  const [messages, setMessages] = useState<ScopedMessage[]>([]);
  const [draft, setDraft] = useState(initialPrompt ?? "");
  const stream = useTurnStream("drawer");
  const { live, reasoning, tools, usage, busy, startedAt, error, setError, reset: resetStream } =
    stream;

  // "+ Card" quick-drop state
  const [cardDropForId, setCardDropForId] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const published = useDeskScope();
  const scope = published ?? { ...scopeForPath(pathname), dirty: false };
  const agent = agents.find((item) => item.id === agentId) ?? null;

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim().length > 0) {
      setDraft(initialPrompt);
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

  const preferredAppliedRef = useRef(false);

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
      setError(errorMessage(err));
    }
  }, [inLyceum, inLibrary]);

  // Explicit preferredAgentName (e.g. Ask Raphael / Ask Luminous) takes precedence over room default
  useEffect(() => {
    if (!preferredAgentName || preferredAgentName.trim().length === 0 || agents.length === 0) {
      return;
    }
    const target = preferredAgentName.trim().toLowerCase();
    const matched =
      agents.find((item) => item.name.trim().toLowerCase() === target) ??
      agents.find((item) => item.name.trim().toLowerCase().includes(target));
    if (matched) {
      preferredAppliedRef.current = true;
      setAgentId(matched.id);
    }
    onConsumePreferredAgent?.();
  }, [preferredAgentName, agents, onConsumePreferredAgent]);

  useEffect(() => {
    if (preferredAppliedRef.current || (preferredAgentName && preferredAgentName.trim().length > 0)) {
      return;
    }
    const storageKey = inLyceum
      ? LYCEUM_DEFAULT_AGENT_KEY
      : inLibrary
        ? LIBRARY_DEFAULT_AGENT_KEY
        : null;
    if (!storageKey || agents.length === 0) {
      return;
    }
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) {
        return;
      }
      const saved = Number(raw);
      if (Number.isFinite(saved) && agents.some((item) => item.id === saved)) {
        setAgentId(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [inLyceum, inLibrary, agents]);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  useStoreRefresh(() => {
    void loadAgents();
  }, ["agents"]);

  useEffect(() => {
    if (agentId === null) {
      return;
    }
    let cancelled = false;
    const nextScope = scope;
    desk
      .openScopedThread(nextScope.scopeType, nextScope.scopeId, agentId)
      .then(async (opened) => {
        const lines = await desk.scopedMessages(opened.id);
        if (!cancelled) {
          setThread(opened);
          setMessages(lines);
          resetStream();
          setCardDropForId(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(errorMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, scope.scopeType, scope.scopeId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, live, busy, tools.length]);

  function openCardDrop(message: ScopedMessage) {
    setCardDropForId((current) => (current === message.id ? null : message.id));
  }

  async function send(content: string) {
    if (!thread || busy) {
      return;
    }
    const text = content.trim();
    if (text.length === 0) {
      return;
    }
    setDraft("");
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
    const payload =
      text === "/new session" || scope.scopeId === "global"
        ? text
        : `${contextLine(scope)}\n\n${text}`;
    const result = await stream.startTurn(async (turnId, onEvent) => {
      const lines = await desk.streamScopedTurn(activeThread.id, payload, turnId, onEvent);
      const refreshed = await desk.scopedThread(activeThread.id);
      return { lines, refreshed };
    });
    if (result) {
      setThread(result.refreshed);
      setMessages(result.lines);
    } else {
      setMessages((current) => current.filter((item) => item.id !== optimisticId));
      setDraft((current) => (current.length === 0 ? text : current));
    }
  }

  async function stop() {
    await stream.cancelTurn();
  }

  async function newSession() {
    if (!thread || busy) {
      return;
    }
    setError(null);
    try {
      const next = await desk.setScopedSession(thread.id, newSessionId());
      setThread(next);
      await send("/new session");
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  const promptTokens = usage?.prompt ?? thread?.prompt_tokens ?? 0;
  const completionTokens = usage?.completion ?? thread?.completion_tokens ?? 0;
  const spoken = messages.filter((message) => message.role !== "system");
  const contextBadge = scope.scopeId === "global" ? roomTitle : scope.label;
  const hostLabel = agent ? inferHostLabel(agent.endpoint, hosts) : null;
  const capabilities = agent ? inferAgentCapabilities(agent) : [];

  return (
    <aside
      className={`relative flex w-[390px] shrink-0 flex-col border-l border-border bg-card text-card-foreground shadow-xl ${
        custodes ? "custodes-framed" : ""
      }`}
      aria-label="Agent Drawer"
    >
      <FactionCorners paint={paint} />

      {/* Header */}
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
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
              {contextBadge} · {scope.scopeType}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            title="Open full Conclave (Chat)"
            aria-label="Open full Conclave"
            onClick={() => {
              onClose();
              void navigate("/chat");
            }}
            className="inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <ExternalLink size={11} strokeWidth={1.6} aria-hidden="true" />
            <span>{custodes ? "Conclave" : "Chat"}</span>
          </button>
          <button
            type="button"
            title="Start new session"
            aria-label="New session"
            disabled={busy || thread === null}
            onClick={() => void newSession()}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--desk-radius)] border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            <RotateCcw size={13} strokeWidth={1.6} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Close Agent Drawer"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--desk-radius)] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={onClose}
          >
            <X size={15} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Hermes Agent Selector, Host & Capabilities */}
      <div className="space-y-2.5 border-b border-border bg-background/40 px-4 py-2.5">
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
          <div className="space-y-1.5">
            {agent.role.trim().length > 0 ? (
              <p className="truncate text-[11px] text-muted-foreground" title={agent.role}>
                {agent.role}
              </p>
            ) : null}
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
          <button
            type="button"
            onClick={() => {
              onClose();
              void navigate("/settings?section=hermes");
            }}
            className="shrink-0 underline underline-offset-2 hover:opacity-80"
          >
            Homelab
          </button>
        </div>
      ) : null}

      {/* Transcript */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs"
        aria-label="Drawer transcript"
      >
        {messages.length === 0 && live.length === 0 && !busy ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center text-muted-foreground">
            <Bot size={22} strokeWidth={1.4} className="opacity-50" aria-hidden="true" />
            <p className="text-xs font-medium text-foreground">
              {agent ? `Speak with ${agent.name}` : "Ask a Hermes agent"}
            </p>
            <p className="max-w-[260px] text-[11px] text-muted-foreground">
              Messages here route directly to{" "}
              <span className="font-medium text-foreground">{hostLabel ?? "Hermes"}</span> with your
              current <span className="font-medium text-foreground">{contextBadge}</span> context.
            </p>
          </div>
        ) : null}

        {messages.map((message) => {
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
              className={`flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}
            >
              <div className="flex w-full items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-medium text-muted-foreground">
                  {isUser ? "You" : agent?.name ?? "Agent"}
                </span>
                {!isUser ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {inLyceum ? (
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
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void openCardDrop(message)}
                      className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <Plus size={10} aria-hidden="true" />
                      Card
                    </button>
                  </div>
                ) : null}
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
                <ChatMessageBody
                  content={message.content}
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
                  onError={setError}
                />
              ) : null}
            </div>
          );
        })}

        {busy ? (
          <LiveTurnBubble
            speaker={agent?.name ?? "Agent"}
            live={live}
            reasoning={reasoning}
            tools={tools}
            startedAt={startedAt}
          />
        ) : null}
      </div>

      {/* Composer */}
      <form
        className="border-t border-border bg-background/50 p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <div className="flex flex-col gap-2">
          <textarea
            rows={2}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                if (!busy && thread !== null && draft.trim().length > 0) {
                  void send(draft);
                }
              }
            }}
            placeholder={agent ? `Message ${agent.name}… (Enter to send)` : "Message…"}
            aria-label="Message"
            disabled={busy || thread === null}
            className="max-h-32 min-h-[56px] w-full resize-y rounded-[var(--desk-radius)] border border-border bg-background px-3 py-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary disabled:opacity-50"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-muted-foreground">Shift+Enter for newline</span>
            <div className="flex items-center gap-1.5">
              {busy ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => void stop()}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Square size={11} aria-hidden="true" />
                  Stop
                </Button>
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
    </aside>
  );
}
