import { describe, expect, test } from "bun:test";
import { splitHighlightSegments, splitThinkBlocks } from "./ChatMessageBody";
import {
  INITIAL_PROMPT_HISTORY,
  isNearBottom,
  matchSlashCommands,
  stepPromptHistory,
} from "./conversationModel";
import { parseMarkdownBlocks } from "../markdown/parser";
import {
  INITIAL_TURN_REGISTRY_STATE,
  parseTargetKey,
  turnRegistryReducer,
} from "./turnRegistryReducer";

describe("Phase 5 TurnRegistry reducer", () => {
  test("tracks live delta, reasoning, tool_progress, approval lifecycle, and post-unlock hydration", () => {
    let state = turnRegistryReducer(INITIAL_TURN_REGISTRY_STATE, {
      type: "START_TURN",
      turnId: "turn-1",
      targetKey: "drawer:42",
      label: "Rimuru · Boards",
      speaker: "Rimuru",
      startedAt: 1000,
    });

    expect(state.followRoom).toBe(false);
    expect(state.turnsByTarget.get("drawer:42")?.busy).toBe(true);

    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "turn-1",
        target_key: "drawer:42",
        kind: "reasoning",
        text: "Inspecting compose.yml",
        prompt_tokens: 0,
        completion_tokens: 0,
      },
    });
    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "turn-1",
        target_key: "drawer:42",
        kind: "tool_progress",
        text: "terminal",
        prompt_tokens: 0,
        completion_tokens: 0,
        tool_call: {
          id: "c1",
          name: "terminal",
          status: "running",
          summary: "docker compose ps",
          duration_ms: null,
        },
      },
    });
    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "turn-1",
        target_key: "drawer:42",
        kind: "approval_request",
        text: "",
        prompt_tokens: 0,
        completion_tokens: 0,
        approval: {
          approval_id: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          run_id: "chatcmpl-1",
          agent_name: "Rimuru",
          host_label: "127.0.0.1:8642",
          tool: "terminal",
          risk: "high",
          command: "docker compose up -d",
          description: "Start sync server",
          choices: ["once", "deny"],
          expires_at_ms: 999_999,
        },
      },
    });

    const duringApproval = state.turnsByTarget.get("drawer:42");
    expect(duringApproval?.reasoning).toBe("Inspecting compose.yml");
    expect(duringApproval?.tools).toHaveLength(1);
    expect(duringApproval?.pendingApproval?.approval_id).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");

    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "turn-1",
        target_key: "drawer:42",
        kind: "approval_resolved",
        text: "",
        prompt_tokens: 0,
        completion_tokens: 0,
        approval_id: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        approval_choice: "once",
      },
    });
    expect(state.turnsByTarget.get("drawer:42")?.pendingApproval).toBeNull();

    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "turn-1",
        target_key: "drawer:42",
        kind: "done",
        text: "",
        prompt_tokens: 0,
        completion_tokens: 0,
        stopped: false,
      },
    });
    expect(state.turnsByTarget.get("drawer:42")?.busy).toBe(false);
    expect(state.revisionByTarget.get("drawer:42")).toBe(1);

    // Post-unlock hydration restores active turns & pending approvals on a fresh state.
    const hydrated = turnRegistryReducer(INITIAL_TURN_REGISTRY_STATE, {
      type: "HYDRATE_SNAPSHOTS",
      snapshots: [
        {
          turn_id: "turn-99",
          target_key: "agent:7",
          agent_id: 7,
          agent_name: "Diablo",
          started_at_ms: 2000,
          content: "Working...",
          reasoning: "Checking calendar",
          tool_calls: [],
          pending_approval: {
            approval_id: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            run_id: "chatcmpl-99",
            agent_name: "Diablo",
            host_label: "127.0.0.1:8642",
            tool: "terminal",
            risk: "medium",
            command: "echo hi",
            description: "Echo",
            choices: ["once", "deny"],
            expires_at_ms: 999_999,
          },
        },
      ],
    });
    expect(hydrated.turnsByTarget.get("agent:7")?.busy).toBe(true);
    expect(hydrated.turnsByTarget.get("agent:7")?.pendingApproval?.run_id).toBe("chatcmpl-99");
  });

  test("handles multi-speaker room steps and caps queued follow-ups at 10", () => {
    let state = turnRegistryReducer(INITIAL_TURN_REGISTRY_STATE, {
      type: "START_TURN",
      turnId: "room-turn-1",
      targetKey: "room:3",
      label: "War Room",
      speaker: "Zero-Two",
      startedAt: 1000,
    });
    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "room-turn-1",
        target_key: "room:3",
        agent_name: "Zero-Two",
        kind: "delta",
        text: "First reply",
        prompt_tokens: 0,
        completion_tokens: 0,
      },
    });
    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "room-turn-1",
        target_key: "room:3",
        agent_name: "Zero-Two",
        kind: "step_done",
        text: "",
        prompt_tokens: 0,
        completion_tokens: 0,
      },
    });
    expect(state.turnsByTarget.get("room:3")?.live).toBe("");
    expect(state.revisionByTarget.get("room:3")).toBe(1);

    state = turnRegistryReducer(state, {
      type: "STREAM_EVENT",
      payload: {
        turn_id: "room-turn-1",
        target_key: "room:3",
        agent_name: "Rimuru",
        kind: "speaker_start",
        text: "",
        prompt_tokens: 0,
        completion_tokens: 0,
      },
    });
    expect(state.turnsByTarget.get("room:3")?.speaker).toBe("Rimuru");

    for (let i = 0; i < 12; i += 1) {
      state = turnRegistryReducer(state, {
        type: "ENQUEUE_PROMPT",
        targetKey: "room:3",
        prompt: { id: `q-${i}`, content: `Follow-up ${i}` },
      });
    }
    expect(state.queuesByTarget.get("room:3")).toHaveLength(10);
    expect(parseTargetKey("drawer:12")).toEqual({ kind: "drawer", id: 12 });
    expect(parseTargetKey("invalid")).toBeNull();
  });
});

