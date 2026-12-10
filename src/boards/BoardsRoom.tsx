import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  Bot,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Loader2,
  PanelLeft,
  PanelLeftClose,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer, useHasBlockingModal } from "@/hooks/use-global-shortcuts";
import { isEditableKeyboardEvent } from "@/home/homeModel";
import { BoardPalette, ShortcutOverlay, cardTemplates, type PaletteEntry } from "../BoardKeys";
import { BoardPane } from "../BoardPane";
import { ConfirmDialog } from "../ConfirmDialog";
import { FactionCorners, isCustodesSkin } from "../faction/FactionSeam";
import { useLook } from "../look";
import { useOpenAgentDrawer, usePublishScope } from "../conclave/deskScope";
import {
  formatStoredDate,
  formatStoredTime,
  readDateStyle,
  readMilitaryTime,
  type DateStyle,
} from "../dates";
import {
  useDesk,
  errorMessage,
  type BoardCard,
  type BoardColumn,
  type CardDiabloLine,
  type CardEventRecord,
} from "../desk";
import { readDiabloDatePrompt } from "../diabloSync";
import {
  adjacentColumnCardId,
  beginColumnRenameCommit,
  readPriority,
  cadenceLabel,
  cardMatches,
  historyLine,
  parseDateFilterMode,
  pickCardAfterRemoval,
  sortBoardCards,
  type BoardDateFilterMode,
  type BoardSort,
  type BoardSortDir,
} from "./boardModel";
import { CardDate, CardTime, PriorityEntry } from "./CardPickers";
import { useBoardsWorkspace } from "./useBoardsWorkspace";

type BoardView = "active" | "completed" | "archive";

const SWIMLANES = [
  { id: "", label: "Unassigned" },
  { id: "default", label: "default" },
  { id: "frey", label: "frey" },
  { id: "gabiru", label: "gabiru" },
] as const;

function parseSortAxis(value: string): BoardSort {
  if (value === "priority" || value === "date" || value === "title") {
    return value;
  }
  return "priority";
}

