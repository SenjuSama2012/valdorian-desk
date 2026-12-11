import type { PersistedToolCall } from "@/desk";

export type TranscriptItem = {
  id: number;
  role: "user" | "assistant" | "system";
  speaker: string;
  content: string;
  reasoning?: string | null;
  toolCalls?: PersistedToolCall[] | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  elapsedMs?: number | null;
  stopped?: boolean;
  createdAt?: string;
};

export type LocalSlashCommand = "/new" | "/retry" | "/clear";
export type PromptSlashCommand = "/status" | "/skills" | "/help";
export type SlashCommand = LocalSlashCommand | PromptSlashCommand;

export type SlashCommandSpec = {
  command: SlashCommand;
  label: string;
  description: string;
  disabledWhileBusy: boolean;
  kind: "local" | "prompt";
};

export const SLASH_COMMANDS: readonly SlashCommandSpec[] = [
  {
    command: "/new",
    label: "/new",
    description: "Start a fresh Hermes session for this conversation",
    disabledWhileBusy: true,
    kind: "local",
  },
  {
    command: "/retry",
    label: "/retry",
    description: "Regenerate the latest assistant reply without duplicating your prompt",
    disabledWhileBusy: true,
    kind: "local",
  },
  {
    command: "/clear",
    label: "/clear",
    description: "Clear local messages in this view (keeps Hermes session)",
    disabledWhileBusy: true,
    kind: "local",
  },
  {
    command: "/status",
    label: "/status",
    description: "Ask Hermes for current session and runtime status",
    disabledWhileBusy: false,
    kind: "prompt",
  },
  {
    command: "/skills",
    label: "/skills",
    description: "List available Hermes skills and capabilities",
    disabledWhileBusy: false,
    kind: "prompt",
  },
  {
    command: "/help",
    label: "/help",
    description: "Show Hermes help and available commands",
    disabledWhileBusy: false,
    kind: "prompt",
  },
];

export const MAX_QUEUED_PROMPTS = 10;
export const MAX_THREAD_HIGHLIGHT_MARKS = 200;
export const HIGH_CONTEXT_TOKEN_THRESHOLD = 80_000;
export const MAX_TOOL_PREVIEW_CHARS = 160;
export const CHAT_DRAFT_STORAGE_PREFIX = "valdorian.chat.draft.";
const BOTTOM_THRESHOLD_PX = 48;

/** Returns matching slash commands when the composer starts with `/` (single token). */
export function matchSlashCommands(draft: string): SlashCommandSpec[] {
  const trimmed = draft.trimStart();
  if (!trimmed.startsWith("/") || trimmed.includes("\n") || trimmed.includes(" ")) {
    return [];
  }
  const lower = trimmed.toLowerCase();
  return SLASH_COMMANDS.filter((item) => item.command.startsWith(lower));
}

export type PromptHistoryState = {
  index: number; // -1 means composing a fresh draft
  stash: string;
};

export const INITIAL_PROMPT_HISTORY: PromptHistoryState = {
  index: -1,
  stash: "",
};

/**
 * Pure Up/Down arrow prompt recall helper.
 * `userPrompts` is oldest-first; index 0 is the most recent prompt.
 */
export function stepPromptHistory(
  direction: "up" | "down",
  currentDraft: string,
  state: PromptHistoryState,
  userPrompts: readonly string[],
): { draft: string; state: PromptHistoryState } | null {
  if (userPrompts.length === 0) {
    return null;
  }
  if (direction === "up") {
    if (state.index === -1 && currentDraft.trim().length > 0) {
      return null;
    }
    const nextIdx = Math.min(state.index + 1, userPrompts.length - 1);
    const nextStash = state.index === -1 ? currentDraft : state.stash;
    const recalled = userPrompts[userPrompts.length - 1 - nextIdx] ?? "";
    return {
      draft: recalled,
      state: { index: nextIdx, stash: nextStash },
    };
  }
  if (state.index === -1) {
    return null;
  }
  const nextIdx = state.index - 1;
  if (nextIdx < 0) {
    return {
      draft: state.stash,
      state: { index: -1, stash: "" },
    };
  }
  const recalled = userPrompts[userPrompts.length - 1 - nextIdx] ?? "";
  return {
    draft: recalled,
    state: { index: nextIdx, stash: state.stash },
  };
}

export function isNearBottom(
  scrollHeight: number,
  scrollTop: number,
  clientHeight: number,
  thresholdPx = BOTTOM_THRESHOLD_PX,
): boolean {
  return scrollHeight - scrollTop - clientHeight <= thresholdPx;
}

/**
 * Filters transcript messages for in-thread `Ctrl+F` search.
 * Matches `content` and `reasoning` (case-insensitive) and excludes `role === "system"`.
 */
export function filterTranscriptItems(
  items: readonly TranscriptItem[],
  query: string,
): TranscriptItem[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [...items];
  }
  return items.filter(
    (item) =>
      item.role !== "system" &&
      (item.content.toLowerCase().includes(normalized) ||
        (item.reasoning?.toLowerCase().includes(normalized) ?? false)),
  );
}