describe("Phase 5 Markdown callouts, highlight cap, think blocks, slash & recall", () => {
  test("parses GitHub-style callout blocks alongside regular blockquotes", () => {
    const blocks = parseMarkdownBlocks(
      "> [!WARNING]\n> Double-check port 8742.\n\n> Plain quote line",
    );
    expect(blocks[0]).toEqual({
      kind: "callout",
      callout: "WARNING",
      title: undefined,
      body: "Double-check port 8742.",
      lineIndex: 0,
    });
    expect(blocks[1]).toEqual({
      kind: "blockquote",
      lines: ["Plain quote line"],
      lineIndex: 3,
    });
  });

  test("highlights literal case-insensitive matches and enforces the 200-match cap", () => {
    const budget = { remaining: 200 };
    const text = "a".repeat(500);
    const segments = splitHighlightSegments(text, "a", budget);
    const matchedCount = segments.filter((s) => s.matched).length;
    expect(matchedCount).toBe(200);
    expect(budget.remaining).toBe(0);
  });

  test("extracts think blocks linearly and supports smart auto-scroll threshold", () => {
    const res = splitThinkBlocks("<think>step 1</think>Final answer");
    expect(res.thoughts).toEqual(["step 1"]);
    expect(res.answer).toBe("Final answer");
    expect(res.thinkingOpen).toBe(false);

    expect(isNearBottom(1000, 500, 460)).toBe(true); // 40px <= 48px
    expect(isNearBottom(1000, 400, 460)).toBe(false); // 140px > 48px
  });

  test("matches slash commands and recalls user prompts via Up/Down arrows", () => {
    expect(matchSlashCommands("/").map((c) => c.command)).toEqual([
      "/new",
      "/retry",
      "/clear",
      "/status",
      "/skills",
      "/help",
    ]);
    expect(matchSlashCommands("/re").map((c) => c.command)).toEqual(["/retry"]);
    expect(matchSlashCommands("/new extra")).toEqual([]);

    const history = ["first prompt", "second prompt"];
    const up1 = stepPromptHistory("up", "", INITIAL_PROMPT_HISTORY, history);
    expect(up1?.draft).toBe("second prompt");
    if (!up1) {
      throw new Error("expected up1");
    }
    const up2 = stepPromptHistory("up", up1.draft, up1.state, history);
    expect(up2?.draft).toBe("first prompt");
    if (!up2) {
      throw new Error("expected up2");
    }
    const down1 = stepPromptHistory("down", up2.draft, up2.state, history);
    expect(down1?.draft).toBe("second prompt");
    if (!down1) {
      throw new Error("expected down1");
    }
    const down2 = stepPromptHistory("down", down1.draft, down1.state, history);
    expect(down2?.draft).toBe("");
    expect(down2?.state.index).toBe(-1);
  });

  test("MARK_STOPPING updates status immediately and FINISH_TURN settles idempotently", () => {
    let state = turnRegistryReducer(INITIAL_TURN_REGISTRY_STATE, {
      type: "START_TURN",
      turnId: "t-stop-1",
      targetKey: "drawer:42",
      label: "Zero-Two · Home",
      speaker: "Zero-Two",
      startedAt: 1_000,
    });
    state = turnRegistryReducer(state, {
      type: "MARK_STOPPING",
      targetKey: "drawer:42",
      turnId: "t-stop-1",
    });
    expect(state.turnsByTarget.get("drawer:42")?.busy).toBe(true);
    expect(state.turnsByTarget.get("drawer:42")?.statusText).toBe("Stopping…");

    const settled = turnRegistryReducer(state, {
      type: "FINISH_TURN",
      targetKey: "drawer:42",
      turnId: "t-stop-1",
    });
    expect(settled.turnsByTarget.get("drawer:42")?.busy).toBe(false);
    expect(settled.turnsByTarget.get("drawer:42")?.statusText).toBeNull();
    expect(settled.revisionByTarget.get("drawer:42")).toBe(1);

    // Second FINISH_TURN (e.g., fallback after `done` event already settled) is a pure no-op.
    const again = turnRegistryReducer(settled, {
      type: "FINISH_TURN",
      targetKey: "drawer:42",
      turnId: "t-stop-1",
    });
    expect(again).toBe(settled);
    expect(again.revisionByTarget.get("drawer:42")).toBe(1);
  });
});
