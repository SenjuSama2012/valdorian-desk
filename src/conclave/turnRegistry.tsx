import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import { useDeskToast } from "@/components/ui/toast";
import {
  desk,
  deskBridge,
  errorMessage,
  type AgentMessage,
  type AgentStreamPayload,
  type RoomSayResult,
  type ScopedMessage,
  type ScopeType,
} from "@/desk";
import {
  INITIAL_TURN_REGISTRY_STATE,
  parseTargetKey,
  turnRegistryReducer,
  type ActiveTurnState,
  type ChatSelection,
  type DrawerTarget,
  type QueuedPrompt,
} from "./turnRegistryReducer";

export type { ActiveTurnState, ChatSelection, DrawerTarget, QueuedPrompt };

type DispatchTemplate =
  | {
      kind: "drawer";
      threadId: number;
      label: string;
      speaker: string;
      midnight?: { optIn: boolean; offsetEastSeconds: number };
      contextPrefix?: string | null;
    }
  | {
      kind: "agent";
      agentId: number;
      label: string;
      speaker: string;
    }
  | {
      kind: "room";
      roomId: number;
      label: string;
      speaker: string;
    };

type TurnRegistryContextValue = {
  turnsByTarget: Record<string, ActiveTurnState>;
  queuesByTarget: Record<string, QueuedPrompt[]>;
  revisionByTarget: Record<string, number>;
  activeTurns: ActiveTurnState[];
  pendingApprovalCount: number;
  runningTurnCount: number;
  drawerTarget: DrawerTarget | null;
  followRoom: boolean;
  chatSelection: ChatSelection | null;
  setDrawerTarget: (target: DrawerTarget | null) => void;
  setFollowRoom: (follow: boolean) => void;
  setChatSelection: (selection: ChatSelection | null) => void;
  clearTurnError: (targetKey: string) => void;
  bumpRevision: (targetKey: string) => void;
  focusTarget: (targetKey: string) => void;
  enqueuePrompt: (targetKey: string, content: string, payload?: string) => boolean;
  removeQueuedPrompt: (targetKey: string, promptId: string) => void;
  updateQueuedPrompt: (targetKey: string, promptId: string, content: string) => void;
  dispatchScopedTurn: (args: {
    threadId: number;
    content: string;
    label: string;
    speaker: string;
    midnight?: { optIn: boolean; offsetEastSeconds: number };
    contextPrefix?: string | null;
    skipUserAppend?: boolean;
  }) => Promise<ScopedMessage[] | null>;
  dispatchAgentChat: (args: {
    agentId: number;
    content: string;
    label: string;
    speaker: string;
    skipUserAppend?: boolean;
  }) => Promise<AgentMessage[] | null>;
  dispatchRoomSay: (args: {
    roomId: number;
    content: string;
    label: string;
    speaker: string;
    agentIds: number[] | null;
    fromAgentId: number | null;
    skipUserAppend?: boolean;
  }) => Promise<RoomSayResult | null>;
  cancelTurn: (targetKey: string) => Promise<void>;
  respondApproval: (targetKey: string, decision: "once" | "deny") => Promise<void>;
};

const TurnRegistryContext = createContext<TurnRegistryContextValue | null>(null);

function makeTurnId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

function isAgentStreamPayload(value: unknown): value is AgentStreamPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    "turn_id" in value &&
    typeof value.turn_id === "string" &&
    "kind" in value &&
    typeof value.kind === "string"
  );
}

