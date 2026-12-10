export type SlashCommandSpec = {
  command: "/new" | "/retry" | "/clear";
  label: string;
  description: string;
  disabledWhileBusy: boolean;
};

export const SLASH_COMMANDS: readonly SlashCommandSpec[] = [
  {
    command: "/new",
    label: "/new",
    description: "Start a fresh Hermes session for this conversation",
    disabledWhileBusy: true,
  },
  {
    command: "/retry",
    label: "/retry",
    description: "Regenerate the latest assistant reply without duplicating your prompt",
    disabledWhileBusy: true,
  },
  {
    command: "/clear",
    label: "/clear",
    description: "Clear local messages in this view (keeps Hermes session)",
    disabledWhileBusy: true,
  },
];

export const MAX_QUEUED_PROMPTS = 10;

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
