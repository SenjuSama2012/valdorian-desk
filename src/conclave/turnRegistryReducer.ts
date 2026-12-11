import type {
  ActiveTurnSnapshot,
  AgentStreamPayload,
  ApprovalRequestPayload,
  PersistedToolCall,
  ScopeType,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { MAX_QUEUED_PROMPTS } from "./conversationModel";

export type TurnTarget =
  | { kind: "drawer"; id: number }
  | { kind: "agent"; id: number }
  | { kind: "room"; id: number }
  | { kind: "council"; sessionId: string; id: number };

export type ActiveTurnState = {
  turnId: string;
  targetKey: string;
  label: string;
  speaker: string;
  live: string;
  reasoning: string;
  tools: PersistedToolCall[];
  statusText: string | null;
  usage: { prompt: number; completion: number } | null;
  pendingApproval: ApprovalRequestPayload | null;
  startedAt: number;
  busy: boolean;
  error: string | null;
};

export type QueuedPrompt = {
  id: string;
  content: string;
  contextPrefix?: string | null;
};

export type DrawerTarget = {
  scopeType: ScopeType;
  scopeId: string;
  roomTitle: string;
  agentId: number;
  threadId: number;
};

export type ChatSelection =
  | { kind: "agent"; id: number }
  | { kind: "room"; id: number }
  | { kind: "archive"; id: number };

export type TurnRegistryState = {
  turnsByTarget: ReadonlyMap<string, ActiveTurnState>;
  queuesByTarget: ReadonlyMap<string, QueuedPrompt[]>;
  revisionByTarget: ReadonlyMap<string, number>;
  drawerTarget: DrawerTarget | null;
  followRoom: boolean;
  chatSelection: ChatSelection | null;
};

export const INITIAL_TURN_REGISTRY_STATE: TurnRegistryState = {
  turnsByTarget: new Map(),
  queuesByTarget: new Map(),
  revisionByTarget: new Map(),
  drawerTarget: null,
  followRoom: false,
  chatSelection: null,
};

export type TurnRegistryAction =
  | {
      type: "START_TURN";
      turnId: string;
      targetKey: string;
      label: string;
      speaker: string;
      startedAt: number;
    }
  | { type: "HYDRATE_SNAPSHOTS"; snapshots: ActiveTurnSnapshot[] }
  | { type: "STREAM_EVENT"; payload: AgentStreamPayload; bumpOnTerminal?: boolean }
  | { type: "MARK_STOPPING"; targetKey: string; turnId?: string }
  | { type: "FINISH_TURN"; targetKey: string; turnId: string; bumpRevision?: boolean }
  | { type: "MARK_TURN_ERROR"; targetKey: string; turnId?: string; message: string; bumpRevision?: boolean }
  | { type: "CLEAR_TURN_ERROR"; targetKey: string }
  | { type: "ENQUEUE_PROMPT"; targetKey: string; prompt: QueuedPrompt }
  | { type: "REMOVE_QUEUED_PROMPT"; targetKey: string; promptId: string }
  | { type: "UPDATE_QUEUED_PROMPT"; targetKey: string; promptId: string; content: string }
  | { type: "SHIFT_QUEUED_PROMPT"; targetKey: string; promptId: string }
  | { type: "CLEAR_QUEUE"; targetKey: string }
  | { type: "SET_DRAWER_TARGET"; target: DrawerTarget | null }
  | { type: "SET_FOLLOW_ROOM"; followRoom: boolean }
  | { type: "SET_CHAT_SELECTION"; selection: ChatSelection | null }
  | { type: "BUMP_REVISION"; targetKey: string };

const TARGET_KEY_RE = /^(drawer|agent|room):([1-9][0-9]*)$/;
const COUNCIL_TARGET_KEY_RE = /^council:([a-zA-Z0-9_-]{1,64}):([1-9][0-9]*)$/;

export function parseTargetKey(targetKey: string): TurnTarget | null {
  const councilMatch = COUNCIL_TARGET_KEY_RE.exec(targetKey);
  if (councilMatch) {
    const sessionId = councilMatch[1];
    const rawId = councilMatch[2];
    if (!sessionId || !rawId) {
      return null;
    }
    const id = Number(rawId);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }
    return { kind: "council", sessionId, id };
  }
  const match = TARGET_KEY_RE.exec(targetKey);
  if (!match) {
    return null;
  }
  const kind = match[1];
  const rawId = match[2];
  if (!rawId) {
    return null;
  }
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return null;
  }
  if (kind === "drawer" || kind === "agent" || kind === "room") {
    return { kind, id };
  }
  return null;
}

