import { describe, expect, test } from "bun:test";
import { applyStreamEvent, type StreamSink } from "./streamEvent";

function sink(): StreamSink & { deltas: string[]; tools: string[]; usage: Array<[number, number]> } {
  const deltas: string[] = [];
  const tools: string[] = [];
  const usage: Array<[number, number]> = [];
  return {
    deltas,
    tools,
    usage,
    onDelta: (text) => deltas.push(text),
    onTool: (name) => tools.push(name),
    onUsage: (prompt, completion) => usage.push([prompt, completion]),
  };
}

const event = (kind: string, text = "", prompt = 0, completion = 0) => ({
  turn_id: "t",
  kind,
  text,
  prompt_tokens: prompt,
  completion_tokens: completion,
});

describe("applyStreamEvent", () => {
  test("appends text, names a tool, and records usage", () => {
    const heard = sink();
    applyStreamEvent(event("delta", "Hel"), heard);
    applyStreamEvent(event("delta", "lo"), heard);
    applyStreamEvent(event("tool", "add_board_card"), heard);
    applyStreamEvent(event("tool", ""), heard);
    applyStreamEvent(event("usage", "", 3, 4), heard);
    applyStreamEvent(event("usage"), heard);
    expect(heard.deltas).toEqual(["Hel", "lo"]);
    expect(heard.tools).toEqual(["add_board_card"]);
    expect(heard.usage).toEqual([[3, 4]]);
  });
});
