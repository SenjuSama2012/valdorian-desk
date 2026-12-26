import { describe, expect, test } from "bun:test";
import {
  COMMAND_PALETTE_CACHE_TTL_MS,
  PALETTE_CAPS,
  buildPaletteItemsFromSnapshot,
  clearCommandPaletteCache,
  getCommandPaletteCache,
  rankPaletteItems,
  setCommandPaletteCache,
  type CommandPaletteIndexSnapshot,
  type PaletteItem,
} from "./CommandPalette";

function sampleSnapshot(builtAt: number): CommandPaletteIndexSnapshot {
  return {
    builtAt,
    cards: [],
    drafts: [
      {
        id: 17,
        title: "Design Note",
        body: "Body",
        folder: "Specs",
        tags: ["wave3"],
        updated_at: "2026-12-26T00:00:00Z",
      },
    ],
    vaultFiles: [],
    books: [],
    calendarEvents: [
      {
        id: 9,
        day: "2026-12-30",
        kind: "note",
        text: "Review milestone",
        at_time: "14:00",
      },
    ],
    agents: [],
    truncated: false,
  };
}

describe("CommandPalette cache, deep-links, and truncation", () => {
  test("caches index snapshots within TTL and clears cleanly on lock", () => {
    clearCommandPaletteCache();
    expect(getCommandPaletteCache(1000)).toBeNull();

    setCommandPaletteCache(sampleSnapshot(1000));
    expect(getCommandPaletteCache(1000 + COMMAND_PALETTE_CACHE_TTL_MS - 1)).not.toBeNull();
    expect(getCommandPaletteCache(1000 + COMMAND_PALETTE_CACHE_TTL_MS + 1)).toBeNull();

    setCommandPaletteCache(sampleSnapshot(2000));
    clearCommandPaletteCache();
    expect(getCommandPaletteCache(2000)).toBeNull();
  });

  test("builds deep-links for Lyceum drafts and Calendar events", () => {
    const navigated: string[] = [];
    let closed = 0;
    const items = buildPaletteItemsFromSnapshot(sampleSnapshot(1000), {
      onNavigate: (path) => navigated.push(path),
      onClose: () => {
        closed += 1;
      },
      onOpenAgentDrawer: () => undefined,
    });

    const draftItem = items.find((item) => item.id === "draft-17");
    const calItem = items.find((item) => item.id === "cal-9");
    expect(draftItem).toBeDefined();
    expect(calItem).toBeDefined();

    void draftItem?.run();
    void calItem?.run();

    expect(closed).toBe(2);
    expect(navigated).toEqual(["/lyceum?draft=17", "/calendar?date=2026-12-30"]);
  });

  test("reports truncation when ranked matches exceed cap", () => {
    const indexedItems: PaletteItem[] = Array.from(
      { length: PALETTE_CAPS.rankedResults + 5 },
      (_, idx) => ({
        id: `item-${idx}`,
        kind: "draft",
        title: `Alpha note ${idx}`,
        subtitle: "Draft",
        searchText: `alpha note ${idx}`,
        run: () => undefined,
      }),
    );

    const ranked = rankPaletteItems({
      query: "alpha",
      roomItems: [],
      slashActions: [],
      indexedItems,
    });
    expect(ranked.items).toHaveLength(PALETTE_CAPS.rankedResults);
    expect(ranked.truncated).toBe(true);

    const small = rankPaletteItems({
      query: "note 10",
      roomItems: [],
      slashActions: [],
      indexedItems,
    });
    expect(small.truncated).toBe(false);
  });
});
