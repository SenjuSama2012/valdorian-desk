import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bell,
  BookOpen,
  Bot,
  Brain,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  FileText,
  Flame,
  Kanban,
  Pause,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Scale,
  Send,
  Sparkles,
  StickyNote,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { Link, useNavigate } from "react-router";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { Skeleton } from "@/components/ui/skeleton";
import { BoardTargetPicker } from "@/boards/BoardTargetPicker";
import { useDeskToast } from "@/components/ui/toast";
import { useDismissLayer, useHasBlockingModal } from "@/hooks/use-global-shortcuts";
import {
  formatDayInspectorHeading,
  isoDate,
  monthGridDays,
  parseIsoDate,
  WEEKDAYS,
} from "./calendar/calendarModel";
import { useOpenAgentDrawer, useStoreRefresh } from "./conclave/deskScope";
import { useOptionalHomelabHealth } from "./conclave/homelabHealth";
import { useTurnAlerts } from "./conclave/turnRegistry";
import { registerBeforeDeskLock } from "./App";
import { formatStoredDate, formatStoredTime, readDateStyle, readMilitaryTime } from "./dates";
import {
  useDesk,
  errorMessage,
  type AgentSummary,
  type BoardCard,
  type BoardRecord,
  type CalendarEvent,
  type DraftRecord,
  type FocusLineRecord,
  type MasteryItem,
  type ReaderBook,
} from "./desk";
import { formatCountdown, useFocusTimer } from "./focus/focusTimer";
import { useOptionalCommandUndo } from "./desk/commandUndo";
import { executeQuickCapture, parseQuickCapture } from "./desk/quickCapture";
import { useRoomUiState } from "./desk/roomUiState";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";
import {
  computeNextUpItem,
  deriveScratchpadPromotion,
  formatNextUpCountdown,
  HOME_SCRATCHPAD_MAX_BYTES,
  readHomeScratchpad,
  utf8ByteLength,
  writeHomeScratchpad,
} from "./desk/tierCHelpers";
import { Eagle, FactionEmblem, Spear } from "./emblems";
import {
  FactionCorners,
  FactionCrest,
  FactionDivider,
  FactionEpigraph,
  FactionRoomIcon,
  FactionSeal,
  FactionWatermark,
  hasFactionSkin,
} from "./faction/FactionSeam";
import { getFactionManifest } from "./faction/registry";
import {
  buildHomeDayMap,
  formatLocalNow,
  isEditableKeyboardEvent,
  planPrioritySwap,
  readCaptureDestination,
  resolveBoardId,
  selectPriorityCards,
  timeOfDayGreeting,
  writeCaptureDestination,
} from "./home/homeModel";
import { isQuietPaint, useLook, wornName } from "./look";
import { deskRooms, type DeskRoom } from "./rooms";

type CaptureTarget = "focus" | "board" | "hermes";

const FOCUS_PREVIEW_LIMIT = 5;
const PRIORITY_LIMIT = 5;
const SCHEDULE_PREVIEW_LIMIT = 6;
const VAULT_REVIEW_CACHE_TTL_MS = 60_000;

export type VaultDueDecision = {
  id: string;
  title: string;
  reviewDate: string;
  vaultId: string;
  relPath: string;
};

let vaultReviewCache: { entries: VaultDueDecision[]; fetchedAt: number } | null = null;

export function clearHomeVaultReviewCache(): void {
  vaultReviewCache = null;
}

