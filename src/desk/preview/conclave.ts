import { talkDividerContent } from "../../talkMidnight";
import type { ConclaveHost } from "../slices";
import type {
  AgentMessage,
  AgentSummary,
  AgentTelemetryRow,
  ChatLine,
  ChatThread,
  OfflineOutboxItem,
  OfflineOutboxScopeKind,
  OfflineOutboxStatus,
  RoomMessage,
  RoomSeat,
  RoomSummary,
  ScopedMessage,
  ScopedThread,
} from "../types";
import { hasControlChars, type PreviewState } from "./state";

const MAX_OFFLINE_OUTBOX_ROWS = 50;
const MAX_OFFLINE_OUTBOX_PROMPT_BYTES = 32 * 1024;
const MAX_OFFLINE_OUTBOX_SCOPE_ID_CHARS = 128;
const MAX_OFFLINE_OUTBOX_ERROR_CHARS = 240;

const SCOPE_TYPES: readonly string[] = [
  "card",
  "board",
  "focus",
  "draft",
  "book",
  "calendar",
  "home",
];

function normalizePreviewGatewayOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Gateway endpoint is missing.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Gateway endpoint is not a valid URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Gateway endpoint must use http or https.");
  }
  if (parsed.hostname.length === 0 || parsed.origin === "null") {
    throw new Error("Gateway endpoint must include a host.");
  }
  return parsed.origin;
}

function validatePreviewOutboxPrompt(prompt: string): string {
  if (prompt.trim().length === 0) {
    throw new Error("Offline outbox prompt cannot be empty.");
  }
  if (new TextEncoder().encode(prompt).byteLength > MAX_OFFLINE_OUTBOX_PROMPT_BYTES) {
    throw new Error("Offline outbox prompt exceeds 32 KiB limit.");
  }
  return prompt;
}

function validatePreviewOutboxScope(
  scopeKind: OfflineOutboxScopeKind,
  scopeId: string | null,
): { scopeKind: OfflineOutboxScopeKind; scopeId: string | null } {
  if (scopeKind === "agent") {
    if (scopeId !== null) {
      throw new Error("scope_id must be omitted when scope_kind is 'agent'.");
    }
    return { scopeKind: "agent", scopeId: null };
  }
  if (scopeKind === "room" || scopeKind === "scoped") {
    if (scopeId === null) {
      throw new Error(`scope_id is required when scope_kind is '${scopeKind}'.`);
    }
    const trimmed = scopeId.trim();
    if (trimmed.length === 0) {
      throw new Error(`scope_id cannot be empty when scope_kind is '${scopeKind}'.`);
    }
    if (Array.from(trimmed).length > MAX_OFFLINE_OUTBOX_SCOPE_ID_CHARS) {
      throw new Error("scope_id must be 128 characters or fewer.");
    }
    if (hasControlChars(trimmed)) {
      throw new Error("scope_id cannot contain control characters.");
    }
    return { scopeKind, scopeId: trimmed };
  }
  throw new Error("scope_kind must be 'agent', 'room', or 'scoped'.");
}

function requireHost(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed.includes(":8642")) {
    throw new Error("Endpoint must include port 8642.");
  }
  return trimmed;
}