/** Formats the search match label with singular/plural grammar (`1 match` vs `2 matches`). */
export function formatSearchMatchCount(count: number): string {
  return `${count} ${count === 1 ? "match" : "matches"}`;
}

function countOccurrences(haystack: string, needleLower: string): number {
  if (needleLower.length === 0) {
    return 0;
  }
  const lower = haystack.toLowerCase();
  let count = 0;
  let pos = 0;
  while (pos <= lower.length - needleLower.length) {
    const found = lower.indexOf(needleLower, pos);
    if (found < 0) {
      break;
    }
    count += 1;
    pos = found + needleLower.length;
  }
  return count;
}

/**
 * Precomputes StrictMode-safe per-message `<mark>` highlight budgets so the entire visible
 * thread never renders more than `maxTotal` (default 200) `<mark>` nodes in total.
 */
export function allocateHighlightBudgets(
  items: readonly TranscriptItem[],
  query: string,
  maxTotal = MAX_THREAD_HIGHLIGHT_MARKS,
): Map<number, number> {
  const budgets = new Map<number, number>();
  const needle = query.trim().toLowerCase();
  if (needle.length === 0 || maxTotal <= 0) {
    return budgets;
  }
  let remaining = maxTotal;
  for (const item of items) {
    if (remaining <= 0) {
      budgets.set(item.id, 0);
      continue;
    }
    if (item.role === "system") {
      budgets.set(item.id, 0);
      continue;
    }
    const hits = countOccurrences(item.content, needle);
    const allocated = Math.min(hits, remaining);
    budgets.set(item.id, allocated);
    remaining -= allocated;
  }
  return budgets;
}

/**
 * Determines whether to restore the raw draft after `onSend` fails:
 * - Only restores if the send failed BEFORE persistence (`!outcome.ok && !outcome.persisted`),
 * - Only if the active target did not change while awaiting `onSend`,
 * - Only if the user has not typed a new draft in the meantime.
 */
export function computeSendFailureDraftRestore(params: {
  outcome: { ok: boolean; persisted?: boolean };
  targetUnchanged: boolean;
  currentDraft: string;
  rawDraft: string;
}): string | null {
  if (params.outcome.ok || params.outcome.persisted === true) {
    return null;
  }
  if (!params.targetUnchanged) {
    return null;
  }
  if (params.currentDraft.length > 0) {
    return null;
  }
  return params.rawDraft;
}

/** Creates instance-scoped `useDismissLayer` IDs so ChatRoom and AgentDrawer never collide. */
export function buildConversationDismissIds(instancePrefix: string): {
  search: string;
  activeTurnStop: string;
  boardDropPicker: string;
} {
  return {
    search: `${instancePrefix}-search`,
    activeTurnStop: `${instancePrefix}-active-turn-stop`,
    boardDropPicker: `${instancePrefix}-board-drop-picker`,
  };
}

/** Returns true when a user message represents an explicit `/new session` boundary. */
export function isNewSessionBoundaryMessage(
  item: Pick<TranscriptItem, "role" | "content">,
): boolean {
  return item.role === "user" && item.content.trim() === "/new session";
}

/** Returns true when cumulative prompt + completion tokens exceed the 80k high-context warning threshold. */
export function isHighContextUsage(promptTokens: number, completionTokens: number): boolean {
  const total = Math.max(0, promptTokens) + Math.max(0, completionTokens);
  return total > HIGH_CONTEXT_TOKEN_THRESHOLD;
}

/** Formats a single-line bounded tool preview (<= 160 chars). */
export function formatToolPreview(
  summary: string | null | undefined,
  maxChars = MAX_TOOL_PREVIEW_CHARS,
): string | null {
  if (!summary) {
    return null;
  }
  const normalized = summary.replace(/\s+/g, " ").trim();
  if (normalized.length === 0) {
    return null;
  }
  if (normalized.length <= maxChars) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

/** Builds a sessionStorage key scoped to `(targetKey, agentId)`. */
export function buildChatDraftStorageKey(
  targetKey: string,
  agentId?: number | null,
): string {
  const suffix = typeof agentId === "number" && Number.isFinite(agentId) ? String(agentId) : "none";
  return `${CHAT_DRAFT_STORAGE_PREFIX}${targetKey}:${suffix}`;
}

function defaultSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

/** Reads an unsent composer draft from sessionStorage. */
export function readChatDraft(key: string, storage: Storage | null = defaultSessionStorage()): string {
  if (!storage) {
    return "";
  }
  try {
    return storage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/** Persists or removes an unsent composer draft in sessionStorage. */
export function writeChatDraft(
  key: string,
  draft: string,
  storage: Storage | null = defaultSessionStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    if (draft.length === 0) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, draft);
    }
  } catch {
    // Ignore storage quota / security errors.
  }
}

/** Purges all `valdorian.chat.draft.*` keys from sessionStorage (called on app lock). */
export function purgeChatDraftsFromSessionStorage(
  storage: Storage | null = defaultSessionStorage(),
): number {
  if (!storage) {
    return 0;
  }
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(CHAT_DRAFT_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
    return keysToRemove.length;
  } catch {
    return 0;
  }
}
