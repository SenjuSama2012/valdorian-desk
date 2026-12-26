import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "@/desk/previewAdapter";
import type { AgentStreamPayload, AgentSummary } from "@/desk";
import { createCouncilStore, MAX_COUNCIL_HISTORY } from "./councilStore";

function makeAgent(id: number, name: string): AgentSummary {
  return {
    id,
    name,
    role: "assistant",
    endpoint: "http://127.0.0.1:8642",
    port: 8642,
    model: "test-model",
    profile: null,
    env_path: null,
    last_active: null,
    hermes_session_id: null,
    prompt_tokens: 0,
    completion_tokens: 0,
    reasoning_effort: null,
    position: id,
  };
}

describe("CouncilStore", () => {
  test("StrictMode activate -> dispose -> activate keeps useSyncExternalStore listeners alive", () => {
    const desk = createPreviewDeskClient();
    const store = createCouncilStore(desk);
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });

    store.activate();
    expect(store.isActive()).toBe(true);
    store.setPrompt("first");
    expect(notifications).toBe(1);

    // Simulate React StrictMode cleanup -> remount
    store.dispose();
    expect(store.isActive()).toBe(false);
    store.activate();
    expect(store.isActive()).toBe(true);

    store.setPrompt("second");
    expect(notifications).toBe(2);
    expect(store.getSnapshot().prompt).toBe("second");

    unsub();
  });

  test("clearForLock cancels active turn IDs, resets state, and drops late pre-lock stream events", async () => {
    const desk = createPreviewDeskClient();
    const cancelledTurns: string[] = [];
    const deferredResolvers: Array<() => void> = [];
    const capturedHandlers: Array<(ev: AgentStreamPayload) => void> = [];

    desk.cancelAgentTurn = async (turnId: string) => {
      cancelledTurns.push(turnId);
    };
    desk.streamCouncilTurn = async (_turnId, _sessionId, _agentId, _lens, _prompt, onEvent) => {
      capturedHandlers.push(onEvent);
      await new Promise<void>((resolve) => {
        deferredResolvers.push(resolve);
      });
    };

    const store = createCouncilStore(desk);
    store.activate();
    const agents = [makeAgent(1, "Alpha"), makeAgent(2, "Beta")];
    store.ensureSeatsFromAgents(agents);
    store.setPrompt("Top secret decision");

    const runPromise = store.runCouncil(agents);
    expect(capturedHandlers.length).toBe(2);

    // Lock mid-stream
    store.clearForLock();
    expect(cancelledTurns.length).toBe(2);
    expect(store.getSnapshot().prompt).toBe("");
    expect(store.getSnapshot().lastPrompt).toBe("");
    expect(store.getSnapshot().recentRuns).toEqual([]);
    expect(Object.keys(store.getSnapshot().seatStates)).toEqual([]);

    // Late stream event from pre-lock run must be ignored
    capturedHandlers[0]?.({
      turn_id: "stale",
      kind: "delta",
      text: "LEAKED DATA",
      prompt_tokens: 1,
      completion_tokens: 1,
      stopped: false,
    });
    expect(Object.keys(store.getSnapshot().seatStates)).toEqual([]);

    for (const resolve of deferredResolvers) {
      resolve();
    }
    await runPromise;
    expect(store.getSnapshot().recentRuns).toEqual([]);
  });

  test("caps recentRuns history at 10 newest-first and restores prior runs via loadHistoryRun", async () => {
    const desk = createPreviewDeskClient();
    desk.streamCouncilTurn = async (turnId, _sessionId, _agentId, lens, _prompt, onEvent) => {
      onEvent({
        turn_id: turnId,
        kind: "delta",
        text: `Response for ${lens}`,
        prompt_tokens: 10,
        completion_tokens: 20,
        stopped: false,
      });
      onEvent({
        turn_id: turnId,
        kind: "done",
        text: "",
        prompt_tokens: 10,
        completion_tokens: 20,
        stopped: false,
      });
    };

    const store = createCouncilStore(desk);
    store.activate();
    const agents = [makeAgent(1, "Alpha"), makeAgent(2, "Beta")];
    store.ensureSeatsFromAgents(agents);

    for (let i = 1; i <= 12; i += 1) {
      store.setPrompt(`Prompt ${i}`);
      await store.runCouncil(agents);
    }

    const runs = store.getSnapshot().recentRuns;
    expect(runs.length).toBe(MAX_COUNCIL_HISTORY);
    expect(runs[0]?.prompt).toBe("Prompt 12");
    expect(runs[9]?.prompt).toBe("Prompt 3");

    const older = runs[5];
    expect(older).toBeDefined();
    if (older) {
      expect(store.loadHistoryRun(older.id)).toBe(true);
      expect(store.getSnapshot().prompt).toBe(older.prompt);
      expect(store.getSnapshot().lastPrompt).toBe(older.prompt);
    }
  });
});
