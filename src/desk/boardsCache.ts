import type { DeskHost } from "./client";
import type { BoardCard, BoardRecord } from "./types";

export const BOARDS_CACHE_TTL_MS = 15_000;

export type BoardsCacheSnapshot = {
  boards: BoardRecord[];
  cardsByBoardId: Map<number, BoardCard[]>;
  loadedAt: number;
};

let cachedSnapshot: BoardsCacheSnapshot | null = null;
let inFlightPromise: Promise<BoardsCacheSnapshot> | null = null;
let generation = 0;

/**
 * Invalidates the shared short-TTL boards + cards cache.
 * Any in-flight fetch from an earlier generation will not repopulate stale data.
 */
export function invalidateBoardsCache(): void {
  generation += 1;
  cachedSnapshot = null;
  inFlightPromise = null;
}

/**
 * Loads all boards and their open cards through a shared 15s TTL cache with
 * in-flight request deduplication across Home, Calendar, FocusRoom, and CommandPalette.
 */
export async function loadAllBoardsAndCards(
  desk: Pick<DeskHost, "listBoards" | "listBoardCards">,
  opts?: { force?: boolean; now?: number },
): Promise<BoardsCacheSnapshot> {
  const now = opts?.now ?? Date.now();
  if (!opts?.force && cachedSnapshot && now - cachedSnapshot.loadedAt < BOARDS_CACHE_TTL_MS) {
    return cachedSnapshot;
  }
  if (!opts?.force && inFlightPromise) {
    return inFlightPromise;
  }
  const reqGen = generation;
  const promise = (async (): Promise<BoardsCacheSnapshot> => {
    const boards = await desk.listBoards();
    let hadCardError = false;
    const cardBatches = await Promise.all(
      boards.map((board) =>
        desk.listBoardCards(board.id).catch((): BoardCard[] => {
          hadCardError = true;
          return [];
        }),
      ),
    );
    const cardsByBoardId = new Map<number, BoardCard[]>();
    boards.forEach((board, idx) => {
      cardsByBoardId.set(board.id, cardBatches[idx] ?? []);
    });
    const snapshot: BoardsCacheSnapshot = {
      boards,
      cardsByBoardId,
      loadedAt: opts?.now ?? Date.now(),
    };
    if (reqGen === generation && !hadCardError) {
      cachedSnapshot = snapshot;
    }
    return snapshot;
  })().finally(() => {
    if (inFlightPromise === promise) {
      inFlightPromise = null;
    }
  });
  inFlightPromise = promise;
  return promise;
}
