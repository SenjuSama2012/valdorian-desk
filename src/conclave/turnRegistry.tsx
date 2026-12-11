import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import { useDeskToast } from "@/components/ui/toast";
import { useDesk, type ApprovalDecisionResult, type ScopeType } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  buildDrawerContent,
  formatTargetKey,
  TurnEngine,
  type ActiveTurnState,
  type ChatSelection,
  type DrawerTarget,
  type QueuedPrompt,
  type TurnDispatchRequest,
  type TurnDispatchResult,
  type TurnEnginePort,
  type TurnTarget,
} from "./turnEngine";

export type {
  ActiveTurnState,
  ChatSelection,
  DrawerTarget,
  QueuedPrompt,
  TurnDispatchRequest,
  TurnDispatchResult,
  TurnTarget,
};

function toScopeType(raw: string): ScopeType {
  switch (raw) {
    case "home":
    case "focus":
    case "board":
    case "card":
    case "calendar":
    case "book":
    case "draft":
      return raw;
    default:
      return "home";
  }
}

const TurnEngineContext = createContext<TurnEngine | null>(null);

function useEngine(): TurnEngine {
  const engine = useContext(TurnEngineContext);
  if (!engine) {
    throw new Error("TurnRegistryProvider is missing");
  }
  return engine;
}

export function TurnRegistryProvider({
  drawerOpen,
  pathname,
  onOpenDrawer,
  children,
}: {
  drawerOpen: boolean;
  pathname: string;
  onOpenDrawer: () => void;
  children: ReactNode;
}) {
  const desk = useDesk();
  const navigate = useNavigate();
  const { pushToast, dismissToast } = useDeskToast();

  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const onOpenDrawerRef = useRef(onOpenDrawer);
  onOpenDrawerRef.current = onOpenDrawer;

  const engineRef = useRef<TurnEngine | null>(null);
  if (!engineRef.current) {
    const port: TurnEnginePort = {
      streamTurn: async (target, turnId, request, onChannelEvent) => {
        if (request.kind === "drawer" && target.kind === "drawer") {
          const content = buildDrawerContent(request.text, request.contextPrefix);
          await desk.streamScopedTurn(
            target.id,
            content,
            turnId,
            onChannelEvent,
            undefined,
            { skipUserAppend: request.skipUserAppend ?? false },
          );
          return { ok: true };
        }
        if (request.kind === "agent" && target.kind === "agent") {
          await desk.streamAgentChat(
            target.id,
            request.text,
            turnId,
            onChannelEvent,
            { skipUserAppend: request.skipUserAppend ?? false },
          );
          return { ok: true };
        }
        if (request.kind === "room" && target.kind === "room") {
          const outcome = await desk.roomSay({
            roomId: target.id,
            content: request.text,
            agentIds: request.agentIds,
            fromAgentId: request.fromAgentId ?? null,
            turnId,
            onEvent: onChannelEvent,
            skipUserAppend: request.skipUserAppend ?? false,
          });
          if (outcome.error) {
            return {
              ok: false,
              failedAgentId: outcome.failed_agent_id,
              error: sanitizeDiagnosticsText(outcome.error),
            };
          }
          return { ok: true };
        }
        return { ok: false, error: "Mismatched turn target and dispatch request." };
      },
      cancelTurn: (turnId) => desk.cancelAgentTurn(turnId),
      respondApproval: (turnId, runId, approvalId, decision) =>
        desk.hermesRespondApproval(turnId, runId, approvalId, decision),
      listActiveTurns: () => desk.listActiveTurns(),
      subscribeStream: (handler) => desk.subscribe("agent-stream", handler),
      logError: (scope, message) => {
        void desk
          .logFrontendError("ERROR", scope, sanitizeDiagnosticsText(message), null)
          .catch(() => undefined);
      },
      pushToast: (toast) =>
        pushToast(toast.text, toast.tone ?? "info", {
          persistent: toast.sticky,
          actionLabel: toast.actionLabel,
          onAction: toast.onAction,
        }),
      dismissToast: (id) => dismissToast(id),
      isTargetVisible: (target) => {
        const state = engineRef.current?.getState();
        if (!state) {
          return false;
        }
        if (target.kind === "drawer") {
          return drawerOpenRef.current && state.drawerTarget?.threadId === target.id;
        }
        if (!pathnameRef.current.startsWith("/chat")) {
          return false;
        }
        if (target.kind === "agent") {
          return state.chatSelection?.kind === "agent" && state.chatSelection.id === target.id;
        }
        return state.chatSelection?.kind === "room" && state.chatSelection.id === target.id;
      },
      focusTarget: (target) => {
        const engine = engineRef.current;
        if (!engine) {
          return;
        }
        if (target.kind === "drawer") {
          engine.setFollowRoom(false);
          void desk
            .scopedThread(target.id)
            .then((thread) => {
              engine.setDrawerTarget({
                scopeType: toScopeType(thread.scope_type),
                scopeId: thread.scope_id,
                roomTitle: thread.scope_type,
                agentId: thread.agent_id,
                threadId: thread.id,
              });
              onOpenDrawerRef.current();
            })
            .catch(() => {
              onOpenDrawerRef.current();
            });
          return;
        }
        if (target.kind === "agent") {
          engine.setChatSelection({ kind: "agent", id: target.id });
          void navigate("/chat");
          return;
        }
        engine.setChatSelection({ kind: "room", id: target.id });
        void navigate("/chat");
      },
    };
    engineRef.current = new TurnEngine(port);
  }

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    return engine.start();
  }, []);

  return (
    <TurnEngineContext.Provider value={engineRef.current}>
      {children}
    </TurnEngineContext.Provider>
  );
}

