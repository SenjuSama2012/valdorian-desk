import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Bot,
  Eye,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useDeskToast } from "@/components/ui/toast";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { ConfirmDialog } from "./ConfirmDialog";
import { FactionCorners, isCustodesSkin } from "./faction/FactionSeam";
import { useLook, wornName } from "./look";
import { BoardDropPicker } from "./conclave/BoardDropPicker";
import { ChatMessageBody } from "./conclave/ChatMessageBody";
import {
  INITIAL_PROMPT_HISTORY,
  matchSlashCommands,
  stepPromptHistory,
  type PromptHistoryState,
} from "./conclave/composerHelpers";
import { LiveTurnBubble } from "./conclave/LiveTurnBubble";
import { HermesHomelabPanel } from "./conclave/HermesHomelabPanel";
import {
  buildHandoffBrief,
  findMentionQuery,
  formatMentionToken,
  inferAgentCapabilities,
  inferHostLabel,
  readHomelabHosts,
  type HomelabHost,
  type MentionQuery,
} from "./conclave/homelabModel";
import { parseMentions } from "./conclave/mentions";
import { MessageActionBar } from "./conclave/MessageActionBar";
import { QueuedPromptsBar } from "./conclave/QueuedPromptsBar";
import { newSessionId } from "./conclave/scope";
import { SessionBadge } from "./conclave/SessionBadge";
import { useTurnRegistry } from "./conclave/turnRegistry";
import { TurnRecordDisclosure } from "./conclave/TurnRecordDisclosure";
import { useSmartAutoScroll } from "./conclave/useSmartAutoScroll";
import {
  useDesk,
  errorMessage,
  type AgentMessage,
  type AgentSummary,
  type ChatLine,
  type ChatThread,
  type RoomMessage,
  type RoomSeat,
  type RoomSummary,
} from "./desk";

type Selection =
  | { kind: "agent"; id: number }
  | { kind: "room"; id: number }
  | { kind: "archive"; id: number };

type Retry = { roomId: number; agentId: number; agentIds: number[] | null };

