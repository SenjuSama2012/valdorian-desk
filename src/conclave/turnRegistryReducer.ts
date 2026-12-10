import type {
  ActiveTurnSnapshot,
  AgentStreamPayload,
  ApprovalRequestPayload,
  PersistedToolCall,
  ScopeType,
} from "@/desk";
import { MAX_QUEUED_PROMPTS } from "./composerHelpers";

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
  payload?: string;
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
  turnsByTarget: Record<string, ActiveTurnState>;
  queuesByTarget: Record<string, QueuedPrompt[]>;
  revisionByTarget: Record<string, number>;
  drawerTarget: DrawerTarget | null;
  followRoom: boolean;
  chatSelection: ChatSelection | null;
};

export const INITIAL_TURN_REGISTRY_STATE: TurnRegistryState = {
  turnsByTarget: {},
  queuesByTarget: {},
  revisionByTarget: {},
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
  | { type: "STREAM_EVENT"; payload: AgentStreamPayload }
  | { type: "MARK_STOPPING"; targetKey: string; turnId?: string }
  | { type: "FINISH_TURN"; targetKey: string; turnId: string }
  | { type: "MARK_TURN_ERROR"; targetKey: string; turnId?: string; message: string }
  | { type: "CLEAR_TURN_ERROR"; targetKey: string }
  | { type: "ENQUEUE_PROMPT"; targetKey: string; prompt: QueuedPrompt }
  | { type: "REMOVE_QUEUED_PROMPT"; targetKey: string; promptId: string }
  | { type: "UPDATE_QUEUED_PROMPT"; targetKey: string; promptId: string; content: string }
  | { type: "SHIFT_QUEUED_PROMPT"; targetKey: string; promptId: string }
  | { type: "SET_DRAWER_TARGET"; target: DrawerTarget | null }
  | { type: "SET_FOLLOW_ROOM"; followRoom: boolean }
  | { type: "SET_CHAT_SELECTION"; selection: ChatSelection | null }
  | { type: "BUMP_REVISION"; targetKey: string };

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
    return payload.target_key;
  }
  for (const [key, turn] of Object.entries(state.turnsByTarget)) {
    if (turn.turnId === payload.turn_id) {
      return key;
    }
  }
  return null;
}

export function parseTargetKey(
  targetKey: string,
):
  | { kind: "drawer"; id: number }
  | { kind: "agent"; id: number }
  | { kind: "room"; id: number }
  | null {
  const [prefix, rawId] = targetKey.split(":");
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  if (prefix === "drawer" || prefix === "agent" || prefix === "room") {
    return { kind: prefix, id };
  }
  return null;
}

