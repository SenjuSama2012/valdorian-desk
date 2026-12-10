import { describe, expect, test } from "bun:test";
import { DISMISS_PRIORITY, pickHighestDismiss } from "../hooks/use-global-shortcuts";
import {
  allocateHighlightBudgets,
  buildConversationDismissIds,
  computeSendFailureDraftRestore,
  filterTranscriptItems,
  formatSearchMatchCount,
  MAX_THREAD_HIGHLIGHT_MARKS,
  type TranscriptItem,
} from "./conversationModel";

const sampleItems: TranscriptItem[] = [
  { id: 1, role: "system", speaker: "System", content: "Session rotated (alpha)" },
  { id: 2, role: "user", speaker: "You", content: "Check alpha board status" },
  {
    id: 3,
    role: "assistant",
    speaker: "Rimuru",
    content: "All systems green.",
    reasoning: "Inspected alpha board via MCP",
  },
  { id: 4, role: "assistant", speaker: "Diablo", content: "No match here." },
];

describe("conversationModel", () => {
  test("formats singular and plural search match counts cleanly", () => {
    expect(formatSearchMatchCount(0)).toBe("0 matches");
    expect(formatSearchMatchCount(1)).toBe("1 match");
    expect(formatSearchMatchCount(2)).toBe("2 matches");
  });

  test("filters content and reasoning while excluding system messages", () => {
    const matched = filterTranscriptItems(sampleItems, "alpha");
    expect(matched.map((item) => item.id)).toEqual([2, 3]);
    expect(filterTranscriptItems(sampleItems, "   ").length).toBe(sampleItems.length);
  });

  test("enforces a single thread-wide 200-mark highlight budget across messages", () => {
    const denseItems: TranscriptItem[] = [
      { id: 10, role: "assistant", speaker: "A", content: "foo ".repeat(140) },
      { id: 11, role: "assistant", speaker: "B", content: "foo ".repeat(140) },
      { id: 12, role: "assistant", speaker: "C", content: "foo ".repeat(140) },
    ];
    const budgets = allocateHighlightBudgets(denseItems, "foo");
    expect(budgets.get(10)).toBe(140);
    expect(budgets.get(11)).toBe(60);
    expect(budgets.get(12)).toBe(0);

    const total = Array.from(budgets.values()).reduce((sum, n) => sum + n, 0);
    expect(total).toBe(MAX_THREAD_HIGHLIGHT_MARKS);
  });

  test("orders searchBar dismiss priority above activeTurnStop and agentDrawer", () => {
    expect(DISMISS_PRIORITY.searchBar).toBeGreaterThan(DISMISS_PRIORITY.activeTurnStop);
    expect(DISMISS_PRIORITY.activeTurnStop).toBeGreaterThan(DISMISS_PRIORITY.agentDrawer);

    const top = pickHighestDismiss([
      { id: "drawer", priority: DISMISS_PRIORITY.agentDrawer, dismiss: () => undefined },
      { id: "stop", priority: DISMISS_PRIORITY.activeTurnStop, dismiss: () => undefined },
      { id: "search", priority: DISMISS_PRIORITY.searchBar, dismiss: () => undefined },
    ]);
    expect(top?.id).toBe("search");
  });

  test("builds unique instance-scoped dismiss layer IDs", () => {
    const chatIds = buildConversationDismissIds(":r1:");
    const drawerIds = buildConversationDismissIds(":r2:");
    expect(chatIds.search).not.toBe(drawerIds.search);
    expect(chatIds.activeTurnStop).not.toBe(drawerIds.activeTurnStop);
    expect(chatIds.boardDropPicker).not.toBe(drawerIds.boardDropPicker);
  });

  test("restores raw draft only on pre-persistence failure with unchanged target and empty composer", () => {
    expect(
      computeSendFailureDraftRestore({
        outcome: { ok: false, persisted: false },
        targetUnchanged: true,
        currentDraft: "",
        rawDraft: "  keep my exact draft  ",
      }),
    ).toBe("  keep my exact draft  ");

    // Partial room turn where user message was already persisted: never restore draft
    expect(
      computeSendFailureDraftRestore({
        outcome: { ok: false, persisted: true },
        targetUnchanged: true,
        currentDraft: "",
        rawDraft: "@Rimuru @Diablo hello",
      }),
    ).toBeNull();

    // User switched threads while awaiting send
    expect(
      computeSendFailureDraftRestore({
        outcome: { ok: false, persisted: false },
        targetUnchanged: false,
        currentDraft: "",
        rawDraft: "old draft",
      }),
    ).toBeNull();

    // User already started typing something new
    expect(
      computeSendFailureDraftRestore({
        outcome: { ok: false, persisted: false },
        targetUnchanged: true,
        currentDraft: "new text",
        rawDraft: "old draft",
      }),
    ).toBeNull();
  });
});
