import { createInProcessBus, type InProcessBus } from "../eventBus";
import type { AgentSummary, BoardCard, BoardColumn, BoardRecord } from "../types";

export interface PreviewState {
  readonly bus: InProcessBus;
  emitStoreChanged(domain: string, action: string, ids?: readonly (string | number)[]): void;
  nowStamp(): string;

  // Cross-domain shared state (Boards <-> Focus <-> Lyceum)
  boards: BoardRecord[];
  columns: BoardColumn[];
  cards: BoardCard[];
  nextCardId: number;

  // Cross-domain shared state (Conclave <-> Boards roster <-> System MCP trust)
  agents: AgentSummary[];
}

export function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export function createPreviewState(): PreviewState {
  const bus = createInProcessBus();
  return {
    bus,
    emitStoreChanged(domain, action, ids = []) {
      bus.emit("store-changed", {
        domain,
        action,
        ids: ids.map(String),
        at: Date.now(),
      });
    },
    nowStamp() {
      return new Date().toISOString();
    },
    boards: [{ id: 1, name: "Board", group_id: 1, position: 0 }],
    columns: [
      { id: 1, board_id: 1, name: "Today", position: 0, accent: null },
      { id: 2, board_id: 1, name: "Week", position: 1, accent: null },
      { id: 3, board_id: 1, name: "Routines", position: 2, accent: null },
    ],
    cards: [],
    nextCardId: 1,
    agents: [
      {
        id: 1,
        name: "Diablo",
        role: "calendar",
        endpoint: "http://127.0.0.1:8642/p/diablo/v1",
        port: 8642,
        model: "hermes-agent",
        profile: "diablo",
        env_path: null,
        last_active: null,
        hermes_session_id: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        reasoning_effort: null,
        position: 1,
      },
      {
        id: 2,
        name: "Frey",
        role: "agent",
        endpoint: "http://127.0.0.1:8642/p/frey/v1",
        port: 8642,
        model: null,
        profile: "frey",
        env_path: null,
        last_active: null,
        hermes_session_id: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        reasoning_effort: null,
        position: 2,
      },
      {
        id: 3,
        name: "Gabiru",
        role: "code",
        endpoint: "http://127.0.0.1:8642/v1",
        port: 8642,
        model: null,
        profile: "gabiru",
        env_path: null,
        last_active: null,
        hermes_session_id: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        reasoning_effort: null,
        position: 3,
      },
    ],
  };
}