const EMPTY_QUEUE: QueuedPrompt[] = [];

export function useTurnTarget(target: TurnTarget | null): {
  turn: ActiveTurnState | null;
  queue: QueuedPrompt[];
  revision: number;
  send: (request: TurnDispatchRequest) => Promise<TurnDispatchResult>;
  enqueue: (content: string, contextPrefix?: string | null) => boolean;
  removeQueuedPrompt: (promptId: string) => void;
  updateQueuedPrompt: (promptId: string, content: string) => void;
  clearQueue: () => void;
  cancel: () => Promise<void>;
  respondApproval: (
    runId: string,
    approvalId: string,
    decision: "once" | "deny",
  ) => Promise<ApprovalDecisionResult | null>;
  clearError: () => void;
  bumpRevision: () => void;
} {
  const engine = useEngine();
  const state = useSyncExternalStore(
    useCallback((cb) => engine.subscribe(cb), [engine]),
    () => engine.getState(),
  );

  const key = target ? formatTargetKey(target) : null;
  const turn = key ? (state.turnsByTarget.get(key) ?? null) : null;
  const queue = key ? (state.queuesByTarget.get(key) ?? EMPTY_QUEUE) : EMPTY_QUEUE;
  const revision = key ? (state.revisionByTarget.get(key) ?? 0) : 0;

  const targetKind = target?.kind ?? null;
  const targetId = target?.id ?? null;
  const targetSessionId = target?.kind === "council" ? target.sessionId : null;
  const stableTarget = useMemo<TurnTarget | null>(() => {
    if (targetKind === null || targetId === null) {
      return null;
    }
    if (targetKind === "council") {
      return targetSessionId !== null
        ? { kind: "council", sessionId: targetSessionId, id: targetId }
        : null;
    }
    return { kind: targetKind, id: targetId };
  }, [targetKind, targetId, targetSessionId]);

  const send = useCallback(
    async (request: TurnDispatchRequest): Promise<TurnDispatchResult> => {
      if (!stableTarget) {
        return { ok: false, error: "No active turn target." };
      }
      return engine.dispatch(stableTarget, request);
    },
    [engine, stableTarget],
  );

  const enqueue = useCallback(
    (content: string, contextPrefix?: string | null) => {
      if (!stableTarget) {
        return false;
      }
      return engine.enqueue(stableTarget, content, contextPrefix);
    },
    [engine, stableTarget],
  );

  const removeQueuedPrompt = useCallback(
    (promptId: string) => {
      if (stableTarget) {
        engine.removeQueuedPrompt(stableTarget, promptId);
      }
    },
    [engine, stableTarget],
  );

  const updateQueuedPrompt = useCallback(
    (promptId: string, content: string) => {
      if (stableTarget) {
        engine.updateQueuedPrompt(stableTarget, promptId, content);
      }
    },
    [engine, stableTarget],
  );

  const clearQueue = useCallback(() => {
    if (stableTarget) {
      engine.clearQueue(formatTargetKey(stableTarget));
    }
  }, [engine, stableTarget]);

  const cancel = useCallback(async () => {
    if (stableTarget) {
      await engine.cancel(stableTarget);
    }
  }, [engine, stableTarget]);

  const respondApproval = useCallback(
    async (runId: string, approvalId: string, decision: "once" | "deny") => {
      if (!stableTarget) {
        throw new Error("No active turn target.");
      }
      return engine.respondApproval(stableTarget, runId, approvalId, decision);
    },
    [engine, stableTarget],
  );

  const clearError = useCallback(() => {
    if (stableTarget) {
      engine.clearError(stableTarget);
    }
  }, [engine, stableTarget]);

  const bumpRevision = useCallback(() => {
    if (stableTarget) {
      engine.bumpRevision(stableTarget);
    }
  }, [engine, stableTarget]);

  return {
    turn,
    queue,
    revision,
    send,
    enqueue,
    removeQueuedPrompt,
    updateQueuedPrompt,
    clearQueue,
    cancel,
    respondApproval,
    clearError,
    bumpRevision,
  };
}