export function formatTargetKey(target: TurnTarget): string {
  if (target.kind === "council") {
    return `council:${target.sessionId}:${target.id}`;
  }
  return `${target.kind}:${target.id}`;
}

export function canonicalTargetKey(raw: string): string | null {
  const parsed = parseTargetKey(raw);
  return parsed ? formatTargetKey(parsed) : null;
}

function upsertToolCall(
  list: readonly PersistedToolCall[],
  incoming: PersistedToolCall,
): PersistedToolCall[] {
  const idx = list.findIndex((item) => item.id === incoming.id);
  if (idx >= 0) {
    return list.map((item, i) => (i === idx ? incoming : item));
  }
  if (list.length >= 64) {
    return [...list];
  }
  return [...list, incoming];
}

function findTargetKeyForPayload(
  state: TurnRegistryState,
  payload: AgentStreamPayload,
): string | null {
  if (payload.target_key && payload.target_key.trim().length > 0) {
    return canonicalTargetKey(payload.target_key.trim());
  }
  for (const [key, turn] of state.turnsByTarget.entries()) {
    if (turn.turnId === payload.turn_id) {
      return key;
    }
  }
  return null;
}

function withRevisionBump(
  revisions: ReadonlyMap<string, number>,
  targetKey: string,
): Map<string, number> {
  const next = new Map(revisions);
  next.set(targetKey, (next.get(targetKey) ?? 0) + 1);
  return next;
}