export function turnRegistryReducer(
  state: TurnRegistryState,
  action: TurnRegistryAction,
): TurnRegistryState {
  switch (action.type) {
    case "START_TURN": {
      const nextTurn: ActiveTurnState = {
        turnId: action.turnId,
        targetKey: action.targetKey,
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
      return {
        ...state,
        turnsByTarget: {
          ...state.turnsByTarget,
          [action.targetKey]: nextTurn,
        },
      };
    }

    case "HYDRATE_SNAPSHOTS": {
      if (action.snapshots.length === 0) {
        return state;
      }
      const nextTurns = { ...state.turnsByTarget };
      for (const snap of action.snapshots) {
        const existing = nextTurns[snap.target_key];
        if (existing && existing.busy && existing.turnId === snap.turn_id) {
          continue;
        }
        nextTurns[snap.target_key] = {
          turnId: snap.turn_id,
          targetKey: snap.target_key,
          label: snap.agent_name || snap.target_key,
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
        };
      }
      return { ...state, turnsByTarget: nextTurns };
    }

    case "STREAM_EVENT": {
      const { payload } = action;
      const targetKey = findTargetKeyForPayload(state, payload);
      if (!targetKey) {
        return state;
      }
      const current = state.turnsByTarget[targetKey];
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
        bumpRevision = true;
      } else if (payload.kind === "error") {
        nextTurn = {
          ...base,
          busy: false,
          live: "",
          reasoning: "",
          tools: [],
          statusText: null,
          pendingApproval: null,
          error: payload.text || "Turn failed.",
        };
        bumpRevision = true;
      }

      const nextRevisions = bumpRevision
        ? {
            ...state.revisionByTarget,
            [targetKey]: (state.revisionByTarget[targetKey] ?? 0) + 1,
          }
        : state.revisionByTarget;

      return {
        ...state,
        turnsByTarget: {
          ...state.turnsByTarget,
          [targetKey]: nextTurn,
        },
        revisionByTarget: nextRevisions,
      };
    }

    case "MARK_STOPPING": {
      const current = state.turnsByTarget[action.targetKey];
      if (!current || !current.busy) {
        return state;
      }
      if (action.turnId && current.turnId !== action.turnId) {
        return state;
      }
      return {
        ...state,
        turnsByTarget: {
          ...state.turnsByTarget,
          [action.targetKey]: {
            ...current,
            statusText: "Stopping…",
            pendingApproval: null,
          },
        },
      };
    }

    case "FINISH_TURN": {
      const current = state.turnsByTarget[action.targetKey];
      if (!current || !current.busy || current.turnId !== action.turnId) {
        return state;
      }
      return {
        ...state,
        turnsByTarget: {
          ...state.turnsByTarget,
          [action.targetKey]: {
            ...current,
            busy: false,
            live: "",
            reasoning: "",
            tools: [],
            statusText: null,
            pendingApproval: null,
          },
        },
        revisionByTarget: {
          ...state.revisionByTarget,
          [action.targetKey]: (state.revisionByTarget[action.targetKey] ?? 0) + 1,
        },
      };
    }

    case "MARK_TURN_ERROR": {
      const current = state.turnsByTarget[action.targetKey];
      if (current && action.turnId && current.turnId !== action.turnId) {
        return state;
      }
      const nextTurn: ActiveTurnState = current
        ? {
            ...current,
            busy: false,
            live: "",
            reasoning: "",
            tools: [],
            statusText: null,
            pendingApproval: null,
            error: action.message,
          }
        : {
            turnId: action.turnId ?? "",
            targetKey: action.targetKey,
            label: action.targetKey,
            speaker: "Agent",
            live: "",
            reasoning: "",
            tools: [],
            statusText: null,
            usage: null,
            pendingApproval: null,
            startedAt: Date.now(),
            busy: false,
            error: action.message,
          };
      return {
        ...state,
        turnsByTarget: {
          ...state.turnsByTarget,
          [action.targetKey]: nextTurn,
        },
        revisionByTarget: {
          ...state.revisionByTarget,
          [action.targetKey]: (state.revisionByTarget[action.targetKey] ?? 0) + 1,
        },
      };
    }

    case "CLEAR_TURN_ERROR": {
      const current = state.turnsByTarget[action.targetKey];
      if (!current || current.error === null) {
        return state;
      }
      return {
        ...state,
        turnsByTarget: {
          ...state.turnsByTarget,
          [action.targetKey]: { ...current, error: null },
        },
      };
    }

    case "ENQUEUE_PROMPT": {
      const existing = state.queuesByTarget[action.targetKey] ?? [];
      if (existing.length >= MAX_QUEUED_PROMPTS) {
        return state;
      }
      return {
        ...state,
        queuesByTarget: {
          ...state.queuesByTarget,
          [action.targetKey]: [...existing, action.prompt],
        },
      };
    }

    case "REMOVE_QUEUED_PROMPT": {
      const existing = state.queuesByTarget[action.targetKey] ?? [];
      return {
        ...state,
        queuesByTarget: {
          ...state.queuesByTarget,
          [action.targetKey]: existing.filter((item) => item.id !== action.promptId),
        },
      };
    }

    case "UPDATE_QUEUED_PROMPT": {
      const existing = state.queuesByTarget[action.targetKey] ?? [];
      return {
        ...state,
        queuesByTarget: {
          ...state.queuesByTarget,
          [action.targetKey]: existing.map((item) =>
            item.id === action.promptId
              ? { ...item, content: action.content, payload: undefined }
              : item,
          ),
        },
      };
    }

    case "SHIFT_QUEUED_PROMPT": {
      const existing = state.queuesByTarget[action.targetKey] ?? [];
      return {
        ...state,
        queuesByTarget: {
          ...state.queuesByTarget,
          [action.targetKey]: existing.filter((item) => item.id !== action.promptId),
        },
      };
    }

    case "SET_DRAWER_TARGET":
      return { ...state, drawerTarget: action.target };

    case "SET_FOLLOW_ROOM":
      return { ...state, followRoom: action.followRoom };

    case "SET_CHAT_SELECTION":
      return { ...state, chatSelection: action.selection };

    case "BUMP_REVISION":
      return {
        ...state,
        revisionByTarget: {
          ...state.revisionByTarget,
          [action.targetKey]: (state.revisionByTarget[action.targetKey] ?? 0) + 1,
        },
      };

    default:
      return state;
  }
}
