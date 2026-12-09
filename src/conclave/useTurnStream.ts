import { useCallback, useEffect, useRef, useState } from "react";
import { desk, errorMessage, type AgentStreamPayload } from "../desk";
import { applyStreamEvent } from "./streamEvent";

export type StreamToolPill = {
  id: number;
  name: string;
};

export type StreamUsage = {
  prompt: number;
  completion: number;
};

export type TurnStreamState = {
  live: string;
  reasoning: string;
  tools: readonly StreamToolPill[];
  usage: StreamUsage | null;
  busy: boolean;
  startedAt: number | null;
  activeTurnId: string | null;
  error: string | null;
};

export const INITIAL_TURN_STREAM_STATE: TurnStreamState = {
  live: "",
  reasoning: "",
  tools: [],
  usage: null,
  busy: false,
  startedAt: null,
  activeTurnId: null,
  error: null,
};

/** Pure reducer for a streamed Hermes turn event, ignoring stale or inactive turn IDs. */
export function reduceTurnStreamEvent(
  state: TurnStreamState,
  payload: AgentStreamPayload,
): TurnStreamState {
  if (!state.busy || state.activeTurnId === null || payload.turn_id !== state.activeTurnId) {
    return state;
  }

  let nextLive = state.live;
  let nextReasoning = state.reasoning;
  let nextTools = state.tools;
  let nextUsage = state.usage;

  applyStreamEvent(payload, {
    onDelta: (text) => {
      nextLive += text;
    },
    onReasoning: (text) => {
      nextReasoning += text;
    },
    onTool: (name) => {
      const nextId = (nextTools[nextTools.length - 1]?.id ?? 0) + 1;
      nextTools = [...nextTools, { id: nextId, name }];
    },
    onUsage: (prompt, completion) => {
      nextUsage = { prompt, completion };
    },
  });

  if (
    nextLive === state.live &&
    nextReasoning === state.reasoning &&
    nextTools === state.tools &&
    nextUsage === state.usage
  ) {
    return state;
  }
  return {
    ...state,
    live: nextLive,
    reasoning: nextReasoning,
    tools: nextTools,
    usage: nextUsage,
  };
}

export type TurnStreamController = TurnStreamState & {
  startTurn: <T>(
    run: (turnId: string, onEvent: (payload: AgentStreamPayload) => void) => Promise<T>,
  ) => Promise<T | null>;
  cancelTurn: () => Promise<void>;
  reset: () => void;
  setError: (message: string | null) => void;
  clearError: () => void;
};

/** Shared Hermes streaming turn state machine used by ChatRoom and AgentDrawer. */
export function useTurnStream(prefix: string): TurnStreamController {
  const [state, setState] = useState<TurnStreamState>(INITIAL_TURN_STREAM_STATE);
  const busyRef = useRef(false);
  const activeTurnRef = useRef<string | null>(null);
  const turnSerialRef = useRef(0);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
    };
  }, []);

  const reset = useCallback(() => {
    generationRef.current += 1;
    busyRef.current = false;
    activeTurnRef.current = null;
    setState(INITIAL_TURN_STREAM_STATE);
  }, []);

  const setError = useCallback((message: string | null) => {
    setState((current) => ({ ...current, error: message }));
  }, []);

  const clearError = useCallback(() => {
    setState((current) => (current.error === null ? current : { ...current, error: null }));
  }, []);

  const startTurn = useCallback(
    async <T,>(
      run: (turnId: string, onEvent: (payload: AgentStreamPayload) => void) => Promise<T>,
    ): Promise<T | null> => {
      if (busyRef.current) {
        return null;
      }
      turnSerialRef.current += 1;
      const turnId = `${prefix}-${Date.now()}-${turnSerialRef.current}`;
      const runGeneration = generationRef.current;
      busyRef.current = true;
      activeTurnRef.current = turnId;
      setState((current) => ({
        ...current,
        live: "",
        reasoning: "",
        tools: [],
        busy: true,
        startedAt: Date.now(),
        activeTurnId: turnId,
        error: null,
      }));

      const onEvent = (payload: AgentStreamPayload) => {
        if (!mountedRef.current || generationRef.current !== runGeneration) {
          return;
        }
        setState((current) => reduceTurnStreamEvent(current, payload));
      };

      try {
        return await run(turnId, onEvent);
      } catch (err: unknown) {
        if (mountedRef.current && generationRef.current === runGeneration) {
          setState((current) => ({ ...current, error: errorMessage(err) }));
        }
        return null;
      } finally {
        if (activeTurnRef.current === turnId) {
          activeTurnRef.current = null;
          busyRef.current = false;
        }
        if (mountedRef.current && generationRef.current === runGeneration) {
          setState((current) => ({
            ...current,
            live: "",
            reasoning: "",
            tools: [],
            busy: false,
            startedAt: null,
            activeTurnId: null,
          }));
        }
      }
    },
    [prefix],
  );

  const cancelTurn = useCallback(async () => {
    const turnId = activeTurnRef.current;
    if (!turnId) {
      return;
    }
    try {
      await desk.cancelAgentTurn(turnId);
    } catch (err: unknown) {
      if (mountedRef.current) {
        setState((current) => ({ ...current, error: errorMessage(err) }));
      }
    }
  }, []);

  return {
    ...state,
    startTurn,
    cancelTurn,
    reset,
    setError,
    clearError,
  };
}
