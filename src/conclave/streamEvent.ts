import type { AgentStreamPayload } from "../desk";

export type StreamSink = {
  onDelta: (text: string) => void;
  onReasoning?: (text: string) => void;
  onTool?: (name: string) => void;
  onUsage?: (prompt: number, completion: number) => void;
};

/** One place for a streamed Hermes turn: text, reasoning, tool pills, and token totals. */
export function applyStreamEvent(event: AgentStreamPayload, sink: StreamSink): void {
  if (event.kind === "delta") {
    sink.onDelta(event.text);
    return;
  }
  if (event.kind === "reasoning" && event.text.length > 0) {
    sink.onReasoning?.(event.text);
    return;
  }
  if (event.kind === "tool" && event.text.length > 0) {
    sink.onTool?.(event.text);
    return;
  }
  if (event.kind === "usage" && (event.prompt_tokens > 0 || event.completion_tokens > 0)) {
    sink.onUsage?.(event.prompt_tokens, event.completion_tokens);
  }
}
