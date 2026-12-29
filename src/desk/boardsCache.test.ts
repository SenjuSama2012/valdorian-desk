import { beforeEach, describe, expect, test } from "bun:test";
import {
  BOARDS_CACHE_TTL_MS,
  invalidateBoardsCache,
  loadAllBoardsAndCards,
} from "./boardsCache";
import type { BoardCard, BoardRecord } from "./types";

const makeBoard = (id: number, name: string): BoardRecord => ({
  id,
  name,
  group_id: null,
  position: id - 1,
});

const makeCard = (id: number, boardId: number, title: string): BoardCard => ({
  id,
  board_id: boardId,
  column_id: 1,
  title,
  position: id - 1,
  done: false,
  archived_at: null,
  day: null,
  at_time: null,
  description: "",
  card_type: "simple",
  remind_minutes: null,
  reminder_dismissed: false,
  cadence: null,
  assignee: "",
  assignees: [],
  priority: null,
  forgejo_ref: null,
});

describe("boardsCache", () => {
  beforeEach(() => {
    invalidateBoardsCache();
  });

  test("reuses snapshot within TTL and deduplicates concurrent in-flight fetches", async () => {
    let boardCalls = 0;
    let cardCalls = 0;
    const desk = {
      async listBoards() {
        boardCalls += 1;
        await Bun.sleep(10);
        return [makeBoard(1, "Alpha"), makeBoard(2, "Beta")];
      },
      async listBoardCards(boardId: number) {
        cardCalls += 1;
        await Bun.sleep(10);
        return [makeCard(boardId * 10, boardId, `Card ${boardId}`)];
      },
    };

    const [a, b, c] = await Promise.all([
      loadAllBoardsAndCards(desk, { now: 1_000 }),
      loadAllBoardsAndCards(desk, { now: 1_000 }),
      loadAllBoardsAndCards(desk, { now: 1_000 }),
    ]);
    expect(boardCalls).toBe(1);
    expect(cardCalls).toBe(2);
    expect(a.boards).toHaveLength(2);
    expect(b.cardsByBoardId.get(1)?.[0]?.title).toBe("Card 1");
    expect(c.cardsByBoardId.get(2)?.[0]?.title).toBe("Card 2");

    // Within TTL: zero extra IPCs.
    const d = await loadAllBoardsAndCards(desk, { now: 1_000 + BOARDS_CACHE_TTL_MS - 1 });
    expect(boardCalls).toBe(1);
    expect(cardCalls).toBe(2);
    expect(d.boards).toHaveLength(2);

    // After TTL: refreshes cleanly.
    await loadAllBoardsAndCards(desk, { now: 1_000 + BOARDS_CACHE_TTL_MS + 1 });
    expect(boardCalls).toBe(2);
    expect(cardCalls).toBe(4);
  });

  test("invalidateBoardsCache discards stale in-flight response", async () => {
    let seq = 0;
    let resolveFirst: ((v: BoardRecord[]) => void) | null = null;
    const desk = {
      listBoards(): Promise<BoardRecord[]> {
        seq += 1;
        if (seq === 1) {
          return new Promise<BoardRecord[]>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return Promise.resolve([makeBoard(99, "Fresh")]);
      },
      async listBoardCards(_boardId: number) {
        return [];
      },
    };

    const stalePromise = loadAllBoardsAndCards(desk, { now: 5_000 });
    invalidateBoardsCache();
    const fresh = await loadAllBoardsAndCards(desk, { now: 5_010 });
    expect(fresh.boards[0]?.name).toBe("Fresh");

    resolveFirst?.([makeBoard(1, "Stale")]);
    await stalePromise;

    // Cache must still hold Fresh, never Stale.
    const after = await loadAllBoardsAndCards(desk, { now: 5_020 });
    expect(after.boards[0]?.name).toBe("Fresh");
  });

  test("does not poison cache when a per-board card fetch fails", async () => {
    let attempts = 0;
    const desk = {
      async listBoards() {
        return [makeBoard(1, "Alpha")];
      },
      async listBoardCards(boardId: number) {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("transient failure");
        }
        return [makeCard(101, boardId, "Recovered")];
      },
    };

    const first = await loadAllBoardsAndCards(desk, { now: 10_000 });
    expect(first.cardsByBoardId.get(1)).toEqual([]);

    const second = await loadAllBoardsAndCards(desk, { now: 10_010 });
    expect(attempts).toBe(2);
    expect(second.cardsByBoardId.get(1)?.[0]?.title).toBe("Recovered");
  });
});