function localNow(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day} ${hour}:${minute}`;
}

export function BoardsRoom() {
  const desk = useDesk();
  const { paint } = useLook();
  const location = useLocation();
  const navigate = useNavigate();
  const openAgentDrawer = useOpenAgentDrawer();

  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth <= 640 : false,
  );
  const [desktopPaneOpen, setDesktopPaneOpen] = useState(true);
  const [compactPaneOpen, setCompactPaneOpen] = useState(false);
  const compactPaneTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onResize = () => {
      const compact = window.innerWidth <= 640;
      setIsCompactViewport(compact);
      if (!compact) {
        setCompactPaneOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const closeCompactPane = useCallback(() => {
    setCompactPaneOpen(false);
    window.setTimeout(() => {
      compactPaneTriggerRef.current?.focus();
    }, 0);
  }, []);

  useDismissLayer(
    "boards-compact-pane",
    DISMISS_PRIORITY.agentDrawer,
    isCompactViewport && compactPaneOpen,
    closeCompactPane,
    { occludesWebview: true },
  );

  const [due, setDue] = useState<BoardCard[]>([]);
  const [view, setView] = useState<BoardView>(() =>
    new URLSearchParams(location.search).get("archive") === "1" ? "archive" : "active",
  );
  useEffect(() => {
    const urlArchive = new URLSearchParams(location.search).get("archive") === "1";
    setView(urlArchive ? "archive" : "active");
  }, [location.search]);
  const [titleQuery, setTitleQuery] = useState("");
  const [sortAxis, setSortAxis] = useState<BoardSort>("priority");
  const [sortDirection, setSortDirection] = useState<BoardSortDir>("asc");
  const [dateMode, setDateMode] = useState<BoardDateFilterMode>("any");
  const [dateDay, setDateDay] = useState("");
  const [swimlanesOpen, setSwimlanesOpen] = useState(false);

  const [dateStyle] = useState<DateStyle>(() => readDateStyle());
  const [military] = useState(() => readMilitaryTime());

  // Inline column & card drafts
  const [addingComposerKey, setAddingComposerKey] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState("");
  const [newCardDescription, setNewCardDescription] = useState("");
  const [newCardPriority, setNewCardPriority] = useState("");
  const [newCardTemplateId, setNewCardTemplateId] = useState("");
  const [newCardSubmitting, setNewCardSubmitting] = useState(false);
  const [editingColumn, setEditingColumn] = useState<number | null>(null);
  const [columnDraft, setColumnDraft] = useState("");
  const columnInputRef = useRef<HTMLInputElement>(null);
  const committingColumnRef = useRef<number | null>(null);
  const closeColumnRafRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (closeColumnRafRef.current !== null) {
        cancelAnimationFrame(closeColumnRafRef.current);
      }
    },
    [],
  );
  const [newColumnOpen, setNewColumnOpen] = useState(false);
  const [newColumnName, setNewColumnName] = useState("");
  const [dropColumnId, setDropColumnId] = useState<number | null>(null);
  const [collapsedColumns, setCollapsedColumns] = useState<Record<number, boolean>>({});

  // Card Inspector slide-over
  const [panelId, setPanelId] = useState<number | null>(null);
  const panelIdRef = useRef<number | null>(panelId);
  panelIdRef.current = panelId;

  // Archive bulk selection
  const [archiveChecked, setArchiveChecked] = useState<number[]>([]);

  // Overlays & dialogs
  const [cursorId, setCursorId] = useState<number | null>(null);

  const {
    groups: boardGroups,
    boards: boardList,
    boardId,
    columns,
    cards,
    archived,
    loading: workspaceLoading,
    error,
    setColumns,
    setCards,
    setArchived,
    setError,
    refreshWorkspace,
  } = useBoardsWorkspace({
    search: location.search,
    locationState: location.state,
    onBoardSwitched: () => {
      setPanelId(null);
      setArchiveChecked([]);
      setDiabloThreads({});
    },
    onDeepLinkCard: (deepCardId) => {
      setPanelId(deepCardId);
      setCursorId(deepCardId);
    },
  });

  const boardIdRef = useRef<number | null>(boardId);
  boardIdRef.current = boardId;
  const hasBlockingModal = useHasBlockingModal();
  const [inspectorMode, setInspectorMode] = useState<"preview" | "edit">("preview");
  const [editTitle, setEditTitle] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<CardEventRecord[]>([]);
  const [diabloThreads, setDiabloThreads] = useState<Record<number, CardDiabloLine[]>>({});
  const [dispatchedIds, setDispatchedIds] = useState<Record<number, boolean>>({});
  const [diabloBusy, setDiabloBusy] = useState<number | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [queuePromptCard, setQueuePromptCard] = useState<BoardCard | null>(null);
  const [ask, setAsk] = useState<
    | { kind: "complete"; card: BoardCard }
    | { kind: "column"; column: BoardColumn }
    | { kind: "delete-card"; id: number; title: string }
    | { kind: "delete-many"; ids: number[] }
    | null
  >(null);

  const boardNow = useRef<number | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const triggerCardRef = useRef<number | null>(null);
  const undoStack = useRef<
    | { kind: "complete"; id: number; completed: boolean }
    | { kind: "create"; id: number }
    | null
  >(null);
  const skipUndo = useRef(false);

  boardNow.current = boardId;

  const sheet = columns.filter((column) => column.board_id === boardId);
  const openCard = [...(cards ?? []), ...archived].find((card) => card.id === panelId) ?? null;
  const panelDirty =
    openCard !== null &&
    (editTitle.trim() !== openCard.title || noteDraft !== (openCard.description ?? ""));

  // Sync Card Inspector drafts whenever openCard identity changes (including deep-links & store refresh)
  useEffect(() => {
    if (!openCard) {
      return;
    }
    setEditTitle(openCard.title);
    setNoteDraft(openCard.description ?? "");
  }, [openCard?.id, openCard?.title, openCard?.description]);

  // Reset to Preview when opening a card; focus title when entering Edit; restore card focus on close
  const closePanel = useCallback(() => {
    const returnId = triggerCardRef.current;
    setPanelId(null);
    setInspectorMode("preview");
    if (returnId !== null) {
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-card="${returnId}"]`);
        el?.focus();
      }, 0);
    }
  }, []);

  useEffect(() => {
    if (panelId !== null) {
      triggerCardRef.current = panelId;
      setInspectorMode("preview");
    }
  }, [panelId]);

  useEffect(() => {
    if (panelId !== null && inspectorMode === "edit") {
      window.setTimeout(() => {
        titleInputRef.current?.focus();
      }, 0);
    }
  }, [panelId, inspectorMode]);

  // Register overlays on Shell's deterministic Esc dismiss stack
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  useDismissLayer("board-palette", DISMISS_PRIORITY.boardOverlay, paletteOpen, closePalette);
  useDismissLayer("board-help", DISMISS_PRIORITY.boardOverlay, helpOpen, closeHelp);
  useDismissLayer("card-inspector", DISMISS_PRIORITY.cardDetailPane, panelId !== null, closePanel);

  // Publish active card scope to Agent Drawer
  usePublishScope(
    openCard === null
      ? null
      : {
          scopeType: "card",
          scopeId: String(openCard.id),
          label: openCard.title,
          dirty: panelDirty,
        },
  );

  // Due reminders for current board
  useEffect(() => {
    if (boardId === null) {
      return;
    }
    desk
      .dueBoardCards(localNow())
      .then((rows) => {
        if (boardNow.current === boardId) {
          setDue(rows.filter((card) => card.board_id === boardId));
        }
      })
      .catch(() => undefined);
  }, [boardId, cards]);

  // Card activity history & Diablo thread when inspector opens
  useEffect(() => {
    if (panelId === null) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    desk
      .listCardEvents(panelId)
      .then((rows) => {
        if (!cancelled) {
          setHistory(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHistory([]);
        }
      });
    desk
      .listCardDiabloLines(panelId)
      .then((lines) => {
        if (!cancelled) {
          setDiabloThreads((current) => ({ ...current, [panelId]: lines }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [panelId, cards]);

  function switchView(nextView: BoardView) {
    setView(nextView);
    const params = new URLSearchParams(location.search);
    if (nextView === "archive") {
      params.set("archive", "1");
    } else {
      params.delete("archive");
    }
    void navigate({ pathname: "/boards", search: `?${params.toString()}` }, { replace: true });
  }

  function matches(card: BoardCard): boolean {
    return cardMatches(card, { title: titleQuery, dateMode, day: dateDay, done: "any" });
  }

  function orderedCards(list: BoardCard[]): BoardCard[] {
    return sortBoardCards(list, sortAxis, sortDirection);
  }

  function openPanel(card: BoardCard) {
    setPanelId(card.id);
    setEditTitle(card.title);
    setNoteDraft(card.description ?? "");
  }

  function openTopCardComposer(composerKey: string) {
    if (addingComposerKey === composerKey) {
      setAddingComposerKey(null);
      return;
    }
    setAddingComposerKey(composerKey);
    setNewCardTitle("");
    setNewCardDescription("");
    setNewCardPriority("");
    setNewCardTemplateId("");
  }

  function closeTopCardComposer() {
    setAddingComposerKey(null);
    setNewCardTitle("");
    setNewCardDescription("");
    setNewCardPriority("");
    setNewCardTemplateId("");
  }

  async function addCard(columnId: number) {
    if (boardId === null || newCardSubmitting) return;
    const title = newCardTitle.trim();
    if (title.length === 0) return;
    const parsedPriority = readPriority(newCardPriority);
    if (parsedPriority === undefined) {
      setError("Priority must be a whole number from 1 to 99.");
      return;
    }
    const cleanDescription = newCardDescription.trim().length > 0 ? newCardDescription.trim() : null;
    setNewCardSubmitting(true);
    setError(null);
    try {
      const next = await desk.addBoardCardWithDetails(
        boardId,
        columnId,
        title,
        cleanDescription,
        parsedPriority,
      );
      setCards(next);
      closeTopCardComposer();
      const created = next
        .filter((c) => c.column_id === columnId)
        .reduce<BoardCard | null>((best, card) => (!best || card.id > best.id ? card : best), null);
      if (created) {
        undoStack.current = { kind: "create", id: created.id };
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setNewCardSubmitting(false);
    }
  }

  async function saveTitle(id: number) {
    const trimmed = editTitle.trim();
    if (!openCard) return;
    if (trimmed.length === 0) {
      setEditTitle(openCard.title);
      return;
    }
    if (trimmed === openCard.title) return;
    setSaving(true);
    setError(null);
    try {
      setCards(await desk.updateBoardCard(id, trimmed));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function saveDescription(id: number) {
    if (!openCard || noteDraft === (openCard.description ?? "")) return;
    setError(null);
    try {
      setCards(await desk.setBoardCardDescription(id, noteDraft));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function place(
    id: number,
    columnId: number,
    index: number | null,
    assignee: BoardCard["assignee"],
  ) {
    setError(null);
    try {
      setCards(await desk.placeBoardCard(id, columnId, index, assignee));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function moveColumn(id: number, index: number) {
    setError(null);
    try {
      setColumns(await desk.moveColumn(id, index));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function createColumn() {
    if (boardId === null) return;
    const name = newColumnName.trim();
    if (name.length === 0) return;
    setError(null);
    try {
      setColumns(await desk.createColumn(boardId, name));
      setNewColumnName("");
      setNewColumnOpen(false);
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function closeColumnEditorDeferred(id: number) {
    if (closeColumnRafRef.current !== null) {
      cancelAnimationFrame(closeColumnRafRef.current);
    }
    closeColumnRafRef.current = requestAnimationFrame(() => {
      closeColumnRafRef.current = null;
      setEditingColumn((current) => (current === id ? null : current));
      if (committingColumnRef.current === id) {
        committingColumnRef.current = null;
      }
    });
  }

  async function renameColumn(id: number) {
    const gate = beginColumnRenameCommit(committingColumnRef.current, id);
    if (!gate.allowed) {
      return;
    }
    committingColumnRef.current = gate.nextInFlightId;
    columnInputRef.current?.blur();
    const name = columnDraft.trim();
    if (name.length === 0) {
      closeColumnEditorDeferred(id);
      return;
    }
    setError(null);
    try {
      setColumns(await desk.renameColumn(id, name));
      closeColumnEditorDeferred(id);
    } catch (err: unknown) {
      committingColumnRef.current = null;
      setError(errorMessage(err));
    }
  }

  async function removeColumn(id: number) {
    setError(null);
    try {
      setColumns(await desk.deleteColumn(id));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setCompleted(id: number, completed: boolean) {
    const card = (cards ?? []).find((item) => item.id === id);
    if (!skipUndo.current && card) {
      undoStack.current = { kind: "complete", id, completed: card.completed_at !== null };
    }
    if (completed && card && card.cadence !== null && card.card_date === null) {
      setError("This card repeats and has no date, so completing it finishes it.");
    } else {
      setError(null);
    }
    const startBoardId = boardId;
    const nextAfterComplete =
      panelId === id && view === "active" && completed
        ? pickCardAfterRemoval(openColumnCardIds, id)
        : undefined;
    try {
      const nextCards = await desk.setBoardCardCompleted(id, completed);
      setCards(nextCards);
      if (
        nextAfterComplete !== undefined &&
        panelIdRef.current === id &&
        boardIdRef.current === startBoardId
      ) {
        const stillVisible = nextCards.some(
          (item) => item.id === id && item.completed_at === null && matches(item),
        );
        if (!stillVisible) {
          if (
            nextAfterComplete !== null &&
            nextCards.some((item) => item.id === nextAfterComplete && item.completed_at === null)
          ) {
            setPanelId(nextAfterComplete);
          } else {
            closePanel();
          }
        }
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function archive(id: number) {
    if (boardId === null) return;
    setError(null);
    try {
      const next = await desk.archiveBoardCard(id);
      setCards(next);
      setArchived(await desk.listArchivedBoardCards(boardId));
      if (panelId === id) {
        closePanel();
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function restore(id: number) {
    if (boardId === null) return;
    setError(null);
    try {
      const next = await desk.restoreBoardCard(id);
      setCards(next);
      setArchived(await desk.listArchivedBoardCards(boardId));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function removeCard(id: number) {
    if (boardId === null) return;
    setError(null);
    try {
      await desk.deleteBoardCard(id);
      setArchived(await desk.listArchivedBoardCards(boardId));
      setArchiveChecked((current) => current.filter((item) => item !== id));
      if (panelId === id) {
        closePanel();
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function removeMany(ids: number[]) {
    if (boardId === null) return;
    setError(null);
    try {
      for (const id of ids) {
        await desk.deleteBoardCard(id);
      }
      setArchived(await desk.listArchivedBoardCards(boardId));
      setArchiveChecked([]);
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setDate(id: number, day: string) {
    const cardDate = day.length > 0 ? day : null;
    setError(null);
    try {
      const next = await desk.setBoardCardDate(id, cardDate);
      setCards(next);
      if (cardDate !== null && readDiabloDatePrompt(localStorage)) {
        const updated = next.find((item) => item.id === id);
        if (updated && updated.card_type === "advanced" && updated.diablo_marked_at === null) {
          setQueuePromptCard(updated);
        }
      }
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setTime(id: number, at: string) {
    setError(null);
    try {
      setCards(await desk.setBoardCardTime(id, at.length > 0 ? at : null));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setType(id: number, cardType: "simple" | "advanced") {
    setError(null);
    try {
      setCards(await desk.setBoardCardType(id, cardType));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setPriority(id: number, priority: number | null) {
    setError(null);
    try {
      setCards(await desk.setBoardCardPriority(id, priority));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setAssignee(id: number, assignee: BoardCard["assignee"]) {
    setError(null);
    try {
      setCards(await desk.setBoardCardAssignee(id, assignee));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setCadence(id: number, cadence: BoardCard["cadence"]) {
    setError(null);
    try {
      setCards(await desk.setBoardCardCadence(id, cadence));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function setReminder(id: number, minutes: string) {
    const lead = minutes.trim().length === 0 ? null : Number(minutes);
    if (lead !== null && (!Number.isInteger(lead) || lead < 0)) {
      setError("A reminder lead is zero or more minutes.");
      return;
    }
    setError(null);
    try {
      setCards(await desk.setBoardCardReminder(id, lead));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function markForDiablo(id: number, marked: boolean) {
    setError(null);
    try {
      setCards(await desk.setBoardCardDiabloMark(id, marked));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function confirmDiablo(id: number) {
    if (diabloBusy !== null) return;
    setError(null);
    setDiabloBusy(id);
    try {
      const lines = await desk.confirmDiabloCard(id);
      setDiabloThreads((current) => ({ ...current, [id]: lines }));
      setDispatchedIds((current) => ({ ...current, [id]: true }));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setDiabloBusy(null);
    }
  }

  async function dismissReminder(id: number) {
    setError(null);
    try {
      setCards(await desk.dismissBoardCardReminder(id));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function undoLast() {
    const last = undoStack.current;
    if (!last) return;
    undoStack.current = null;
    skipUndo.current = true;
    try {
      if (last.kind === "complete") {
        await setCompleted(last.id, last.completed);
      } else if (last.kind === "create") {
        await archive(last.id);
      }
    } finally {
      skipUndo.current = false;
    }
  }

  function paletteEntries(): PaletteEntry[] {
    const query = paletteQuery.trim().toLowerCase();
    const entries: PaletteEntry[] = [];
    let cardCount = 0;
    for (const card of (cards ?? []).filter((c) => c.completed_at === null)) {
      if (query.length > 0 && !card.title.toLowerCase().includes(query)) continue;
      if (query.length === 0 && cardCount >= 6) break;
      const column = sheet.find((item) => item.id === card.column_id);
      entries.push({
        id: `card-${card.id}`,
        kind: "card",
        label: card.title,
        hint: column?.name ?? "Card",
      });
      cardCount += 1;
    }
    for (const board of boardList) {
      if (query.length === 0 || !board.name.toLowerCase().includes(query)) continue;
      entries.push({ id: `board-${board.id}`, kind: "board", label: board.name, hint: "Switch board" });
    }
    entries.push({
      id: "action-create",
      kind: "action",
      label: paletteQuery.trim().length > 0 ? `Create “${paletteQuery.trim()}”` : "Create a card",
      hint: "Action",
    });
    return entries;
  }

  function runPalette(index: number) {
    const entries = paletteEntries();
    const chosen = entries[Math.min(index, entries.length - 1)];
    setPaletteOpen(false);
    if (!chosen) return;
    if (chosen.kind === "card") {
      const id = Number(chosen.id.slice(5));
      const found = (cards ?? []).find((c) => c.id === id);
      if (found) openPanel(found);
      return;
    }
    if (chosen.kind === "board") {
      const id = Number(chosen.id.slice(6));
      void navigate({ pathname: "/boards", search: `?board=${id}` });
      return;
    }
    if (chosen.id === "action-create" && sheet[0] && boardId !== null) {
      const title = paletteQuery.trim();
      if (title.length > 0) {
        void desk.addBoardCard(boardId, sheet[0].id, title).then(setCards);
      }
    }
  }

  // Board-local shortcuts (no Escape or Tab hijacking — Escape is handled by Shell's useDismissLayer!)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteQuery("");
        setPaletteIndex(0);
        setPaletteOpen((open) => !open);
        return;
      }
      if (paletteOpen) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setPaletteIndex((i) => i + 1);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          setPaletteIndex((i) => Math.max(0, i - 1));
        } else if (event.key === "Enter") {
          event.preventDefault();
          runPalette(paletteIndex);
        }
        return;
      }
      if (isEditableKeyboardEvent(event)) return;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        void undoLast();
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        filterRef.current?.focus();
        return;
      }
      if (event.key === "?") {
        event.preventDefault();
        setHelpOpen((open) => !open);
        return;
      }
      if (
        (event.key === "e" || event.key === "E") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        panelId !== null &&
        inspectorMode === "preview"
      ) {
        event.preventDefault();
        setInspectorMode("edit");
        return;
      }
      if (
        panelId !== null &&
        inspectorMode === "preview" &&
        openColumnCardIds.includes(panelId) &&
        !helpOpen &&
        ask === null &&
        queuePromptCard === null &&
        !hasBlockingModal() &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          event.preventDefault();
          const prevId = adjacentColumnCardId(openColumnCardIds, panelId, -1);
          if (prevId !== null) {
            setPanelId(prevId);
          }
          return;
        }
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          event.preventDefault();
          const nextId = adjacentColumnCardId(openColumnCardIds, panelId, 1);
          if (nextId !== null) {
            setPanelId(nextId);
          }
          return;
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function openSlot(columnId: number, targetCardId: number, movingId: number): number {
    const colCards = orderedCards(
      (cards ?? []).filter((c) => c.column_id === columnId && c.completed_at === null && c.id !== movingId),
    );
    return colCards.findIndex((c) => c.id === targetCardId);
  }

  const activeCards = (cards ?? []).filter((c) => c.completed_at === null);
  const completedCards = (cards ?? []).filter((c) => c.completed_at !== null);
  const panelLines = openCard ? (diabloThreads[openCard.id] ?? []) : [];
  const panelLatestDiablo = [...panelLines].reverse().find((l) => l.role !== "user") ?? null;
  const panelQueued = openCard !== null && openCard.diablo_marked_at !== null;
  const panelDispatched = openCard !== null && (dispatchedIds[openCard.id] || panelLines.length > 0);
  const panelThinking = openCard !== null && diabloBusy === openCard.id;
  const panelArchived = openCard !== null && openCard.archived_at !== null;

  const visibleSwimlanes = swimlanesOpen
    ? SWIMLANES.filter(
        (swim) =>
          swim.id === "" ||
          activeCards.some((card) => matches(card) && (card.assignee ?? "") === swim.id),
      )
    : ([{ id: "__all__", label: "" }] as const);

  const openColumnCardIds: number[] = (() => {
    if (view !== "active" || openCard === null || openCard.archived_at !== null) {
      return [];
    }
    const colCards = activeCards.filter(
      (card) => card.column_id === openCard.column_id && matches(card),
    );
    if (swimlanesOpen) {
      const ids: number[] = [];
      for (const swim of visibleSwimlanes) {
        const laneCards = orderedCards(
          colCards.filter((card) => (card.assignee ?? "") === swim.id),
        );
        for (const card of laneCards) {
          ids.push(card.id);
        }
      }
      return ids;
    }
    return orderedCards(colCards).map((card) => card.id);
  })();
  const openColumnIndex = openCard !== null ? openColumnCardIds.indexOf(openCard.id) : -1;

  const desktopPaneToggle = (
    <button
      type="button"
      className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--desk-radius)*0.6)] text-muted-foreground hover:bg-accent hover:text-foreground"
      aria-expanded={desktopPaneOpen}
      aria-label={desktopPaneOpen ? "Collapse board list" : "Expand board list"}
      onClick={() => setDesktopPaneOpen((current) => !current)}
    >
      {desktopPaneOpen ? (
        <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <PanelLeft size={16} strokeWidth={1.5} aria-hidden="true" />
      )}
    </button>
  );

  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Desktop Boards Rail */}
      {!isCompactViewport ? (
        <aside
          className={
            desktopPaneOpen
              ? "flex w-56 shrink-0 flex-col border-r border-border bg-card/70"
              : "flex w-10 shrink-0 flex-col items-center border-r border-border bg-card/70 py-2"
          }
          aria-label="Boards"
        >
          {desktopPaneOpen ? (
            <BoardPane
              corner={desktopPaneToggle}
              groups={boardGroups}
              boards={boardList}
              onMutated={() => refreshWorkspace()}
            />
          ) : (
            desktopPaneToggle
          )}
        </aside>
      ) : null}

      {/* Compact (<= 640px) Boards Drawer */}
      {isCompactViewport && compactPaneOpen ? (
        <>
          <div
            className="fixed inset-0 z-30 bg-background/50 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={closeCompactPane}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Boards"
            className="fixed inset-y-0 left-0 z-40 flex w-64 max-w-[85vw] flex-col border-r border-border bg-card shadow-xl"
          >
            <BoardPane
              groups={boardGroups}
              boards={boardList}
              onMutated={() => refreshWorkspace()}
              onBoardSelected={closeCompactPane}
              corner={
                <button
                  type="button"
                  aria-label="Close board list"
                  onClick={closeCompactPane}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--desk-radius)*0.6)] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X size={15} strokeWidth={1.5} aria-hidden="true" />
                </button>
              }
            />
          </aside>
        </>
      ) : null}

    <main className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Unified Board Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/60 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          {isCompactViewport ? (
            <button
              ref={compactPaneTriggerRef}
              type="button"
              aria-expanded={compactPaneOpen}
              aria-label="Open board list"
              onClick={() => setCompactPaneOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <PanelLeft size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Boards</span>
            </button>
          ) : null}
        <div
          className="inline-flex rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background p-0.5"
          role="tablist"
          aria-label="Board views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === "active"}
            className={`rounded-[calc(var(--desk-radius)*0.45)] px-2.5 py-1 font-medium transition-colors ${
              view === "active"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => switchView("active")}
          >
            Active ({activeCards.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "completed"}
            className={`rounded-[calc(var(--desk-radius)*0.45)] px-2.5 py-1 font-medium transition-colors ${
              view === "completed"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => switchView("completed")}
          >
            Completed ({completedCards.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "archive"}
            className={`inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.45)] px-2.5 py-1 font-medium transition-colors ${
              view === "archive"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => switchView("archive")}
          >
            <Archive size={12} strokeWidth={1.5} aria-hidden="true" />
            Archive ({archived.length})
          </button>
        </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search
              size={13}
              className="pointer-events-none absolute left-2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={filterRef}
              value={titleQuery}
              onChange={(event) => setTitleQuery(event.currentTarget.value)}
              placeholder="Filter titles (/)"
              aria-label="Filter by title"
              className="w-40 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background py-1 pr-2 pl-7 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="inline-flex items-center gap-1">
            <select
              aria-label="Sort cards by"
              value={sortAxis}
              onChange={(event) => setSortAxis(parseSortAxis(event.currentTarget.value))}
              className="rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 py-1 text-xs text-foreground"
            >
              <option value="priority">Sort: Priority</option>
              <option value="date">Sort: Date</option>
              <option value="title">Sort: Title</option>
            </select>
            <button
              type="button"
              aria-label={sortDirection === "asc" ? "Ascending sort" : "Descending sort"}
              title={sortDirection === "asc" ? "Ascending" : "Descending"}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background hover:bg-accent"
              onClick={() => setSortDirection((d) => (d === "asc" ? "desc" : "asc"))}
            >
              {sortDirection === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
            </button>
          </div>

          {sortAxis === "date" ? (
            <div className="inline-flex items-center gap-1">
              <select
                aria-label="Filter by date"
                value={dateMode}
                onChange={(event) => setDateMode(parseDateFilterMode(event.currentTarget.value))}
                className="rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 py-1 text-xs"
              >
                <option value="any">Any date</option>
                <option value="on">On</option>
                <option value="before">Before</option>
                <option value="after">After</option>
                <option value="empty">No date</option>
              </select>
              {dateMode === "on" || dateMode === "before" || dateMode === "after" ? (
                <input
                  type="date"
                  aria-label="Filter date"
                  value={dateDay}
                  onChange={(event) => setDateDay(event.currentTarget.value)}
                  className="rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2 py-1 text-xs"
                />
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            aria-pressed={swimlanesOpen}
            className={`inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border px-2.5 py-1 font-medium transition-colors ${
              swimlanesOpen
                ? "border-primary bg-accent text-accent-foreground"
                : "border-border bg-background text-foreground hover:bg-accent"
            }`}
            onClick={() => setSwimlanesOpen((open) => !open)}
          >
            <Columns3 size={13} strokeWidth={1.5} aria-hidden="true" />
            Swimlanes
          </button>

          {view === "active" ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-primary px-2.5 py-1 font-medium text-primary-foreground"
              onClick={() => setNewColumnOpen(true)}
            >
              <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
              Column
            </button>
          ) : null}
        </div>
      </header>

      {error ? (
        <div
          className="flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
          role="alert"
        >
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      ) : null}

      {due.length > 0 ? (
        <section
          className="flex flex-wrap items-center gap-2 border-b border-border bg-accent/40 px-4 py-1.5 text-xs"
          aria-label="Due reminders"
        >
          <Bell size={13} className="text-primary" aria-hidden="true" />
          <span className="font-medium">Due:</span>
          {due.map((card) => (
            <span
              key={card.id}
              className="inline-flex items-center gap-1.5 rounded border border-border bg-card px-2 py-0.5"
            >
              <button
                type="button"
                className="font-medium hover:underline"
                onClick={() => openPanel(card)}
              >
                {card.title}
              </button>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => void dismissReminder(card.id)}
              >
                Dismiss
              </button>
            </span>
          ))}
        </section>
      ) : null}

      {/* Main Content Stage */}
      <div
        className={
          view === "active" && !swimlanesOpen
            ? "flex min-h-0 flex-1 flex-col overflow-hidden"
            : "min-h-0 flex-1 overflow-auto"
        }
      >
        {(workspaceLoading || cards === null) && error === null ? (
          <div className="flex h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Opening board…
          </div>
        ) : boardId === null ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
            <Columns3 size={24} className="opacity-40" aria-hidden="true" />
            <p className="font-medium text-foreground">No boards yet</p>
            <p className="max-w-xs">
              Create a board in the Boards list to start organizing columns and cards.
            </p>
          </div>
        ) : view === "archive" ? (
          <section className="mx-auto max-w-3xl space-y-3 p-4" aria-label="Archive">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  className="rounded border border-border bg-card px-2.5 py-1 hover:bg-accent"
                  disabled={archived.length === 0}
                  onClick={() =>
                    setArchiveChecked((cur) =>
                      cur.length === archived.length ? [] : archived.map((c) => c.id),
                    )
                  }
                >
                  {archiveChecked.length === archived.length && archived.length > 0
                    ? "Clear selection"
                    : "Select all"}
                </button>
                <button
                  type="button"
                  disabled={archiveChecked.length === 0}
                  className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-destructive disabled:opacity-40"
                  onClick={() => setAsk({ kind: "delete-many", ids: [...archiveChecked] })}
                >
                  Delete selected ({archiveChecked.length})
                </button>
              </div>
              <span className="text-xs text-muted-foreground">
                Archived cards stay safe until permanently deleted.
              </span>
            </div>

            {archived.length === 0 ? (
              <p className="rounded-[var(--desk-radius)] border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                Archive is empty.
              </p>
            ) : (
              <ul className="space-y-2">
                {archived.map((card) => (
                  <li
                    key={card.id}
                    className="flex items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-xs"
                  >
                    <label className="flex min-w-0 flex-1 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={archiveChecked.includes(card.id)}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setArchiveChecked((cur) =>
                            checked ? [...cur, card.id] : cur.filter((id) => id !== card.id),
                          );
                        }}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">{card.title}</div>
                        {card.description ? (
                          <div className="truncate text-muted-foreground">{card.description}</div>
                        ) : null}
                      </div>
                    </label>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-accent"
                        onClick={() => void restore(card.id)}
                      >
                        <RotateCcw size={12} aria-hidden="true" />
                        Restore
                      </button>
                      <button
                        type="button"
                        className="rounded border border-destructive/40 px-2 py-1 text-destructive hover:bg-destructive/10"
                        onClick={() => setAsk({ kind: "delete-card", id: card.id, title: card.title })}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : view === "completed" ? (
          <section className="mx-auto max-w-3xl space-y-2 p-4" aria-label="Completed cards">
            {completedCards.length === 0 ? (
              <p className="rounded-[var(--desk-radius)] border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No completed cards yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {orderedCards(completedCards.filter(matches)).map((card) => {
                  const col = sheet.find((c) => c.id === card.column_id);
                  return (
                    <li
                      key={card.id}
                      className="flex items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-xs"
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => openPanel(card)}
                      >
                        <div className="truncate font-medium text-foreground line-through opacity-80">
                          {card.title}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {col?.name ?? "Column"}
                          {card.priority !== null ? ` · P${card.priority}` : ""}
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          className="rounded border border-border px-2 py-1 hover:bg-accent"
                          onClick={() => void setCompleted(card.id, false)}
                        >
                          Reopen
                        </button>
                        <button
                          type="button"
                          className="rounded border border-border px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                          onClick={() => void archive(card.id)}
                        >
                          Archive
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : (
          <div
            className={
              swimlanesOpen
                ? "flex flex-col gap-5 p-4"
                : "flex min-h-0 flex-1 flex-col p-4"
            }
          >
            {visibleSwimlanes.map((swim) => {
              const isAll = swim.id === "__all__";
              const swimCount = activeCards.filter(
                (card) => matches(card) && (isAll || (card.assignee ?? "") === swim.id),
              ).length;
              return (
                <section
                  key={swim.id || "unassigned"}
                  className={isAll ? "flex min-h-0 flex-1 flex-col space-y-2" : "space-y-2"}
                >
                  {!isAll ? (
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <span>{swim.label}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal">
                        {swimCount}
                      </span>
                    </div>
                  ) : null}
                  <div
                    className={
                      isAll
                        ? "flex min-h-0 flex-1 items-start gap-4 overflow-x-auto pb-5"
                        : "flex items-start gap-4 overflow-x-auto pb-5"
                    }
                  >
                    {sheet.length === 0 && isAll ? (
                      <div className="flex w-[296px] shrink-0 flex-col items-start gap-2 rounded-[var(--desk-radius)] border border-dashed border-border bg-card/40 p-4 text-xs text-muted-foreground">
                        <p className="font-medium text-foreground">Blank board</p>
                        <p>Add your first column to start placing cards here.</p>
                        <button
                          type="button"
                          onClick={() => setNewColumnOpen(true)}
                          className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
                        >
                          <Plus size={13} aria-hidden="true" />
                          Add first column
                        </button>
                      </div>
                    ) : null}
                    {sheet.map((column) => {
                      const listed = orderedCards(
                        activeCards.filter(
                          (card) =>
                            card.column_id === column.id &&
                            matches(card) &&
                            (isAll || (card.assignee ?? "") === swim.id),
                        ),
                      );
                      const showAdd = isAll || swim.id === "";
                      const composerKey = `${swim.id}:${column.id}`;
                      const composerOpen = showAdd && addingComposerKey === composerKey;
                      const isCollapsed = collapsedColumns[column.id] === true;
                      if (isCollapsed) {
                        return (
                          <section
                            key={column.id}
                            aria-label={`${column.name} (collapsed)`}
                            className={[
                              "flex w-11 shrink-0 flex-col items-center gap-2 rounded-[var(--desk-radius)] border border-border bg-card/50 py-2.5 transition-shadow",
                              dropColumnId === column.id ? "ring-2 ring-primary/40" : "",
                            ].join(" ")}
                            onDragOver={(event) => {
                              event.preventDefault();
                              if (dropColumnId !== column.id) {
                                setDropColumnId(column.id);
                              }
                            }}
                            onDragLeave={(event) => {
                              if (
                                event.relatedTarget instanceof Node &&
                                event.currentTarget.contains(event.relatedTarget)
                              ) {
                                return;
                              }
                              setDropColumnId((cur) => (cur === column.id ? null : cur));
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              setDropColumnId(null);
                              const raw = event.dataTransfer.getData("text/plain");
                              if (raw.startsWith("column:")) {
                                const moving = Number(raw.slice(7));
                                const index = sheet.findIndex((item) => item.id === column.id);
                                if (moving > 0 && moving !== column.id && index >= 0) {
                                  void moveColumn(moving, index);
                                }
                                return;
                              }
                              const id = Number(raw);
                              if (id > 0) {
                                const movingCard = (cards ?? []).find((item) => item.id === id);
                                const nextAssignee = isAll
                                  ? (movingCard?.assignee ?? null)
                                  : swim.id === ""
                                    ? null
                                    : swim.id;
                                void place(id, column.id, null, nextAssignee);
                              }
                            }}
                          >
                            <button
                              type="button"
                              aria-label={`Expand ${column.name}`}
                              title={`Expand ${column.name}`}
                              className="flex flex-col items-center gap-2 text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                setCollapsedColumns((cur) => ({ ...cur, [column.id]: false }))
                              }
                            >
                              <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
                              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium">
                                {listed.length}
                              </span>
                              <span
                                className="max-h-40 truncate text-[11px] font-semibold tracking-wide"
                                style={{ writingMode: "vertical-rl" }}
                              >
                                {column.name}
                              </span>
                            </button>
                          </section>
                        );
                      }
                      return (
                        <section
                          key={column.id}
                          aria-label={column.name}
                          className={[
                            "relative flex w-[296px] shrink-0 flex-col rounded-[var(--desk-radius)] border border-border bg-card/70 p-2.5 transition-shadow",
                            isAll ? "max-h-full" : "",
                            isCustodesSkin(paint) ? "custodes-framed" : "",
                            dropColumnId === column.id ? "ring-2 ring-primary/40" : "",
                          ].join(" ")}
                          onDragOver={(event) => {
                            event.preventDefault();
                            if (dropColumnId !== column.id) {
                              setDropColumnId(column.id);
                            }
                          }}
                          onDragLeave={(event) => {
                            if (
                              event.relatedTarget instanceof Node &&
                              event.currentTarget.contains(event.relatedTarget)
                            ) {
                              return;
                            }
                            setDropColumnId((cur) => (cur === column.id ? null : cur));
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            setDropColumnId(null);
                            const raw = event.dataTransfer.getData("text/plain");
                            if (raw.startsWith("column:")) {
                              const moving = Number(raw.slice(7));
                              const index = sheet.findIndex((item) => item.id === column.id);
                              if (moving > 0 && moving !== column.id && index >= 0) {
                                void moveColumn(moving, index);
                              }
                              return;
                            }
                            const id = Number(raw);
                            if (id > 0) {
                              const movingCard = (cards ?? []).find((item) => item.id === id);
                              const nextAssignee = isAll
                                ? (movingCard?.assignee ?? null)
                                : swim.id === ""
                                  ? null
                                  : swim.id;
                              void place(id, column.id, null, nextAssignee);
                            }
                          }}
                        >
                          <FactionCorners paint={paint} />
                          <div
                            className="mb-2 flex items-center justify-between gap-1 px-1"
                            draggable={editingColumn !== column.id}
                            onDragStart={(event) => {
                              if (editingColumn === column.id) {
                                event.preventDefault();
                                return;
                              }
                              event.stopPropagation();
                              event.dataTransfer.setData("text/plain", `column:${column.id}`);
                              event.dataTransfer.effectAllowed = "move";
                            }}
                          >
                            {editingColumn === column.id ? (
                              <form
                                className="flex flex-1 items-center gap-1"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void renameColumn(column.id);
                                }}
                              >
                                <input
                                  ref={columnInputRef}
                                  autoFocus
                                  value={columnDraft}
                                  onChange={(event) => setColumnDraft(event.currentTarget.value)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Escape") {
                                      event.preventDefault();
                                      committingColumnRef.current = column.id;
                                      columnInputRef.current?.blur();
                                      closeColumnEditorDeferred(column.id);
                                    }
                                  }}
                                  onBlur={() => void renameColumn(column.id)}
                                  aria-label={`Rename ${column.name}`}
                                  className="min-w-0 flex-1 rounded border border-primary bg-background px-1.5 py-0.5 text-xs font-semibold outline-none"
                                />
                              </form>
                            ) : (
                              <button
                                type="button"
                                className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-semibold text-foreground"
                                onClick={() => {
                                  setEditingColumn(column.id);
                                  setColumnDraft(column.name);
                                }}
                              >
                                <span className="truncate">{column.name}</span>
                                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  {listed.length}
                                </span>
                              </button>
                            )}
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={`Collapse ${column.name}`}
                                title={`Collapse ${column.name}`}
                                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                onClick={() =>
                                  setCollapsedColumns((cur) => ({ ...cur, [column.id]: true }))
                                }
                              >
                                <ChevronLeft size={13} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                              {showAdd ? (
                                <button
                                  type="button"
                                  aria-label={`Add card to ${column.name}`}
                                  aria-expanded={composerOpen}
                                  title={`Add card to ${column.name}`}
                                  className={
                                    composerOpen
                                      ? "rounded bg-primary/15 p-1 text-primary"
                                      : "rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                  }
                                  onClick={() => openTopCardComposer(composerKey)}
                                >
                                  <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                aria-label={`Remove ${column.name}`}
                                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                onClick={() => setAsk({ kind: "column", column })}
                              >
                                <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {composerOpen ? (
                            <form
                              className="mb-2.5 flex flex-col gap-2 rounded-[calc(var(--desk-radius)*0.75)] border border-primary/40 bg-background/90 p-2.5 shadow-sm"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void addCard(column.id);
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Escape") {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  closeTopCardComposer();
                                }
                              }}
                            >
                              <input
                                autoFocus
                                value={newCardTitle}
                                maxLength={200}
                                onChange={(event) => setNewCardTitle(event.currentTarget.value)}
                                placeholder="Card title"
                                aria-label={`New card title in ${column.name}`}
                                className="w-full rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                              />
                              <textarea
                                rows={2}
                                value={newCardDescription}
                                maxLength={10000}
                                onChange={(event) => setNewCardDescription(event.currentTarget.value)}
                                onKeyDown={(event) => {
                                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                                    event.preventDefault();
                                    void addCard(column.id);
                                  }
                                }}
                                placeholder="Description (optional)"
                                aria-label={`New card description in ${column.name}`}
                                className="w-full resize-none rounded border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={99}
                                  value={newCardPriority}
                                  onChange={(event) => setNewCardPriority(event.currentTarget.value)}
                                  placeholder="#Priority (1-99)"
                                  aria-label={`New card priority in ${column.name}`}
                                  className="w-28 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                                />
                                <div className="ml-auto flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNewCardTemplateId("");
                                      setNewCardDescription("");
                                    }}
                                    className={
                                      newCardTemplateId === ""
                                        ? "rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"
                                        : "rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent/50"
                                    }
                                  >
                                    Plain
                                  </button>
                                  {cardTemplates.map((t) => (
                                    <button
                                      key={t.id}
                                      type="button"
                                      onClick={() => {
                                        setNewCardTemplateId(t.id);
                                        setNewCardDescription(t.description);
                                      }}
                                      className={
                                        newCardTemplateId === t.id
                                          ? "rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"
                                          : "rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent/50"
                                      }
                                    >
                                      {t.name}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={closeTopCardComposer}
                                  className="rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={newCardSubmitting || newCardTitle.trim().length === 0}
                                  className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-45"
                                >
                                  {newCardSubmitting ? "Adding…" : "Add"}
                                </button>
                              </div>
                            </form>
                          ) : null}

                          <ul
                            className={
                              isAll
                                ? "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5"
                                : "flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-0.5"
                            }
                          >
                            {listed.length === 0 ? (
                              <li className="px-2 py-3 text-center text-[11px] text-muted-foreground/80">
                                No cards in this column
                              </li>
                            ) : (
                              listed.map((card) => {
                                const cardDispatched =
                                  dispatchedIds[card.id] || (diabloThreads[card.id]?.length ?? 0) > 0;
                                const cardQueued = card.diablo_marked_at !== null;
                                return (
                                  <li
                                    key={card.id}
                                    data-card={card.id}
                                    tabIndex={0}
                                    draggable
                                    className={[
                                      "group cursor-pointer rounded-[calc(var(--desk-radius)*0.75)] border bg-background p-2.5 text-xs shadow-xs transition-colors",
                                      card.id === panelId || card.id === cursorId
                                        ? "border-primary ring-1 ring-primary/30"
                                        : "border-border hover:border-primary/50",
                                    ].join(" ")}
                                    onClick={() => {
                                      setCursorId(card.id);
                                      openPanel(card);
                                    }}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") {
                                        event.preventDefault();
                                        openPanel(card);
                                      }
                                    }}
                                    onDragStart={(event) => {
                                      event.dataTransfer.setData("text/plain", String(card.id));
                                      event.dataTransfer.effectAllowed = "move";
                                    }}
                                    onDragOver={(event) => event.preventDefault()}
                                    onDrop={(event) => {
                                      const raw = event.dataTransfer.getData("text/plain");
                                      if (raw.startsWith("column:")) {
                                        return;
                                      }
                                      event.preventDefault();
                                      event.stopPropagation();
                                      setDropColumnId(null);
                                      const moving = Number(raw);
                                      const slot = openSlot(column.id, card.id, moving);
                                      if (moving > 0 && slot >= 0) {
                                        const movingCard = (cards ?? []).find(
                                          (item) => item.id === moving,
                                        );
                                        const nextAssignee = isAll
                                          ? (movingCard?.assignee ?? null)
                                          : swim.id === ""
                                            ? null
                                            : swim.id;
                                        void place(moving, column.id, slot, nextAssignee);
                                      }
                                    }}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="font-medium leading-snug text-foreground">
                                        {card.title}
                                      </span>
                                      <div onClick={(event) => event.stopPropagation()}>
                                        <PriorityEntry
                                          cardId={card.id}
                                          priority={card.priority}
                                          title={card.title}
                                          face
                                          onChange={(id, priority) => void setPriority(id, priority)}
                                        />
                                      </div>
                                    </div>

                                    {(card.card_type === "advanced" && card.card_date) ||
                                    card.cadence ||
                                    (isAll && card.assignee) ||
                                    cardQueued ||
                                    cardDispatched ? (
                                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                        {card.card_type === "advanced" && card.card_date ? (
                                          <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5">
                                            <Calendar size={11} aria-hidden="true" />
                                            {formatStoredDate(card.card_date, dateStyle)}
                                          </span>
                                        ) : null}
                                        {card.cadence ? (
                                          <span
                                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                                              card.card_date
                                                ? "bg-muted"
                                                : "bg-destructive/10 text-destructive"
                                            }`}
                                          >
                                            <Repeat size={11} aria-hidden="true" />
                                            {card.cadence}
                                          </span>
                                        ) : null}
                                        {isAll && card.assignee ? (
                                          <span className="rounded bg-accent/60 px-1.5 py-0.5 text-accent-foreground">
                                            @{card.assignee}
                                          </span>
                                        ) : null}
                                        {cardDispatched ? (
                                          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-primary">
                                            Diablo
                                          </span>
                                        ) : cardQueued ? (
                                          <span className="rounded bg-muted px-1.5 py-0.5">
                                            Queued
                                          </span>
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </li>
                                );
                              })
                            )}
                          </ul>
                        </section>
                      );
                    })}

                    {/* Ghost '+ Add column' card on the right edge */}
                    {isAll ? (
                      <div className="w-[260px] shrink-0">
                        {newColumnOpen ? (
                          <form
                            className="flex flex-col gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-3 text-xs"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void createColumn();
                            }}
                          >
                            <input
                              autoFocus
                              value={newColumnName}
                              onChange={(event) => setNewColumnName(event.currentTarget.value)}
                              placeholder="Column name…"
                              aria-label="New column name"
                              className="rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="submit"
                                disabled={newColumnName.trim().length === 0}
                                className="rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground disabled:opacity-40"
                              >
                                Add column
                              </button>
                              <button
                                type="button"
                                className="rounded border border-border px-2.5 py-1 hover:bg-accent"
                                onClick={() => {
                                  setNewColumnOpen(false);
                                  setNewColumnName("");
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="flex w-full items-center justify-center gap-1.5 rounded-[var(--desk-radius)] border border-dashed border-border bg-card/30 px-4 py-3 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:bg-card hover:text-foreground"
                            onClick={() => setNewColumnOpen(true)}
                          >
                            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
                            Add column
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Slide-Over Card Inspector (strictly scoped inside Boards so AgentDrawer stays unobstructed) */}
      {openCard ? (
        <>
          <div
            className="absolute inset-0 z-20 bg-background/40 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={closePanel}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="card-inspector-heading"
            className={`absolute inset-y-0 right-0 z-30 flex w-full max-w-[420px] flex-col border-l border-border bg-card shadow-xl ${isCustodesSkin(paint) ? "custodes-framed" : ""}`}
          >
            <FactionCorners paint={paint} />
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <h2 id="card-inspector-heading" className="truncate text-sm font-semibold text-foreground">
                  {inspectorMode === "edit" ? "Edit Card" : "Card Preview"}
                </h2>
                <p className="truncate text-[11px] text-muted-foreground">
                  {openCard.board_name}
                  {columns.find((col) => col.id === openCard.column_id)
                    ? ` · ${columns.find((col) => col.id === openCard.column_id)?.name}`
                    : ""}
                  {panelDispatched ? " · Dispatched to Diablo" : panelQueued ? " · Queued for Diablo" : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {openColumnIndex >= 0 && openColumnCardIds.length > 0 ? (
                  <div className="flex items-center gap-0.5 rounded border border-border bg-background/70 px-1 py-0.5">
                    <button
                      type="button"
                      aria-label="Previous card in column"
                      title={
                        inspectorMode === "edit" && panelDirty
                          ? "Save or discard edits before switching cards"
                          : "Previous card (← / ↑)"
                      }
                      disabled={openColumnIndex <= 0 || (inspectorMode === "edit" && panelDirty)}
                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35"
                      onClick={() => {
                        if (inspectorMode === "edit" && panelDirty) return;
                        const prevId = adjacentColumnCardId(openColumnCardIds, openCard.id, -1);
                        if (prevId !== null) {
                          setPanelId(prevId);
                        }
                      }}
                    >
                      <ChevronLeft size={13} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <span className="px-1 font-mono text-[10px] text-muted-foreground">
                      {openColumnIndex + 1} / {openColumnCardIds.length}
                    </span>
                    <button
                      type="button"
                      aria-label="Next card in column"
                      title={
                        inspectorMode === "edit" && panelDirty
                          ? "Save or discard edits before switching cards"
                          : "Next card (→ / ↓)"
                      }
                      disabled={
                        openColumnIndex >= openColumnCardIds.length - 1 ||
                        (inspectorMode === "edit" && panelDirty)
                      }
                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35"
                      onClick={() => {
                        if (inspectorMode === "edit" && panelDirty) return;
                        const nextId = adjacentColumnCardId(openColumnCardIds, openCard.id, 1);
                        if (nextId !== null) {
                          setPanelId(nextId);
                        }
                      }}
                    >
                      <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
                {inspectorMode === "preview" ? (
                  <button
                    type="button"
                    title="Edit card (E)"
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
                    onClick={() => setInspectorMode("edit")}
                  >
                    <Pencil size={12} strokeWidth={1.5} aria-hidden="true" />
                    Edit
                  </button>
                ) : (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground hover:bg-accent/80"
                    onClick={() => setInspectorMode("preview")}
                  >
                    Done
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close card inspector"
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={closePanel}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </header>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              {inspectorMode === "preview" ? (
                <>
                  {/* Preview: Title & Priority */}
                  <div className="flex items-start justify-between gap-2">
                    <h3
                      title="Double-click to edit"
                      onDoubleClick={() => setInspectorMode("edit")}
                      className="min-w-0 flex-1 cursor-text text-base font-semibold leading-snug text-foreground"
                    >
                      {openCard.title}
                    </h3>
                    <PriorityEntry
                      cardId={openCard.id}
                      priority={openCard.priority}
                      title={openCard.title}
                      face={false}
                      align="right"
                      onChange={(id, priority) => void setPriority(id, priority)}
                    />
                  </div>

                  {/* Preview: Metadata Strip */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {openCard.completed_at !== null ? (
                      <span className="inline-flex items-center gap-1 rounded bg-primary/15 px-2 py-0.5 font-medium text-primary">
                        <Check size={11} aria-hidden="true" />
                        Completed
                      </span>
                    ) : null}
                    {panelArchived ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-medium text-muted-foreground">
                        <Archive size={11} aria-hidden="true" />
                        Archived
                      </span>
                    ) : null}
                    <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">
                      {openCard.assignee ? `@${openCard.assignee}` : "Unassigned"}
                    </span>
                    <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">
                      {openCard.card_type === "advanced" ? "Advanced" : "Simple"}
                    </span>
                    {openCard.card_type === "advanced" && openCard.card_date ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-foreground">
                        <Calendar size={11} aria-hidden="true" />
                        {formatStoredDate(openCard.card_date, dateStyle)}
                        {openCard.at_time ? ` · ${formatStoredTime(openCard.at_time, military)}` : ""}
                      </span>
                    ) : null}
                    {openCard.cadence ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${
                          openCard.card_date
                            ? "bg-muted text-foreground"
                            : "bg-destructive/10 text-destructive"
                        }`}
                      >
                        <Repeat size={11} aria-hidden="true" />
                        {cadenceLabel(openCard.cadence)}
                      </span>
                    ) : null}
                    {openCard.remind_minutes !== null ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-muted-foreground">
                        <Bell size={11} aria-hidden="true" />
                        {openCard.remind_minutes}m before
                      </span>
                    ) : null}
                  </div>

                  {/* Preview: Description */}
                  <section
                    aria-label="Description"
                    title="Double-click to edit"
                    onDoubleClick={() => setInspectorMode("edit")}
                    className="space-y-1.5"
                  >
                    <h4 className="font-medium text-muted-foreground">Description</h4>
                    {openCard.description && openCard.description.trim().length > 0 ? (
                      <div className="cursor-text whitespace-pre-wrap break-words rounded-[var(--desk-radius)] border border-border/70 bg-background/60 p-3 text-xs leading-relaxed text-foreground select-text">
                        {openCard.description}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setInspectorMode("edit")}
                        className="w-full rounded-[var(--desk-radius)] border border-dashed border-border bg-background/40 px-3 py-4 text-left text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                      >
                        No description yet. Click or press <kbd className="rounded border border-border px-1 py-0.5 font-mono text-[10px]">E</kbd> to add notes…
                      </button>
                    )}
                  </section>

                  {/* Preview: Diablo status/reply (ADR 0011) */}
                  {panelThinking || panelLatestDiablo ? (
                    <section className="space-y-1.5" aria-label="Diablo status">
                      <h4 className="font-medium text-muted-foreground">Diablo</h4>
                      {panelThinking ? (
                        <p className="text-[11px] text-muted-foreground">Diablo is thinking…</p>
                      ) : panelLatestDiablo ? (
                        <div className="rounded-[var(--desk-radius)] border border-border bg-background/60 p-2.5 text-[11px] leading-relaxed">
                          <span className="font-semibold text-foreground">Diablo: </span>
                          <span className="text-muted-foreground">{panelLatestDiablo.content}</span>
                        </div>
                      ) : null}
                    </section>
                  ) : null}
                </>
              ) : (
                <>
                  {/* Edit: Title & Priority */}
                  <div className="space-y-2">
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveTitle(openCard.id);
                      }}
                    >
                      <input
                        ref={titleInputRef}
                        value={editTitle}
                        onChange={(event) => setEditTitle(event.currentTarget.value)}
                        onBlur={() => void saveTitle(openCard.id)}
                        aria-label={`Title for ${openCard.title}`}
                        className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5 text-sm font-semibold text-foreground outline-none focus:border-primary"
                      />
                      <button
                        type="submit"
                        disabled={saving || editTitle.trim().length === 0 || editTitle.trim() === openCard.title}
                        className="rounded border border-border bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-40"
                      >
                        Save
                      </button>
                    </form>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Priority:</span>
                      <PriorityEntry
                        cardId={openCard.id}
                        priority={openCard.priority}
                        title={openCard.title}
                        face={false}
                        onChange={(id, priority) => void setPriority(id, priority)}
                      />
                    </div>
                  </div>

                  {/* Edit: Description */}
                  <div className="space-y-1">
                    <label
                      htmlFor="inspector-description"
                      className="font-medium text-muted-foreground"
                    >
                      Description
                    </label>
                    <textarea
                      id="inspector-description"
                      rows={5}
                      value={noteDraft}
                      placeholder="Add notes, acceptance criteria, or links…"
                      onChange={(event) => setNoteDraft(event.currentTarget.value)}
                      onBlur={() => void saveDescription(openCard.id)}
                      className="w-full resize-y rounded border border-border bg-background p-2.5 text-xs leading-relaxed text-foreground outline-none focus:border-primary"
                    />
                  </div>

                  {/* Edit: Type & Assignee */}
                  <div className="grid grid-cols-2 gap-3 rounded border border-border bg-background/60 p-3">
                    <div className="space-y-1">
                      <span className="block font-medium text-muted-foreground">Card Type</span>
                      <div className="inline-flex rounded border border-border bg-background p-0.5">
                        <button
                          type="button"
                          className={`rounded px-2 py-0.5 ${
                            openCard.card_type !== "advanced"
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-muted-foreground"
                          }`}
                          onClick={() => void setType(openCard.id, "simple")}
                        >
                          Simple
                        </button>
                        <button
                          type="button"
                          className={`rounded px-2 py-0.5 ${
                            openCard.card_type === "advanced"
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-muted-foreground"
                          }`}
                          onClick={() => void setType(openCard.id, "advanced")}
                        >
                          Advanced
                        </button>
                      </div>
                    </div>

                    <label className="space-y-1">
                      <span className="block font-medium text-muted-foreground">Assignee</span>
                      <select
                        aria-label={`Assignee for ${openCard.title}`}
                        value={openCard.assignee ?? ""}
                        onChange={(event) => {
                          const v = event.currentTarget.value;
                          void setAssignee(
                            openCard.id,
                            v === "default" || v === "frey" || v === "gabiru" ? v : null,
                          );
                        }}
                        className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                      >
                        <option value="">Unassigned</option>
                        <option value="default">default</option>
                        <option value="frey">frey</option>
                        <option value="gabiru">gabiru</option>
                      </select>
                    </label>
                  </div>

                  {/* Edit: Advanced Scheduling & Diablo */}
                  {openCard.card_type === "advanced" ? (
                    <div className="space-y-3 rounded border border-border bg-background/60 p-3">
                      <div className="grid grid-cols-2 gap-2">
                        <CardDate
                          card={openCard}
                          label={
                            openCard.card_date
                              ? formatStoredDate(openCard.card_date, dateStyle)
                              : "Add date"
                          }
                          onChange={(day) => void setDate(openCard.id, day)}
                        />
                        <CardTime
                          card={openCard}
                          military={military}
                          onInvalid={setError}
                          onChange={(at) => void setTime(openCard.id, at)}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block font-medium text-muted-foreground">Repeat</span>
                          <select
                            aria-label={`Repeat for ${openCard.title}`}
                            value={openCard.cadence ?? ""}
                            onChange={(event) => {
                              const v = event.currentTarget.value;
                              void setCadence(
                                openCard.id,
                                v === "day" || v === "week" || v === "month" ? v : null,
                              );
                            }}
                            className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                          >
                            <option value="">Does not repeat</option>
                            <option value="day">Each day</option>
                            <option value="week">Each week</option>
                            <option value="month">Each month</option>
                          </select>
                        </label>
                        {openCard.card_date !== null && openCard.at_time !== null ? (
                          <label className="space-y-1">
                            <span className="block font-medium text-muted-foreground">
                              Remind (min)
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={openCard.remind_minutes ?? ""}
                              onChange={(event) =>
                                void setReminder(openCard.id, event.currentTarget.value)
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                            />
                          </label>
                        ) : null}
                      </div>
                      {openCard.cadence && !openCard.card_date ? (
                        <p className="text-[11px] text-destructive">
                          {cadenceLabel(openCard.cadence)} — add a date or completing it will just finish.
                        </p>
                      ) : null}

                      <div className="space-y-2 border-t border-border pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className={`rounded border px-2.5 py-1 font-medium ${
                              panelQueued
                                ? "border-primary bg-accent text-accent-foreground"
                                : "border-border bg-background hover:bg-accent"
                            }`}
                            onClick={() => void markForDiablo(openCard.id, !panelQueued)}
                          >
                            {panelQueued ? "Queued for Diablo" : "Queue for Diablo"}
                          </button>
                          {panelQueued && openCard.card_date && !panelDispatched ? (
                            <button
                              type="button"
                              disabled={panelThinking}
                              className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground disabled:opacity-40"
                              onClick={() => void confirmDiablo(openCard.id)}
                            >
                              <Send size={12} aria-hidden="true" />
                              {panelThinking ? "Sending…" : "Send to Diablo"}
                            </button>
                          ) : null}
                        </div>
                        {panelQueued && !openCard.card_date ? (
                          <p className="text-[11px] text-muted-foreground">
                            Add a date before sending this card to Diablo.
                          </p>
                        ) : null}
                        {panelThinking ? (
                          <p className="text-[11px] text-muted-foreground">Diablo is thinking…</p>
                        ) : panelLatestDiablo ? (
                          <div className="rounded border border-border bg-card p-2 text-[11px]">
                            <span className="font-semibold text-foreground">Diablo: </span>
                            <span className="text-muted-foreground">{panelLatestDiablo.content}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </>
              )}

              {/* Activity Feed */}
              <section className="space-y-1.5" aria-label="Activity">
                <h3 className="font-medium text-muted-foreground">Activity</h3>
                {history.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">No changes yet.</p>
                ) : (
                  <ul className="space-y-1 border-l border-border pl-2.5 text-[11px] text-muted-foreground">
                    {[...history].reverse().map((event) => (
                      <li key={event.id} className="flex items-baseline justify-between gap-2">
                        <span>{historyLine(event)}</span>
                        <time className="shrink-0 opacity-75" dateTime={event.at}>
                          {event.at.slice(0, 16).replace("T", " ")}
                        </time>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Sticky Footer Actions */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-2.5 text-xs">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2.5 py-1.5 font-medium hover:bg-accent"
                onClick={() => {
                  const parts = [
                    `Board card "${openCard.title}" (${openCard.board_name})`,
                    openCard.priority !== null ? `Priority #${openCard.priority}` : null,
                    openCard.card_date ? `Due ${openCard.card_date}` : null,
                    openCard.description ? `\nNotes:\n${openCard.description.slice(0, 600)}` : null,
                  ].filter(Boolean);
                  openAgentDrawer(`${parts.join(" · ")}\n\nHow should we tackle this?`);
                }}
              >
                <Bot size={14} strokeWidth={1.5} aria-hidden="true" />
                Send to Hermes
              </button>
              <div className="flex items-center gap-2">
                {openCard.completed_at === null ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1.5 font-medium text-primary-foreground"
                    onClick={() => void setCompleted(openCard.id, true)}
                  >
                    <Check size={13} aria-hidden="true" />
                    Complete
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rounded border border-border px-2.5 py-1.5 hover:bg-accent"
                    onClick={() => void setCompleted(openCard.id, false)}
                  >
                    Reopen
                  </button>
                )}
                {panelArchived ? (
                  <button
                    type="button"
                    className="rounded border border-border px-2.5 py-1.5 hover:bg-accent"
                    onClick={() => void restore(openCard.id)}
                  >
                    Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rounded border border-border px-2.5 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => void archive(openCard.id)}
                  >
                    Archive
                  </button>
                )}
              </div>
            </footer>
          </aside>
        </>
      ) : null}

      {paletteOpen ? (
        <BoardPalette
          query={paletteQuery}
          entries={paletteEntries()}
          index={paletteIndex}
          onQuery={(value) => {
            setPaletteQuery(value);
            setPaletteIndex(0);
          }}
          onHover={setPaletteIndex}
          onRun={runPalette}
          onClose={closePalette}
        />
      ) : null}
      {helpOpen ? <ShortcutOverlay onClose={closeHelp} /> : null}
      {queuePromptCard ? (
        <ConfirmDialog
          title={`Queue “${queuePromptCard.title}” for Diablo?`}
          body="You saved a date on this Advanced card. Queue it so Diablo can pick it up when you sync?"
          confirmLabel="Queue for Diablo"
          onCancel={() => setQueuePromptCard(null)}
          onConfirm={() => {
            const id = queuePromptCard.id;
            setQueuePromptCard(null);
            void markForDiablo(id, true);
          }}
        />
      ) : null}
      {ask ? (
        <ConfirmDialog
          title={
            ask.kind === "complete"
              ? `Send “${ask.card.title}” to Completed?`
              : ask.kind === "column"
                ? `Delete column ${ask.column.name}?`
                : ask.kind === "delete-many"
                  ? `Delete ${ask.ids.length} archived card${ask.ids.length === 1 ? "" : "s"}?`
                  : `Delete “${ask.title}”?`
          }
          body={
            ask.kind === "complete"
              ? "The card moves to Completed until you reopen or archive it."
              : ask.kind === "column"
                ? "Move any cards off this column first."
                : "This permanently deletes the archived card(s)."
          }
          confirmLabel={ask.kind === "complete" ? "Send" : "Delete"}
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const next = ask;
            setAsk(null);
            if (next.kind === "complete") {
              void setCompleted(next.card.id, true);
            } else if (next.kind === "column") {
              void removeColumn(next.column.id);
            } else if (next.kind === "delete-many") {
              void removeMany(next.ids);
            } else {
              void removeCard(next.id);
            }
          }}
        />
      ) : null}
    </main>
    </div>
  );
}