export function Home() {
  const desk = useDesk();
  const { paint, subFaction, showEpigraph } = useLook();
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();
  const openAgentDrawer = useOpenAgentDrawer();
  const { getTargetStatus } = useTurnAlerts();
  const hasBlockingModal = useHasBlockingModal();
  const focusTimer = useFocusTimer();
  const homelabHealth = useOptionalHomelabHealth();
  const commandUndo = useOptionalCommandUndo();
  const { state: roomUi } = useRoomUiState();

  const [now, setNow] = useState(() => new Date());
  const todayIso = isoDate(now);
  const [dateStyle] = useState(() => readDateStyle());
  const [militaryTime] = useState(() => readMilitaryTime());

  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [focusLines, setFocusLines] = useState<FocusLineRecord[]>([]);
  const [pinnedCard, setPinnedCard] = useState<BoardCard | null>(null);
  const [allActiveCards, setAllActiveCards] = useState<BoardCard[]>([]);
  const [books, setBooks] = useState<ReaderBook[]>([]);
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [dueCards, setDueCards] = useState<BoardCard[]>([]);
  const [dueMasteryItems, setDueMasteryItems] = useState<MasteryItem[]>([]);
  const [vaultDueDecisions, setVaultDueDecisions] = useState<VaultDueDecision[]>([]);

  // Calendar mini-grid state
  const [calendarCursor, setCalendarCursor] = useState(() => new Date());
  const [selectedIso, setSelectedIso] = useState(() => isoDate(new Date()));

  // Quick-Capture / Ask Hermes bar
  const captureInputRef = useRef<HTMLInputElement>(null);
  const [captureFocused, setCaptureFocused] = useState(false);
  const [captureTarget, setCaptureTarget] = useState<CaptureTarget>("focus");
  const [captureText, setCaptureText] = useState("");
  const [submittingCapture, setSubmittingCapture] = useState(false);

  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [savedDest] = useState(() => readCaptureDestination());
  const [captureBoardId, setCaptureBoardId] = useState<number | null>(
    () => savedDest?.boardId ?? null,
  );
  const [captureColumnId, setCaptureColumnId] = useState<number | null>(
    () => savedDest?.columnId ?? null,
  );
  const [columnsLoading, setColumnsLoading] = useState(false);
  const [columnsRefreshTick, setColumnsRefreshTick] = useState(0);

  // In-flight mutation guards
  const [busyFocusIds, setBusyFocusIds] = useState<ReadonlySet<number>>(() => new Set());
  const [busyReminderIds, setBusyReminderIds] = useState<ReadonlySet<number>>(() => new Set());
  const [busyPriorityIds, setBusyPriorityIds] = useState<ReadonlySet<number>>(() => new Set());

  // Pinned Scratchpad Tile (#94)
  const [scratchpad, setScratchpad] = useState<string>(() => readHomeScratchpad());
  const [promotingScratchpad, setPromotingScratchpad] = useState<"card" | "draft" | null>(null);

  const loadSeqRef = useRef(0);

  // 30-second clock tick so Next Up countdown, greeting & today highlight stay fresh
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const loadDashboard = useCallback(
    async (opts?: { silent?: boolean }) => {
      const seq = ++loadSeqRef.current;
      const silent = opts?.silent === true;
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const [lines, sitting, boardList, bookList, draftList, agentList, eventList, due, masteryDue] =
          await Promise.all([
            desk.listFocusLines(),
            desk.focusSitting(),
            desk.listBoards(),
            desk.listBooks(),
            desk.listDrafts(),
            desk.listAgents(),
            desk.listCalendarEvents(),
            desk.dueBoardCards(formatLocalNow(new Date())),
            desk.listDueMasteryItems(new Date().toISOString(), 50).catch((): MasteryItem[] => []),
          ]);
        const cardBatches = await Promise.all(boardList.map((b) => desk.listBoardCards(b.id)));
        const nowMs = Date.now();
        let vaultDecisionEntries: VaultDueDecision[];
        if (vaultReviewCache && nowMs - vaultReviewCache.fetchedAt < VAULT_REVIEW_CACHE_TTL_MS) {
          vaultDecisionEntries = vaultReviewCache.entries;
        } else {
          const mountedVaults = await desk.vaultListMounted().catch(() => []);
          const scanned: VaultDueDecision[] = [];
          await Promise.all(
            mountedVaults.map(async (vault) => {
              const hits = await desk.vaultSearchFiles(vault.id, "reviewDate:", 50).catch(() => []);
              const seenPaths = new Set<string>();
              for (const hit of hits) {
                if (seenPaths.has(hit.rel_path)) continue;
                seenPaths.add(hit.rel_path);
                const note = await desk.vaultReadNote(vault.id, hit.rel_path).catch(() => null);
                if (!note) continue;
                const match = /^reviewDate:\s*(\d{4}-\d{2}-\d{2})/m.exec(note.body);
                const reviewDate = match?.[1] ?? null;
                if (reviewDate) {
                  const fileTitle =
                    hit.rel_path.split("/").pop()?.replace(/\.md$/i, "") || hit.rel_path;
                  scanned.push({
                    id: `vault:${vault.id}:${hit.rel_path}`,
                    title: fileTitle,
                    reviewDate,
                    vaultId: vault.id,
                    relPath: hit.rel_path,
                  });
                }
              }
            }),
          );
          if (seq !== loadSeqRef.current) {
            return;
          }
          vaultReviewCache = { entries: scanned, fetchedAt: Date.now() };
          vaultDecisionEntries = scanned;
        }
        if (seq !== loadSeqRef.current) {
          return;
        }
        const active = cardBatches.flat().filter((c) => c.archived_at === null);
        const savedDest = readCaptureDestination();

        setFocusLines(lines.filter((line) => !line.done));
        setBoards(boardList);
        setCaptureBoardId((current) => resolveBoardId(savedDest?.boardId ?? null, current, boardList));
        setColumnsRefreshTick((tick) => tick + 1);
        setAllActiveCards(active);
        setBooks(bookList);
        setDrafts(draftList);
        setAgents(agentList);
        setEvents(eventList);
        setDueCards(due);
        setDueMasteryItems(masteryDue);
        setVaultDueDecisions(vaultDecisionEntries);
        setPinnedCard(
          sitting.pinned_card_id !== null
            ? active.find((c) => c.id === sitting.pinned_card_id) ?? null
            : null,
        );
        setHasLoaded(true);
        setLoadError(null);
      } catch (err: unknown) {
        if (seq !== loadSeqRef.current) {
          return;
        }
        const message = errorMessage(err);
        if (silent) {
          pushToast(`Refresh failed: ${message}`, "error");
        } else {
          setLoadError(message);
        }
      } finally {
        if (seq === loadSeqRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [desk, pushToast],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Invalidate cached vault reviewDate scan on vault/lyceum/draft changes and clear on lock
  useEffect(() => {
    const unsubBeforeLock = registerBeforeDeskLock(clearHomeVaultReviewCache);
    const unsubAuth = desk.subscribe("auth-updated", (payload) => {
      if (payload?.locked === true) {
        clearHomeVaultReviewCache();
        setVaultDueDecisions([]);
      }
    });
    const unsubVault = desk.subscribe("vault-changed", () => {
      clearHomeVaultReviewCache();
      void loadDashboard({ silent: true });
    });
    const unsubStore = desk.subscribe("store-changed", (note) => {
      if (note && (note.domain === "lyceum" || note.domain === "drafts")) {
        clearHomeVaultReviewCache();
      }
    });
    return () => {
      unsubBeforeLock();
      unsubAuth();
      unsubVault();
      unsubStore();
    };
  }, [desk, loadDashboard]);

  useStoreRefresh(() => {
    void loadDashboard({ silent: true });
  });

  const handleCaptureSelection = useCallback(
    (
      nextBoardId: number | null,
      nextColumnId: number | null,
      _boardName: string | null,
      isLoading: boolean,
    ) => {
      setCaptureBoardId(nextBoardId);
      setCaptureColumnId(nextColumnId);
      setColumnsLoading(isLoading);
      if (nextBoardId !== null && nextColumnId !== null) {
        writeCaptureDestination(nextBoardId, nextColumnId);
      }
    },
    [],
  );

  // '/' shortcut focuses Quick-Capture when not typing and no blocking modal is open
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/") {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (hasBlockingModal() || isEditableKeyboardEvent(event)) {
        return;
      }
      event.preventDefault();
      captureInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasBlockingModal]);

  // Escape blurs Quick-Capture via DismissStackProvider (priority 50 < overlays)
  const blurCapture = useCallback(() => {
    captureInputRef.current?.blur();
  }, []);
  useDismissLayer("home-capture-focus", 50, captureFocused, blurCapture);

  async function submitCapture(event: FormEvent) {
    event.preventDefault();
    const text = captureText.trim();
    if (text.length === 0 || submittingCapture) {
      return;
    }
    setActionError(null);
    if (text.startsWith("+")) {
      const parsed = parseQuickCapture(text);
      if (!parsed.title) {
        setActionError("Quick-capture needs a title.");
        return;
      }
      setSubmittingCapture(true);
      try {
        const result = await executeQuickCapture(desk, parsed);
        setCaptureText("");
        pushToast(
          result.kind === "calendar"
            ? `Scheduled "${parsed.title}" for ${result.date}.`
            : `Card "${result.card.title}" added to Boards.`,
          "success",
        );
        await loadDashboard({ silent: true });
      } catch (err: unknown) {
        const message = errorMessage(err);
        setActionError(message);
        pushToast(message, "error");
      } finally {
        setSubmittingCapture(false);
      }
      return;
    }
    if (captureTarget === "hermes") {
      setCaptureText("");
      openAgentDrawer(text);
      return;
    }
    if (captureTarget === "focus") {
      setSubmittingCapture(true);
      try {
        await desk.addFocusLine(text);
        setCaptureText("");
        pushToast("Added to Focus.", "success");
        await loadDashboard({ silent: true });
      } catch (err: unknown) {
        const message = errorMessage(err);
        setActionError(message);
        pushToast(message, "error");
      } finally {
        setSubmittingCapture(false);
      }
      return;
    }
    if (columnsLoading || captureBoardId === null || captureColumnId === null) {
      setActionError("Choose a board and column first.");
      return;
    }
    setSubmittingCapture(true);
    try {
      await desk.addBoardCard(captureBoardId, captureColumnId, text);
      setCaptureText("");
      pushToast("Card added to Boards.", "success");
      await loadDashboard({ silent: true });
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setSubmittingCapture(false);
    }
  }

  async function completeFocusLine(line: FocusLineRecord) {
    if (busyFocusIds.has(line.id)) {
      return;
    }
    setActionError(null);
    setBusyFocusIds((prev) => {
      const next = new Set(prev);
      next.add(line.id);
      return next;
    });
    try {
      await desk.setFocusLineDone(line.id, true);
      pushToast("Completed in Focus.", "success");
      await loadDashboard({ silent: true });
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyFocusIds((prev) => {
        const next = new Set(prev);
        next.delete(line.id);
        return next;
      });
    }
  }

  async function dismissReminder(card: BoardCard) {
    if (busyReminderIds.has(card.id)) {
      return;
    }
    setActionError(null);
    setBusyReminderIds((prev) => {
      const next = new Set(prev);
      next.add(card.id);
      return next;
    });
    try {
      await desk.dismissBoardCardReminder(card.id);
      pushToast("Reminder dismissed.", "success");
      await loadDashboard({ silent: true });
    } catch (err: unknown) {
      const message = errorMessage(err);
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyReminderIds((prev) => {
        const next = new Set(prev);
        next.delete(card.id);
        return next;
      });
    }
  }

  function handleScratchpadChange(nextValue: string) {
    const clamped = writeHomeScratchpad(nextValue);
    setScratchpad(clamped);
  }

  function clearScratchpad() {
    writeHomeScratchpad("");
    setScratchpad("");
  }

  async function promoteScratchpadToCard() {
    if (promotingScratchpad !== null || scratchpad.trim().length === 0) {
      return;
    }
    const targetBoardId = captureBoardId ?? boards[0]?.id ?? null;
    if (targetBoardId === null) {
      pushToast("Create a board first to promote a scratchpad note.", "error");
      return;
    }
    setPromotingScratchpad("card");
    setActionError(null);
    try {
      let targetColId = targetBoardId === captureBoardId ? captureColumnId : null;
      if (targetColId === null) {
        const cols = await desk.listColumns(targetBoardId);
        targetColId = cols[0]?.id ?? null;
      }
      if (targetColId === null) {
        pushToast("Target board has no columns.", "error");
        return;
      }
      const { title, cardDescription } = deriveScratchpadPromotion(scratchpad);
      const prevIds = new Set(allActiveCards.map((c) => c.id));
      const updatedCards = await desk.addBoardCardWithDetails(
        targetBoardId,
        targetColId,
        title,
        cardDescription,
        null,
        null,
      );
      const createdCard = updatedCards.find(
        (c) => c.board_id === targetBoardId && !prevIds.has(c.id),
      );
      pushToast(`Promoted "${title}" to ${boardsLabel}.`, "success", {
        actionLabel: "Open",
        onAction: () => {
          void navigate(
            createdCard
              ? `/boards?board=${targetBoardId}&card=${createdCard.id}`
              : `/boards?board=${targetBoardId}`,
          );
        },
      });
      await loadDashboard({ silent: true });
    } catch (err: unknown) {
      const message = sanitizeDiagnosticsText(errorMessage(err));
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setPromotingScratchpad(null);
    }
  }

  async function promoteScratchpadToDraft() {
    if (promotingScratchpad !== null || scratchpad.trim().length === 0) {
      return;
    }
    setPromotingScratchpad("draft");
    setActionError(null);
    try {
      const { title, body } = deriveScratchpadPromotion(scratchpad);
      const saved = await desk.saveDraft(null, title, body);
      pushToast(`Saved "${title}" as a Lyceum draft.`, "success", {
        actionLabel: "Open",
        onAction: () => {
          void navigate(`/lyceum?draft=${saved.id}`);
        },
      });
      await loadDashboard({ silent: true });
    } catch (err: unknown) {
      const message = sanitizeDiagnosticsText(errorMessage(err));
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setPromotingScratchpad(null);
    }
  }

  async function quickCompletePriorityCard(card: BoardCard) {
    if (busyPriorityIds.has(card.id)) {
      return;
    }
    setActionError(null);
    setBusyPriorityIds((prev) => {
      const next = new Set(prev);
      next.add(card.id);
      return next;
    });
    const isRecurringDated = card.cadence !== null && card.card_date !== null;
    const previousDate = card.card_date;
    try {
      await desk.setBoardCardCompleted(card.id, true);
      commandUndo?.registerUndo({
        label: isRecurringDated
          ? `Advanced recurring "${card.title}"`
          : `Completed "${card.title}"`,
        undo: async () => {
          if (isRecurringDated && previousDate !== null) {
            await desk.setBoardCardDate(card.id, previousDate);
          } else {
            await desk.setBoardCardCompleted(card.id, false);
          }
          await loadDashboard({ silent: true });
        },
      });
      pushToast(
        isRecurringDated ? `Advanced "${card.title}" to next cadence.` : `Completed "${card.title}".`,
        "success",
      );
      await loadDashboard({ silent: true });
    } catch (err: unknown) {
      const message = sanitizeDiagnosticsText(errorMessage(err));
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyPriorityIds((prev) => {
        const next = new Set(prev);
        next.delete(card.id);
        return next;
      });
    }
  }

  async function reorderPriorityCard(cardId: number, delta: -1 | 1) {
    const updates = planPrioritySwap(allPrioritized, cardId, delta);
    if (updates.length === 0) {
      return;
    }
    const lockedIds = updates.map((update) => update.cardId);
    if (lockedIds.some((id) => busyPriorityIds.has(id))) {
      return;
    }
    setActionError(null);
    setBusyPriorityIds((prev) => {
      const next = new Set(prev);
      for (const id of lockedIds) {
        next.add(id);
      }
      return next;
    });
    try {
      for (const update of updates) {
        await desk.setBoardCardPriority(update.cardId, update.priority);
      }
      await loadDashboard({ silent: true });
    } catch (err: unknown) {
      const message = sanitizeDiagnosticsText(errorMessage(err));
      setActionError(message);
      pushToast(message, "error");
    } finally {
      setBusyPriorityIds((prev) => {
        const next = new Set(prev);
        for (const id of lockedIds) {
          next.delete(id);
        }
        return next;
      });
    }
  }

  // Derived data
  const nextUp = useMemo(
    () => computeNextUpItem(events, allActiveCards, now),
    [events, allActiveCards, now],
  );
  const scratchpadBytes = useMemo(() => utf8ByteLength(scratchpad), [scratchpad]);
  const openCardsCount = useMemo(
    () => allActiveCards.filter((c) => c.completed_at === null).length,
    [allActiveCards],
  );
  const allPrioritized = useMemo(
    () => selectPriorityCards(allActiveCards, Number.POSITIVE_INFINITY),
    [allActiveCards],
  );
  const priorityCards = useMemo(
    () => allPrioritized.slice(0, PRIORITY_LIMIT),
    [allPrioritized],
  );
  const totalPriorityCount = allPrioritized.length;

  const dayMap = useMemo(() => buildHomeDayMap(events, allActiveCards), [events, allActiveCards]);
  const gridDays = useMemo(() => monthGridDays(calendarCursor), [calendarCursor]);
  const selectedDayItems = useMemo(() => dayMap.get(selectedIso) ?? [], [dayMap, selectedIso]);

  const manifest = getFactionManifest(paint);
  const hasSkin = hasFactionSkin(paint);
  const quiet = isQuietPaint(paint);
  const activeSubFaction = manifest
    ? (manifest.subFactions.find((opt) => opt.id === subFaction) ?? manifest.subFactions[0])
    : null;

  const focusRoom = deskRooms.find((r) => r.id === "focus");
  const boardsRoom = deskRooms.find((r) => r.id === "boards");
  const calendarRoom = deskRooms.find((r) => r.id === "calendar");
  const chatRoom = deskRooms.find((r) => r.id === "chat");

  const focusLabel = focusRoom ? wornName(focusRoom.name, focusRoom.seat, paint) : "Focus";
  const boardsLabel = boardsRoom ? wornName(boardsRoom.name, boardsRoom.seat, paint) : "Boards";
  const calendarLabel = calendarRoom
    ? wornName(calendarRoom.name, calendarRoom.seat, paint)
    : "Calendar";
  const chatLabel = chatRoom ? wornName(chatRoom.name, chatRoom.seat, paint) : "Chat";
  const homeLabel = wornName("Home", "home", paint);

  const todayLabel = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const monthYearLabel = calendarCursor.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const summaryLine = `${focusLines.length} open focus · ${dueCards.length} due reminder${dueCards.length === 1 ? "" : "s"}`;

  const isCurrentMonthAndToday =
    selectedIso === todayIso &&
    calendarCursor.getFullYear() === now.getFullYear() &&
    calendarCursor.getMonth() === now.getMonth();

  const liveDoors: Array<{ room: DeskRoom; primary: string; secondary: string }> = [
    {
      room: boardsRoom,
      primary: `${openCardsCount} open card${openCardsCount === 1 ? "" : "s"}`,
      secondary:
        totalPriorityCount > 0 ? `${totalPriorityCount} prioritized` : "No priorities set",
    },
    {
      room: deskRooms.find((r) => r.id === "library"),
      primary: `${books.length} book${books.length === 1 ? "" : "s"}`,
      secondary: books[0]?.title ? books[0].title : "Shelf is empty",
    },
    {
      room: deskRooms.find((r) => r.id === "writing-desk"),
      primary: `${drafts.length} draft${drafts.length === 1 ? "" : "s"}`,
      secondary:
        drafts.length > 0 ? (drafts[0]?.title.trim() || "Untitled draft") : "No drafts yet",
    },
    {
      room: chatRoom,
      primary: `${agents.length} agent${agents.length === 1 ? "" : "s"}`,
      secondary: "Direct chat & rooms",
    },
  ].filter(
    (entry): entry is { room: DeskRoom; primary: string; secondary: string } =>
      entry.room !== undefined,
  );

  const boardCaptureBlocked =
    captureTarget === "board" &&
    (columnsLoading || captureBoardId === null || captureColumnId === null);

  function shiftMonth(delta: number) {
    setCalendarCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  }

  function resetCalendarToday() {
    const fresh = new Date();
    setCalendarCursor(fresh);
    setSelectedIso(isoDate(fresh));
  }

  function handleDayClick(dayIso: string) {
    setSelectedIso(dayIso);
    const parsed = parseIsoDate(dayIso);
    if (
      parsed &&
      (parsed.getFullYear() !== calendarCursor.getFullYear() ||
        parsed.getMonth() !== calendarCursor.getMonth())
    ) {
      setCalendarCursor(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
    }
  }

  const selectedDayHeading =
    selectedIso === todayIso
      ? `Today · ${formatDayInspectorHeading(selectedIso)}`
      : formatDayInspectorHeading(selectedIso);

  const utilitySections = (
    <>
      {/* Pinned Scratchpad Tile (#94) */}
      <section
        className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
        aria-label="Pinned scratchpad"
      >
        <FactionCorners paint={paint} />
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <StickyNote
              size={15}
              className={hasSkin ? "text-[var(--desk-ornament)]" : "text-primary"}
              aria-hidden="true"
            />
            <h2 className={`text-sm font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
              Scratchpad
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {scratchpadBytes >= Math.floor(HOME_SCRATCHPAD_MAX_BYTES * 0.8) ? (
              <span className="font-mono text-[10px] text-muted-foreground">
                {Math.round(scratchpadBytes / 1024)} / {HOME_SCRATCHPAD_MAX_BYTES / 1024} KiB
              </span>
            ) : null}
            <button
              type="button"
              disabled={scratchpad.length === 0 || promotingScratchpad !== null}
              onClick={clearScratchpad}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
            >
              <Trash2 size={11} aria-hidden="true" />
              Clear
            </button>
          </div>
        </div>
        <AutoGrowTextarea
          value={scratchpad}
          onChange={(event) => handleScratchpadChange(event.target.value)}
          minHeightClassName="min-h-[96px]"
          maxHeightClassName="max-h-[32vh]"
          placeholder="Jot down quick notes, links, or ideas… (auto-saved locally)"
          aria-label="Pinned scratchpad"
          className="mb-2.5 text-xs"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={
              scratchpad.trim().length === 0 ||
              promotingScratchpad !== null ||
              boards.length === 0
            }
            onClick={() => void promoteScratchpadToCard()}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <Kanban size={12} aria-hidden="true" />
            {promotingScratchpad === "card" ? "Promoting…" : "Promote to Card"}
          </button>
          <button
            type="button"
            disabled={scratchpad.trim().length === 0 || promotingScratchpad !== null}
            onClick={() => void promoteScratchpadToDraft()}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <FileText size={12} aria-hidden="true" />
            {promotingScratchpad === "draft" ? "Saving…" : "Promote to Lyceum Draft"}
          </button>
        </div>
      </section>

      {/* Hermes Pulse Card */}
      <section
        className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
        aria-label="Hermes pulse"
      >
        <FactionCorners paint={paint} />
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot
              size={16}
              className={hasSkin ? "text-[var(--desk-ornament)]" : "text-primary"}
              aria-hidden="true"
            />
            <h2 className={`text-sm font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
              Hermes Pulse
            </h2>
          </div>
          <span className="text-xs text-muted-foreground">
            {agents.length} agent{agents.length === 1 ? "" : "s"}
          </span>
        </div>

        {agents.length === 0 ? (
          <p className="mb-3 text-xs text-muted-foreground">No agents configured.</p>
        ) : (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {agents.slice(0, 3).map((agent) => {
              const liveStatus = getTargetStatus({ kind: "agent", id: agent.id });
              const dotClass =
                liveStatus === "approval"
                  ? "bg-amber-500"
                  : liveStatus === "running"
                    ? "bg-emerald-500 animate-pulse"
                    : "bg-muted-foreground/45";
              const statusText =
                liveStatus === "approval"
                  ? "awaiting approval"
                  : liveStatus === "running"
                    ? "running"
                    : "idle";
              return (
                <button
                  key={agent.id}
                  type="button"
                  title={`Open ${agent.name} (${statusText})`}
                  aria-label={`Open ${agent.name} drawer (${statusText})`}
                  onClick={() => openAgentDrawer(undefined, { preferredAgentName: agent.name })}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-background/80 px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
                  <span className="truncate">{agent.name}</span>
                  {liveStatus !== "idle" ? (
                    <span className="text-[10px] font-normal text-muted-foreground">
                      {liveStatus === "approval" ? "approval" : "live"}
                    </span>
                  ) : null}
                </button>
              );
            })}
            {agents.length > 3 ? (
              <span className="text-xs text-muted-foreground">+{agents.length - 3}</span>
            ) : null}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => openAgentDrawer()}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Bot size={13} aria-hidden="true" />
            Summon Drawer
          </button>
          <Link
            to="/chat"
            className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open {chatLabel}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </>
  );

  return (
    <main className="desk-studio-container mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6">
      {/* Dual-Register Masthead */}
      <header
        className={`relative overflow-hidden flex flex-wrap items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-4 py-3.5 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
      >
        <FactionCorners paint={paint} />
        <FactionWatermark paint={paint} roomId="home" />
        <div className="relative z-10 flex min-w-0 items-center gap-3">
          {hasSkin ? (
            <FactionCrest paint={paint} className="h-8 w-8 shrink-0 text-[var(--desk-ornament)]" />
          ) : !quiet ? (
            <FactionEmblem paint={paint} className="h-6 w-6 shrink-0 text-[var(--mark)]" />
          ) : null}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                className={`truncate text-lg font-semibold tracking-tight ${hasSkin ? "faction-masthead text-xl" : ""}`}
              >
                {quiet ? `${timeOfDayGreeting(now.getHours())} · ${todayLabel}` : homeLabel}
              </h1>
              {activeSubFaction ? (
                <span className="inline-flex items-center rounded border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--desk-cloth-ink)]">
                  {activeSubFaction.label}
                </span>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {quiet ? summaryLine : `${todayLabel} · ${summaryLine}`}
            </p>
          </div>
        </div>
      </header>

      {hasSkin && showEpigraph ? <FactionEpigraph paint={paint} /> : null}

      {/* Top-level load error banner */}
      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>Could not load dashboard: {loadError}</span>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 rounded border border-destructive/40 bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw size={12} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      {/* Quick-Capture / Ask Hermes Command Bar */}
      <form
        onSubmit={(event) => void submitCapture(event)}
        className={`relative flex flex-col gap-2.5 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
        aria-label="Quick capture or ask Hermes"
      >
        <FactionCorners paint={paint} />
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded border border-border bg-background p-0.5 text-xs"
            role="group"
            aria-label="Capture target"
          >
            <button
              type="button"
              aria-pressed={captureTarget === "focus"}
              className={`rounded px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${captureTarget === "focus" ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setCaptureTarget("focus")}
            >
              {focusLabel}
            </button>
            <button
              type="button"
              aria-pressed={captureTarget === "board"}
              className={`rounded px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${captureTarget === "board" ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setCaptureTarget("board")}
            >
              {boardsLabel}
            </button>
            <button
              type="button"
              aria-pressed={captureTarget === "hermes"}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${captureTarget === "hermes" ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setCaptureTarget("hermes")}
            >
              <Bot size={12} aria-hidden="true" />
              Ask Hermes
            </button>
          </div>
          <div className="relative flex min-w-48 flex-1 items-center">
            <input
              ref={captureInputRef}
              value={captureText}
              onFocus={() => setCaptureFocused(true)}
              onBlur={() => setCaptureFocused(false)}
              onChange={(event) => setCaptureText(event.target.value)}
              placeholder={
                captureTarget === "focus"
                  ? `Capture a line for ${focusLabel}…`
                  : captureTarget === "board"
                    ? "New board card title…"
                    : "Ask Hermes anything…"
              }
              aria-label="Quick capture input"
              className="w-full rounded border border-border bg-background py-1.5 pl-3 pr-9 text-sm outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-ring"
            />
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute right-2 hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block"
            >
              /
            </kbd>
          </div>
          <button
            type="submit"
            disabled={captureText.trim().length === 0 || submittingCapture || boardCaptureBlocked}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            {captureTarget === "hermes" ? (
              <>
                <Send size={13} aria-hidden="true" />
                Ask
              </>
            ) : (
              <>
                <Plus size={13} aria-hidden="true" />
                {submittingCapture ? "Saving…" : "Capture"}
              </>
            )}
          </button>
        </div>

        {captureTarget === "board" ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">Destination:</span>
            <BoardTargetPicker
              boards={boards}
              initialBoardId={savedDest?.boardId ?? null}
              initialColumnId={savedDest?.columnId ?? null}
              refreshTick={columnsRefreshTick}
              layout="inline"
              boardAriaLabel="Quick capture board"
              columnAriaLabel="Quick capture column"
              onSelectionChange={handleCaptureSelection}
              onError={(msg) => setActionError(`Could not load board columns: ${msg}`)}
            />
          </div>
        ) : null}

        {actionError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="rounded p-0.5 hover:bg-destructive/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </form>

      {/* Initial loading skeletons */}
      {loading && !hasLoaded ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12" aria-label="Loading dashboard">
          <div className="flex flex-col gap-5 lg:col-span-7">
            <Skeleton className="h-48 w-full rounded-[var(--desk-radius)]" />
            <Skeleton className="h-60 w-full rounded-[var(--desk-radius)]" />
          </div>
          <div className="flex flex-col gap-5 lg:col-span-5">
            <Skeleton className="h-72 w-full rounded-[var(--desk-radius)]" />
            <Skeleton className="h-28 w-full rounded-[var(--desk-radius)]" />
          </div>
        </div>
      ) : hasLoaded ? (
        <>
          {hasSkin ? <FactionDivider paint={paint} /> : null}

          {/* Smart "Next Up" Countdown Banner (#95) */}
          {nextUp ? (
            <section
              aria-label="Next up"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--desk-radius)] border border-primary/40 bg-primary/10 px-3.5 py-2 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Clock size={14} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 font-semibold text-primary">
                  Next up {formatNextUpCountdown(nextUp.minutesUntil)}
                </span>
                <span className="truncate font-medium text-foreground">{nextUp.title}</span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {formatStoredTime(nextUp.startTime, militaryTime)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void navigate(nextUp.route)}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Open in {nextUp.kind === "event" ? calendarLabel : boardsLabel}</span>
                <ArrowRight size={12} aria-hidden="true" />
              </button>
            </section>
          ) : null}

          {/* Phase 11 Home Cockpit Strip */}
          {(() => {
            const latestBook = books[0] ?? null;
            const latestDraft = drafts[0] ?? null;
            const draftDueDecisions = drafts
              .map((d) => {
                const match = /^reviewDate:\s*(\d{4}-\d{2}-\d{2})/m.exec(d.body);
                const reviewDate = match?.[1] ?? null;
                return reviewDate && reviewDate <= todayIso
                  ? {
                      id: `draft:${d.id}`,
                      title: d.title || "Decision",
                      reviewDate,
                      href: `/lyceum?draft=${d.id}`,
                    }
                  : null;
              })
              .filter(
                (
                  entry,
                ): entry is { id: string; title: string; reviewDate: string; href: string } =>
                  entry !== null,
              );
            const dueDecisions = [
              ...draftDueDecisions,
              ...vaultDueDecisions
                .filter((d) => d.reviewDate <= todayIso)
                .map((d) => ({
                  id: d.id,
                  title: d.title,
                  reviewDate: d.reviewDate,
                  href: `/lyceum?vault=${encodeURIComponent(d.vaultId)}&note=${encodeURIComponent(d.relPath)}`,
                })),
            ];
            const todayEvents = events.filter((e) => e.day === todayIso);
            const topPriorities = selectPriorityCards(allActiveCards, 5);
            const handleMorningBriefing = () => {
              const summaryLines = [
                `Morning Briefing for ${todayIso}:`,
                `- Open Focus lines (${focusLines.length}): ${focusLines.slice(0, 5).map((l) => l.text).join("; ") || "none"}`,
                `- Top Priority cards (${topPriorities.length}): ${topPriorities.map((c) => `#${c.id} ${c.title}`).join("; ") || "none"}`,
                `- Today's Calendar (${todayEvents.length}): ${todayEvents.map((e) => `${e.at_time ? `${e.at_time} ` : ""}${e.text}`).join("; ") || "none"}`,
                `- Due Mastery Drills: ${dueMasteryItems.length}`,
                `- Due Decision Reviews: ${dueDecisions.length}`,
                "Give me a concise 3-bullet action plan for today's first focus block.",
              ];
              openAgentDrawer(summaryLines.join("\n"));
            };

            return (
              <div className="flex flex-col gap-3">
                <section
                  aria-label="Home Cockpit"
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
                >
                  {/* Live Focus Vigil Timer Tile */}
                  <div className="flex flex-col justify-between gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 shadow-xs">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Timer size={14} className="text-primary" aria-hidden="true" />
                        Focus Vigil
                      </span>
                      <Link to="/focus" className="text-[11px] text-primary hover:underline">
                        Open
                      </Link>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-2xl font-semibold tracking-tight text-foreground">
                        {formatCountdown(
                          focusTimer.timerKind === "stopwatch"
                            ? focusTimer.elapsedSec
                            : focusTimer.remainingSec,
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={focusTimer.toggleStartPause}
                        className="inline-flex items-center gap-1 rounded-[calc(var(--desk-radius)*0.7)] border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
                      >
                        {focusTimer.running ? (
                          <>
                            <Pause size={12} aria-hidden="true" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play size={12} aria-hidden="true" />
                            Start
                          </>
                        )}
                      </button>
                    </div>
                    {focusTimer.activeTaskRef ? (
                      <Link
                        to="/focus"
                        title={focusTimer.activeTaskRef.title}
                        className="truncate rounded border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-primary/15"
                      >
                        {focusTimer.activeTaskRef.title}
                      </Link>
                    ) : null}
                  </div>

                  {/* Continue Reading / Writing Quick-Resume */}
                  <div className="flex flex-col justify-between gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 shadow-xs">
                    <span className="text-xs font-medium text-foreground">Continue</span>
                    <div className="flex flex-col gap-1.5 text-xs">
                      <Link
                        to={latestBook ? `/library?book=${latestBook.id}` : "/library"}
                        className="flex items-center gap-2 rounded px-1.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <BookOpen size={13} className="shrink-0 text-emerald-500" aria-hidden="true" />
                        <span className="truncate">
                          {latestBook ? latestBook.title : "Open Library"}
                        </span>
                      </Link>
                      <Link
                        to={latestDraft ? `/lyceum?draft=${latestDraft.id}` : "/lyceum"}
                        className="flex items-center gap-2 rounded px-1.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <FileText size={13} className="shrink-0 text-amber-500" aria-hidden="true" />
                        <span className="truncate">
                          {latestDraft ? latestDraft.title || "Untitled Draft" : "Open Lyceum"}
                        </span>
                      </Link>
                    </div>
                  </div>

                  {/* 5-Min Interleaved Mastery Drill */}
                  <div className="flex flex-col justify-between gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 shadow-xs">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Brain size={14} className="text-violet-500" aria-hidden="true" />
                        Mastery Drill
                      </span>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                        {dueMasteryItems.length} due
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(new CustomEvent("valdorian:open-mastery-drill"))
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-[calc(var(--desk-radius)*0.7)] border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                    >
                      <span>5-Min Interleaved Drill</span>
                      <ArrowRight size={12} aria-hidden="true" />
                    </button>
                  </div>

                  {/* Homelab Health & 1-Click Morning Briefing */}
                  <div className="flex flex-col justify-between gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 shadow-xs">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Radio size={13} className="text-sky-500" aria-hidden="true" />
                        Homelab
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(homelabHealth?.hosts ?? []).slice(0, 4).map((h) => {
                          const probe = homelabHealth?.hostProbes[h.id];
                          const cls =
                            probe === undefined
                              ? "bg-muted-foreground/40"
                              : probe.ok
                                ? "bg-emerald-500"
                                : "bg-destructive";
                          return (
                            <span
                              key={h.id}
                              title={`${h.label}: ${probe === undefined ? "Checking" : probe.ok ? `${probe.latency_ms}ms` : "Offline"}`}
                              className={`h-2 w-2 rounded-full ${cls}`}
                            />
                          );
                        })}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleMorningBriefing}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[calc(var(--desk-radius)*0.7)] bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
                    >
                      <Sparkles size={12} aria-hidden="true" />
                      <span>Morning Briefing</span>
                    </button>
                  </div>
                </section>

                {dueDecisions.length > 0 ? (
                  <section
                    aria-label="Due Decision Reviews"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--desk-radius)] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Scale size={14} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <span className="font-medium text-foreground">
                        {dueDecisions.length} Decision Review{dueDecisions.length === 1 ? "" : "s"} due:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {dueDecisions.slice(0, 3).map((d) => (
                          <Link
                            key={d.id}
                            to={d.href}
                            className="rounded border border-amber-500/35 bg-background/70 px-1.5 py-0.5 text-foreground hover:bg-accent hover:underline"
                          >
                            {d.title} ({d.reviewDate})
                          </Link>
                        ))}
                      </div>
                    </div>
                    <Link to={dueDecisions[0]?.href ?? "/lyceum"} className="font-medium text-primary hover:underline">
                      Review in Lyceum →
                    </Link>
                  </section>
                ) : null}
              </div>
            );
          })()}

          {/* Main Command Deck (2-Column Standard / 3-Column Ultrawide Studio at >= 1536px) */}
          <div
            className={
              roomUi.ultrawideStudio
                ? "desk-studio-3col grid grid-cols-1 gap-5 lg:grid-cols-2"
                : "grid grid-cols-1 gap-5 lg:grid-cols-12"
            }
          >
            {/* Left Column: Focus + Priority Orders & Due Reminders */}
            <div
              className={
                roomUi.ultrawideStudio
                  ? "flex flex-col gap-5"
                  : "flex flex-col gap-5 lg:col-span-7"
              }
            >
              {/* Focus (Vigil) Panel */}
              <section
                className={`plate relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                aria-label={`${focusLabel} panel`}
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {paint === "custodes" ? (
                      <>
                        <Spear className="emblem" />
                        <Eagle className="emblem" />
                      </>
                    ) : (
                      <FactionEmblem paint={paint} className="emblem text-[var(--mark)]" />
                    )}
                    <h2 className={`text-base font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
                      {focusLabel}
                    </h2>
                    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {focusLines.length}
                    </span>
                  </div>
                  <Link
                    to="/focus"
                    className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Enter {focusLabel}
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </div>

                {pinnedCard ? (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-background/70 px-3 py-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                      <Pin size={13} className="shrink-0 text-primary" aria-hidden="true" />
                      <span className="truncate">{pinnedCard.title}</span>
                      <span className="shrink-0 font-normal text-muted-foreground">
                        ({pinnedCard.board_name})
                      </span>
                    </span>
                    <button
                      type="button"
                      className="shrink-0 text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() =>
                        void navigate(`/boards?board=${pinnedCard.board_id}&card=${pinnedCard.id}`)
                      }
                    >
                      Open card →
                    </button>
                  </div>
                ) : null}

                {focusLines.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    The Focus sheet is clear. Capture a line above or enter {focusLabel}.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <ul className="space-y-1.5 text-sm">
                      {focusLines.slice(0, FOCUS_PREVIEW_LIMIT).map((line) => {
                        const busy = busyFocusIds.has(line.id);
                        return (
                          <li key={line.id} className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Complete focus line: ${line.text}`}
                              onClick={() => void completeFocusLine(line)}
                              className="group flex min-w-0 flex-1 items-center gap-2 rounded px-1.5 py-1 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                            >
                              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground group-hover:border-primary group-hover:text-primary">
                                {busy ? (
                                  <Check size={10} aria-hidden="true" />
                                ) : (
                                  <Circle size={10} className="opacity-0 group-hover:opacity-60" aria-hidden="true" />
                                )}
                              </span>
                              <span className="truncate">{line.text}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {focusLines.length > FOCUS_PREVIEW_LIMIT ? (
                      <Link
                        to="/focus"
                        className="inline-flex items-center gap-1 pl-1.5 text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        +{focusLines.length - FOCUS_PREVIEW_LIMIT} more in {focusLabel} →
                      </Link>
                    ) : null}
                  </div>
                )}
              </section>

              {/* Priority Orders (#1-#99) & Due Reminders Panel */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                aria-label={hasSkin ? "Priority Orders and Due Reminders" : "Priority Queue and Due Reminders"}
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Flame
                      size={16}
                      strokeWidth={1.6}
                      className={hasSkin ? "text-[var(--desk-ornament)]" : "text-primary"}
                      aria-hidden="true"
                    />
                    <h2 className={`text-base font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
                      {hasSkin ? "Priority Orders" : "Priority Queue"}
                    </h2>
                    {totalPriorityCount > 0 ? (
                      <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {totalPriorityCount}
                      </span>
                    ) : null}
                  </div>
                  <Link
                    to="/boards"
                    className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Open {boardsLabel}
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </div>

                {priorityCards.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-dashed border-border bg-background/40 px-3 py-3 text-xs">
                    <span className="text-muted-foreground">No prioritized cards yet.</span>
                    <Link
                      to="/boards"
                      className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Assign priorities in {boardsLabel} →
                    </Link>
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {priorityCards.map((card, idx) => {
                      const busy = busyPriorityIds.has(card.id);
                      const canMoveUp = idx > 0;
                      const canMoveDown = idx < allPrioritized.length - 1;
                      return (
                        <li
                          key={card.id}
                          className="flex items-center gap-1 rounded border border-transparent px-1 py-0.5 transition-colors hover:border-border hover:bg-accent/50"
                        >
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Complete "${card.title}"`}
                            title={
                              card.cadence !== null && card.card_date !== null
                                ? `Complete and advance recurring "${card.title}"`
                                : `Mark "${card.title}" complete`
                            }
                            onClick={() => void quickCompletePriorityCard(card)}
                            className="group flex h-5 w-5 shrink-0 items-center justify-center rounded border border-border bg-background text-muted-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                          >
                            <Check
                              size={11}
                              strokeWidth={2.2}
                              className={busy ? "opacity-100" : "opacity-0 group-hover:opacity-70"}
                              aria-hidden="true"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void navigate(`/boards?board=${card.board_id}&card=${card.id}`)
                            }
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {card.priority !== null ? (
                                <FactionSeal paint={paint} label={`#${card.priority}`} />
                              ) : null}
                              <span className="truncate font-medium">{card.title}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                              {card.card_date !== null ? (
                                <span>{formatStoredDate(card.card_date, dateStyle)}</span>
                              ) : null}
                              <span className="rounded border border-border bg-background/80 px-1.5 py-0.5 text-[11px]">
                                {card.board_name}
                              </span>
                            </span>
                          </button>
                          {allPrioritized.length > 1 ? (
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                disabled={busy || !canMoveUp}
                                title="Increase priority"
                                aria-label={`Increase priority of "${card.title}"`}
                                onClick={() => void reorderPriorityCard(card.id, -1)}
                                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                              >
                                <ArrowUp size={12} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={busy || !canMoveDown}
                                title="Decrease priority"
                                aria-label={`Decrease priority of "${card.title}"`}
                                onClick={() => void reorderPriorityCard(card.id, 1)}
                                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                              >
                                <ArrowDown size={12} aria-hidden="true" />
                              </button>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Due Reminders Strip */}
                <div className="mt-4 border-t border-border pt-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Bell size={12} aria-hidden="true" />
                    <span>Due Reminders ({dueCards.length})</span>
                  </div>
                  {dueCards.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No due reminders.</p>
                  ) : (
                    <ul className="space-y-1">
                      {dueCards.map((card) => {
                        const busy = busyReminderIds.has(card.id);
                        return (
                          <li
                            key={card.id}
                            className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-accent/40"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                void navigate(`/boards?board=${card.board_id}&card=${card.id}`)
                              }
                              className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span className="truncate font-medium">{card.title}</span>
                              <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                                {card.card_date ? (
                                  <span>{formatStoredDate(card.card_date, dateStyle)}</span>
                                ) : null}
                                {card.at_time ? (
                                  <span>{formatStoredTime(card.at_time, militaryTime)}</span>
                                ) : null}
                                <span>· {card.board_name}</span>
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Dismiss reminder for ${card.title}`}
                              onClick={() => void dismissReminder(card)}
                              className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                            >
                              Dismiss
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>
            </div>

            {/* Middle / Right Column: Calendar Mini-Grid & Day Preview (plus Scratchpad & Hermes Pulse in 2-col mode) */}
            <div
              className={
                roomUi.ultrawideStudio
                  ? "flex flex-col gap-5"
                  : "flex flex-col gap-5 lg:col-span-5"
              }
            >
              {/* Calendar (Chronarium) Mini-Grid & Day Preview */}
              <section
                className={`relative rounded-[var(--desk-radius)] border border-border bg-card p-4 ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                aria-label={`${calendarLabel} mini-grid and schedule`}
              >
                <FactionCorners paint={paint} />
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FactionRoomIcon
                      roomId="calendar"
                      paint={paint}
                      fallback={CalendarDays}
                      className={
                        hasSkin ? "h-4 w-4 text-[var(--desk-ornament)]" : "h-4 w-4 text-primary"
                      }
                    />
                    <h2 className={`text-base font-semibold ${hasSkin ? "faction-masthead" : ""}`}>
                      {calendarLabel}
                    </h2>
                  </div>
                  <Link
                    to={`/calendar?date=${selectedIso}`}
                    className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Open {calendarLabel}
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </div>

                {/* Month Navigation */}
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{monthYearLabel}</span>
                  <div className="flex items-center gap-1">
                    {!isCurrentMonthAndToday ? (
                      <button
                        type="button"
                        onClick={resetCalendarToday}
                        className="rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Today
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() => shiftMonth(-1)}
                      className="rounded border border-border bg-background p-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronLeft size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() => shiftMonth(1)}
                      className="rounded border border-border bg-background p-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronRight size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* 7-Column Compact Month Grid */}
                <div className="grid grid-cols-7 gap-0.5 text-center">
                  {WEEKDAYS.map((weekday) => (
                    <div
                      key={weekday}
                      className="py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
                    >
                      {weekday.slice(0, 2)}
                    </div>
                  ))}
                  {gridDays.map((day) => {
                    const dayIso = isoDate(day);
                    const inMonth = day.getMonth() === calendarCursor.getMonth();
                    const isToday = dayIso === todayIso;
                    const isSelected = dayIso === selectedIso;
                    const count = dayMap.get(dayIso)?.length ?? 0;
                    const fullDateLabel = day.toLocaleDateString("en-US", {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    });
                    const itemLabel =
                      count === 0
                        ? "no items"
                        : `${count} item${count === 1 ? "" : "s"}`;

                    return (
                      <button
                        key={dayIso}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${fullDateLabel} — ${itemLabel}`}
                        onClick={() => handleDayClick(dayIso)}
                        onDoubleClick={() => void navigate(`/calendar?date=${dayIso}`)}
                        className={`relative flex min-h-8 flex-col items-center justify-center rounded text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          isSelected
                            ? "bg-primary font-semibold text-primary-foreground"
                            : isToday
                              ? "border border-primary/70 bg-accent/60 font-semibold text-foreground"
                              : inMonth
                                ? "text-foreground hover:bg-accent/50"
                                : "text-muted-foreground/50 hover:bg-accent/30"
                        } ${isSelected && isToday ? "ring-1 ring-ring" : ""}`}
                      >
                        <span>{day.getDate()}</span>
                        {count > 0 ? (
                          <span
                            aria-hidden="true"
                            className={`mt-0.5 h-1 w-1 rounded-full ${
                              isSelected ? "bg-primary-foreground" : "bg-primary"
                            }`}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Day Schedule */}
                <div className="mt-3 border-t border-border pt-3">
                  <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
                    {selectedDayHeading}
                  </h3>
                  {selectedDayItems.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nothing scheduled for this day.</p>
                  ) : (
                    <div className="space-y-1">
                      <ul className="space-y-1 text-xs">
                        {selectedDayItems.slice(0, SCHEDULE_PREVIEW_LIMIT).map((item) => {
                          if (item.kind === "event") {
                            return (
                              <li key={`ev-${item.event.id}`}>
                                <Link
                                  to={`/calendar?date=${selectedIso}`}
                                  className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <span className="shrink-0 rounded border border-border bg-muted px-1 py-0.5 text-[10px] uppercase text-muted-foreground">
                                      {item.event.kind}
                                    </span>
                                    <span className="truncate">{item.event.text}</span>
                                  </span>
                                  {item.event.at_time ? (
                                    <span className="shrink-0 text-muted-foreground">
                                      {formatStoredTime(item.event.at_time, militaryTime)}
                                    </span>
                                  ) : null}
                                </Link>
                              </li>
                            );
                          }
                          const done = item.card.completed_at !== null;
                          return (
                            <li key={`card-${item.card.id}`}>
                              <button
                                type="button"
                                onClick={() =>
                                  void navigate(
                                    `/boards?board=${item.card.board_id}&card=${item.card.id}`,
                                  )
                                }
                                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  {item.card.priority !== null ? (
                                    <FactionSeal paint={paint} label={`#${item.card.priority}`} />
                                  ) : null}
                                  <span
                                    className={`truncate ${done ? "text-muted-foreground line-through" : "font-medium"}`}
                                  >
                                    {item.card.title}
                                  </span>
                                </span>
                                {item.card.at_time ? (
                                  <span className="shrink-0 text-muted-foreground">
                                    {formatStoredTime(item.card.at_time, militaryTime)}
                                  </span>
                                ) : null}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {selectedDayItems.length > SCHEDULE_PREVIEW_LIMIT ? (
                        <Link
                          to={`/calendar?date=${selectedIso}`}
                          className="inline-flex items-center gap-1 pl-2 text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          +{selectedDayItems.length - SCHEDULE_PREVIEW_LIMIT} more in{" "}
                          {calendarLabel} →
                        </Link>
                      ) : null}
                    </div>
                  )}
                </div>
              </section>

              {!roomUi.ultrawideStudio ? utilitySections : null}
            </div>

            {roomUi.ultrawideStudio ? (
              <div className="flex flex-col gap-5 lg:col-span-2 2xl:col-span-1">
                {utilitySections}
              </div>
            ) : null}
          </div>

          {/* Bottom Anchor: Enriched Live Room Doors */}
          <section aria-label="Live room doors">
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {liveDoors.map(({ room, primary, secondary }) => {
                const Icon = room.icon;
                return (
                  <li key={room.id}>
                    <Link
                      to={room.path}
                      className={`relative flex h-full flex-col justify-between gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-4 transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${hasSkin ? "faction-framed" : "shadow-xs"}`}
                    >
                      <FactionCorners paint={paint} />
                      <div className="flex items-center gap-2">
                        {Icon ? (
                          <FactionRoomIcon
                            roomId={room.id}
                            paint={paint}
                            fallback={Icon}
                            className={
                              hasSkin
                                ? "h-[18px] w-[18px] text-[var(--desk-ornament)]"
                                : "h-[18px] w-[18px]"
                            }
                          />
                        ) : null}
                        <strong
                          className={`text-sm font-semibold ${hasSkin ? "faction-masthead" : ""}`}
                        >
                          {wornName(room.name, room.seat, paint)}
                        </strong>
                      </div>
                      <div className="space-y-0.5">
                        <div className="truncate text-xs font-medium text-foreground">
                          {primary}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {secondary}
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : null}
    </main>
  );
}
