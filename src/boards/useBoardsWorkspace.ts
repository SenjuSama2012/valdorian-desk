import { useCallback, useEffect, useRef, useState } from "react";
import { useStoreRefresh } from "@/conclave/deskScope";
import {
  errorMessage,
  useDesk,
  type BoardCard,
  type BoardColumn,
  type BoardGroup,
  type BoardRecord,
} from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { boardQuery, cardQuery, readBoardLink } from "./boardModel";

export type BoardsWorkspaceState = {
  groups: BoardGroup[];
  boards: BoardRecord[];
  boardId: number | null;
  columns: BoardColumn[];
  cards: BoardCard[] | null;
  archived: BoardCard[];
  loading: boolean;
  error: string | null;
  setBoardId: React.Dispatch<React.SetStateAction<number | null>>;
  setColumns: React.Dispatch<React.SetStateAction<BoardColumn[]>>;
  setCards: React.Dispatch<React.SetStateAction<BoardCard[] | null>>;
  setArchived: React.Dispatch<React.SetStateAction<BoardCard[]>>;
  setError: (msg: string | null) => void;
  refreshWorkspace: (preferredBoardId?: number | null) => Promise<void>;
  reloadActiveBoard: (id: number) => Promise<void>;
};

const REFRESH_TOPICS: readonly string[] = ["boards", "cards", "columns"];

/**
 * Shared workspace hook for `BoardsRoom` and its embedded `BoardPane`.
 * Owns `groups`, `boards`, active `boardId`, `columns`, `cards`, `archived`, loading/error state,
 * and a single `useStoreRefresh(["boards", "cards", "columns"])` subscription that cleanly
 * handles `boardId === null` and external/MCP deletion of the active board.
 */
export function useBoardsWorkspace(options: {
  search: string;
  locationState: unknown;
  onBoardSwitched?: () => void;
  onDeepLinkCard?: (cardId: number) => void;
}): BoardsWorkspaceState {
  const desk = useDesk();
  const [groups, setGroups] = useState<BoardGroup[]>([]);
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [boardId, setBoardId] = useState<number | null>(null);
  const [columns, setColumns] = useState<BoardColumn[]>([]);
  const [cards, setCards] = useState<BoardCard[] | null>(null);
  const [archived, setArchived] = useState<BoardCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setErrorRaw] = useState<string | null>(null);

  const loadSeqRef = useRef(0);
  const boardIdRef = useRef<number | null>(boardId);
  boardIdRef.current = boardId;

  const onBoardSwitchedRef = useRef(options.onBoardSwitched);
  onBoardSwitchedRef.current = options.onBoardSwitched;
  const onDeepLinkCardRef = useRef(options.onDeepLinkCard);
  onDeepLinkCardRef.current = options.onDeepLinkCard;

  const setError = useCallback((msg: string | null) => {
    setErrorRaw(msg ? sanitizeDiagnosticsText(msg) : null);
  }, []);

  const reloadActiveBoard = useCallback(
    async (id: number) => {
      const ticket = ++loadSeqRef.current;
      const [nextColumns, nextCards, nextArchived] = await Promise.all([
        desk.listColumns(id),
        desk.listBoardCards(id),
        desk.listArchivedBoardCards(id),
      ]);
      if (ticket !== loadSeqRef.current) {
        return;
      }
      setColumns(nextColumns);
      setCards(nextCards);
      setArchived(nextArchived);
    },
    [desk],
  );

  const refreshWorkspace = useCallback(
    async (preferredBoardId?: number | null) => {
      const ticket = ++loadSeqRef.current;
      try {
        const [nextGroups, nextBoards] = await Promise.all([
          desk.listBoardGroups(),
          desk.listBoards(),
        ]);
        if (ticket !== loadSeqRef.current) {
          return;
        }
        setGroups(nextGroups);
        setBoards(nextBoards);

        const requested =
          preferredBoardId !== undefined ? preferredBoardId : boardIdRef.current;
        const chosen =
          (requested !== null ? nextBoards.find((b) => b.id === requested) : undefined) ??
          nextBoards[0] ??
          null;

        if (!chosen) {
          if (boardIdRef.current !== null) {
            onBoardSwitchedRef.current?.();
          }
          setBoardId(null);
          setColumns([]);
          setCards([]);
          setArchived([]);
          setLoading(false);
          return;
        }

        const switched = chosen.id !== boardIdRef.current;
        setBoardId(chosen.id);
        if (switched) {
          onBoardSwitchedRef.current?.();
        }

        const [nextColumns, nextCards, nextArchived] = await Promise.all([
          desk.listColumns(chosen.id),
          desk.listBoardCards(chosen.id),
          desk.listArchivedBoardCards(chosen.id),
        ]);
        if (ticket !== loadSeqRef.current) {
          return;
        }
        setColumns(nextColumns);
        setCards(nextCards);
        setArchived(nextArchived);
        setLoading(false);
      } catch (err: unknown) {
        if (ticket === loadSeqRef.current) {
          setError(errorMessage(err));
          setLoading(false);
        }
      }
    },
    [desk, setError],
  );

  // Initial & URL-driven load (?board=X&card=Y, resolving boardId if only ?card=Y is given)
  useEffect(() => {
    let cancelled = false;
    const stateLink = readBoardLink(options.locationState);
    const urlBoard = boardQuery(options.search);
    const urlCard = cardQuery(options.search);
    const requested = stateLink?.boardId ?? urlBoard;
    const deepCardId = stateLink?.cardId ?? urlCard;

    void (async () => {
      let resolvedBoardId = requested;
      if (resolvedBoardId === null && deepCardId !== null) {
        try {
          const allBoards = await desk.listBoards();
          for (const b of allBoards.slice(0, 20)) {
            if (cancelled) return;
            const bCards = await desk.listBoardCards(b.id);
            if (bCards.some((c) => c.id === deepCardId)) {
              resolvedBoardId = b.id;
              break;
            }
          }
        } catch {
          // Fall back to default board
        }
      }
      if (cancelled) return;
      await refreshWorkspace(resolvedBoardId);
      if (cancelled) return;
      if (deepCardId !== null) {
        onDeepLinkCardRef.current?.(deepCardId);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [desk, options.search, options.locationState, refreshWorkspace]);

  // Single unified store refresh for groups, boards, columns, and cards (handles boardId === null & MCP deletion)
  useStoreRefresh(() => {
    void refreshWorkspace();
  }, REFRESH_TOPICS);

  return {
    groups,
    boards,
    boardId,
    columns,
    cards,
    archived,
    loading,
    error,
    setBoardId,
    setColumns,
    setCards,
    setArchived,
    setError,
    refreshWorkspace,
    reloadActiveBoard,
  };
}
