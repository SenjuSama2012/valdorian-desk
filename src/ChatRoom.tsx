import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  Eye,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router";
import type { DeskContextAction } from "@/components/ui/context-menu";
import { useDeskToast } from "@/components/ui/toast";
import { useOpenAgentDrawer } from "./conclave/deskScope";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { ConfirmDialog } from "./ConfirmDialog";
import { FactionCorners, hasFactionSkin } from "./faction/FactionSeam";
import { useLook, wornName } from "./look";
import { ChatMessageBody } from "./conclave/ChatMessageBody";
import { ConclaveCouncil } from "./conclave/ConclaveCouncil";
import {
  listAllPlaybooks,
  renderPlaybookPrompt,
  type AgentPlaybook,
} from "./conclave/agentPlaybooks";
import { ConversationThread, type DraftRequest } from "./conclave/ConversationThread";
import type { TranscriptItem } from "./conclave/conversationModel";
import { HermesHomelabPanel } from "./conclave/HermesHomelabPanel";
import { useHomelabHealth } from "./conclave/homelabHealth";
import {
  buildHandoffBrief,
  findMentionQuery,
  formatMentionToken,
  inferAgentCapabilities,
  inferHostLabel,
  type HomelabHost,
  type MentionQuery,
} from "./conclave/homelabModel";
import { parseMentions } from "./conclave/mentions";
import { ModelSwitcher } from "./conclave/ModelSwitcher";
import { buildSandboxedPreviewSrcDoc } from "./conclave/previewSrcDoc";
import { newSessionId } from "./conclave/scope";
import { SessionBadge } from "./conclave/SessionBadge";
import {
  useTurnAlerts,
  useTurnNavigation,
  useTurnTarget,
  type TurnTarget,
} from "./conclave/turnRegistry";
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
import { useRoomUiState, type AgentSortMode } from "./desk/roomUiState";

type Selection =
  | { kind: "agent"; id: number }
  | { kind: "room"; id: number }
  | { kind: "archive"; id: number };

type Retry = { roomId: number; agentId: number; agentIds: number[] | null };

function normalizeRole(role: string): "user" | "assistant" | "system" {
  if (role === "user" || role === "system") {
    return role;
  }
  return "assistant";
}

export function normalizeAgentHostLabel(rawHost: string | null | undefined): string {
  const trimmed = (rawHost ?? "").trim();
  if (trimmed.length === 0 || trimmed === "—" || trimmed.toLowerCase() === "local") {
    return "Local";
  }
  return trimmed;
}

function parseLastActiveMs(value: string | null): number {
  if (!value) {
    return -1;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : -1;
}

function statusRank(status: string): number {
  if (status === "approval") {
    return 0;
  }
  if (status !== "idle") {
    return 1;
  }
  return 2;
}

export function sortAgentsForSidebar(
  agents: readonly AgentSummary[],
  mode: AgentSortMode,
  getStatus: (agentId: number) => string,
): AgentSummary[] {
  const copy = [...agents];
  if (mode === "alpha_asc") {
    return copy.sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
    );
  }
  if (mode === "alpha_desc") {
    return copy.sort(
      (a, b) =>
        b.name.localeCompare(a.name, undefined, { sensitivity: "base" }) || a.id - b.id,
    );
  }
  if (mode === "active_first") {
    return copy.sort((a, b) => {
      const rankDiff = statusRank(getStatus(a.id)) - statusRank(getStatus(b.id));
      if (rankDiff !== 0) {
        return rankDiff;
      }
      const timeDiff = parseLastActiveMs(b.last_active) - parseLastActiveMs(a.last_active);
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id;
    });
  }
  // "recent" (Last Chat)
  return copy.sort((a, b) => {
    const timeDiff = parseLastActiveMs(b.last_active) - parseLastActiveMs(a.last_active);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id;
  });
}

export type SidebarAgentGroup = {
  host: string;
  agents: AgentSummary[];
  activeCount: number;
  approvalCount: number;
};

export function groupAgentsByHost(
  agents: readonly AgentSummary[],
  hosts: readonly HomelabHost[],
  query: string,
  sortMode: AgentSortMode,
  getStatus: (agentId: number) => string,
): SidebarAgentGroup[] {
  const needle = query.trim().toLowerCase();
  const matched = agents.filter((agent) => {
    if (needle.length === 0) {
      return true;
    }
    const hostLabel = normalizeAgentHostLabel(inferHostLabel(agent.endpoint, hosts));
    return (
      agent.name.toLowerCase().includes(needle) ||
      agent.role.toLowerCase().includes(needle) ||
      hostLabel.toLowerCase().includes(needle)
    );
  });

  const sorted = sortAgentsForSidebar(matched, sortMode, getStatus);
  const byHost = new Map<string, AgentSummary[]>();
  for (const agent of sorted) {
    const hostLabel = normalizeAgentHostLabel(inferHostLabel(agent.endpoint, hosts));
    const bucket = byHost.get(hostLabel);
    if (bucket) {
      bucket.push(agent);
    } else {
      byHost.set(hostLabel, [agent]);
    }
  }

  const groups: SidebarAgentGroup[] = [...byHost.entries()].map(([host, list]) => {
    let activeCount = 0;
    let approvalCount = 0;
    for (const a of list) {
      const st = getStatus(a.id);
      if (st === "approval") {
        approvalCount += 1;
        activeCount += 1;
      } else if (st !== "idle") {
        activeCount += 1;
      }
    }
    return { host, agents: list, activeCount, approvalCount };
  });

  groups.sort((a, b) => {
    if (sortMode === "active_first") {
      if (a.approvalCount !== b.approvalCount) {
        return b.approvalCount - a.approvalCount;
      }
      if (a.activeCount !== b.activeCount) {
        return b.activeCount - a.activeCount;
      }
    }
    if (a.host === "Local" && b.host !== "Local") {
      return -1;
    }
    if (b.host === "Local" && a.host !== "Local") {
      return 1;
    }
    return a.host.localeCompare(b.host, undefined, { sensitivity: "base" });
  });

  return groups;
}