function toScopeType(raw: string): ScopeType {
  switch (raw) {
    case "card":
    case "board":
    case "focus":
    case "draft":
    case "book":
    case "calendar":
      return raw;
    default:
      return "home";
  }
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
  const navigate = useNavigate();
  const { pushToast, dismissToast } = useDeskToast();
  const [state, dispatch] = useReducer(turnRegistryReducer, INITIAL_TURN_REGISTRY_STATE);

  const stateRef = useRef(state);
  stateRef.current = state;
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const templatesRef = useRef<Map<string, DispatchTemplate>>(new Map());
  const approvalToastIdsRef = useRef<Map<string, string>>(new Map());
  const lastSeqByTurnRef = useRef<Map<string, number>>(new Map());
  const handleStreamPayloadRef = useRef<(payload: AgentStreamPayload) => void>(() => undefined);
  const onChannelEvent = useCallback((payload: AgentStreamPayload) => {
    handleStreamPayloadRef.current(payload);
  }, []);

  const dismissApprovalToast = useCallback(
    (targetKey: string) => {
      const toastId = approvalToastIdsRef.current.get(targetKey);
      if (toastId) {
        dismissToast(toastId);
        approvalToastIdsRef.current.delete(targetKey);
      }
    },
    [dismissToast],
  );

  const focusTarget = useCallback(
    (targetKey: string) => {
      const parsed = parseTargetKey(targetKey);
      if (!parsed) {
        return;
      }
      if (parsed.kind === "drawer") {
        // Pin drawer onto the focused thread even if Follow Room was active.
        dispatch({ type: "SET_FOLLOW_ROOM", followRoom: false });
        void desk
          .scopedThread(parsed.id)
          .then((thread) => {
            const scopeType = toScopeType(thread.scope_type);
            dispatch({
              type: "SET_DRAWER_TARGET",
              target: {
                scopeType,
                scopeId: thread.scope_id,
                roomTitle: thread.scope_type,
                agentId: thread.agent_id,
                threadId: thread.id,
              },
            });
            onOpenDrawer();
          })
          .catch(() => {
            onOpenDrawer();
          });
        return;
      }
      dispatch({
        type: "SET_CHAT_SELECTION",
        selection: { kind: parsed.kind, id: parsed.id },
      });
      void navigate("/chat");
    },
    [navigate, onOpenDrawer],
  );

  const dispatchScopedTurn = useCallback(
    async (args: {
      threadId: number;
      content: string;
      label: string;
      speaker: string;
      midnight?: { optIn: boolean; offsetEastSeconds: number };
      contextPrefix?: string | null;
      skipUserAppend?: boolean;
    }): Promise<ScopedMessage[] | null> => {
      const targetKey = `drawer:${args.threadId}`;
      const turnId = makeTurnId("drawer");
      templatesRef.current.set(targetKey, {
        kind: "drawer",
        threadId: args.threadId,
        label: args.label,
        speaker: args.speaker,
        midnight: args.midnight,
        contextPrefix: args.contextPrefix,
      });
      dispatch({
        type: "START_TURN",
        turnId,
        targetKey,
        label: args.label,
        speaker: args.speaker,
        startedAt: Date.now(),
      });
      try {
        const lines = await desk.streamScopedTurn(
          args.threadId,
          args.content,
          turnId,
          onChannelEvent,
          args.midnight,
          { skipUserAppend: args.skipUserAppend },
        );
        dismissApprovalToast(targetKey);
        dispatch({ type: "FINISH_TURN", targetKey, turnId });
        return lines;
      } catch (err: unknown) {
        dismissApprovalToast(targetKey);
        dispatch({
          type: "MARK_TURN_ERROR",
          targetKey,
          turnId,
          message: errorMessage(err),
        });
        return null;
      }
    },
    [dismissApprovalToast, onChannelEvent],
  );

  const dispatchAgentChat = useCallback(
    async (args: {
      agentId: number;
      content: string;
      label: string;
      speaker: string;
      skipUserAppend?: boolean;
    }): Promise<AgentMessage[] | null> => {
      const targetKey = `agent:${args.agentId}`;
      const turnId = makeTurnId("agent");
      templatesRef.current.set(targetKey, {
        kind: "agent",
        agentId: args.agentId,
        label: args.label,
        speaker: args.speaker,
      });
      dispatch({
        type: "START_TURN",
        turnId,
        targetKey,
        label: args.label,
        speaker: args.speaker,
        startedAt: Date.now(),
      });
      try {
        const lines = await desk.streamAgentChat(
          args.agentId,
          args.content,
          turnId,
          onChannelEvent,
          {
            skipUserAppend: args.skipUserAppend,
          },
        );
        dismissApprovalToast(targetKey);
        dispatch({ type: "FINISH_TURN", targetKey, turnId });
        return lines;
      } catch (err: unknown) {
        dismissApprovalToast(targetKey);
        dispatch({
          type: "MARK_TURN_ERROR",
          targetKey,
          turnId,
          message: errorMessage(err),
        });
        return null;
      }
    },
    [dismissApprovalToast, onChannelEvent],
  );

  const dispatchRoomSay = useCallback(
    async (args: {
      roomId: number;
      content: string;
      label: string;
      speaker: string;
      agentIds: number[] | null;
      fromAgentId: number | null;
      skipUserAppend?: boolean;
    }): Promise<RoomSayResult | null> => {
      const targetKey = `room:${args.roomId}`;
      const turnId = makeTurnId("room");
      templatesRef.current.set(targetKey, {
        kind: "room",
        roomId: args.roomId,
        label: args.label,
        speaker: args.speaker,
      });
      dispatch({
        type: "START_TURN",
        turnId,
        targetKey,
        label: args.label,
        speaker: args.speaker,
        startedAt: Date.now(),
      });
      try {
        const result = await desk.roomSay({
          roomId: args.roomId,
          content: args.content,
          agentIds: args.agentIds,
          fromAgentId: args.fromAgentId,
          turnId,
          onEvent: onChannelEvent,
          skipUserAppend: args.skipUserAppend,
        });
        dismissApprovalToast(targetKey);
        dispatch({ type: "FINISH_TURN", targetKey, turnId });
        return result;
      } catch (err: unknown) {
        dismissApprovalToast(targetKey);
        dispatch({
          type: "MARK_TURN_ERROR",
          targetKey,
          turnId,
          message: errorMessage(err),
        });
        return null;
      }
    },
    [dismissApprovalToast, onChannelEvent],
  );

  const dispatchNextQueued = useCallback(
    (targetKey: string) => {
      const queue = stateRef.current.queuesByTarget[targetKey] ?? [];
      const next = queue[0];
      if (!next) {
        return;
      }
      const template = templatesRef.current.get(targetKey);
      if (!template) {
        return;
      }
      dispatch({ type: "SHIFT_QUEUED_PROMPT", targetKey, promptId: next.id });
      const body =
        next.payload && next.payload.trim().length > 0
          ? next.payload
          : template.kind === "drawer" && template.contextPrefix
            ? `${template.contextPrefix}\n\n${next.content}`
            : next.content;
      if (template.kind === "drawer") {
        void dispatchScopedTurn({
          threadId: template.threadId,
          content: body,
          label: template.label,
          speaker: template.speaker,
          midnight: template.midnight,
          contextPrefix: template.contextPrefix,
        });
      } else if (template.kind === "agent") {
        void dispatchAgentChat({
          agentId: template.agentId,
          content: body,
          label: template.label,
          speaker: template.speaker,
        });
      } else {
        void dispatchRoomSay({
          roomId: template.roomId,
          content: body,
          label: template.label,
          speaker: template.speaker,
          agentIds: null,
          fromAgentId: null,
        });
      }
    },
    [dispatchAgentChat, dispatchRoomSay, dispatchScopedTurn],
  );

  const handleStreamPayload = useCallback(
    (payload: AgentStreamPayload) => {
      if (typeof payload.seq === "number" && Number.isFinite(payload.seq)) {
        const prev = lastSeqByTurnRef.current.get(payload.turn_id) ?? 0;
        if (payload.seq <= prev) {
          return;
        }
        lastSeqByTurnRef.current.set(payload.turn_id, payload.seq);
      }
      if (payload.kind === "done" || payload.kind === "error") {
        lastSeqByTurnRef.current.delete(payload.turn_id);
      }
      const targetKey =
        payload.target_key && payload.target_key.trim().length > 0
          ? payload.target_key
          : Object.values(stateRef.current.turnsByTarget).find(
              (t) => t.turnId === payload.turn_id,
            )?.targetKey ?? "";

      dispatch({ type: "STREAM_EVENT", payload });

      if (!targetKey) {
        return;
      }
      const parsed = parseTargetKey(targetKey);
      const activeChat = stateRef.current.chatSelection;
      const isVisible =
        parsed?.kind === "drawer"
          ? drawerOpenRef.current && stateRef.current.drawerTarget?.threadId === parsed.id
          : pathnameRef.current === "/chat" &&
            parsed !== null &&
            activeChat !== null &&
            activeChat.kind === parsed.kind &&
            activeChat.id === parsed.id;

      if (payload.kind === "approval_request" && payload.approval) {
        if (!isVisible) {
          dismissApprovalToast(targetKey);
          const agentName = payload.approval.agent_name || "Hermes";
          const toastId = pushToast(`${agentName} needs approval`, "warning", {
            persistent: true,
            actionLabel: "Review →",
            onAction: () => focusTarget(targetKey),
          });
          approvalToastIdsRef.current.set(targetKey, toastId);
        }
        return;
      }

      if (
        payload.kind === "approval_resolved" ||
        payload.kind === "step_done" ||
        payload.kind === "error"
      ) {
        dismissApprovalToast(targetKey);
        return;
      }

      if (payload.kind === "done") {
        dismissApprovalToast(targetKey);
        const turn = stateRef.current.turnsByTarget[targetKey];
        if (!isVisible && payload.stopped !== true) {
          const who = turn?.speaker || payload.agent_name || "Agent";
          pushToast(`${who} replied`, "success", {
            actionLabel: "Open →",
            onAction: () => focusTarget(targetKey),
          });
        }
        if (payload.stopped !== true) {
          // Defer queue auto-dispatch one microtask so reducer revision state settles cleanly.
          queueMicrotask(() => dispatchNextQueued(targetKey));
        }
      }
    },
    [dismissApprovalToast, dispatchNextQueued, focusTarget, pushToast],
  );

  handleStreamPayloadRef.current = handleStreamPayload;

  // Re-hydrate any still-running turns or pending Approval Cards on mount / after App Lock unlock.
  useEffect(() => {
    let cancelled = false;
    void desk
      .listActiveTurns()
      .then((snapshots) => {
        if (!cancelled && snapshots.length > 0) {
          dispatch({ type: "HYDRATE_SNAPSHOTS", snapshots });
        }
      })
      .catch(() => {
        // Ignore if locked or unavailable during initial boot.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sole consumer of desk://agent-stream (Tauri) + desk:preview-agent-stream (browser preview).
  // Subscribes once on mount via handleStreamPayloadRef so room navigation / drawer toggles never
  // churn the Tauri listener and drop terminal `done` / `error` events.
  useEffect(() => {
    let cancelled = false;
    let unlistenTauri: (() => void) | null = null;

    if (deskBridge()) {
      void import("@tauri-apps/api/event")
        .then(({ listen }) =>
          listen<AgentStreamPayload>("desk://agent-stream", (event) => {
            if (!cancelled && isAgentStreamPayload(event.payload)) {
              handleStreamPayloadRef.current(event.payload);
            }
          }),
        )
        .then((unlisten) => {
          if (cancelled) {
            unlisten();
          } else {
            unlistenTauri = unlisten;
          }
        })
        .catch((err: unknown) => {
          void desk.logFrontendError(
            "ERROR",
            "turn_registry",
            `desk://agent-stream listener failed: ${errorMessage(err)}`,
          );
        });
    }

    const onPreviewEvent = (event: Event) => {
      if (cancelled || !(event instanceof CustomEvent)) {
        return;
      }
      if (isAgentStreamPayload(event.detail)) {
        handleStreamPayloadRef.current(event.detail);
      }
    };
    window.addEventListener("desk:preview-agent-stream", onPreviewEvent);

    return () => {
      cancelled = true;
      if (unlistenTauri) {
        unlistenTauri();
      }
      window.removeEventListener("desk:preview-agent-stream", onPreviewEvent);
    };
  }, []);

  const cancelTurn = useCallback(
    async (targetKey: string) => {
      const active = stateRef.current.turnsByTarget[targetKey];
      if (!active || !active.busy) {
        return;
      }
      const { turnId } = active;
      dismissApprovalToast(targetKey);
      dispatch({ type: "MARK_STOPPING", targetKey, turnId });
      try {
        await desk.cancelAgentTurn(turnId);
      } catch (err: unknown) {
        pushToast(errorMessage(err), "error");
      }
      // Reconcile against the host registry so a turn whose `done` event was missed or already
      // exited on the backend can never stay stuck spinning in the UI.
      try {
        const running = await desk.listActiveTurns();
        if (!running.some((item) => item.turn_id === turnId)) {
          dispatch({ type: "FINISH_TURN", targetKey, turnId });
        }
      } catch {
        // Ignore if locked or unavailable.
      }
    },
    [dismissApprovalToast, pushToast],
  );

  const respondApproval = useCallback(
    async (targetKey: string, decision: "once" | "deny") => {
      const active = stateRef.current.turnsByTarget[targetKey];
      const approval = active?.pendingApproval;
      if (!active || !approval) {
        throw new Error("No pending approval for this conversation.");
      }
      const res = await desk.hermesRespondApproval(
        active.turnId,
        approval.run_id,
        approval.approval_id,
        decision,
      );
      dismissApprovalToast(targetKey);
      if (res.status === "expired" && res.message) {
        pushToast(res.message, "warning");
      }
    },
    [dismissApprovalToast, pushToast],
  );

  const enqueuePrompt = useCallback(
    (targetKey: string, content: string, payload?: string): boolean => {
      const clean = content.trim();
      if (clean.length === 0) {
        return false;
      }
      const existing = stateRef.current.queuesByTarget[targetKey] ?? [];
      if (existing.length >= 10) {
        pushToast("Follow-up queue is full (max 10 messages).", "warning");
        return false;
      }
      dispatch({
        type: "ENQUEUE_PROMPT",
        targetKey,
        prompt: {
          id: makeTurnId("q"),
          content: clean,
          payload,
        },
      });
      return true;
    },
    [pushToast],
  );

  const removeQueuedPrompt = useCallback((targetKey: string, promptId: string) => {
    dispatch({ type: "REMOVE_QUEUED_PROMPT", targetKey, promptId });
  }, []);

  const updateQueuedPrompt = useCallback(
    (targetKey: string, promptId: string, content: string) => {
      dispatch({ type: "UPDATE_QUEUED_PROMPT", targetKey, promptId, content });
    },
    [],
  );

  const setDrawerTarget = useCallback((target: DrawerTarget | null) => {
    dispatch({ type: "SET_DRAWER_TARGET", target });
  }, []);

  const setFollowRoom = useCallback((followRoom: boolean) => {
    dispatch({ type: "SET_FOLLOW_ROOM", followRoom });
  }, []);

  const setChatSelection = useCallback((selection: ChatSelection | null) => {
    dispatch({ type: "SET_CHAT_SELECTION", selection });
  }, []);

  const clearTurnError = useCallback((targetKey: string) => {
    dispatch({ type: "CLEAR_TURN_ERROR", targetKey });
  }, []);

  const bumpRevision = useCallback((targetKey: string) => {
    dispatch({ type: "BUMP_REVISION", targetKey });
  }, []);

  const activeTurns = useMemo(
    () => Object.values(state.turnsByTarget).filter((turn) => turn.busy),
    [state.turnsByTarget],
  );
  const pendingApprovalCount = useMemo(
    () => activeTurns.filter((turn) => turn.pendingApproval !== null).length,
    [activeTurns],
  );
  const runningTurnCount = activeTurns.length;

  const value = useMemo<TurnRegistryContextValue>(
    () => ({
      turnsByTarget: state.turnsByTarget,
      queuesByTarget: state.queuesByTarget,
      revisionByTarget: state.revisionByTarget,
      activeTurns,
      pendingApprovalCount,
      runningTurnCount,
      drawerTarget: state.drawerTarget,
      followRoom: state.followRoom,
      chatSelection: state.chatSelection,
      setDrawerTarget,
      setFollowRoom,
      setChatSelection,
      clearTurnError,
      bumpRevision,
      focusTarget,
      enqueuePrompt,
      removeQueuedPrompt,
      updateQueuedPrompt,
      dispatchScopedTurn,
      dispatchAgentChat,
      dispatchRoomSay,
      cancelTurn,
      respondApproval,
    }),
    [
      activeTurns,
      bumpRevision,
      cancelTurn,
      clearTurnError,
      setChatSelection,
      dispatchAgentChat,
      dispatchRoomSay,
      dispatchScopedTurn,
      enqueuePrompt,
      focusTarget,
      pendingApprovalCount,
      removeQueuedPrompt,
      respondApproval,
      runningTurnCount,
      setDrawerTarget,
      setFollowRoom,
      state.drawerTarget,
      state.followRoom,
      state.chatSelection,
      state.queuesByTarget,
      state.revisionByTarget,
      state.turnsByTarget,
      updateQueuedPrompt,
    ],
  );

  return <TurnRegistryContext.Provider value={value}>{children}</TurnRegistryContext.Provider>;
}

export function useTurnRegistry(): TurnRegistryContextValue {
  const ctx = useContext(TurnRegistryContext);
  if (!ctx) {
    throw new Error("TurnRegistryProvider is missing");
  }
  return ctx;
}
