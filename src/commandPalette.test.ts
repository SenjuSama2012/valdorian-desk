import { describe, expect, test } from "bun:test";
import {
  buildRoomPaletteItems,
  fuzzyScore,
  rankPaletteItems,
  ROOM_SCORE_BOOST,
  scorePaletteItem,
  type PaletteItem,
} from "./components/CommandPalette";
import { CHORD_NAV_ROUTES } from "./hooks/use-global-shortcuts";
import { wornName } from "./look";
import { deskRooms } from "./rooms";

function makeItem(overrides: Partial<PaletteItem> & Pick<PaletteItem, "id" | "kind" | "title">): PaletteItem {
  return {
    subtitle: "",
    searchText: overrides.title,
    run: () => {},
    ...overrides,
  };
}

describe("CommandPalette Omarchy rooms-first (#257)", () => {
  test("indexes all 9 desk rooms with active coat names in searchText", () => {
    const visited: string[] = [];
    const items = buildRoomPaletteItems("custodes", (path) => {
      visited.push(path);
    });

    expect(items).toHaveLength(9);
    expect(items.every((item) => item.kind === "room")).toBe(true);

    for (const room of deskRooms) {
      const item = items.find((entry) => entry.id === `room-${room.id}`);
      expect(item).toBeDefined();
      const coat = wornName(room.name, room.seat, "custodes");
      expect(item?.searchText).toContain(room.name);
      expect(item?.searchText).toContain(coat);
    }

    // Verify Custodes coat names are searchable
    const boardsItem = items.find((entry) => entry.id === "room-boards");
    expect(boardsItem?.searchText).toContain("Strategium");
    expect(boardsItem?.title).toContain("Strategium");

    // Verify selecting a room invokes callback with exact path
    boardsItem?.run();
    expect(visited).toEqual(["/boards"]);
  });

  test("assigns chord badges from CHORD_NAV_ROUTES and omits chord for themes", () => {
    const items = buildRoomPaletteItems("neutral", () => {});

    const expectedByRoomId: Record<string, string | undefined> = {
      home: "g h",
      focus: "g f",
      boards: "g b",
      calendar: "g c",
      "writing-desk": "g l",
      library: "g r",
      chat: "g t",
      settings: "g s",
      themes: undefined,
    };

    for (const [roomId, expectedChord] of Object.entries(expectedByRoomId)) {
      const item = items.find((entry) => entry.id === `room-${roomId}`);
      expect(item?.chord).toBe(expectedChord);
    }

    // Every route in CHORD_NAV_ROUTES is represented on a room item
    for (const [key, routePath] of Object.entries(CHORD_NAV_ROUTES)) {
      const room = deskRooms.find((r) => r.path === routePath);
      expect(room).toBeDefined();
      const item = items.find((entry) => entry.id === `room-${room?.id}`);
      expect(item?.chord).toBe(`g ${key}`);
    }
  });

  test("places all 9 rooms first on empty query, followed by top slash actions and recent items", () => {
    const roomItems = buildRoomPaletteItems("neutral", () => {});
    const slashActions = Array.from({ length: 8 }, (_, idx) =>
      makeItem({ id: `act-${idx}`, kind: "action", title: `> action ${idx}` }),
    );
    const indexedItems = Array.from({ length: 15 }, (_, idx) =>
      makeItem({ id: `card-${idx}`, kind: "card", title: `Card ${idx}` }),
    );

    const { items } = rankPaletteItems({
      query: "   ",
      roomItems,
      slashActions,
      indexedItems,
    });

    // 9 rooms + 6 slash actions + 12 indexed items
    expect(items).toHaveLength(9 + 6 + 12);
    expect(items.slice(0, 9).every((item) => item.kind === "room")).toBe(true);
    expect(items.slice(9, 15).every((item) => item.kind === "action")).toBe(true);
    expect(items.slice(15).every((item) => item.kind === "card")).toBe(true);
  });

  test("applies +35 score boost only to matching room queries and ranks rooms above equal non-room matches", () => {
    const roomItems = buildRoomPaletteItems("custodes", () => {});
    const boardsRoom = roomItems.find((entry) => entry.id === "room-boards");
    expect(boardsRoom).toBeDefined();
    if (!boardsRoom) {
      return;
    }

    const query = "boards";
    const baseScore = fuzzyScore(`${boardsRoom.title} ${boardsRoom.searchText}`, query);
    expect(baseScore).toBeGreaterThan(0);
    expect(ROOM_SCORE_BOOST).toBe(35);
    expect(scorePaletteItem(boardsRoom, query)).toBe(baseScore + 35);

    // Non-matching query must NOT receive boost
    expect(scorePaletteItem(boardsRoom, "zzzz-no-match-999")).toBe(0);

    // Room outranks an exact-prefix card with the same query
    const competingCard = makeItem({
      id: "card-boards",
      kind: "card",
      title: "Boards",
      searchText: "Boards roadmap",
    });

    const { items } = rankPaletteItems({
      query: "boards",
      roomItems,
      slashActions: [],
      indexedItems: [competingCard],
    });

    expect(items[0]?.id).toBe("room-boards");
    expect(items[1]?.id).toBe("card-boards");

    // Coat-name query also finds and boosts the matching room
    const coatResult = rankPaletteItems({
      query: "strategium",
      roomItems,
      slashActions: [],
      indexedItems: [
        makeItem({
          id: "card-strat",
          kind: "card",
          title: "Strategium",
          searchText: "Strategium notes",
        }),
      ],
    });
    expect(coatResult.items[0]?.id).toBe("room-boards");
  });
});
