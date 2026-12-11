import { describe, expect, test } from "bun:test";
import { DISMISS_PRIORITY, pickHighestDismiss } from "../hooks/use-global-shortcuts";
import {
  allocateHighlightBudgets,
  buildChatDraftStorageKey,
  buildConversationDismissIds,
  CHAT_DRAFT_STORAGE_PREFIX,
  computeSendFailureDraftRestore,
  filterTranscriptItems,
  formatSearchMatchCount,
  formatToolPreview,
  HIGH_CONTEXT_TOKEN_THRESHOLD,
  isHighContextUsage,
  isNewSessionBoundaryMessage,
  matchSlashCommands,
  MAX_THREAD_HIGHLIGHT_MARKS,
  MAX_TOOL_PREVIEW_CHARS,
  purgeChatDraftsFromSessionStorage,
  readChatDraft,
  writeChatDraft,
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

  test("matches extended space-free slash commands and preserves space rejection", () => {
    expect(matchSlashCommands("/").map((c) => c.command)).toEqual([
      "/new",
      "/retry",
      "/clear",
      "/status",
      "/skills",
      "/help",
    ]);
    expect(matchSlashCommands("/s").map((c) => c.command)).toEqual(["/status", "/skills"]);
    expect(matchSlashCommands("/sk").map((c) => c.command)).toEqual(["/skills"]);
    expect(matchSlashCommands("/he").map((c) => c.command)).toEqual(["/help"]);
    expect(matchSlashCommands("/status extra")).toEqual([]);
    expect(matchSlashCommands("/help\nmore")).toEqual([]);
    expect(matchSlashCommands("/status")[0]?.kind).toBe("prompt");
    expect(matchSlashCommands("/new")[0]?.kind).toBe("local");
  });

  test("identifies /new session user boundary messages and >80k high-context usage", () => {
    expect(isNewSessionBoundaryMessage({ role: "user", content: "/new session" })).toBe(true);
    expect(isNewSessionBoundaryMessage({ role: "user", content: "  /new session  " })).toBe(true);
    expect(isNewSessionBoundaryMessage({ role: "assistant", content: "/new session" })).toBe(false);
    expect(isNewSessionBoundaryMessage({ role: "user", content: "hello" })).toBe(false);

    expect(isHighContextUsage(HIGH_CONTEXT_TOKEN_THRESHOLD, 0)).toBe(false);
    expect(isHighContextUsage(50_000, 30_000)).toBe(false);
    expect(isHighContextUsage(50_000, 30_001)).toBe(true);
    expect(isHighContextUsage(85_000, 0)).toBe(true);
  });

  test("bounds tool call previews to <= 160 chars", () => {
    expect(formatToolPreview(null)).toBeNull();
    expect(formatToolPreview("   \n\t  ")).toBeNull();
    expect(formatToolPreview("docker\n  compose   ps")).toBe("docker compose ps");

    const longSummary = "x".repeat(240);
    const preview = formatToolPreview(longSummary);
    expect(preview).not.toBeNull();
    expect((preview ?? "").length).toBeLessThanOrEqual(MAX_TOOL_PREVIEW_CHARS);
    expect(preview?.endsWith("…")).toBe(true);
  });

  test("persists chat drafts per (targetKey, agentId) and purges only chat draft keys on lock", () => {
    const store = new Map<string, string>();
    const fakeStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key) => store.get(key) ?? null,
      key: (index) => Array.from(store.keys())[index] ?? null,
      removeItem: (key) => {
        store.delete(key);
      },
      setItem: (key, value) => {
        store.set(key, value);
      },
    };

    const k1 = buildChatDraftStorageKey("agent:3", 3);
    const k2 = buildChatDraftStorageKey("drawer:9", 4);
    expect(k1.startsWith(CHAT_DRAFT_STORAGE_PREFIX)).toBe(true);
    expect(k1).not.toBe(k2);

    fakeStorage.setItem("unrelated.key", "keep-me");
    writeChatDraft(k1, "draft one", fakeStorage);
    writeChatDraft(k2, "draft two", fakeStorage);

    expect(readChatDraft(k1, fakeStorage)).toBe("draft one");
    expect(readChatDraft(k2, fakeStorage)).toBe("draft two");

    // Empty write removes key cleanly
    writeChatDraft(k1, "", fakeStorage);
    expect(readChatDraft(k1, fakeStorage)).toBe("");
    expect(fakeStorage.getItem(k1)).toBeNull();

    // Purge removes remaining chat draft keys without touching unrelated sessionStorage entries
    writeChatDraft(k1, "draft restored", fakeStorage);
    const purged = purgeChatDraftsFromSessionStorage(fakeStorage);
    expect(purged).toBe(2);
    expect(readChatDraft(k1, fakeStorage)).toBe("");
    expect(readChatDraft(k2, fakeStorage)).toBe("");
    expect(fakeStorage.getItem("unrelated.key")).toBe("keep-me");
  });
});