function parseAgentSortMode(raw: string): AgentSortMode {
  if (raw === "recent" || raw === "active_first" || raw === "alpha_asc" || raw === "alpha_desc") {
    return raw;
  }
  return "recent";
}

export function ChatRoom() {
  const desk = useDesk();
  const { paint } = useLook();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const [searchParams, setSearchParams] = useSearchParams();
  const { getTargetStatus } = useTurnAlerts();
  const { chatSelection: selection, setChatSelection: setSelection } = useTurnNavigation();
  const { state: roomUi, toggleChatHost, setChatAgentSort } = useRoomUiState();
  const instanceId = useId();
  const [agentSearchQuery, setAgentSearchQuery] = useState("");

  const { hosts } = useHomelabHealth();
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
  const [previewDoc, setPreviewDoc] = useState<{ mode: "html" | "markdown"; content: string } | null>(
    null,
  );
  const [handoffTargetId, setHandoffTargetId] = useState<number | null>(null);

  const [agentLines, setAgentLines] = useState<AgentMessage[]>([]);
  const [roomLines, setRoomLines] = useState<RoomMessage[]>([]);
  const [archiveLines, setArchiveLines] = useState<ChatLine[]>([]);
  const [seats, setSeats] = useState<RoomSeat[]>([]);

  const [roomName, setRoomName] = useState("");
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [renamingRoom, setRenamingRoom] = useState(false);
  const [renameRoomDraft, setRenameRoomDraft] = useState("");
  const [savingRoomRename, setSavingRoomRename] = useState(false);
  const [mentionError, setMentionError] = useState<string | null>(null);
  const [retry, setRetry] = useState<Retry | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [seatAgentId, setSeatAgentId] = useState<number | null>(null);
  const [managing, setManaging] = useState(false);
  const [manageEditAgentId, setManageEditAgentId] = useState<number | null>(null);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState<RoomSummary | null>(null);
  const [chatMode, setChatMode] = useState<"chat" | "council">("chat");
  const [playbooksMenuOpen, setPlaybooksMenuOpen] = useState(false);
  const [chatPlaybooks, setChatPlaybooks] = useState<AgentPlaybook[]>(() => listAllPlaybooks());

  // @mention autocomplete + draft handoff state
  const [mentionQuery, setMentionQuery] = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const draftMirrorRef = useRef("");
  const draftNonceRef = useRef(0);
  const [draftRequest, setDraftRequest] = useState<DraftRequest | null>(null);

  const turnTarget = useMemo<TurnTarget | null>(
    () =>
      selection?.kind === "agent"
        ? { kind: "agent", id: selection.id }
        : selection?.kind === "room"
          ? { kind: "room", id: selection.id }
          : null,
    [selection],
  );
  const {
    turn: activeTurn,
    revision,
    send: dispatchTurn,
    clearError: clearTurnError,
    bumpRevision,
  } = useTurnTarget(turnTarget);
  const busy = activeTurn?.busy === true;
  const usage = activeTurn?.usage ?? null;

  const setError = useCallback(
    (msg: string | null) => {
      setLocalError(msg ? sanitizeDiagnosticsText(msg) : null);
      if (msg === null) {
        clearTurnError();
      }
    },
    [clearTurnError],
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
          setLocalError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, setSelection]);

  const requestedAgentParam = searchParams.get("agent");
  const requestedRoomParam = searchParams.get("room");
  useEffect(() => {
    if (requestedAgentParam === null && requestedRoomParam === null) {
      return;
    }
    if (agents.length === 0 && rooms.length === 0) {
      return;
    }
    const parsedAgent = requestedAgentParam ? Number(requestedAgentParam) : Number.NaN;
    const parsedRoom = requestedRoomParam ? Number(requestedRoomParam) : Number.NaN;
    if (Number.isSafeInteger(parsedAgent) && parsedAgent > 0 && agents.some((a) => a.id === parsedAgent)) {
      setChatMode("chat");
      setSelection({ kind: "agent", id: parsedAgent });
    } else if (
      Number.isSafeInteger(parsedRoom) &&
      parsedRoom > 0 &&
      rooms.some((r) => r.id === parsedRoom)
    ) {
      setChatMode("chat");
      setSelection({ kind: "room", id: parsedRoom });
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("agent");
        next.delete("room");
        return next;
      },
      { replace: true },
    );
  }, [requestedAgentParam, requestedRoomParam, agents, rooms, setSelection, setSearchParams]);

  useEffect(() => {
    setRenamingRoom(false);
    setRenameRoomDraft("");
  }, [selection]);

  async function saveRoomRename(room: RoomSummary) {
    const trimmed = renameRoomDraft.trim();
    if (!trimmed) {
      pushToast("Room name cannot be empty.", "error");
      return;
    }
    if (trimmed === room.name) {
      setRenamingRoom(false);
      return;
    }
    setSavingRoomRename(true);
    try {
      const updated = await desk.renameRoom(room.id, trimmed);
      setRooms((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setRenamingRoom(false);
      pushToast(`Renamed room to "${updated.name}".`, "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSavingRoomRename(false);
    }
  }

  useEffect(() => {
    setLocalError(null);
    setMentionError(null);
    setRetry(null);
    setMentionQuery(null);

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
        setLocalError(sanitizeDiagnosticsText(errorMessage(err)));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [desk, selection]);

  // Reload messages & token counts whenever TurnRegistry completes a speaker step or full turn.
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
  }, [desk, selection, revision]);

  const closeMention = useCallback(() => setMentionQuery(null), []);
  const closePlaybooksMenu = useCallback(() => setPlaybooksMenuOpen(false), []);
  const closeManaging = useCallback(() => {
    setManaging(false);
    setManageEditAgentId(null);
  }, []);

  useDismissLayer(`${instanceId}-mention-popup`, DISMISS_PRIORITY.contextMenu, mentionQuery !== null, closeMention);
  useDismissLayer(`${instanceId}-playbooks-menu`, DISMISS_PRIORITY.contextMenu, playbooksMenuOpen, closePlaybooksMenu);
  useDismissLayer(`${instanceId}-homelab-drawer`, DISMISS_PRIORITY.cardDetailPane, managing, closeManaging);

  const seatedAgents = useMemo(
    () =>
      seats
        .map((seat) => agents.find((agent) => agent.id === seat.agent_id))
        .filter((agent): agent is AgentSummary => agent !== undefined),
    [seats, agents],
  );

  const mentionCandidates = useMemo(
    () =>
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
        : [],
    [selection?.kind, mentionQuery, seatedAgents],
  );

  const insertMention = useCallback(
    (agent: AgentSummary) => {
      if (!mentionQuery) {
        return;
      }
      const currentDraft = draftMirrorRef.current;
      const token = `${formatMentionToken(agent.name)} `;
      const before = currentDraft.slice(0, mentionQuery.start);
      const after = currentDraft.slice(mentionQuery.end);
      const nextDraft = `${before}${token}${after}`;
      const nextCursor = before.length + token.length;
      draftMirrorRef.current = nextDraft;
      draftNonceRef.current += 1;
      setDraftRequest({ text: nextDraft, nonce: draftNonceRef.current, cursor: nextCursor });
      setMentionQuery(null);
      setMentionIndex(0);
      setMentionError(null);
    },
    [mentionQuery],
  );

  const sendAgent = useCallback(
    async (content: string, skipUserAppend = false): Promise<{ ok: boolean; persisted?: boolean }> => {
      if (!selection || selection.kind !== "agent") {
        return { ok: false, persisted: false };
      }
      const text = content.trim();
      if (!skipUserAppend && text.length === 0) {
        return { ok: false, persisted: false };
      }
      const targetAgentId = selection.id;
      setLocalError(null);
      clearTurnError();

      const agent = agents.find((item) => item.id === targetAgentId);
      const outcome = await dispatchTurn({
        kind: "agent",
        text,
        label: agent?.name ?? "Agent",
        speaker: agent?.name ?? "Agent",
        skipUserAppend,
      });
      return { ok: outcome.ok, persisted: false };
    },
    [selection, clearTurnError, agents, dispatchTurn],
  );

  const sendRoom = useCallback(
    async (
      content: string,
      fromAgentId: number | null,
      mentioned: number[] | null,
      skipUserAppend = false,
    ): Promise<{ ok: boolean; persisted?: boolean }> => {
      if (!selection || selection.kind !== "room") {
        return { ok: false, persisted: false };
      }
      const targetRoomId = selection.id;
      const room = rooms.find((r) => r.id === targetRoomId);
      setLocalError(null);
      clearTurnError();

      let agentIds = mentioned;
      if (fromAgentId === null && !skipUserAppend) {
        const parsed = parseMentions(content, seatedAgents);
        if (!parsed.ok) {
          setMentionError(parsed.error);
          return { ok: false, persisted: false };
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
      const outcome = await dispatchTurn({
        kind: "room",
        text: content,
        label: room?.name ?? "Conclave",
        speaker: speakerLabel,
        agentIds,
        fromAgentId,
        skipUserAppend,
      });
      const stillSelected =
        selectionRef.current?.kind === "room" && selectionRef.current.id === targetRoomId;
      if (!stillSelected) {
        return { ok: outcome.ok, persisted: outcome.failedAgentId != null };
      }
      if (!outcome.ok) {
        if (outcome.failedAgentId != null && outcome.error) {
          setLocalError(sanitizeDiagnosticsText(outcome.error));
          setRetry({
            roomId: targetRoomId,
            agentId: outcome.failedAgentId,
            agentIds,
          });
          return { ok: false, persisted: true };
        }
        return { ok: false, persisted: false };
      }
      setRetry(null);
      return { ok: true, persisted: true };
    },
    [selection, rooms, clearTurnError, seatedAgents, dispatchTurn],
  );

  const handleSend = useCallback(
    async (rawText: string) => {
      if (selection?.kind === "agent") {
        return sendAgent(rawText);
      }
      if (selection?.kind === "room") {
        return sendRoom(rawText, null, null);
      }
      return { ok: false, persisted: false };
    },
    [selection, sendAgent, sendRoom],
  );

  const clearMessages = useCallback(async () => {
    if (!selection || busy || selection.kind === "archive") {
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
      bumpRevision();
      pushToast("Cleared local messages (Hermes session kept).", "info");
    } catch (err: unknown) {
      setLocalError(sanitizeDiagnosticsText(errorMessage(err)));
    }
  }, [desk, selection, busy, bumpRevision, pushToast]);

  const retryLatest = useCallback(async () => {
    if (!selection || busy || selection.kind === "archive") {
      return;
    }
    if (selection.kind === "agent") {
      await sendAgent("", true);
    } else {
      await sendRoom("", null, null, true);
    }
  }, [selection, busy, sendAgent, sendRoom]);

  const newSession = useCallback(async () => {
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
  }, [desk, selection, busy, setError, sendAgent, seats, pushToast]);

  const handleSlashCommand = useCallback(
    async (cmd: "new" | "retry" | "clear") => {
      if (cmd === "new") {
        await newSession();
      } else if (cmd === "retry") {
        await retryLatest();
      } else if (cmd === "clear") {
        await clearMessages();
      }
    },
    [newSession, retryLatest, clearMessages],
  );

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

  const selectedAgent =
    selection?.kind === "agent" ? (agents.find((agent) => agent.id === selection.id) ?? null) : null;
  const selectedRoom =
    selection?.kind === "room" ? (rooms.find((room) => room.id === selection.id) ?? null) : null;
  const selectedArchive =
    selection?.kind === "archive"
      ? (archives.find((item) => item.id === selection.id) ?? null)
      : null;

  const archiveOpen = selection?.kind === "archive";
  const retryHere =
    retry && selection?.kind === "room" && retry.roomId === selection.id ? retry : null;

  const promptTokens =
    usage?.prompt ??
    (selection?.kind === "agent"
      ? (selectedAgent?.prompt_tokens ?? 0)
      : seats.reduce((sum, seat) => sum + seat.prompt_tokens, 0));
  const completionTokens =
    usage?.completion ??
    (selection?.kind === "agent"
      ? (selectedAgent?.completion_tokens ?? 0)
      : seats.reduce((sum, seat) => sum + seat.completion_tokens, 0));

  const openPreview = useCallback((lang: string, content: string) => {
    const mode = lang === "html" || lang === "svg" ? "html" : "markdown";
    setPreviewDoc({ mode, content });
    setInspectorTab("preview");
    setInspectorOpen(true);
  }, []);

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
    draftMirrorRef.current = brief;
    draftNonceRef.current += 1;
    setDraftRequest({ text: brief, nonce: draftNonceRef.current, cursor: brief.length });
    pushToast(`Prepared handoff from ${selectedAgent.name} to ${target.name}.`, "info");
  }

  const transcriptItems = useMemo<TranscriptItem[]>(() => {
    if (selection?.kind === "agent") {
      return agentLines.map((line) => ({
        id: line.id,
        role: normalizeRole(line.role),
        speaker: line.role === "user" ? "You" : (selectedAgent?.name ?? "Agent"),
        content: line.content,
        reasoning: line.reasoning,
        toolCalls: line.tool_calls,
        promptTokens: line.prompt_tokens,
        completionTokens: line.completion_tokens,
        elapsedMs: line.elapsed_ms,
        stopped: line.stopped,
        createdAt: line.created_at,
      }));
    }
    if (selection?.kind === "room") {
      return roomLines.map((line) => ({
        id: line.id,
        role: normalizeRole(line.role),
        speaker: line.role === "user" ? "You" : line.speaker,
        content: line.content,
        reasoning: line.reasoning,
        toolCalls: line.tool_calls,
        promptTokens: line.prompt_tokens,
        completionTokens: line.completion_tokens,
        elapsedMs: line.elapsed_ms,
        stopped: line.stopped,
        createdAt: line.created_at,
      }));
    }
    if (selection?.kind === "archive") {
      return archiveLines.map((line) => ({
        id: line.id,
        role: normalizeRole(line.role),
        speaker: line.role === "user" ? "You" : "Chat",
        content: line.content,
      }));
    }
    return [];
  }, [selection?.kind, agentLines, roomLines, archiveLines, selectedAgent?.name]);

  const sandboxedPreviewSrcDoc = useMemo(
    () => (previewDoc?.mode === "html" ? buildSandboxedPreviewSrcDoc(previewDoc.content) : ""),
    [previewDoc],
  );

  const composerPlugin = useMemo(
    () => ({
      placeholder:
        selection?.kind === "room"
          ? "Message the room, @mention, or /command… (Enter to send, Shift+Enter newline)"
          : "Message Hermes or type / for commands… (Enter to send, Shift+Enter newline)",
      busyPlaceholder: "Queue a follow-up… (Enter to queue, Esc to stop)",
      onDraftChange: (next: string, cursor: number) => {
        draftMirrorRef.current = next;
        setMentionError(null);
        if (selection?.kind === "room") {
          const found = findMentionQuery(next, cursor);
          setMentionQuery(found);
          setMentionIndex(0);
        } else {
          setMentionQuery(null);
        }
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (mentionQuery && mentionCandidates.length > 0) {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setMentionIndex((i) => (i + 1) % mentionCandidates.length);
            return true;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setMentionIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
            return true;
          }
          if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            const chosen = mentionCandidates[mentionIndex] ?? mentionCandidates[0];
            if (chosen) {
              insertMention(chosen);
            }
            return true;
          }
        }
        return false;
      },
      banner: mentionError ? (
        <p
          role="alert"
          className="mb-2 rounded bg-destructive/10 px-2.5 py-1 text-[11px] text-destructive"
        >
          {mentionError}
        </p>
      ) : null,
      renderPopover: () =>
        mentionQuery && mentionCandidates.length > 0 ? (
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
        ) : null,
      footerSlot:
        selectedAgent || retryHere ? (
          <>
            {selectedAgent ? (
              <ModelSwitcher
                key={`${selectedAgent.id}:${selectedAgent.endpoint ?? ""}`}
                agent={selectedAgent}
                busy={busy}
                placement="up"
                onModelUpdated={(updated) => {
                  setAgents((prev) =>
                    prev.map((item) => (item.id === updated.id ? updated : item)),
                  );
                }}
              />
            ) : null}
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
          </>
        ) : null,
    }),
    [selection?.kind, selectedAgent, mentionQuery, mentionCandidates, mentionIndex, insertMention, mentionError, hosts, retryHere, busy, sendRoom],
  );

  const emptyState = useMemo(() => {
    if (selection === null) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
          <MessageSquare size={24} strokeWidth={1.5} className="opacity-50" aria-hidden="true" />
          <p>Choose a Hermes agent or a Conclave room to start talking.</p>
        </div>
      );
    }
    if (selection.kind === "agent") {
      return (
        <p className="py-8 text-center text-muted-foreground">
          Start a conversation with {selectedAgent?.name ?? "this agent"}.
        </p>
      );
    }
    if (selection.kind === "room") {
      return (
        <p className="py-8 text-center text-muted-foreground">
          Seat Hermes agents in the right inspector, then message everyone or type{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono">@Name</code>.
        </p>
      );
    }
    return <p className="py-8 text-center text-muted-foreground">No archived messages in this thread.</p>;
  }, [selection, selectedAgent?.name]);

  return (
    <section
      aria-label="Chat"
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          setSearchOpen(true);
        }
      }}
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background text-xs text-foreground"
    >
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Zone 1: Left Rail (Agents, Rooms, Archives) */}
        {leftOpen ? (
          <aside className="relative flex w-60 max-w-[85vw] shrink-0 flex-col overflow-hidden border-r border-border bg-card/75">
            <FactionCorners paint={paint} />
            <div className="flex items-center justify-between gap-2 border-b border-border bg-card/90 px-3 py-2.5">
              <span
                className={`text-xs font-semibold tracking-tight text-foreground ${
                  hasFactionSkin(paint) ? "faction-masthead" : ""
                }`}
              >
                {wornName("Chat", "chat", paint)}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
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
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--desk-radius)] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden"
                  onClick={() => setLeftOpen(false)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-2">
              {/* Agents */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-1 px-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Agents ({agents.length})
                  </p>
                  <select
                    aria-label="Sort agents"
                    value={roomUi.chatAgentSort}
                    onChange={(e) => setChatAgentSort(parseAgentSortMode(e.currentTarget.value))}
                    className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="recent">Last Chat</option>
                    <option value="active_first">Active / Approval First</option>
                    <option value="alpha_asc">A → Z</option>
                    <option value="alpha_desc">Z → A</option>
                  </select>
                </div>

                {agents.length > 0 ? (
                  <div className="relative flex items-center px-0.5">
                    <Search
                      size={12}
                      className="pointer-events-none absolute left-2.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={agentSearchQuery}
                      onChange={(e) => setAgentSearchQuery(e.currentTarget.value)}
                      placeholder="Filter agents..."
                      aria-label="Filter agents"
                      className="w-full rounded-[var(--desk-radius)] border border-border bg-background py-1 pr-6 pl-7 text-[11px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none"
                    />
                    {agentSearchQuery.length > 0 ? (
                      <button
                        type="button"
                        aria-label="Clear agent filter"
                        onClick={() => setAgentSearchQuery("")}
                        className="absolute right-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                      >
                        <X size={11} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {agents.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-muted-foreground">
                    No agents yet. Open Homelab to add one.
                  </p>
                ) : (() => {
                  const hostGroups = groupAgentsByHost(
                    agents,
                    hosts,
                    agentSearchQuery,
                    roomUi.chatAgentSort,
                    (agentId) => getTargetStatus({ kind: "agent", id: agentId }),
                  );
                  if (hostGroups.length === 0) {
                    return (
                      <div className="space-y-1.5 rounded-[var(--desk-radius)] border border-dashed border-border bg-background/50 px-2.5 py-3 text-center">
                        <p className="text-[11px] text-muted-foreground">
                          No agents match &lsquo;{agentSearchQuery.trim()}&rsquo;
                        </p>
                        <button
                          type="button"
                          onClick={() => setAgentSearchQuery("")}
                          className="rounded border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent"
                        >
                          Clear filter
                        </button>
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-1.5">
                      {hostGroups.map((group) => {
                        const isCollapsed = roomUi.collapsedChatHosts[group.host] === true;
                        return (
                          <div key={group.host} className="space-y-1">
                            <button
                              type="button"
                              aria-expanded={!isCollapsed}
                              onClick={() => toggleChatHost(group.host)}
                              className="flex w-full items-center justify-between gap-1 rounded px-1.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                            >
                              <span className="inline-flex min-w-0 items-center gap-1 truncate">
                                {isCollapsed ? (
                                  <ChevronRight size={11} className="shrink-0" aria-hidden="true" />
                                ) : (
                                  <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
                                )}
                                <span className="truncate">{group.host}</span>
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1">
                                {group.approvalCount > 0 ? (
                                  <span
                                    title={`${group.approvalCount} waiting for approval`}
                                    className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-800 dark:text-amber-300"
                                  >
                                    <ShieldAlert size={9} aria-hidden="true" />
                                    {group.approvalCount}
                                  </span>
                                ) : group.activeCount > 0 ? (
                                  <span
                                    title={`${group.activeCount} active`}
                                    className="h-1.5 w-1.5 rounded-full bg-primary"
                                  />
                                ) : null}
                                <span className="rounded bg-muted px-1 py-0.5 font-mono text-[9px] tabular-nums text-muted-foreground">
                                  {group.agents.length}
                                </span>
                              </span>
                            </button>
                            {!isCollapsed ? (
                              <ul className="space-y-1">
                                {group.agents.map((agent) => {
                                  const active =
                                    selection?.kind === "agent" && selection.id === agent.id;
                                  const status = getTargetStatus({
                                    kind: "agent",
                                    id: agent.id,
                                  });
                                  const agentBusy = status !== "idle";
                                  const agentApproval = status === "approval";
                                  return (
                                    <li key={agent.id}>
                                      <button
                                        type="button"
                                        className={`flex w-full items-center justify-between gap-1.5 rounded-[var(--desk-radius)] border px-2.5 py-2 text-left transition-colors ${
                                          active
                                            ? "border-primary/40 bg-primary/10 font-medium text-foreground shadow-xs"
                                            : "border-transparent bg-background/40 text-foreground/85 hover:border-border/70 hover:bg-accent/50"
                                        }`}
                                        onClick={() =>
                                          setSelection({ kind: "agent", id: agent.id })
                                        }
                                      >
                                        <span className="inline-flex min-w-0 items-center gap-1.5">
                                          {agentApproval ? (
                                            <ShieldAlert
                                              size={13}
                                              className="shrink-0 text-amber-500"
                                              aria-hidden="true"
                                            />
                                          ) : agentBusy ? (
                                            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-primary" />
                                          ) : (
                                            <Bot
                                              size={13}
                                              strokeWidth={1.5}
                                              className="shrink-0 text-primary/80"
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span className="truncate">{agent.name}</span>
                                        </span>
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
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
                      className="w-full rounded border border-border bg-card px-2 py-1 text-xs focus-visible:outline-none focus-visible:border-primary"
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
                  <ul className="space-y-1">
                    {rooms.map((room) => {
                      const active = selection?.kind === "room" && selection.id === room.id;
                      const status = getTargetStatus({ kind: "room", id: room.id });
                      const roomBusy = status !== "idle";
                      const roomApproval = status === "approval";
                      return (
                        <li
                          key={room.id}
                          className={`group flex items-center justify-between gap-1 rounded-[var(--desk-radius)] border px-2.5 py-2 transition-colors ${
                            active
                              ? "border-primary/40 bg-primary/10 font-medium text-foreground shadow-xs"
                              : "border-transparent bg-background/40 text-foreground/85 hover:border-border/70 hover:bg-accent/50"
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
                              <Users size={13} strokeWidth={1.5} className="shrink-0 text-primary/80" aria-hidden="true" />
                            )}
                            <span className="truncate">{room.name}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Delete room ${room.name}`}
                            className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-focus-within:opacity-100 group-hover:opacity-100 disabled:opacity-30"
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
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/80 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                aria-label={leftOpen ? "Hide agents sidebar" : "Show agents sidebar"}
                onClick={() => setLeftOpen((v) => !v)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--desk-radius)] border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Users size={13} aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <h1
                  className={`flex items-center gap-2 truncate text-sm font-semibold text-foreground ${
                    hasFactionSkin(paint) ? "faction-masthead" : ""
                  }`}
                >
                  {selectedAgent ? (
                    <>
                      <span>{selectedAgent.name}</span>
                      <span className="rounded-[calc(var(--desk-radius)*0.6)] border border-border/60 bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] font-normal text-muted-foreground">
                        {inferHostLabel(selectedAgent.endpoint, hosts)}
                      </span>
                    </>
                  ) : selectedRoom ? (
                    renamingRoom ? (
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          maxLength={120}
                          disabled={savingRoomRename}
                          value={renameRoomDraft}
                          aria-label="Rename room"
                          onChange={(e) => setRenameRoomDraft(e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void saveRoomRename(selectedRoom);
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setRenamingRoom(false);
                              setRenameRoomDraft("");
                            }
                          }}
                          className="h-6 min-w-0 rounded border border-primary bg-background px-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        <button
                          type="button"
                          disabled={savingRoomRename}
                          onClick={() => void saveRoomRename(selectedRoom)}
                          className="rounded border border-border bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          disabled={savingRoomRename}
                          onClick={() => {
                            setRenamingRoom(false);
                            setRenameRoomDraft("");
                          }}
                          className="rounded border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-accent"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <>
                        <span className="truncate">{selectedRoom.name}</span>
                        <button
                          type="button"
                          aria-label="Rename room"
                          title="Rename room"
                          onClick={() => {
                            setRenameRoomDraft(selectedRoom.name);
                            setRenamingRoom(true);
                          }}
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-transparent text-muted-foreground hover:border-border hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Pencil size={11} aria-hidden="true" />
                        </button>
                        <span className="rounded-[calc(var(--desk-radius)*0.6)] border border-border/60 bg-muted/70 px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                          {seatedAgents.length} seated
                        </span>
                      </>
                    )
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
              {/* Mode Toggle: Chat | Council Critique */}
              <div
                role="tablist"
                aria-label="Conclave mode"
                className="inline-flex h-7 items-center rounded-[var(--desk-radius)] border border-border bg-background p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={chatMode === "chat"}
                  onClick={() => setChatMode("chat")}
                  className={`inline-flex h-6 items-center gap-1 rounded-[calc(var(--desk-radius)*0.7)] px-2 font-medium transition-colors ${
                    chatMode === "chat"
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <MessageSquare size={11} aria-hidden="true" />
                  {wornName("Chat", "chat", paint)}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chatMode === "council"}
                  onClick={() => {
                    setChatMode("council");
                    setPlaybooksMenuOpen(false);
                  }}
                  className={`inline-flex h-6 items-center gap-1 rounded-[calc(var(--desk-radius)*0.7)] px-2 font-medium transition-colors ${
                    chatMode === "council"
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Scale size={11} aria-hidden="true" />
                  Council Critique
                </button>
              </div>

              {chatMode === "chat" && selection && !archiveOpen ? (
                <div className="relative">
                  <button
                    type="button"
                    aria-expanded={playbooksMenuOpen}
                    onClick={() => {
                      setChatPlaybooks(listAllPlaybooks());
                      setPlaybooksMenuOpen((open) => !open);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
                  >
                    <BookOpen size={12} aria-hidden="true" />
                    Playbooks
                  </button>
                  {playbooksMenuOpen ? (
                    <div
                      role="menu"
                      aria-label="Agent Playbooks"
                      className="absolute right-0 top-full z-40 mt-1 w-72 rounded-[var(--desk-radius)] border border-border bg-popover p-1.5 shadow-lg"
                    >
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Launch Playbook
                      </div>
                      <div className="max-h-64 space-y-0.5 overflow-y-auto">
                        {chatPlaybooks.map((pb) => (
                          <button
                            key={pb.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const nextText = renderPlaybookPrompt(pb, draftMirrorRef.current);
                              draftMirrorRef.current = nextText;
                              draftNonceRef.current += 1;
                              setDraftRequest({
                                text: nextText,
                                nonce: draftNonceRef.current,
                                cursor: nextText.length,
                              });
                              setPlaybooksMenuOpen(false);
                            }}
                            className="flex w-full flex-col rounded px-2 py-1.5 text-left hover:bg-accent"
                          >
                            <span className="truncate text-[11px] font-medium text-popover-foreground">
                              {pb.label}
                            </span>
                            <span className="truncate text-[10px] text-muted-foreground">
                              {pb.prompt}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {chatMode === "chat" && selection ? (
                <button
                  type="button"
                  title="Search in thread (Ctrl+F)"
                  aria-label="Search in thread"
                  aria-pressed={searchOpen}
                  onClick={() => setSearchOpen((prev) => !prev)}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-[var(--desk-radius)] border transition-colors ${
                    searchOpen
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <Search size={13} aria-hidden="true" />
                </button>
              ) : null}
              {chatMode === "chat" && selection && !archiveOpen ? (
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
                  onClick={() => void newSession()}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  New session
                </button>
              ) : null}
              <button
                type="button"
                aria-expanded={inspectorOpen}
                aria-label={inspectorOpen ? "Collapse inspector" : "Expand inspector"}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--desk-radius)] border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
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

          {chatMode === "council" ? (
            <ConclaveCouncil agents={agents} paint={paint} />
          ) : (
            <ConversationThread
              items={transcriptItems}
              target={turnTarget}
              agentId={selectedAgent?.id ?? null}
              readOnly={archiveOpen || selection === null}
              emptyState={emptyState}
              draftRequest={draftRequest}
              searchOpen={searchOpen}
              onSearchOpenChange={setSearchOpen}
              error={localError}
              onClearError={() => setError(null)}
              boardDropVariant="popover"
              onBoardCardSaved={(_boardId, _cardId, boardName) => {
                pushToast(`Sent card to ${boardName}.`, "success");
              }}
              onSend={handleSend}
              onSlashCommand={handleSlashCommand}
              composerPlugin={composerPlugin}
              onPreview={openPreview}
              density="room"
              ariaLabel="Chat transcript"
              defaultSpeaker={selectedAgent?.name ?? "Agent"}
              getMessageContextActions={(item): DeskContextAction[] => {
                const deskLink = `/chat?msg=${item.id}`;
                const excerpt = item.content.replace(/\s+/g, " ").trim().slice(0, 120);
                return [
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
                      void desk.addFocusLine(`${item.speaker}: ${excerpt}`).then(
                        () => pushToast("Pinned message to Focus.", "success"),
                        (err: unknown) => pushToast(errorMessage(err), "error"),
                      );
                    },
                  },
                  {
                    id: "send-hermes",
                    label: "Send to Hermes",
                    onSelect: () => {
                      openAgentDrawer(
                        `Follow up on message from ${item.speaker}:\n${item.content.slice(0, 600)}`,
                      );
                    },
                  },
                ];
              }}
              renderMessageActions={(item) =>
                item.role === "assistant" ? (
                  <button
                    type="button"
                    title="Open reply in side Preview pane"
                    className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => openPreview("markdown", item.content)}
                  >
                    <Eye size={10} aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                ) : null
              }
            />
          )}
        </div>

        {/* Zone 3: Collapsible Right Inspector (Details | Preview Canvas) */}
        {inspectorOpen ? (
          <aside
            className={`relative flex shrink-0 flex-col overflow-hidden border-l border-border bg-card ${
              inspectorTab === "preview" ? "w-[420px]" : "w-72"
            } ${hasFactionSkin(paint) ? "faction-framed" : ""}`}
          >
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
                          onClick={() =>
                            setPreviewDoc((cur) => (cur ? { ...cur, mode: "html" } : null))
                          }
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
                          onClick={() =>
                            setPreviewDoc((cur) => (cur ? { ...cur, mode: "markdown" } : null))
                          }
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
                        referrerPolicy="no-referrer"
                        srcDoc={sandboxedPreviewSrcDoc}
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
                      Click <strong>Preview</strong> on any assistant reply or HTML/SVG/Markdown
                      code block to inspect it side-by-side here.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5">
                {selection && !archiveOpen ? (
                  <SessionBadge
                    label={
                      selection.kind === "agent"
                        ? (selectedAgent?.name ?? "Agent")
                        : (selectedRoom?.name ?? "Room")
                    }
                    model={selection.kind === "agent" ? (selectedAgent?.model ?? null) : null}
                    turns={selection.kind === "agent" ? agentLines.length : roomLines.length}
                    promptTokens={promptTokens}
                    completionTokens={completionTokens}
                    onNewSession={() => void newSession()}
                    busy={busy}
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
                      <span className="block text-[10px] uppercase text-muted-foreground">
                        Endpoint
                      </span>
                      <span className="break-all font-mono text-foreground">
                        {selectedAgent.endpoint ?? "Not set"}
                      </span>
                    </div>
                    {selectedAgent.profile ? (
                      <div>
                        <span className="block text-[10px] uppercase text-muted-foreground">
                          Profile
                        </span>
                        <span className="font-mono text-foreground">{selectedAgent.profile}</span>
                      </div>
                    ) : null}
                    {selectedAgent.env_path ? (
                      <div>
                        <span className="block text-[10px] uppercase text-muted-foreground">
                          Env File
                        </span>
                        <span className="break-all font-mono text-foreground">
                          {selectedAgent.env_path}
                        </span>
                      </div>
                    ) : null}
                    <div>
                      <span className="block text-[10px] uppercase text-muted-foreground">
                        Capabilities
                      </span>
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
                      <code className="rounded bg-muted px-1 py-0.5 font-mono">@Name</code> to
                      address specific agents.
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
            aria-modal="true"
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
