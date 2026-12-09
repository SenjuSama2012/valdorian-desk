import { describe, expect, test } from "bun:test";
import { splitThinkBlocks } from "./ChatMessageBody";
import {
  INITIAL_TURN_STREAM_STATE,
  reduceTurnStreamEvent,
  type TurnStreamState,
} from "./useTurnStream";

describe("reduceTurnStreamEvent", () => {
  const activeState: TurnStreamState = {
    ...INITIAL_TURN_STREAM_STATE,
    busy: true,
    activeTurnId: "chat-1",
  };

  test("accumulates reasoning, deltas, tool pills, and usage for the active turn", () => {
    let state = reduceTurnStreamEvent(activeState, {
      turn_id: "chat-1",
      kind: "reasoning",
      text: "Checking boards...",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    state = reduceTurnStreamEvent(state, {
      turn_id: "chat-1",
      kind: "delta",
      text: "Hello ",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    state = reduceTurnStreamEvent(state, {
      turn_id: "chat-1",
      kind: "tool",
      text: "list_boards",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    state = reduceTurnStreamEvent(state, {
      turn_id: "chat-1",
      kind: "delta",
      text: "world",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    state = reduceTurnStreamEvent(state, {
      turn_id: "chat-1",
      kind: "usage",
      text: "",
      prompt_tokens: 42,
      completion_tokens: 17,
    });

    expect(state.reasoning).toBe("Checking boards...");
    expect(state.live).toBe("Hello world");
    expect(state.tools).toEqual([{ id: 1, name: "list_boards" }]);
    expect(state.usage).toEqual({ prompt: 42, completion: 17 });
  });

  test("ignores events for stale turn IDs or when not busy", () => {
    const stale = reduceTurnStreamEvent(activeState, {
      turn_id: "chat-old",
      kind: "delta",
      text: "stale",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    expect(stale).toBe(activeState);

    const idle = reduceTurnStreamEvent(INITIAL_TURN_STREAM_STATE, {
      turn_id: "chat-1",
      kind: "delta",
      text: "ignored",
      prompt_tokens: 0,
      completion_tokens: 0,
    });
    expect(idle).toBe(INITIAL_TURN_STREAM_STATE);
  });

  test("splitThinkBlocks separates closed and streaming think tags from the reply", () => {
    expect(
      splitThinkBlocks("<think>Checking 20 boards</think>\n\nHere are your boards."),
    ).toEqual({
      thoughts: ["Checking 20 boards"],
      answer: "Here are your boards.",
      thinkingOpen: false,
    });
    expect(splitThinkBlocks("<thinking>Still working on it")).toEqual({
      thoughts: ["Still working on it"],
      answer: "",
      thinkingOpen: true,
    });
  });
});