export function useTurnAlerts(): {
  activeTurns: ActiveTurnState[];
  pendingApprovalCount: number;
  activeCount: number;
  getTargetStatus: (target: TurnTarget) => "approval" | "running" | "idle";
  focusTarget: (target: TurnTarget) => void;
} {
  const engine = useEngine();
  const state = useSyncExternalStore(
    useCallback((cb) => engine.subscribe(cb), [engine]),
    () => engine.getState(),
  );

  const activeTurns = useMemo(
    () => Array.from(state.turnsByTarget.values()).filter((turn) => turn.busy),
    [state.turnsByTarget],
  );
  const pendingApprovalCount = useMemo(
    () => activeTurns.filter((turn) => turn.pendingApproval !== null).length,
    [activeTurns],
  );
  const activeCount = activeTurns.length;

  const getTargetStatus = useCallback(
    (target: TurnTarget) => engine.getTargetStatus(target),
    [engine],
  );
  const focusTarget = useCallback((target: TurnTarget) => engine.focusTarget(target), [engine]);

  return {
    activeTurns,
    pendingApprovalCount,
    activeCount,
    getTargetStatus,
    focusTarget,
  };
}

export function useTurnNavigation(): {
  drawerTarget: DrawerTarget | null;
  setDrawerTarget: (target: DrawerTarget | null) => void;
  followRoom: boolean;
  setFollowRoom: (followRoom: boolean) => void;
  chatSelection: ChatSelection | null;
  setChatSelection: (selection: ChatSelection | null) => void;
} {
  const engine = useEngine();
  const state = useSyncExternalStore(
    useCallback((cb) => engine.subscribe(cb), [engine]),
    () => engine.getState(),
  );

  const setDrawerTarget = useCallback(
    (target: DrawerTarget | null) => engine.setDrawerTarget(target),
    [engine],
  );
  const setFollowRoom = useCallback(
    (followRoom: boolean) => engine.setFollowRoom(followRoom),
    [engine],
  );
  const setChatSelection = useCallback(
    (selection: ChatSelection | null) => engine.setChatSelection(selection),
    [engine],
  );

  return {
    drawerTarget: state.drawerTarget,
    setDrawerTarget,
    followRoom: state.followRoom,
    setFollowRoom,
    chatSelection: state.chatSelection,
    setChatSelection,
  };
}