export function ChatRoom() {
  const desk = useDesk();
  const { paint } = useLook();
  const { pushToast } = useDeskToast();
  const {
    turnsByTarget,
    queuesByTarget,
    revisionByTarget,
    chatSelection: selection,
    setChatSelection: setSelection,
    clearTurnError,
    bumpRevision,
    enqueuePrompt,
    removeQueuedPrompt,
    updateQueuedPrompt,
    dispatchAgentChat,
    dispatchRoomSay,
    cancelTurn,
    respondApproval,
  } = useTurnRegistry();

  const [hosts, setHosts] = useState<HomelabHost[]>(() => readHomelabHosts(localStorage));
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [archives, setArchives] = useState<ChatThread[]>([]);
  const selectionRef = useRef<Selection | null>(selection);
  selectionRef.current = selection;
  const [leftOpen, setLeftOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1280 : true,
  );
  const [inspectorTab, setInspectorTab] = useState<"details" | "preview">("details");
  const [previewDoc, setPreviewDoc] = useState<{ mode: "html" | "markdown"; content: string } | null>(null);
  const [handoffTargetId, setHandoffTargetId] = useState<number | null>(null);

  const [agentLines, setAgentLines] = useState<AgentMessage[]>([]);
  const [roomLines, setRoomLines] = useState<RoomMessage[]>([]);
  const [archiveLines, setArchiveLines] = useState<ChatLine[]>([]);
  const [seats, setSeats] = useState<RoomSeat[]>([]);

  const [draft, setDraft] = useState("");
  const [roomName, setRoomName] = useState("");
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [mentionError, setMentionError] = useState<string | null>(null);
  const [retry, setRetry] = useState<Retry | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [promptHistory, setPromptHistory] = useState<PromptHistoryState>(INITIAL_PROMPT_HISTORY);

  const [seatAgentId, setSeatAgentId] = useState<number | null>(null);
  const [managing, setManaging] = useState(false);
  const [manageEditAgentId, setManageEditAgentId] = useState<number | null>(null);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState<RoomSummary | null>(null);

  // @mention autocomplete state (Conclave rooms only)
  const [mentionQuery, setMentionQuery] = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // "+ Card" send-to-board picker state
  const [cardPickerKey, setCardPickerKey] = useState<string | null>(null);

  const targetKey =
    selection?.kind === "agent"
      ? `agent:${selection.id}`
      : selection?.kind === "room"
        ? `room:${selection.id}`
        : null;
  const activeTurn = targetKey ? turnsByTarget[targetKey] ?? null : null;
  const busy = activeTurn?.busy === true;
  const live = activeTurn?.live ?? "";
  const reasoning = activeTurn?.reasoning ?? "";
  const tools = activeTurn?.tools ?? [];
  const statusText = activeTurn?.statusText ?? null;
  const pendingApproval = activeTurn?.pendingApproval ?? null;
  const usage = activeTurn?.usage ?? null;
  const startedAt = activeTurn?.startedAt ?? null;
  const liveSpeaker = activeTurn?.speaker ?? "";
  const revision = targetKey ? revisionByTarget[targetKey] ?? 0 : 0;
  const queuedPrompts = targetKey ? queuesByTarget[targetKey] ?? [] : [];
  const error = localError ?? activeTurn?.error ?? null;
  const setError = useCallback(
    (msg: string | null) => {
      setLocalError(msg);
      if (msg === null && targetKey) {
        clearTurnError(targetKey);
      }
    },
    [clearTurnError, targetKey],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([desk.listAgents(), desk.listRooms(), desk.listChatThreads()])
      .then(([nextAgents, nextRooms, nextArchives]) => {
        if (cancelled) {
          return;
        }
        setAgents(nextAgents);
        setRooms(nextRooms);
        setArchives(nextArchives);
        setSeatAgentId(nextAgents[0]?.id ?? null);
        if (selectionRef.current === null) {
          if (nextAgents[0]) {
            setSelection({ kind: "agent", id: nextAgents[0].id });
          } else if (nextRooms[0]) {
            setSelection({ kind: "room", id: nextRooms[0].id });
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
  }, [setSelection]);

  useEffect(() => {
    // Reset transient UI state whenever selection changes (never kills background TurnRegistry runs!)
    setLocalError(null);
    setMentionError(null);
    setRetry(null);
    setMentionQuery(null);
    setCardPickerKey(null);
    setPromptHistory(INITIAL_PROMPT_HISTORY);

    if (!selection) {
      return;
    }
    let cancelled = false;
    const chosen = selection;
    async function load() {
      if (chosen.kind === "agent") {
        const lines = await desk.agentThread(chosen.id);
        if (!cancelled) {
          setAgentLines(lines);
        }
        return;
      }
      if (chosen.kind === "room") {
        const [lines, nextSeats] = await Promise.all([
          desk.roomThread(chosen.id),
          desk.listRoomSeats(chosen.id),
        ]);
        if (!cancelled) {
          setRoomLines(lines);
          setSeats(nextSeats);
        }
        return;
      }
      const lines = await desk.chatLines(chosen.id);
      if (!cancelled) {
        setArchiveLines(lines);
      }
    }
    load().catch((err: unknown) => {
      if (!cancelled) {
        setLocalError(errorMessage(err));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selection]);

  // Reload messages & token counts whenever the TurnRegistry completes a speaker step or full turn.
  useEffect(() => {
    if (!selection || selection.kind === "archive" || revision === 0) {
      return;
    }
    let cancelled = false;
    if (selection.kind === "agent") {
      Promise.all([desk.agentThread(selection.id), desk.listAgents()])
        .then(([lines, refreshedAgents]) => {
          if (!cancelled) {
            setAgentLines(lines);
            setAgents(refreshedAgents);
          }
        })
        .catch(() => undefined);
    } else if (selection.kind === "room") {
      Promise.all([desk.roomThread(selection.id), desk.listRoomSeats(selection.id)])
        .then(([lines, nextSeats]) => {
          if (!cancelled) {
            setRoomLines(lines);
            setSeats(nextSeats);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [selection, revision]);

  const { containerRef: feedContainerRef, detached, onScroll, scrollToBottom } = useSmartAutoScroll([
    agentLines.length,
    roomLines.length,
    archiveLines.length,
    live,
    reasoning,
    tools.length,
    pendingApproval?.approval_id,
    busy,
  ]);

  // Dismiss layers (higher priority closes first)
  const closeMention = useCallback(() => setMentionQuery(null), []);
  const closeCardPicker = useCallback(() => setCardPickerKey(null), []);
  const closeManaging = useCallback(() => {
    setManaging(false);
    setManageEditAgentId(null);
  }, []);
  const handleEscStop = useCallback(() => {
    if (targetKey && busy) {
      void cancelTurn(targetKey);
    }
  }, [busy, cancelTurn, targetKey]);

  useDismissLayer("chat-mention-popup", DISMISS_PRIORITY.contextMenu, mentionQuery !== null, closeMention);
  useDismissLayer("chat-active-turn-stop", DISMISS_PRIORITY.activeTurnStop, busy, handleEscStop);
  useDismissLayer("chat-homelab-drawer", DISMISS_PRIORITY.cardDetailPane, managing, closeManaging);

  const seatedAgents = seats
    .map((seat) => agents.find((agent) => agent.id === seat.agent_id))
    .filter((agent): agent is AgentSummary => agent !== undefined);

  const mentionCandidates =
    selection?.kind === "room" && mentionQuery !== null
      ? seatedAgents.filter((agent) => {
          const q = mentionQuery.query.trim().toLowerCase();
          if (q.length === 0) {
            return true;
          }
          return (
            agent.name.toLowerCase().includes(q) ||
            (agent.profile?.toLowerCase().includes(q) ?? false)
          );
        })
      : [];

  function insertMention(agent: AgentSummary) {
    if (!mentionQuery) {
      return;
    }
    const token = `${formatMentionToken(agent.name)} `;
    const before = draft.slice(0, mentionQuery.start);
    const after = draft.slice(mentionQuery.end);
    const nextDraft = `${before}${token}${after}`;
    const nextCursor = before.length + token.length;
    setDraft(nextDraft);
    setMentionQuery(null);
    setMentionIndex(0);
    setMentionError(null);
    window.setTimeout(() => {
      const el = composerRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    }, 0);
  }

  async function sendAgent(content: string, skipUserAppend = false) {
    if (!selection || selection.kind !== "agent") {
      return;
    }
    const text = content.trim();
    if (!skipUserAppend && text.length === 0) {
      return;
    }
    const targetAgentId = selection.id;
    const key = `agent:${targetAgentId}`;
    setLocalError(null);
    clearTurnError(key);

    if (busy) {
      if (!skipUserAppend) {
        setDraft("");
        setPromptHistory(INITIAL_PROMPT_HISTORY);
        enqueuePrompt(key, text);
      }
      return;
    }

    let optimisticId: number | null = null;
    if (!skipUserAppend) {
      setDraft("");
      setPromptHistory(INITIAL_PROMPT_HISTORY);
      optimisticId = -Date.now();
      const optimisticLine: AgentMessage = {
        id: optimisticId,
        agent_id: targetAgentId,
        role: "user",
        content: text,
        created_at: new Date().toISOString(),
      };
      setAgentLines((current) => [...current, optimisticLine]);
    }
    const agent = agents.find((item) => item.id === targetAgentId);
    const lines = await dispatchAgentChat({
      agentId: targetAgentId,
      content: text,
      label: agent?.name ?? "Agent",
      speaker: agent?.name ?? "Agent",
      skipUserAppend,
    });
    const stillSelected =
      selectionRef.current?.kind === "agent" && selectionRef.current.id === targetAgentId;
    if (!stillSelected) {
      return;
    }
    if (lines) {
      setAgentLines(lines);
      const refreshedAgents = await desk.listAgents().catch(() => null);
      if (refreshedAgents) {
        setAgents(refreshedAgents);
      }
    } else if (optimisticId !== null) {
      const removeId = optimisticId;
      setAgentLines((current) => current.filter((item) => item.id !== removeId));
      setDraft((current) => (current.length === 0 ? text : current));
    }
  }

  async function sendRoom(
    content: string,
    fromAgentId: number | null,
    mentioned: number[] | null,
    skipUserAppend = false,
  ) {
    if (!selection || selection.kind !== "room") {
      return;
    }
    const targetRoomId = selection.id;
    const key = `room:${targetRoomId}`;
    const room = rooms.find((r) => r.id === targetRoomId);
    setLocalError(null);
    clearTurnError(key);

    if (busy) {
      if (fromAgentId === null && !skipUserAppend && content.trim().length > 0) {
        setDraft("");
        setPromptHistory(INITIAL_PROMPT_HISTORY);
        enqueuePrompt(key, content.trim());
      }
      return;
    }

    let agentIds = mentioned;
    if (fromAgentId === null && !skipUserAppend) {
      const parsed = parseMentions(content, seatedAgents);
      if (!parsed.ok) {
        setMentionError(parsed.error);
        return;
      }
      agentIds = parsed.agentIds.length === 0 ? null : parsed.agentIds;
      setRetry(null);
    }
    const targets = agentIds
      ? seatedAgents.filter((agent) => agentIds.includes(agent.id))
      : seatedAgents;
    const fromIndex =
      fromAgentId === null ? 0 : Math.max(0, targets.findIndex((agent) => agent.id === fromAgentId));
    const activeTargets = targets.slice(fromIndex);
    const speakerLabel =
      activeTargets.length === 1
        ? (activeTargets[0]?.name ?? "Agent")
        : activeTargets.length > 1
          ? activeTargets.map((agent) => agent.name).join(" · ")
          : "Room";

    setMentionError(null);
    let optimisticId: number | null = null;
    if (fromAgentId === null && !skipUserAppend) {
      setDraft("");
      setPromptHistory(INITIAL_PROMPT_HISTORY);
      optimisticId = -Date.now();
      const optimisticLine: RoomMessage = {
        id: optimisticId,
        room_id: targetRoomId,
        role: "user",
        speaker: "You",
        content: content.trim(),
        created_at: new Date().toISOString(),
      };
      setRoomLines((current) => [...current, optimisticLine]);
    }
    const result = await dispatchRoomSay({
      roomId: targetRoomId,
      content,
      label: room?.name ?? "Conclave",
      speaker: speakerLabel,
      agentIds,
      fromAgentId,
      skipUserAppend,
    });
    const stillSelected =
      selectionRef.current?.kind === "room" && selectionRef.current.id === targetRoomId;
    if (!stillSelected) {
      return;
    }
    if (result) {
      setRoomLines(result.messages);
      const nextSeats = await desk.listRoomSeats(targetRoomId).catch(() => null);
      if (
        nextSeats &&
        selectionRef.current?.kind === "room" &&
        selectionRef.current.id === targetRoomId
      ) {
        setSeats(nextSeats);
      }
      if (result.failed_agent_id !== null && result.error) {
        setLocalError(result.error);
        setRetry({
          roomId: targetRoomId,
          agentId: result.failed_agent_id,
          agentIds,
        });
      } else {
        setRetry(null);
      }
    } else if (optimisticId !== null) {
      const removeId = optimisticId;
      setRoomLines((current) => current.filter((item) => item.id !== removeId));
      setDraft((current) => (current.length === 0 ? content : current));
    }
  }

  async function stop() {
    if (targetKey) {
      await cancelTurn(targetKey);
    }
  }

  async function clearMessages() {
    if (!selection || busy || selection.kind === "archive" || !targetKey) {
      return;
    }
    setLocalError(null);
    try {
      if (selection.kind === "agent") {
        await desk.clearAgentMessages(selection.id);
        setAgentLines([]);
      } else {
        await desk.clearRoomMessages(selection.id);
        setRoomLines([]);
      }
      bumpRevision(targetKey);
      pushToast("Cleared local messages (Hermes session kept).", "info");
    } catch (err: unknown) {
      setLocalError(errorMessage(err));
    }
  }

  async function retryLatest() {
    if (!selection || busy || selection.kind === "archive") {
      return;
    }
    if (selection.kind === "agent") {
      await sendAgent("", true);
    } else {
      await sendRoom("", null, null, true);
    }
  }

  async function executeSlashCommand(cmd: "/new" | "/retry" | "/clear") {
    if (busy) {
      return;
    }
    setDraft("");
    setPromptHistory(INITIAL_PROMPT_HISTORY);
    if (cmd === "/new") {
      await newSession();
    } else if (cmd === "/retry") {
      await retryLatest();
    } else if (cmd === "/clear") {
      await clearMessages();
    }
  }

  async function newSession() {
    if (!selection || busy || selection.kind === "archive") {
      return;
    }
    if (selection.kind === "agent") {
      try {
        await desk.setAgentSession(selection.id, newSessionId());
        setAgents(await desk.listAgents());
      } catch (err: unknown) {
        setError(errorMessage(err));
        return;
      }
      await sendAgent("/new session");
      return;
    }
    try {
      for (const seat of seats) {
        await desk.setRoomAgentSession(selection.id, seat.agent_id, newSessionId());
      }
      setSeats(await desk.listRoomSeats(selection.id));
      pushToast("Started a fresh session for all seated agents.", "info");
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function createRoom() {
    const clean = roomName.trim();
    if (clean.length === 0) {
      return;
    }
    setError(null);
    try {
      const created = await desk.createRoom(clean, "");
      setRooms(await desk.listRooms());
      setRoomName("");
      setCreatingRoom(false);
      setSelection({ kind: "room", id: created.id });
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function deleteRoomConfirmed(room: RoomSummary) {
    setConfirmDeleteRoom(null);
    setError(null);
    try {
      await desk.deleteRoom(room.id);
      const nextRooms = await desk.listRooms();
      setRooms(nextRooms);
      if (selection?.kind === "room" && selection.id === room.id) {
        setSelection(agents[0] ? { kind: "agent", id: agents[0].id } : null);
      }
      pushToast(`Deleted Conclave room “${room.name}”.`, "info");
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function seatAgent() {
    if (!selection || selection.kind !== "room" || seatAgentId === null) {
      return;
    }
    setError(null);
    try {
      await desk.addRoomAgent(selection.id, seatAgentId);
      setSeats(await desk.listRoomSeats(selection.id));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function unseat(agentId: number) {
    if (!selection || selection.kind !== "room") {
      return;
    }
    setError(null);
    try {
      await desk.removeRoomAgent(selection.id, agentId);
      setSeats(await desk.listRoomSeats(selection.id));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function moveSeat(agentId: number, delta: -1 | 1) {
    if (!selection || selection.kind !== "room") {
      return;
    }
    const order = seats.map((seat) => seat.agent_id);
    const index = order.indexOf(agentId);
    const nextIndex = index + delta;
    if (index < 0 || nextIndex < 0 || nextIndex >= order.length) {
      return;
    }
    const swapped = [...order];
    const current = swapped[index];
    const neighbor = swapped[nextIndex];
    if (current === undefined || neighbor === undefined) {
      return;
    }
    swapped[index] = neighbor;
    swapped[nextIndex] = current;
    setError(null);
    try {
      await desk.reorderRoomAgents(selection.id, swapped);
      setSeats(await desk.listRoomSeats(selection.id));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function openCardPicker(messageKey: string) {
    setError(null);
    setCardPickerKey((current) => (current === messageKey ? null : messageKey));
  }

  function submitComposer() {
    const trimmed = draft.trim();
    if (trimmed === "/new" || trimmed === "/retry" || trimmed === "/clear") {
      if (!busy) {
        void executeSlashCommand(trimmed);
      }
      return;
    }
    if (selection?.kind === "agent") {
      void sendAgent(draft);
    } else if (selection?.kind === "room") {
      void sendRoom(draft, null, null);
    }
  }

  const slashCandidates = useMemo(() => matchSlashCommands(draft), [draft]);
  const userPrompts = useMemo(() => {
    if (selection?.kind === "agent") {
      return agentLines.filter((l) => l.role === "user").map((l) => l.content);
    }
    if (selection?.kind === "room") {
      return roomLines.filter((l) => l.role === "user").map((l) => l.content);
    }
    return [];
  }, [selection, agentLines, roomLines]);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleAgentLines = useMemo(() => {
    if (normalizedSearch.length === 0) {
      return agentLines;
    }
    return agentLines.filter(
      (line) =>
        line.content.toLowerCase().includes(normalizedSearch) ||
        (line.reasoning?.toLowerCase().includes(normalizedSearch) ?? false),
    );
  }, [agentLines, normalizedSearch]);

  const visibleRoomLines = useMemo(() => {
    if (normalizedSearch.length === 0) {
      return roomLines;
    }
    return roomLines.filter(
      (line) =>
        line.content.toLowerCase().includes(normalizedSearch) ||
        (line.reasoning?.toLowerCase().includes(normalizedSearch) ?? false),
    );
  }, [roomLines, normalizedSearch]);

  const lastAgentAssistantId = useMemo(() => {
    for (let i = agentLines.length - 1; i >= 0; i -= 1) {
      if (agentLines[i]?.role === "assistant") {
        return agentLines[i]?.id ?? null;
      }
    }
    return null;
  }, [agentLines]);

  const lastRoomAssistantId = useMemo(() => {
    for (let i = roomLines.length - 1; i >= 0; i -= 1) {
      if (roomLines[i]?.role === "assistant") {
        return roomLines[i]?.id ?? null;
      }
    }
    return null;
  }, [roomLines]);

  const selectedAgent =
    selection?.kind === "agent" ? agents.find((agent) => agent.id === selection.id) ?? null : null;
  const selectedRoom =
    selection?.kind === "room" ? rooms.find((room) => room.id === selection.id) ?? null : null;
  const selectedArchive =
    selection?.kind === "archive" ? archives.find((item) => item.id === selection.id) ?? null : null;

  const archiveOpen = selection?.kind === "archive";
  const retryHere = retry && selection?.kind === "room" && retry.roomId === selection.id ? retry : null;

  const promptTokens =
    usage?.prompt ??
    (selection?.kind === "agent"
      ? selectedAgent?.prompt_tokens ?? 0
      : seats.reduce((sum, seat) => sum + seat.prompt_tokens, 0));
  const completionTokens =
    usage?.completion ??
    (selection?.kind === "agent"
      ? selectedAgent?.completion_tokens ?? 0
      : seats.reduce((sum, seat) => sum + seat.completion_tokens, 0));

  function openPreview(lang: string, content: string) {
    const mode = lang === "html" || lang === "svg" ? "html" : "markdown";
    setPreviewDoc({ mode, content });
    setInspectorTab("preview");
    setInspectorOpen(true);
  }

  function handoffToAgent() {
    if (!selectedAgent || handoffTargetId === null || handoffTargetId === selectedAgent.id) {
      return;
    }
    const target = agents.find((item) => item.id === handoffTargetId);
    if (!target) {
      return;
    }
    const brief = buildHandoffBrief(selectedAgent.name, agentLines);
    setSelection({ kind: "agent", id: target.id });
    setDraft(brief);
    pushToast(`Prepared handoff from ${selectedAgent.name} to ${target.name}.`, "info");
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }

  function renderMessageHeaderActions(
    messageKey: string,
    role: string,
    content: string,
    canRetry: boolean,
  ) {
    const isOpen = cardPickerKey === messageKey;
    const isUser = role === "user";
    return (
      <div className="relative flex items-center gap-1">
        <MessageActionBar
          role={role}
          content={content}
          canRetry={canRetry}
          busy={busy}
          onRetry={!isUser ? () => void retryLatest() : undefined}
          onEditInComposer={
            isUser
              ? () => {
                  setDraft(content);
                  composerRef.current?.focus();
                }
              : undefined
          }
          onSendToCard={!isUser ? () => openCardPicker(messageKey) : undefined}
          extraActions={
            !isUser ? (
              <button
                type="button"
                title="Open reply in side Preview pane"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => openPreview("markdown", content)}
              >
                <Eye size={10} aria-hidden="true" />
                <span>Preview</span>
              </button>
            ) : null
          }
        />
        {isOpen ? (
          <BoardDropPicker
            content={content}
            variant="popover"
            onCancel={closeCardPicker}
            onSaved={(_boardId, _cardId, boardName) => {
              pushToast(`Sent card to ${boardName}.`, "success");
              setCardPickerKey(null);
            }}
            onError={setError}
          />
        ) : null}
      </div>
    );
  }

  return (
    <section
      aria-label="Chat"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
          event.preventDefault();
          setSearchOpen(true);
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        }
      }}
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background text-xs text-foreground"
    >
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Zone 1: Left Rail (Agents, Rooms, Archives) */}
        {leftOpen ? (
          <aside className="relative flex w-60 max-w-[85vw] shrink-0 flex-col overflow-hidden border-r border-border bg-card/75">
            <FactionCorners paint={paint} />
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
              <span className="text-xs font-semibold tracking-tight text-foreground">
                {wornName("Chat", "chat", paint)}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-accent"
                  onClick={() => {
                    setManageEditAgentId(null);
                    setManaging(true);
                  }}
                >
                  <Settings2 size={12} strokeWidth={1.5} aria-hidden="true" />
                  Gateways
                </button>
                <button
                  type="button"
                  aria-label="Hide agents sidebar"
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
                  onClick={() => setLeftOpen(false)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-2">
              {/* Agents */}
              <section className="space-y-1">
                <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Agents ({agents.length})
                </p>
              {agents.length === 0 ? (
                <p className="px-2 py-1 text-[11px] text-muted-foreground">
                  No agents yet. Open Homelab to add one.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {agents.map((agent) => {
                    const active = selection?.kind === "agent" && selection.id === agent.id;
                    const hostBadge = inferHostLabel(agent.endpoint, hosts);
                    const turn = turnsByTarget[`agent:${agent.id}`];
                    const agentBusy = turn?.busy === true;
                    const agentApproval = turn?.pendingApproval !== null && turn?.pendingApproval !== undefined;
                    return (
                      <li key={agent.id}>
                        <button
                          type="button"
                          className={`flex w-full items-center justify-between gap-1.5 rounded-[calc(var(--desk-radius)*0.65)] px-2 py-1.5 text-left transition-colors ${
                            active
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-foreground/85 hover:bg-accent/50"
                          }`}
                          onClick={() => setSelection({ kind: "agent", id: agent.id })}
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            {agentApproval ? (
                              <ShieldAlert size={13} className="shrink-0 text-amber-500" aria-hidden="true" />
                            ) : agentBusy ? (
                              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-primary" />
                            ) : (
                              <Bot size={13} strokeWidth={1.5} className="shrink-0 opacity-75" aria-hidden="true" />
                            )}
                            <span className="truncate">{agent.name}</span>
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {hostBadge}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Conclave Rooms */}
            <section className="space-y-1">
              <div className="flex items-center justify-between px-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Rooms ({rooms.length})
                </p>
                <button
                  type="button"
                  aria-label="New Conclave room"
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => setCreatingRoom((open) => !open)}
                >
                  <Plus size={12} aria-hidden="true" />
                </button>
              </div>

              {creatingRoom ? (
                <form
                  className="space-y-1.5 rounded border border-border bg-background p-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void createRoom();
                  }}
                >
                  <input
                    autoFocus
                    value={roomName}
                    onChange={(event) => setRoomName(event.currentTarget.value)}
                    placeholder="Room name…"
                    aria-label="New room name"
                    className="w-full rounded border border-border bg-card px-2 py-1 text-xs outline-none focus:border-primary"
                  />
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      className="rounded border border-border px-2 py-0.5 text-[11px] text-muted-foreground"
                      onClick={() => {
                        setCreatingRoom(false);
                        setRoomName("");
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={roomName.trim().length === 0}
                      className="rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                    >
                      Create
                    </button>
                  </div>
                </form>
              ) : null}

              {rooms.length === 0 ? (
                <p className="px-2 py-1 text-[11px] text-muted-foreground">
                  No multi-agent rooms yet.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {rooms.map((room) => {
                    const active = selection?.kind === "room" && selection.id === room.id;
                    const roomTurn = turnsByTarget[`room:${room.id}`];
                    const roomBusy = roomTurn?.busy === true;
                    const roomApproval =
                      roomTurn?.pendingApproval !== null && roomTurn?.pendingApproval !== undefined;
                    return (
                      <li
                        key={room.id}
                        className={`group flex items-center justify-between gap-1 rounded-[calc(var(--desk-radius)*0.65)] px-2 py-1.5 ${
                          active
                            ? "bg-accent font-medium text-accent-foreground"
                            : "text-foreground/85 hover:bg-accent/50"
                        }`}
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          onClick={() => setSelection({ kind: "room", id: room.id })}
                        >
                          {roomApproval ? (
                            <ShieldAlert size={13} className="shrink-0 text-amber-500" aria-hidden="true" />
                          ) : roomBusy ? (
                            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-primary" />
                          ) : (
                            <Users size={13} strokeWidth={1.5} className="shrink-0 opacity-75" aria-hidden="true" />
                          )}
                          <span className="truncate">{room.name}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Delete room ${room.name}`}
                          className="rounded p-0.5 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 disabled:opacity-30"
                          onClick={() => setConfirmDeleteRoom(room)}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Archives */}
            {archives.length > 0 ? (
              <section className="space-y-1">
                <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Archives ({archives.length})
                </p>
                <ul className="space-y-0.5">
                  {archives.map((thread) => {
                    const active = selection?.kind === "archive" && selection.id === thread.id;
                    return (
                      <li key={thread.id}>
                        <button
                          type="button"
                          className={`flex w-full items-center gap-1.5 rounded-[calc(var(--desk-radius)*0.65)] px-2 py-1.5 text-left ${
                            active
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                          }`}
                          onClick={() => setSelection({ kind: "archive", id: thread.id })}
                        >
                          <Archive size={12} strokeWidth={1.5} className="shrink-0 opacity-75" aria-hidden="true" />
                          <span className="truncate">{thread.title}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        </aside>
        ) : null}

        {/* Zone 2: Center Thread */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Thread Header */}
          <header className="flex items-center justify-between gap-2 border-b border-border bg-card/50 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                aria-label={leftOpen ? "Hide agents sidebar" : "Show agents sidebar"}
                onClick={() => setLeftOpen((v) => !v)}
                className="rounded border border-border bg-background p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Users size={13} aria-hidden="true" />
              </button>
              <div className="min-w-0">
              <h1 className="flex items-center gap-2 truncate text-sm font-semibold text-foreground">
                {selectedAgent ? (
                  <>
                    <span>{selectedAgent.name}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                      {inferHostLabel(selectedAgent.endpoint, hosts)}
                    </span>
                  </>
                ) : selectedRoom ? (
                  <>
                    <span>{selectedRoom.name}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                      {seatedAgents.length} seated
                    </span>
                  </>
                ) : selectedArchive ? (
                  <span>{selectedArchive.title} (Archive)</span>
                ) : (
                  <span>Select an agent or room</span>
                )}
              </h1>
              {selectedAgent ? (
                <p className="truncate text-[11px] text-muted-foreground">{selectedAgent.role}</p>
              ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {selection && !archiveOpen ? (
                <>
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
                    className={`rounded border p-1.5 transition-colors ${
                      searchOpen
                        ? "border-primary/50 bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    <Search size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-accent disabled:opacity-40"
                    onClick={() => void newSession()}
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    New session
                  </button>
                </>
              ) : null}
              <button
                type="button"
                aria-expanded={inspectorOpen}
                aria-label={inspectorOpen ? "Collapse inspector" : "Expand inspector"}
                className="rounded border border-border bg-background p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => setInspectorOpen((open) => !open)}
              >
                {inspectorOpen ? (
                  <PanelRightClose size={14} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <PanelRightOpen size={14} strokeWidth={1.5} aria-hidden="true" />
                )}
              </button>
            </div>
          </header>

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
                  {selection?.kind === "agent"
                    ? visibleAgentLines.length
                    : selection?.kind === "room"
                      ? visibleRoomLines.length
                      : 0}{" "}
                  matches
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

          {error ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 text-xs text-destructive"
            >
              <span>{error}</span>
              <button
                type="button"
                aria-label="Dismiss error"
                className="rounded p-0.5 hover:bg-destructive/15"
                onClick={() => setError(null)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {/* Message Feed */}
          <div className="relative min-h-0 flex-1">
            <div
              ref={feedContainerRef}
              onScroll={onScroll}
              className="h-full space-y-3 overflow-y-auto px-4 py-4"
            >
              {selection === null ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
                  <MessageSquare size={24} strokeWidth={1.5} className="opacity-50" aria-hidden="true" />
                  <p>Choose a Hermes agent or a Conclave room to start talking.</p>
                </div>
              ) : null}

              {selection?.kind === "agent" && visibleAgentLines.length === 0 && !busy ? (
                <p className="py-8 text-center text-muted-foreground">
                  {normalizedSearch.length > 0
                    ? "No messages match your search."
                    : `Start a conversation with ${selectedAgent?.name ?? "this agent"}.`}
                </p>
              ) : null}

              {selection?.kind === "agent"
                ? visibleAgentLines.map((line) => {
                    const isUser = line.role === "user";
                    return (
                      <div
                        key={line.id}
                        className={`group flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}
                      >
                        <div className="flex items-center gap-2 px-1">
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            {isUser ? "You" : selectedAgent?.name ?? "Agent"}
                          </span>
                          {renderMessageHeaderActions(
                            `agent-${line.id}`,
                            line.role,
                            line.content,
                            !isUser && line.id === lastAgentAssistantId,
                          )}
                        </div>
                        <div
                          className={`max-w-[85%] rounded-[var(--desk-radius)] px-3 py-2 ${
                            isUser
                              ? "bg-primary text-primary-foreground"
                              : "border border-border bg-card text-foreground"
                          }`}
                        >
                          {!isUser ? (
                            <TurnRecordDisclosure
                              reasoning={line.reasoning}
                              toolCalls={line.tool_calls}
                              promptTokens={line.prompt_tokens}
                              completionTokens={line.completion_tokens}
                              elapsedMs={line.elapsed_ms}
                              stopped={line.stopped}
                            />
                          ) : null}
                          <ChatMessageBody
                            content={line.content}
                            highlightQuery={searchQuery}
                            onPreview={openPreview}
                          />
                        </div>
                      </div>
                    );
                  })
                : null}

              {selection?.kind === "room" && visibleRoomLines.length === 0 && !busy ? (
                <p className="py-8 text-center text-muted-foreground">
                  {normalizedSearch.length > 0 ? (
                    "No messages match your search."
                  ) : (
                    <>
                      Seat Hermes agents in the right inspector, then message everyone or type{" "}
                      <code className="rounded bg-muted px-1 py-0.5 font-mono">@Name</code>.
                    </>
                  )}
                </p>
              ) : null}

              {selection?.kind === "room"
                ? visibleRoomLines.map((line) => {
                    const isUser = line.role === "user";
                    return (
                      <div
                        key={line.id}
                        className={`group flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}
                      >
                        <div className="flex items-center gap-2 px-1">
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            {isUser ? "You" : line.speaker}
                          </span>
                          {renderMessageHeaderActions(
                            `room-${line.id}`,
                            line.role,
                            line.content,
                            !isUser && line.id === lastRoomAssistantId,
                          )}
                        </div>
                        <div
                          className={`max-w-[85%] rounded-[var(--desk-radius)] px-3 py-2 ${
                            isUser
                              ? "bg-primary text-primary-foreground"
                              : "border border-border bg-card text-foreground"
                          }`}
                        >
                          {!isUser ? (
                            <TurnRecordDisclosure
                              reasoning={line.reasoning}
                              toolCalls={line.tool_calls}
                              promptTokens={line.prompt_tokens}
                              completionTokens={line.completion_tokens}
                              elapsedMs={line.elapsed_ms}
                              stopped={line.stopped}
                            />
                          ) : null}
                          <ChatMessageBody
                            content={line.content}
                            highlightQuery={searchQuery}
                            onPreview={openPreview}
                          />
                        </div>
                      </div>
                    );
                  })
                : null}

              {selection?.kind === "archive"
                ? archiveLines.map((line) => {
                    const isUser = line.role === "user";
                    return (
                      <div
                        key={line.id}
                        className={`flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}
                      >
                        <span className="px-1 text-[11px] font-semibold text-muted-foreground">
                          {isUser ? "You" : "Chat"}
                        </span>
                        <div
                          className={`max-w-[85%] rounded-[var(--desk-radius)] px-3 py-2 ${
                            isUser
                              ? "bg-primary/80 text-primary-foreground"
                              : "border border-border bg-card/80 text-foreground"
                          }`}
                        >
                          <ChatMessageBody content={line.content} onPreview={openPreview} />
                        </div>
                      </div>
                    );
                  })
                : null}

              {/* Live streaming bubble */}
              {busy ? (
                <div className="max-w-[85%]">
                  <LiveTurnBubble
                    speaker={liveSpeaker || "Agent"}
                    live={live}
                    reasoning={reasoning}
                    tools={tools}
                    statusText={statusText}
                    pendingApproval={pendingApproval}
                    onRespondApproval={
                      targetKey ? (decision) => respondApproval(targetKey, decision) : undefined
                    }
                    startedAt={startedAt}
                    onPreview={openPreview}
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

          {/* Composer */}
          <div className="relative border-t border-border bg-card/60 p-3">
            {targetKey ? (
              <QueuedPromptsBar
                prompts={queuedPrompts}
                paused={!busy}
                onUpdate={(id, next) => updateQueuedPrompt(targetKey, id, next)}
                onRemove={(id) => removeQueuedPrompt(targetKey, id)}
              />
            ) : null}

            {mentionError ? (
              <p role="alert" className="mb-2 rounded bg-destructive/10 px-2.5 py-1 text-[11px] text-destructive">
                {mentionError}
              </p>
            ) : null}

            {/* Slash (/) command popup */}
            {slashCandidates.length > 0 && !archiveOpen ? (
              <div
                role="listbox"
                aria-label="Slash commands"
                className="absolute bottom-full left-3 z-30 mb-1 w-72 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover p-1 shadow-lg"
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

            {/* Interactive @mention popup for Conclave rooms */}
            {mentionQuery && mentionCandidates.length > 0 ? (
              <div
                role="listbox"
                aria-label="Mention a seated agent"
                className="absolute bottom-full left-3 z-30 mb-1 w-64 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover p-1 shadow-lg"
              >
                {mentionCandidates.map((agent, idx) => (
                  <button
                    key={agent.id}
                    type="button"
                    role="option"
                    aria-selected={idx === mentionIndex}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      insertMention(agent);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs ${
                      idx === mentionIndex
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-popover-foreground hover:bg-accent/60"
                    }`}
                  >
                    <span className="truncate">{agent.name}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {inferHostLabel(agent.endpoint, hosts)}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            <form
              className="flex items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                submitComposer();
              }}
            >
              <textarea
                ref={composerRef}
                rows={2}
                value={draft}
                disabled={archiveOpen || selection === null}
                placeholder={
                  archiveOpen
                    ? "Archived chats stay read-only."
                    : busy
                      ? "Queue a follow-up… (Enter to queue, Esc to stop)"
                      : selection?.kind === "room"
                        ? "Message the room, @mention, or /command… (Enter to send, Shift+Enter newline)"
                        : "Message Hermes or type / for commands… (Enter to send, Shift+Enter newline)"
                }
                aria-label="Message"
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  const pos = event.currentTarget.selectionStart ?? next.length;
                  setDraft(next);
                  setMentionError(null);
                  setSlashIndex(0);
                  if (promptHistory.index !== -1) {
                    setPromptHistory(INITIAL_PROMPT_HISTORY);
                  }
                  if (selection?.kind === "room") {
                    const found = findMentionQuery(next, pos);
                    setMentionQuery(found);
                    setMentionIndex(0);
                  } else {
                    setMentionQuery(null);
                  }
                }}
                onKeyDown={(event) => {
                  if (slashCandidates.length > 0 && !archiveOpen) {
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
                  if (mentionQuery && mentionCandidates.length > 0) {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setMentionIndex((i) => (i + 1) % mentionCandidates.length);
                      return;
                    }
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setMentionIndex(
                        (i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length,
                      );
                      return;
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                      event.preventDefault();
                      const chosen = mentionCandidates[mentionIndex] ?? mentionCandidates[0];
                      if (chosen) {
                        insertMention(chosen);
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
                    if (draft.trim().length > 0 && !archiveOpen && selection !== null) {
                      submitComposer();
                    }
                  }
                }}
                className="min-h-10 max-h-36 min-w-0 flex-1 resize-y rounded-[var(--desk-radius)] border border-border bg-background px-3 py-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary disabled:opacity-50"
              />
              <div className="flex shrink-0 flex-col gap-1">
                {busy ? (
                  <>
                    <button
                      type="submit"
                      disabled={archiveOpen || selection === null || draft.trim().length === 0}
                      className="inline-flex items-center justify-center gap-1 rounded-[var(--desk-radius)] border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground disabled:opacity-40"
                    >
                      <Send size={12} aria-hidden="true" />
                      Queue
                    </button>
                    <button
                      type="button"
                      className="inline-flex items-center justify-center gap-1 rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/15"
                      onClick={() => void stop()}
                    >
                      <Square size={12} aria-hidden="true" />
                      Stop
                    </button>
                  </>
                ) : (
                  <button
                    type="submit"
                    disabled={archiveOpen || selection === null || draft.trim().length === 0}
                    className="inline-flex items-center justify-center gap-1.5 rounded-[var(--desk-radius)] bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-40"
                  >
                    <Send size={13} strokeWidth={1.75} aria-hidden="true" />
                    Send
                  </button>
                )}
                {retryHere ? (
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded border border-border bg-background px-2 py-1 text-[10px] font-medium hover:bg-accent"
                    onClick={() => void sendRoom("", retryHere.agentId, retryHere.agentIds)}
                  >
                    Retry from here
                  </button>
                ) : null}
              </div>
            </form>
          </div>
        </div>

        {/* Zone 3: Collapsible Right Inspector (Details | Preview Canvas) */}
        {inspectorOpen ? (
          <aside className={`relative flex shrink-0 flex-col overflow-hidden border-l border-border bg-card ${inspectorTab === "preview" ? "w-[420px]" : "w-72"} ${isCustodesSkin(paint) ? "custodes-framed" : ""}`}>
            <FactionCorners paint={paint} />
            <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
              <div
                className="inline-flex rounded border border-border bg-background p-0.5"
                role="tablist"
                aria-label="Inspector mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === "details"}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    inspectorTab === "details"
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => setInspectorTab("details")}
                >
                  {selection?.kind === "room" ? "Seating" : "Details"}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === "preview"}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                    inspectorTab === "preview"
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => setInspectorTab("preview")}
                >
                  <Eye size={11} aria-hidden="true" />
                  Preview
                </button>
              </div>
              <button
                type="button"
                aria-label="Close inspector"
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => setInspectorOpen(false)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </header>

            {inspectorTab === "preview" ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
                {previewDoc ? (
                  <>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="inline-flex rounded border border-border bg-background p-0.5 text-[10px]">
                        <button
                          type="button"
                          className={`rounded px-2 py-0.5 font-medium ${
                            previewDoc.mode === "html"
                              ? "bg-accent text-accent-foreground"
                              : "text-muted-foreground"
                          }`}
                          onClick={() => setPreviewDoc((cur) => (cur ? { ...cur, mode: "html" } : null))}
                        >
                          HTML Canvas
                        </button>
                        <button
                          type="button"
                          className={`rounded px-2 py-0.5 font-medium ${
                            previewDoc.mode === "markdown"
                              ? "bg-accent text-accent-foreground"
                              : "text-muted-foreground"
                          }`}
                          onClick={() => setPreviewDoc((cur) => (cur ? { ...cur, mode: "markdown" } : null))}
                        >
                          Markdown
                        </button>
                      </div>
                      <button
                        type="button"
                        className="text-[11px] text-muted-foreground hover:text-foreground"
                        onClick={() => setPreviewDoc(null)}
                      >
                        Clear
                      </button>
                    </div>
                    {previewDoc.mode === "html" ? (
                      <iframe
                        title="Sandboxed HTML preview"
                        sandbox=""
                        srcDoc={previewDoc.content}
                        className="min-h-0 flex-1 w-full rounded-[var(--desk-radius)] border border-border bg-white"
                      />
                    ) : (
                      <div className="min-h-0 flex-1 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-background/70 p-3">
                        <ChatMessageBody content={previewDoc.content} />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[var(--desk-radius)] border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
                    <Eye size={18} className="opacity-50" aria-hidden="true" />
                    <p>
                      Click <strong>Preview</strong> on any assistant reply or HTML/SVG/Markdown code block to inspect it side-by-side here.
                    </p>
                  </div>
                )}
              </div>
            ) : (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5">
              {selection && !archiveOpen ? (
                <SessionBadge
                  label={selection.kind === "agent" ? selectedAgent?.name ?? "Agent" : selectedRoom?.name ?? "Room"}
                  model={selection.kind === "agent" ? selectedAgent?.model ?? null : null}
                  turns={selection.kind === "agent" ? agentLines.length : roomLines.length}
                  promptTokens={promptTokens}
                  completionTokens={completionTokens}
                />
              ) : null}

              {selectedAgent ? (
                <div className="space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-background/60 p-3 text-[11px]">
                  <div>
                    <span className="block text-[10px] uppercase text-muted-foreground">Host</span>
                    <span className="font-medium text-foreground">
                      {inferHostLabel(selectedAgent.endpoint, hosts)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-muted-foreground">Endpoint</span>
                    <span className="break-all font-mono text-foreground">
                      {selectedAgent.endpoint ?? "Not set"}
                    </span>
                  </div>
                  {selectedAgent.profile ? (
                    <div>
                      <span className="block text-[10px] uppercase text-muted-foreground">Profile</span>
                      <span className="font-mono text-foreground">{selectedAgent.profile}</span>
                    </div>
                  ) : null}
                  {selectedAgent.env_path ? (
                    <div>
                      <span className="block text-[10px] uppercase text-muted-foreground">Env File</span>
                      <span className="break-all font-mono text-foreground">
                        {selectedAgent.env_path}
                      </span>
                    </div>
                  ) : null}
                  <div>
                    <span className="block text-[10px] uppercase text-muted-foreground">Capabilities</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {inferAgentCapabilities(selectedAgent).map((cap) => (
                        <span
                          key={cap}
                          className="rounded bg-accent/60 px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded border border-border bg-card px-2.5 py-1.5 text-xs font-medium hover:bg-accent"
                    onClick={() => {
                      setManageEditAgentId(selectedAgent.id);
                      setManaging(true);
                    }}
                  >
                    <Settings2 size={12} aria-hidden="true" />
                    Edit in Homelab
                  </button>
                  {agents.length > 1 ? (
                    <div className="space-y-1.5 border-t border-border/60 pt-2">
                      <span className="block text-[10px] uppercase text-muted-foreground">
                        Cross-Agent Handoff
                      </span>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label="Hand off thread to agent"
                          value={handoffTargetId ?? ""}
                          onChange={(event) => {
                            const next = Number(event.currentTarget.value);
                            setHandoffTargetId(Number.isInteger(next) && next > 0 ? next : null);
                          }}
                          className="min-w-0 flex-1 rounded border border-border bg-card px-2 py-1 text-[11px]"
                        >
                          <option value="">Choose agent…</option>
                          {agents
                            .filter((item) => item.id !== selectedAgent.id)
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={handoffTargetId === null || handoffTargetId === selectedAgent.id}
                          className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                          onClick={handoffToAgent}
                        >
                          <ArrowRightLeft size={11} aria-hidden="true" />
                          Hand off
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {selectedRoom ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Seat an agent"
                      value={seatAgentId ?? ""}
                      onChange={(event) => {
                        const next = Number(event.currentTarget.value);
                        if (Number.isInteger(next)) {
                          setSeatAgentId(next);
                        }
                      }}
                      className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      {agents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={seatAgentId === null}
                      className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
                      onClick={() => void seatAgent()}
                    >
                      Seat
                    </button>
                  </div>

                  {seats.length === 0 ? (
                    <p className="rounded border border-dashed border-border p-3 text-center text-[11px] text-muted-foreground">
                      No agents seated yet. Pick one above to join this Conclave.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {seats.map((seat, index) => {
                        const agent = agents.find((item) => item.id === seat.agent_id);
                        const name = agent?.name ?? `Agent #${seat.agent_id}`;
                        return (
                          <li
                            key={seat.agent_id}
                            className="flex items-center justify-between gap-1.5 rounded-[var(--desk-radius)] border border-border bg-background/60 px-2.5 py-1.5"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="block truncate font-medium text-foreground">
                                {index + 1}. {name}
                              </span>
                              {agent ? (
                                <span className="text-[10px] text-muted-foreground">
                                  {inferHostLabel(agent.endpoint, hosts)}
                                </span>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={`Move ${name} earlier`}
                                disabled={index === 0}
                                className="rounded p-1 text-muted-foreground hover:bg-accent disabled:opacity-30"
                                onClick={() => void moveSeat(seat.agent_id, -1)}
                              >
                                <ArrowUp size={11} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${name} later`}
                                disabled={index === seats.length - 1}
                                className="rounded p-1 text-muted-foreground hover:bg-accent disabled:opacity-30"
                                onClick={() => void moveSeat(seat.agent_id, 1)}
                              >
                                <ArrowDown size={11} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${name}`}
                                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                onClick={() => void unseat(seat.agent_id)}
                              >
                                <X size={11} aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    Tip: Agents speak in seat order, or type{" "}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono">@Name</code> to address
                    specific agents.
                  </p>
                </div>
              ) : null}

              {selection === null || archiveOpen ? (
                <p className="text-[11px] text-muted-foreground">
                  {archiveOpen
                    ? "Archived threads are read-only."
                    : "Select an agent or Conclave room to inspect details."}
                </p>
              ) : null}
            </div>
            )}
          </aside>
        ) : null}
      </div>

      {/* 420px Slide-Over Hermes Homelab Drawer (z-30 so ConfirmDialog z-40 sits on top) */}
      {managing ? (
        <>
          <div
            className="absolute inset-0 z-20 bg-background/40 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={closeManaging}
          />
          <aside
            role="dialog"
            aria-label="Hermes Homelab & Agents"
            className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[420px] flex-col border-l border-border bg-card shadow-xl"
          >
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Hermes Homelab</h2>
                <p className="text-[11px] text-muted-foreground">
                  Probe NetBird :8642 gateways &amp; manage Desk agents
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Homelab drawer"
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={closeManaging}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <HermesHomelabPanel
                agents={agents}
                initialEditAgentId={manageEditAgentId}
                onHostsChanged={(nextHosts) => setHosts(nextHosts)}
                onAgentsChanged={(nextAgents, deletedId) => {
                  setAgents(nextAgents);
                  if (deletedId !== undefined) {
                    if (selection?.kind === "agent" && selection.id === deletedId) {
                      setSelection(nextAgents[0] ? { kind: "agent", id: nextAgents[0].id } : null);
                    }
                    if (seatAgentId === deletedId) {
                      setSeatAgentId(nextAgents[0]?.id ?? null);
                    }
                    if (selection?.kind === "room") {
                      void desk.listRoomSeats(selection.id).then(setSeats).catch(() => undefined);
                    }
                  }
                }}
              />
            </div>
          </aside>
        </>
      ) : null}

      {confirmDeleteRoom ? (
        <ConfirmDialog
          title={`Delete room “${confirmDeleteRoom.name}”?`}
          body="This removes the Conclave room, its seating order, and its saved messages."
          confirmLabel="Delete room"
          onCancel={() => setConfirmDeleteRoom(null)}
          onConfirm={() => void deleteRoomConfirmed(confirmDeleteRoom)}
        />
      ) : null}
    </section>
  );
}
