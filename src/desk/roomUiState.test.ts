import { describe, expect, test } from "bun:test";
import {
  MAX_RECENT_CARDS,
  MAX_RECORD_ENTRIES,
  parseRoomUiState,
  recordRecentCard,
  safeParseRecord,
  toggleCollapsedKey,
  type RecentCardRef,
  type RoomUiState,
} from "./roomUiState";

const isBool = (value: unknown): value is boolean => typeof value === "boolean";

describe("roomUiState prototype-pollution & schema hardening", () => {
  test("blocks __proto__, constructor, and prototype keys during safeParseRecord and parseRoomUiState", () => {
    const maliciousJson = JSON.stringify({
      collapsedBoardGroups: JSON.parse(
        '{"__proto__":true,"constructor":true,"prototype":true,"1":true,"ungrouped":false}',
      ),
      columnSortById: JSON.parse(
        '{"__proto__":"priority_asc","constructor":"due_asc","12":"title_asc","99":"invalid_mode"}',
      ),
      collapsedAssigneeGroups: JSON.parse('{"prototype":true,"agents":true}'),
      collapsedChatHosts: JSON.parse('{"constructor":true,"MainRig":true}'),
      chatAgentSort: "active_first",
      recentlyTouchedCards: [
        { boardId: 1, cardId: 42, touchedAt: 1000, title: "Secret Card Title Should Be Dropped" },
      ],
    });

    const parsed = parseRoomUiState(maliciousJson);

    expect(Object.hasOwn(parsed.collapsedBoardGroups, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedBoardGroups, "constructor")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedBoardGroups, "prototype")).toBe(false);
    expect(parsed.collapsedBoardGroups).toEqual({ "1": true, ungrouped: false });

    expect(Object.hasOwn(parsed.columnSortById, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.columnSortById, "constructor")).toBe(false);
    expect(parsed.columnSortById).toEqual({ "12": "title_asc" });

    expect(parsed.collapsedAssigneeGroups).toEqual({ agents: true });
    expect(parsed.collapsedChatHosts).toEqual({ MainRig: true });
    expect(parsed.chatAgentSort).toBe("active_first");

    // Verify RecentCardRef strips any extraneous plaintext fields like title
    expect(parsed.recentlyTouchedCards).toEqual([{ boardId: 1, cardId: 42, touchedAt: 1000 }]);
    expect(Object.keys(parsed.recentlyTouchedCards[0] ?? {})).toEqual([
      "boardId",
      "cardId",
      "touchedAt",
    ]);

    // Verify Object.prototype was not polluted
    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
  });

  test("toggleCollapsedKey ignores forbidden keys", () => {
    const base = { "1": true };
    expect(toggleCollapsedKey(base, "__proto__")).toEqual({ "1": true });
    expect(toggleCollapsedKey(base, "constructor")).toEqual({ "1": true });
    expect(toggleCollapsedKey(base, "prototype")).toEqual({ "1": true });
    expect(toggleCollapsedKey(base, "")).toEqual({ "1": true });

    expect(toggleCollapsedKey(base, "1")).toEqual({ "1": false });
    expect(toggleCollapsedKey(base, "2")).toEqual({ "1": true, "2": true });
  });

  test("recovers cleanly to defaults on corrupt JSON or wrong shapes", () => {
    const expected: RoomUiState = {
      collapsedBoardGroups: {},
      columnSortById: {},
      collapsedAssigneeGroups: {},
      collapsedChatHosts: {},
      chatAgentSort: "recent",
      recentlyTouchedCards: [],
    };

    expect(parseRoomUiState(null)).toEqual(expected);
    expect(parseRoomUiState("")).toEqual(expected);
    expect(parseRoomUiState("{not valid json")).toEqual(expected);
    expect(parseRoomUiState("[]")).toEqual(expected);
    expect(parseRoomUiState('"just-a-string"')).toEqual(expected);
    expect(
      parseRoomUiState(
        JSON.stringify({
          collapsedBoardGroups: ["bad"],
          columnSortById: 123,
          chatAgentSort: "bogus",
          recentlyTouchedCards: [{ boardId: -1, cardId: 0, touchedAt: "nope" }],
        }),
      ),
    ).toEqual(expected);
  });

  test("enforces 256-entry cap on safeParseRecord and toggleCollapsedKey", () => {
    const oversized: Record<string, boolean> = {};
    for (let i = 0; i < 320; i += 1) {
      oversized[`k_${i}`] = i % 2 === 0;
    }

    const capped = safeParseRecord(oversized, isBool);
    expect(Object.keys(capped).length).toBe(MAX_RECORD_ENTRIES);

    const toggled = toggleCollapsedKey(capped, "brand_new_key");
    expect(Object.keys(toggled).length).toBe(MAX_RECORD_ENTRIES);
    expect(toggled.brand_new_key).toBe(true);
  });

  test("enforces MRU order, deduplication, and 8-item cap on recentlyTouchedCards", () => {
    let list: RecentCardRef[] = [];
    for (let i = 1; i <= 12; i += 1) {
      list = recordRecentCard(list, 1, i, i * 100);
    }

    expect(list.length).toBe(MAX_RECENT_CARDS);
    expect(list.map((entry) => entry.cardId)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);

    // Re-touching an existing card moves it to the front without duplicating
    list = recordRecentCard(list, 1, 8, 9999);
    expect(list.length).toBe(MAX_RECENT_CARDS);
    expect(list[0]).toEqual({ boardId: 1, cardId: 8, touchedAt: 9999 });
    expect(list.filter((entry) => entry.cardId === 8).length).toBe(1);

    // Invalid IDs are ignored
    const before = list;
    expect(recordRecentCard(list, 0, 99, 10_000)).toEqual(before);
    expect(recordRecentCard(list, 1, -5, 10_000)).toEqual(before);
  });
});