export function createPreviewConclaveHost(state: PreviewState): ConclaveHost {
  let chatThreads: ChatThread[] = [];
  const chatLines: ChatLine[] = [];
  let nextChatThreadId = 1;

  let nextAgentId = 4;
  let rooms: RoomSummary[] = [];
  let nextRoomId = 1;
  let seats: RoomSeat[] = [];
  let roomLines: RoomMessage[] = [];
  let nextRoomLineId = 1;
  let agentLines: AgentMessage[] = [];
  let nextAgentLineId = 1;
  let threads: ScopedThread[] = [];
  let nextThreadId = 1;
  let scopedLines: ScopedMessage[] = [];
  let nextScopedLineId = 1;
  const roomLocks = new Set<number>();
  const cancelledTurns = new Set<string>();
  let previewOfflineOutbox: OfflineOutboxItem[] = [];
  let nextOutboxId = 1;

  function requireAgent(agentId: number): AgentSummary {
    const agent = state.agents.find((item) => item.id === agentId);
    if (!agent) {
      throw new Error(`No agent with id ${agentId}`);
    }
    return agent;
  }

  function roomThreadSync(roomId: number): RoomMessage[] {
    return roomLines
      .filter((line) => line.room_id === roomId)
      .sort((left, right) => left.id - right.id)
      .map((line) => ({ ...line }));
  }

  function seatsInOrder(roomId: number): RoomSeat[] {
    return seats
      .filter((seat) => seat.room_id === roomId)
      .sort((left, right) => left.position - right.position || left.agent_id - right.agent_id)
      .map((seat) => ({ ...seat }));
  }

  function listChatLinesSync(threadId: number): ChatLine[] {
    return chatLines.filter((line) => line.thread_id === threadId).map((line) => ({ ...line }));
  }

  function notePreviewDivider(
    threadId: number,
    midnight: { optIn: boolean; offsetEastSeconds: number } | undefined,
  ): void {
    const thread = threads.find((item) => item.id === threadId);
    if (!thread) {
      return;
    }
    const existing = scopedLines.filter((line) => line.thread_id === threadId);
    const today = talkDividerContent(
      existing.map((line) => ({
        role: line.role,
        content: line.content,
        createdAt: line.created_at,
      })),
      thread.scope_type,
      midnight?.optIn ?? false,
      Math.floor(Date.now() / 1000),
      midnight?.offsetEastSeconds ?? 0,
    );
    if (today === null) {
      return;
    }
    scopedLines = [
      ...scopedLines,
      {
        id: nextScopedLineId,
        thread_id: threadId,
        role: "system",
        content: today,
        created_at: state.nowStamp(),
      },
    ];
    nextScopedLineId += 1;
  }

  return {
    async listChatThreads() {
      return chatThreads.map((thread) => ({ ...thread }));
    },

    async createChatThread() {
      const thread = { id: nextChatThreadId, title: "New chat" };
      nextChatThreadId += 1;
      chatThreads = [thread, ...chatThreads];
      return { ...thread };
    },

    async chatLines(threadId) {
      return listChatLinesSync(threadId);
    },

    async sendChat(threadId, _content) {
      if (!chatThreads.some((thread) => thread.id === threadId)) {
        throw new Error(`No chat with id ${threadId}`);
      }
      throw new Error("This chat thread is read-only.");
    },

    async listAgents() {
      return [...state.agents]
        .sort((a, b) => a.position - b.position || a.id - b.id)
        .map((agent) => ({ ...agent }));
    },

    async addAgent(name, role, endpoint, model, profile, envPath) {
      const trimmedName = name.trim();
      const trimmedRole = role.trim();
      if (trimmedName.length === 0 || trimmedRole.length === 0) {
        throw new Error("Name and role are required.");
      }
      const host = requireHost(endpoint);
      const cleanEnv = envPath?.trim() ? envPath.trim() : null;
      const maxPos = state.agents.reduce((max, item) => Math.max(max, item.position), 0);
      const agent: AgentSummary = {
        id: nextAgentId,
        name: trimmedName,
        role: trimmedRole,
        endpoint: host,
        port: 8642,
        model: model.trim().length === 0 ? null : model.trim(),
        profile: profile.trim().length === 0 ? null : profile.trim(),
        env_path: cleanEnv,
        last_active: null,
        hermes_session_id: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        reasoning_effort: null,
        position: maxPos + 1,
      };
      nextAgentId += 1;
      state.agents = [...state.agents, agent];
      return { ...agent };
    },

    async updateAgent(id, name, role, endpoint, model, profile, envPath) {
      requireAgent(id);
      const trimmedName = name.trim();
      const trimmedRole = role.trim();
      if (trimmedName.length === 0 || trimmedRole.length === 0) {
        throw new Error("Name and role are required.");
      }
      const host = requireHost(endpoint);
      const cleanEnv = envPath === undefined ? undefined : envPath?.trim() ? envPath.trim() : null;
      state.agents = state.agents.map((agent) => {
        if (agent.id !== id) {
          return agent;
        }
        return {
          ...agent,
          name: trimmedName,
          role: trimmedRole,
          endpoint: host,
          port: 8642,
          model: model.trim().length === 0 ? null : model.trim(),
          profile: profile.trim().length === 0 ? null : profile.trim(),
          env_path: cleanEnv === undefined ? agent.env_path : cleanEnv,
        };
      });
      const saved = state.agents.find((agent) => agent.id === id);
      if (!saved) {
        throw new Error(`No agent with id ${id}`);
      }
      return { ...saved };
    },

    async deleteAgent(id) {
      requireAgent(id);
      state.agents = state.agents.filter((agent) => agent.id !== id);
      seats = seats.filter((seat) => seat.agent_id !== id);
    },

    async setAgentModelAndEffort(id, model, reasoningEffort) {
      requireAgent(id);
      const cleanModel = model?.trim() ? model.trim() : null;
      if (cleanModel !== null && (cleanModel.length > 128 || /[\x00-\x1f\x7f]/.test(cleanModel))) {
        throw new Error("Model ID must be 128 characters or fewer with no control characters.");
      }
      const cleanEffort = reasoningEffort === null ? null : reasoningEffort;
      if (
        cleanEffort !== null &&
        cleanEffort !== "low" &&
        cleanEffort !== "medium" &&
        cleanEffort !== "high" &&
        cleanEffort !== "xhigh"
      ) {
        throw new Error("Reasoning effort must be low, medium, high, or xhigh.");
      }
      state.agents = state.agents.map((agent) =>
        agent.id === id
          ? { ...agent, model: cleanModel, reasoning_effort: cleanEffort }
          : agent,
      );
      return { ...requireAgent(id) };
    },

    async reorderAgents(orderedIds) {
      const existingIds = new Set(state.agents.map((a) => a.id));
      const seen = new Set<number>();
      for (const id of orderedIds) {
        if (seen.has(id)) {
          throw new Error(`Reorder lists agent ${id} more than once.`);
        }
        if (!existingIds.has(id)) {
          throw new Error(`No agent with id ${id}`);
        }
        seen.add(id);
      }
      if (seen.size !== existingIds.size) {
        throw new Error("Reorder must include every agent exactly once.");
      }
      const posById = new Map<number, number>();
      orderedIds.forEach((id, idx) => posById.set(id, idx + 1));
      state.agents = state.agents.map((agent) => ({
        ...agent,
        position: posById.get(agent.id) ?? agent.position,
      }));
      return [...state.agents]
        .sort((a, b) => a.position - b.position || a.id - b.id)
        .map((agent) => ({ ...agent }));
    },

    async updateGatewayAgentsEnvPath(origin, envPath) {
      let targetOrigin: string;
      try {
        const parsed = new URL(origin.trim());
        targetOrigin = `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}:${parsed.port || (parsed.protocol === "https:" ? "443" : "80")}`;
      } catch {
        throw new Error("Enter a valid http:// or https:// Hermes gateway URL.");
      }
      const trimmedEnv = envPath.trim();
      if (
        trimmedEnv.length > 0 &&
        (!trimmedEnv.startsWith("peers/") ||
          !trimmedEnv.endsWith(".env") ||
          trimmedEnv === "peers/.env" ||
          trimmedEnv.slice("peers/".length).includes("/") ||
          trimmedEnv.includes("\\") ||
          trimmedEnv.includes(".."))
      ) {
        throw new Error("Gateway env_path must be a single .env file under peers/.");
      }
      const nextEnv = trimmedEnv.length === 0 ? null : trimmedEnv;
      let count = 0;
      state.agents = state.agents.map((agent) => {
        if (!agent.endpoint) {
          return agent;
        }
        try {
          const ep = new URL(agent.endpoint);
          const epOrigin = `${ep.protocol.toLowerCase()}//${ep.hostname.toLowerCase()}:${ep.port || (ep.protocol === "https:" ? "443" : "80")}`;
          if (epOrigin === targetOrigin) {
            count += 1;
            return { ...agent, env_path: nextEnv };
          }
        } catch {
          // ignore invalid endpoint
        }
        return agent;
      });
      return count;
    },

    async saveGatewayApiKey(label, apiKey, hostUrl) {
      let normalizedKey = apiKey.trim();
      if (/^export\s+/i.test(normalizedKey)) {
        normalizedKey = normalizedKey.replace(/^export\s+/i, "").trim();
      }
      if (normalizedKey.startsWith("API_SERVER_KEY=")) {
        normalizedKey = normalizedKey.slice("API_SERVER_KEY=".length).trim();
      }
      if (
        normalizedKey.length >= 2 &&
        ((normalizedKey.startsWith('"') && normalizedKey.endsWith('"')) ||
          (normalizedKey.startsWith("'") && normalizedKey.endsWith("'")))
      ) {
        normalizedKey = normalizedKey.slice(1, -1).trim();
      }
      const trimmedKey = normalizedKey;
      if (trimmedKey.length === 0) {
        throw new Error("API key cannot be empty.");
      }
      if (trimmedKey.length > 4096) {
        throw new Error("API key exceeds maximum allowed length.");
      }
      if (/[\s\x00-\x1f\x7f]/.test(trimmedKey)) {
        throw new Error("API key must be a single line without whitespace or control characters.");
      }
      const slug = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 55)
        .replace(/-+$/g, "");
      if (slug.length === 0) {
        throw new Error("Name needs a letter or number so the key file can be named.");
      }
      if (hostUrl && hostUrl.trim().length > 0) {
        let hash = 0x811c9dc5;
        const normalized = hostUrl.trim().toLowerCase();
        for (let i = 0; i < normalized.length; i += 1) {
          hash ^= normalized.charCodeAt(i);
          hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return `peers/${slug}-${hash.toString(16).padStart(8, "0")}.env`;
      }
      return `peers/${slug}.env`;
    },

    async probeHermesGateway(endpoint) {
      const clean = endpoint.trim().replace(/\/+$/, "");
      if (!clean.includes(":8642")) {
        throw new Error("Hermes gateway URL must explicitly use port 8642.");
      }
      return {
        ok: true,
        health_ok: true,
        endpoint: clean.endsWith("/models")
          ? clean
          : clean.endsWith("/v1")
            ? `${clean}/models`
            : `${clean}/v1/models`,
        latency_ms: 12,
        models: ["hermes-agent"],
        profiles: ["frey", "gabiru", "hakuro"],
        verified_profiles: [],
        error: null,
      };
    },

    async probeHermesProfile(endpoint, slug) {
      const cleanSlug = slug.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(cleanSlug)) {
        throw new Error(
          "Profile slug must start with a letter or number and contain only letters, numbers, '-' or '_'.",
        );
      }
      const base = endpoint.trim().replace(/\/+$/, "").replace(/\/v1$/i, "");
      if (!base.includes(":8642")) {
        throw new Error("Hermes gateway URL must explicitly use port 8642.");
      }
      const profileEndpoint = `${base}/p/${cleanSlug}/v1`;
      if (cleanSlug.toLowerCase() === "unknown") {
        return {
          ok: false,
          slug: cleanSlug,
          endpoint: profileEndpoint,
          model: null,
          error_code: "profile_unknown",
          error:
            "This gateway is not serving that name. It may be stopped, or it may live on another machine.",
        };
      }
      return {
        ok: true,
        slug: cleanSlug,
        endpoint: profileEndpoint,
        model: cleanSlug,
        error_code: null,
        error: null,
      };
    },

    async setAgentSession(agentId, sessionId) {
      requireAgent(agentId);
      const nextSession = sessionId.trim().length === 0 ? null : sessionId.trim();
      state.agents = state.agents.map((agent) =>
        agent.id === agentId ? { ...agent, hermes_session_id: nextSession } : agent,
      );
      const saved = state.agents.find((agent) => agent.id === agentId);
      if (!saved) {
        throw new Error(`No agent with id ${agentId}`);
      }
      return { ...saved };
    },

    async agentThread(agentId) {
      requireAgent(agentId);
      return agentLines
        .filter((line) => line.agent_id === agentId)
        .sort((left, right) => left.id - right.id)
        .map((line) => ({ ...line }));
    },

    async streamAgentChat(agentId, content, turnId, onEvent, options) {
      const agent = requireAgent(agentId);
      const skipUserAppend = options?.skipUserAppend === true;
      const text = content.trim();
      if (!skipUserAppend && text.length === 0) {
        throw new Error("Say something.");
      }
      const targetKey = `agent:${agentId}`;
      let seq = 0;
      const emit = (payload: Parameters<typeof onEvent>[0]) => {
        seq += 1;
        const stamped = payload.seq === undefined ? { ...payload, seq } : payload;
        onEvent(stamped);
        state.bus.emit("agent-stream", stamped);
      };
      try {
        if (!skipUserAppend) {
          const user: AgentMessage = {
            id: nextAgentLineId,
            agent_id: agentId,
            role: "user",
            content: text,
            created_at: state.nowStamp(),
          };
          nextAgentLineId += 1;
          agentLines = [...agentLines, user];
        }
        const stopped = cancelledTurns.has(turnId);
        const reply = `Reply from ${agent.name}`;
        if (!stopped) {
          emit({
            turn_id: turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "delta",
            text: reply,
            prompt_tokens: 0,
            completion_tokens: 0,
          });
        }
        const assistant: AgentMessage = {
          id: nextAgentLineId,
          agent_id: agentId,
          role: "assistant",
          content: reply,
          created_at: state.nowStamp(),
          stopped,
        };
        nextAgentLineId += 1;
        agentLines = [...agentLines, assistant];
        emit({
          turn_id: turnId,
          target_key: targetKey,
          kind: "done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
          stopped,
        });
        return agentLines
          .filter((line) => line.agent_id === agentId)
          .map((line) => ({ ...line }));
      } finally {
        cancelledTurns.delete(turnId);
      }
    },

    async listRooms() {
      return rooms.map((room) => ({ ...room }));
    },

    async createRoom(name, description) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("Room name is required.");
      }
      const room: RoomSummary = {
        id: nextRoomId,
        name: trimmed,
        description: description.trim(),
        created_at: state.nowStamp(),
        updated_at: state.nowStamp(),
      };
      nextRoomId += 1;
      rooms = [...rooms, room];
      return { ...room };
    },

    async renameRoom(roomId, name) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("Room name is required.");
      }
      rooms = rooms.map((room) =>
        room.id === roomId ? { ...room, name: trimmed, updated_at: state.nowStamp() } : room,
      );
      const saved = rooms.find((room) => room.id === roomId);
      if (!saved) {
        throw new Error(`No room with id ${roomId}`);
      }
      return { ...saved };
    },

    async deleteRoom(roomId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      rooms = rooms.filter((room) => room.id !== roomId);
      seats = seats.filter((seat) => seat.room_id !== roomId);
      roomLines = roomLines.filter((line) => line.room_id !== roomId);
    },

    async roomAgentIds(roomId) {
      return seatsInOrder(roomId).map((seat) => seat.agent_id);
    },

    async addRoomAgent(roomId, agentId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      requireAgent(agentId);
      if (seats.some((seat) => seat.room_id === roomId && seat.agent_id === agentId)) {
        return;
      }
      const position = seats
        .filter((seat) => seat.room_id === roomId)
        .reduce((max, seat) => Math.max(max, seat.position), -1);
      seats = [
        ...seats,
        {
          room_id: roomId,
          agent_id: agentId,
          position: position + 1,
          hermes_session_id: null,
          prompt_tokens: 0,
          completion_tokens: 0,
        },
      ];
    },

    async removeRoomAgent(roomId, agentId) {
      seats = seats.filter((seat) => !(seat.room_id === roomId && seat.agent_id === agentId));
    },

    async reorderRoomAgents(roomId, agentIds) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      const seated = seatsInOrder(roomId);
      const seen: number[] = [];
      for (const agentId of agentIds) {
        if (seen.includes(agentId)) {
          throw new Error(`Reorder lists agent ${agentId} more than once.`);
        }
        if (!seated.some((seat) => seat.agent_id === agentId)) {
          throw new Error(`Agent ${agentId} is not seated in this room.`);
        }
        seen.push(agentId);
      }
      if (seen.length !== seated.length) {
        throw new Error("Reorder must list each seated agent once.");
      }
      seats = seats.map((seat) => {
        if (seat.room_id !== roomId) {
          return seat;
        }
        return { ...seat, position: agentIds.indexOf(seat.agent_id) };
      });
    },

    async listRoomSeats(roomId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      return seatsInOrder(roomId);
    },

    async setRoomAgentSession(roomId, agentId, sessionId) {
      if (!seats.some((seat) => seat.room_id === roomId && seat.agent_id === agentId)) {
        throw new Error("That agent is not seated in this room.");
      }
      const nextSession = sessionId.trim().length === 0 ? null : sessionId.trim();
      seats = seats.map((seat) =>
        seat.room_id === roomId && seat.agent_id === agentId
          ? { ...seat, hermes_session_id: nextSession }
          : seat,
      );
    },

    async roomThread(roomId) {
      return roomThreadSync(roomId);
    },

    async roomSay(input) {
      if (roomLocks.has(input.roomId)) {
        throw new Error("A chain is already running in this room.");
      }
      if (!rooms.some((room) => room.id === input.roomId)) {
        throw new Error(`No room with id ${input.roomId}`);
      }
      const targetKey = `room:${input.roomId}`;
      let seq = 0;
      const emit = (payload: Parameters<typeof input.onEvent>[0]) => {
        seq += 1;
        const stamped = payload.seq === undefined ? { ...payload, seq } : payload;
        input.onEvent(stamped);
        state.bus.emit("agent-stream", stamped);
      };
      roomLocks.add(input.roomId);
      try {
        if (input.fromAgentId === null && input.skipUserAppend !== true) {
          const text = input.content.trim();
          if (text.length === 0) {
            throw new Error("Say something.");
          }
          roomLines = [
            ...roomLines,
            {
              id: nextRoomLineId,
              room_id: input.roomId,
              role: "user",
              speaker: "You",
              content: text,
              created_at: state.nowStamp(),
            },
          ];
          nextRoomLineId += 1;
        }
        let ordered = seatsInOrder(input.roomId)
          .map((seat) => state.agents.find((agent) => agent.id === seat.agent_id))
          .filter((agent): agent is AgentSummary => agent !== undefined);
        if (input.agentIds !== null) {
          const wanted = input.agentIds;
          for (const id of wanted) {
            if (!ordered.some((agent) => agent.id === id)) {
              throw new Error("Unknown mention.");
            }
          }
          ordered = ordered.filter((agent) => wanted.includes(agent.id));
        }
        if (input.fromAgentId !== null) {
          const start = ordered.findIndex((agent) => agent.id === input.fromAgentId);
          if (start < 0) {
            throw new Error("That agent is not in this turn.");
          }
          ordered = ordered.slice(start);
        }
        let stopped = false;
        for (const agent of ordered) {
          if (cancelledTurns.has(input.turnId)) {
            stopped = true;
            break;
          }
          emit({
            turn_id: input.turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "speaker_start",
            text: "",
            prompt_tokens: 0,
            completion_tokens: 0,
          });
          const reply = `Reply from ${agent.name}`;
          emit({
            turn_id: input.turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "delta",
            text: reply,
            prompt_tokens: 0,
            completion_tokens: 0,
          });
          if (cancelledTurns.has(input.turnId)) {
            stopped = true;
          }
          roomLines = [
            ...roomLines,
            {
              id: nextRoomLineId,
              room_id: input.roomId,
              role: "assistant",
              speaker: agent.name,
              content: reply,
              created_at: state.nowStamp(),
              stopped,
            },
          ];
          nextRoomLineId += 1;
          emit({
            turn_id: input.turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "step_done",
            text: "",
            prompt_tokens: 0,
            completion_tokens: 0,
          });
          if (stopped) {
            break;
          }
        }
        const outcome = {
          messages: roomThreadSync(input.roomId),
          failed_agent_id: null,
          error: null,
          stopped,
        };
        roomLocks.delete(input.roomId);
        cancelledTurns.delete(input.turnId);
        emit({
          turn_id: input.turnId,
          target_key: targetKey,
          kind: "done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
          stopped,
        });
        return outcome;
      } finally {
        roomLocks.delete(input.roomId);
        cancelledTurns.delete(input.turnId);
      }
    },

    async openScopedThread(scopeType, scopeId, agentId) {
      if (!SCOPE_TYPES.includes(scopeType)) {
        throw new Error(`Unknown scope type '${scopeType}'.`);
      }
      const trimmed = scopeId.trim();
      if (trimmed.length === 0) {
        throw new Error("A scoped thread needs a scope id.");
      }
      requireAgent(agentId);
      const existing = threads.find(
        (thread) =>
          thread.scope_type === scopeType &&
          thread.scope_id === trimmed &&
          thread.agent_id === agentId,
      );
      if (existing) {
        return { ...existing };
      }
      const thread: ScopedThread = {
        id: nextThreadId,
        scope_type: scopeType,
        scope_id: trimmed,
        agent_id: agentId,
        hermes_session_id: null,
        model: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        updated_at: state.nowStamp(),
      };
      nextThreadId += 1;
      threads = [...threads, thread];
      return { ...thread };
    },

    async scopedThread(threadId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      return { ...thread };
    },

    async scopedMessages(threadId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      return scopedLines
        .filter((line) => line.thread_id === threadId)
        .sort((left, right) => left.id - right.id)
        .map((line) => ({ ...line }));
    },

    async setScopedSession(threadId, sessionId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      const nextSession = sessionId.trim().length === 0 ? null : sessionId.trim();
      threads = threads.map((item) =>
        item.id === threadId ? { ...item, hermes_session_id: nextSession } : item,
      );
      const saved = threads.find((item) => item.id === threadId);
      if (!saved) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      return { ...saved };
    },

    async settleTalkMidnight(threadId, optIn, offsetEastSeconds) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      // Preview has no Hermes port, so a divider stays and the session is not rotated.
      notePreviewDivider(threadId, { optIn, offsetEastSeconds });
      return scopedLines
        .filter((line) => line.thread_id === threadId)
        .map((line) => ({ ...line }));
    },

    async streamScopedTurn(threadId, content, turnId, onEvent, midnight, options) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      const skipUserAppend = options?.skipUserAppend === true;
      const text = content.trim();
      if (!skipUserAppend && text.length === 0) {
        throw new Error("Say something.");
      }
      const targetKey = `drawer:${threadId}`;
      let seq = 0;
      const emit = (payload: Parameters<typeof onEvent>[0]) => {
        seq += 1;
        const stamped = payload.seq === undefined ? { ...payload, seq } : payload;
        onEvent(stamped);
        state.bus.emit("agent-stream", stamped);
      };
      try {
        notePreviewDivider(threadId, midnight);
        if (!skipUserAppend) {
          scopedLines = [
            ...scopedLines,
            {
              id: nextScopedLineId,
              thread_id: threadId,
              role: "user",
              content: text,
              created_at: state.nowStamp(),
            },
          ];
          nextScopedLineId += 1;
        }
        const stopped = cancelledTurns.has(turnId);
        const reply = "Preview reply.";
        if (!stopped) {
          emit({
            turn_id: turnId,
            target_key: targetKey,
            kind: "delta",
            text: reply,
            prompt_tokens: 0,
            completion_tokens: 0,
          });
        }
        scopedLines = [
          ...scopedLines,
          {
            id: nextScopedLineId,
            thread_id: threadId,
            role: "assistant",
            content: reply,
            created_at: state.nowStamp(),
            stopped,
          },
        ];
        nextScopedLineId += 1;
        threads = threads.map((item) =>
          item.id === threadId ? { ...item, updated_at: state.nowStamp() } : item,
        );
        emit({
          turn_id: turnId,
          target_key: targetKey,
          kind: "done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
          stopped,
        });
        return scopedLines
          .filter((line) => line.thread_id === threadId)
          .map((line) => ({ ...line }));
      } finally {
        cancelledTurns.delete(turnId);
      }
    },

    async cancelAgentTurn(turnId) {
      cancelledTurns.add(turnId);
    },

    async hermesRespondApproval(_turnId, _runId, _approvalId, decision) {
      return {
        status: "applied",
        choice: decision,
        message: null,
      };
    },

    async listActiveTurns() {
      return [];
    },

    async clearScopedMessages(threadId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      scopedLines = scopedLines.filter((line) => line.thread_id !== threadId);
    },

    async clearAgentMessages(agentId) {
      requireAgent(agentId);
      agentLines = agentLines.filter((line) => line.agent_id !== agentId);
    },

    async clearRoomMessages(roomId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      roomLines = roomLines.filter((line) => line.room_id !== roomId);
    },

    async enqueueOfflineTurn(agentId, scopeKind, scopeId, prompt) {
      const scope = validatePreviewOutboxScope(scopeKind, scopeId);
      const validPrompt = validatePreviewOutboxPrompt(prompt);
      const agent = state.agents.find((a) => a.id === agentId);
      if (!agent) {
        throw new Error(`No agent with id ${agentId}`);
      }
      if (!agent.endpoint) {
        throw new Error(`Agent ${agentId} does not have a valid gateway endpoint.`);
      }
      const gatewayOrigin = normalizePreviewGatewayOrigin(agent.endpoint);
      if (previewOfflineOutbox.length >= MAX_OFFLINE_OUTBOX_ROWS) {
        throw new Error(`Offline outbox is full (maximum ${MAX_OFFLINE_OUTBOX_ROWS} items).`);
      }
      const item: OfflineOutboxItem = {
        id: nextOutboxId++,
        agent_id: agentId,
        gateway_origin: gatewayOrigin,
        scope_kind: scope.scopeKind,
        scope_id: scope.scopeId,
        prompt: validPrompt,
        created_at: new Date().toISOString(),
        status: "queued",
        last_error: null,
      };
      previewOfflineOutbox = [...previewOfflineOutbox, item];
      return { ...item };
    },

    async listOfflineOutbox() {
      return previewOfflineOutbox
        .slice()
        .sort((a, b) => a.id - b.id)
        .map((item) => ({ ...item }));
    },

    async updateOfflineOutboxPrompt(id, prompt) {
      const validPrompt = validatePreviewOutboxPrompt(prompt);
      const existing = previewOfflineOutbox.find((item) => item.id === id);
      if (!existing) {
        throw new Error(`No offline outbox item with id ${id}`);
      }
      if (existing.status === "sending") {
        throw new Error("Cannot edit an offline outbox item while it is sending.");
      }
      const updated: OfflineOutboxItem = {
        ...existing,
        prompt: validPrompt,
        status: existing.status === "failed" ? "queued" : existing.status,
        last_error: existing.status === "failed" ? null : existing.last_error,
      };
      previewOfflineOutbox = previewOfflineOutbox.map((item) => (item.id === id ? updated : item));
      return { ...updated };
    },

    async claimNextOfflineOutboxItem(gatewayOrigin) {
      const normalized = normalizePreviewGatewayOrigin(gatewayOrigin);
      const next = previewOfflineOutbox
        .slice()
        .sort((a, b) => a.id - b.id)
        .find((item) => item.gateway_origin === normalized && item.status === "queued");
      if (!next) {
        return null;
      }
      const claimed: OfflineOutboxItem = { ...next, status: "sending" };
      previewOfflineOutbox = previewOfflineOutbox.map((item) =>
        item.id === next.id ? claimed : item,
      );
      return { ...claimed };
    },

    async updateOfflineOutboxStatus(id, status, lastError) {
      const validStatus: OfflineOutboxStatus =
        status === "queued" || status === "sending" || status === "failed"
          ? status
          : (() => {
              throw new Error(
                "Offline outbox status must be 'queued', 'sending', or 'failed'.",
              );
            })();
      const existing = previewOfflineOutbox.find((item) => item.id === id);
      if (!existing) {
        throw new Error(`No offline outbox item with id ${id}`);
      }
      const trimmedErr = lastError?.trim() ?? "";
      const sanitizedErr =
        trimmedErr.length > 0
          ? Array.from(trimmedErr).slice(0, MAX_OFFLINE_OUTBOX_ERROR_CHARS).join("")
          : null;
      const updated: OfflineOutboxItem = {
        ...existing,
        status: validStatus,
        last_error: sanitizedErr,
      };
      previewOfflineOutbox = previewOfflineOutbox.map((item) => (item.id === id ? updated : item));
      return { ...updated };
    },

    async deleteOfflineOutboxItem(id) {
      const existing = previewOfflineOutbox.find((item) => item.id === id);
      if (!existing || existing.status === "sending") {
        return false;
      }
      previewOfflineOutbox = previewOfflineOutbox.filter((item) => item.id !== id);
      return true;
    },

    async agentTelemetrySummary() {
      const rows: AgentTelemetryRow[] = [];
      for (const agent of state.agents) {
        const msgs = agentLines.filter(
          (m) => m.agent_id === agent.id && m.role === "assistant",
        );
        if (msgs.length === 0) {
          continue;
        }
        const totalPromptTokens = msgs.reduce((sum, m) => sum + (m.prompt_tokens ?? 0), 0);
        const totalCompletionTokens = msgs.reduce((sum, m) => sum + (m.completion_tokens ?? 0), 0);
        const elapsedSum = msgs.reduce((sum, m) => sum + (m.elapsed_ms ?? 0), 0);
        rows.push({
          agentId: agent.id,
          turnCount: msgs.length,
          totalPromptTokens,
          totalCompletionTokens,
          avgElapsedMs: Math.round(elapsedSum / msgs.length),
        });
      }
      return rows;
    },

    async streamCouncilTurn(turnId, sessionId, agentId, roleLens, _prompt, onEvent) {
      const agent = state.agents.find((a) => a.id === agentId);
      const targetKey = `council:${sessionId}:${agentId}`;
      const text = `[${roleLens || "Council"}] Preview response from ${agent?.name ?? `Agent #${agentId}`}.`;
      onEvent({
        turn_id: turnId,
        target_key: targetKey,
        agent_name: agent?.name ?? null,
        kind: "delta",
        text,
        prompt_tokens: 12,
        completion_tokens: 18,
      });
      onEvent({
        turn_id: turnId,
        target_key: targetKey,
        agent_name: agent?.name ?? null,
        kind: "done",
        text: "",
        prompt_tokens: 12,
        completion_tokens: 18,
      });
    },
  };
}