export function turnRegistryReducer(
  state: TurnRegistryState,
  action: TurnRegistryAction,
): TurnRegistryState {
  switch (action.type) {
    case "START_TURN": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const nextTurn: ActiveTurnState = {
        turnId: action.turnId,
        targetKey,
        label: action.label,
        speaker: action.speaker,
        live: "",
        reasoning: "",
        tools: [],
        statusText: null,
        usage: null,
        pendingApproval: null,
        startedAt: action.startedAt,
        busy: true,
        error: null,
      };
      const nextTurns = new Map(state.turnsByTarget);
      nextTurns.set(targetKey, nextTurn);
      return {
        ...state,
        turnsByTarget: nextTurns,
      };
    }

    case "HYDRATE_SNAPSHOTS": {
      if (action.snapshots.length === 0) {
        return state;
      }
      let changed = false;
      const nextTurns = new Map(state.turnsByTarget);
      for (const snap of action.snapshots) {
        const targetKey = canonicalTargetKey(snap.target_key);
        if (!targetKey) {
          continue;
        }
        const existing = nextTurns.get(targetKey);
        if (existing && existing.busy && existing.turnId === snap.turn_id) {
          continue;
        }
        changed = true;
        nextTurns.set(targetKey, {
          turnId: snap.turn_id,
          targetKey,
          label: snap.agent_name || targetKey,
          speaker: snap.agent_name || "Agent",
          live: snap.content,
          reasoning: snap.reasoning,
          tools: snap.tool_calls,
          statusText: null,
          usage: null,
          pendingApproval: snap.pending_approval,
          startedAt: snap.started_at_ms > 0 ? snap.started_at_ms : Date.now(),
          busy: true,
          error: null,
        });
      }
      return changed ? { ...state, turnsByTarget: nextTurns } : state;
    }

    case "STREAM_EVENT": {
      const { payload } = action;
      const targetKey = findTargetKeyForPayload(state, payload);
      if (!targetKey) {
        return state;
      }
      const current = state.turnsByTarget.get(targetKey);
      // Ignore stale events from an older turn once a newer turn owns this target.
      if (current && current.turnId !== payload.turn_id && current.busy) {
        return state;
      }
      const base: ActiveTurnState = current ?? {
        turnId: payload.turn_id,
        targetKey,
        label: payload.agent_name ?? targetKey,
        speaker: payload.agent_name ?? "Agent",
        live: "",
        reasoning: "",
        tools: [],
        statusText: null,
        usage: null,
        pendingApproval: null,
        startedAt: Date.now(),
        busy: true,
        error: null,
      };

      let nextTurn = base;
      let bumpRevision = false;
      const allowTerminalBump = action.bumpOnTerminal !== false;

      if (payload.kind === "delta") {
        nextTurn = { ...base, busy: true, live: base.live + payload.text, statusText: null };
      } else if (payload.kind === "reasoning") {
        nextTurn = { ...base, busy: true, reasoning: base.reasoning + payload.text };
      } else if (payload.kind === "tool" || payload.kind === "tool_progress") {
        const toolCall: PersistedToolCall = payload.tool_call ?? {
          id: `${payload.text}-${base.tools.length}`,
          name: payload.text || "tool",
          status: "running",
          summary: null,
          duration_ms: null,
        };
        nextTurn = {
          ...base,
          busy: true,
          tools: upsertToolCall(base.tools, toolCall),
        };
      } else if (payload.kind === "status") {
        nextTurn = { ...base, busy: true, statusText: payload.text || null };
      } else if (payload.kind === "usage") {
        nextTurn = {
          ...base,
          usage: {
            prompt: payload.prompt_tokens,
            completion: payload.completion_tokens,
          },
        };
      } else if (payload.kind === "approval_request" && payload.approval) {
        nextTurn = {
          ...base,
          busy: true,
          speaker: payload.approval.agent_name || base.speaker,
          pendingApproval: payload.approval,
        };
      } else if (payload.kind === "approval_resolved") {
        const matches =
          !payload.approval_id ||
          base.pendingApproval?.approval_id === payload.approval_id;
        nextTurn = matches ? { ...base, pendingApproval: null } : base;
      } else if (payload.kind === "speaker_start") {
        nextTurn = {
          ...base,
          busy: true,
          speaker: payload.agent_name ?? base.speaker,
          live: "",
          reasoning: "",
          tools: [],
          statusText: null,
          pendingApproval: null,
        };
      } else if (payload.kind === "step_done") {
        nextTurn = {
          ...base,
          live: "",
          reasoning: "",
          tools: [],
          statusText: null,
          pendingApproval: null,
        };
        bumpRevision = true;
      } else if (payload.kind === "done") {
        nextTurn = {
          ...base,
          busy: false,
          live: "",
          reasoning: "",
          tools: [],
          statusText: null,
          pendingApproval: null,
        };
        bumpRevision = allowTerminalBump;
      } else if (payload.kind === "error") {
        const cleanError = sanitizeDiagnosticsText(payload.text || "Turn failed.");
        nextTurn = {
          ...base,
          busy: false,
          live: "",
          reasoning: "",
          tools: [],
          statusText: null,
          pendingApproval: null,
          error: cleanError || "Turn failed.",
        };
        bumpRevision = allowTerminalBump;
      }

      const nextTurns = new Map(state.turnsByTarget);
      nextTurns.set(targetKey, nextTurn);
      return {
        ...state,
        turnsByTarget: nextTurns,
        revisionByTarget: bumpRevision
          ? withRevisionBump(state.revisionByTarget, targetKey)
          : state.revisionByTarget,
      };
    }

    case "MARK_STOPPING": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const current = state.turnsByTarget.get(targetKey);
      if (!current || !current.busy) {
        return state;
      }
      if (action.turnId && current.turnId !== action.turnId) {
        return state;
      }
      const nextTurns = new Map(state.turnsByTarget);
      nextTurns.set(targetKey, {
        ...current,
        statusText: "Stopping…",
        pendingApproval: null,
      });
      return {
        ...state,
        turnsByTarget: nextTurns,
      };
    }

    case "FINISH_TURN": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const current = state.turnsByTarget.get(targetKey);
      if (!current || !current.busy || current.turnId !== action.turnId) {
        return state;
      }
      const nextTurns = new Map(state.turnsByTarget);
      nextTurns.set(targetKey, {
        ...current,
        busy: false,
        live: "",
        reasoning: "",
        tools: [],
        statusText: null,
        pendingApproval: null,
      });
      return {
        ...state,
        turnsByTarget: nextTurns,
        revisionByTarget:
          action.bumpRevision !== false
            ? withRevisionBump(state.revisionByTarget, targetKey)
            : state.revisionByTarget,
      };
    }

    case "MARK_TURN_ERROR": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const current = state.turnsByTarget.get(targetKey);
      if (current && action.turnId && current.turnId !== action.turnId) {
        return state;
      }
      const cleanMessage = sanitizeDiagnosticsText(action.message) || "Turn failed.";
      const nextTurn: ActiveTurnState = current
        ? {
            ...current,
            busy: false,
            live: "",
            reasoning: "",
            tools: [],
            statusText: null,
            pendingApproval: null,
            error: cleanMessage,
          }
        : {
            turnId: action.turnId ?? "",
            targetKey,
            label: targetKey,
            speaker: "Agent",
            live: "",
            reasoning: "",
            tools: [],
            statusText: null,
            usage: null,
            pendingApproval: null,
            startedAt: Date.now(),
            busy: false,
            error: cleanMessage,
          };
      const nextTurns = new Map(state.turnsByTarget);
      nextTurns.set(targetKey, nextTurn);
      return {
        ...state,
        turnsByTarget: nextTurns,
        revisionByTarget:
          action.bumpRevision !== false
            ? withRevisionBump(state.revisionByTarget, targetKey)
            : state.revisionByTarget,
      };
    }

    case "CLEAR_TURN_ERROR": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const current = state.turnsByTarget.get(targetKey);
      if (!current || current.error === null) {
        return state;
      }
      const nextTurns = new Map(state.turnsByTarget);
      nextTurns.set(targetKey, { ...current, error: null });
      return {
        ...state,
        turnsByTarget: nextTurns,
      };
    }

    case "ENQUEUE_PROMPT": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const existing = state.queuesByTarget.get(targetKey) ?? [];
      if (existing.length >= MAX_QUEUED_PROMPTS) {
        return state;
      }
      const nextQueues = new Map(state.queuesByTarget);
      nextQueues.set(targetKey, [...existing, action.prompt]);
      return {
        ...state,
        queuesByTarget: nextQueues,
      };
    }

    case "REMOVE_QUEUED_PROMPT": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const existing = state.queuesByTarget.get(targetKey) ?? [];
      const nextQueues = new Map(state.queuesByTarget);
      nextQueues.set(
        targetKey,
        existing.filter((item) => item.id !== action.promptId),
      );
      return {
        ...state,
        queuesByTarget: nextQueues,
      };
    }

    case "UPDATE_QUEUED_PROMPT": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const existing = state.queuesByTarget.get(targetKey) ?? [];
      const nextQueues = new Map(state.queuesByTarget);
      nextQueues.set(
        targetKey,
        existing.map((item) =>
          item.id === action.promptId
            ? { ...item, content: action.content }
            : item,
        ),
      );
      return {
        ...state,
        queuesByTarget: nextQueues,
      };
    }

    case "SHIFT_QUEUED_PROMPT": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const existing = state.queuesByTarget.get(targetKey) ?? [];
      const nextQueues = new Map(state.queuesByTarget);
      nextQueues.set(
        targetKey,
        existing.filter((item) => item.id !== action.promptId),
      );
      return {
        ...state,
        queuesByTarget: nextQueues,
      };
    }

    case "CLEAR_QUEUE": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      const existing = state.queuesByTarget.get(targetKey);
      if (!existing || existing.length === 0) {
        return state;
      }
      const nextQueues = new Map(state.queuesByTarget);
      nextQueues.delete(targetKey);
      return {
        ...state,
        queuesByTarget: nextQueues,
      };
    }

    case "SET_DRAWER_TARGET":
      return { ...state, drawerTarget: action.target };

    case "SET_FOLLOW_ROOM":
      return { ...state, followRoom: action.followRoom };

    case "SET_CHAT_SELECTION":
      return { ...state, chatSelection: action.selection };

    case "BUMP_REVISION": {
      const targetKey = canonicalTargetKey(action.targetKey);
      if (!targetKey) {
        return state;
      }
      return {
        ...state,
        revisionByTarget: withRevisionBump(state.revisionByTarget, targetKey),
      };
    }

    default:
      return state;
  }
}
