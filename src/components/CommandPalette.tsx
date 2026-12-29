import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  Bot,
  Calendar as CalendarIcon,
  Command,
  FileText,
  Kanban,
  Palette,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useNavigate } from "react-router";
import { isoDate } from "@/calendar/calendarModel";
import { useDeskToast } from "@/components/ui/toast";
import { errorMessage, useDesk, type AgentSummary, type BoardCard, type BoardRecord, type CalendarEvent, type DraftSummary, type MountedVault, type ReaderBook, type VaultFileEntry } from "@/desk";
import { loadAllBoardsAndCards } from "@/desk/boardsCache";
import { useCommandUndo } from "@/desk/commandUndo";
import {
  detectNaturalCalendarIntent,
  executeQuickCapture,
  parseQuickCapture,
  type ParsedQuickCapture,
} from "@/desk/quickCapture";
import { useVoxBell } from "@/desk/voxBell";
import {
  listWorkspaceModes,
  setPendingWorkspaceModeAction,
  type WorkspaceModePreset,
} from "@/desk/workspaceModes";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { FactionCorners, FactionSeal, hasFactionSkin } from "@/faction/FactionSeam";
import { isProceduralAmbientId, useAmbientSound } from "@/focus/ambientAudio";
import { useFocusTimerControls } from "@/focus/focusTimer";
import {
  CHORD_NAV_ROUTES,
  DISMISS_PRIORITY,
  useDismissLayer,
} from "@/hooks/use-global-shortcuts";
import { useLook, wornName, type PaintId } from "@/look";
import { deskRooms, type DeskRoom } from "@/rooms";

type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  onOpenAgentDrawer: (prompt?: string, options?: { preferredAgentName?: string }) => void;
  onLockNow?: () => void;
};

export type PaletteItemKind =
  | "room"
  | "action"
  | "card"
  | "note"
  | "draft"
  | "book"
  | "calendar"
  | "agent";

export type PaletteItem = {
  id: string;
  kind: PaletteItemKind;
  title: string;
  subtitle: string;
  searchText: string;
  chord?: string;
  roomId?: string;
  run: () => void | Promise<void>;
};

export const ROOM_SCORE_BOOST = 35;
export const COMMAND_PALETTE_CACHE_TTL_MS = 30_000;

export const PALETTE_CAPS = {
  boards: 12,
  drafts: 80,
  vaults: 4,
  vaultFilesPerVault: 120,
  books: 120,
  calendarEvents: 80,
  rankedResults: 24,
} as const;

export type CommandPaletteIndexSnapshot = {
  builtAt: number;
  cards: ReadonlyArray<{ board: BoardRecord; card: BoardCard }>;
  drafts: readonly DraftSummary[];
  vaultFiles: ReadonlyArray<{ vault: MountedVault; file: VaultFileEntry }>;
  books: readonly ReaderBook[];
  calendarEvents: readonly CalendarEvent[];
  agents: readonly AgentSummary[];
  truncated: boolean;
};

let paletteIndexCache: CommandPaletteIndexSnapshot | null = null;

export function clearCommandPaletteCache(): void {
  paletteIndexCache = null;
}

export function getCommandPaletteCache(nowMs = Date.now()): CommandPaletteIndexSnapshot | null {
  if (!paletteIndexCache) {
    return null;
  }
  if (nowMs - paletteIndexCache.builtAt > COMMAND_PALETTE_CACHE_TTL_MS) {
    paletteIndexCache = null;
    return null;
  }
  return paletteIndexCache;
}

export function setCommandPaletteCache(snapshot: CommandPaletteIndexSnapshot): void {
  paletteIndexCache = snapshot;
}

export function buildPaletteItemsFromSnapshot(
  snapshot: CommandPaletteIndexSnapshot,
  handlers: {
    onNavigate: (path: string) => void;
    onClose: () => void;
    onOpenAgentDrawer: (prompt?: string, options?: { preferredAgentName?: string }) => void;
  },
): PaletteItem[] {
  const items: PaletteItem[] = [];
  for (const { board, card } of snapshot.cards) {
    items.push({
      id: `card-${card.id}`,
      kind: "card",
      title: card.title,
      subtitle: `${board.name} · ${card.lane} · #${card.id}`,
      searchText: `${card.title} ${board.name} ${card.lane} #${card.id} ${card.description ?? ""}`,
      run: () => {
        handlers.onClose();
        handlers.onNavigate(`/boards?board=${board.id}&card=${card.id}`);
      },
    });
  }
  for (const draft of snapshot.drafts) {
    items.push({
      id: `draft-${draft.id}`,
      kind: "draft",
      title: draft.title || "Untitled Draft",
      subtitle: `Lyceum Draft${draft.folder ? ` · ${draft.folder}` : ""}`,
      searchText: `${draft.title} ${draft.folder} ${draft.tags.join(" ")}`,
      run: () => {
        handlers.onClose();
        handlers.onNavigate(`/lyceum?draft=${draft.id}`);
      },
    });
  }
  for (const { vault, file } of snapshot.vaultFiles) {
    items.push({
      id: `vault-${vault.id}-${file.rel_path}`,
      kind: "note",
      title: file.title || file.rel_path,
      subtitle: `${vault.name} · ${file.rel_path}`,
      searchText: `${file.title} ${file.rel_path} ${vault.name}`,
      run: () => {
        handlers.onClose();
        handlers.onNavigate(
          `/lyceum?note=${encodeURIComponent(file.rel_path)}&vault=${encodeURIComponent(vault.id)}`,
        );
      },
    });
  }
  for (const book of snapshot.books) {
    items.push({
      id: `book-${book.id}`,
      kind: "book",
      title: book.title,
      subtitle: `Library · ${book.author || "Unknown Author"}`,
      searchText: `${book.title} ${book.author} ${book.status}`,
      run: () => {
        handlers.onClose();
        handlers.onNavigate(`/library?book=${book.id}`);
      },
    });
  }
  for (const ev of snapshot.calendarEvents) {
    items.push({
      id: `cal-${ev.id}`,
      kind: "calendar",
      title: ev.text,
      subtitle: `Calendar · ${ev.day}${ev.at_time ? ` ${ev.at_time}` : ""}`,
      searchText: `${ev.text} ${ev.day} ${ev.at_time ?? ""}`,
      run: () => {
        handlers.onClose();
        handlers.onNavigate(`/calendar?date=${ev.day}`);
      },
    });
  }
  for (const agent of snapshot.agents) {
    items.push({
      id: `agent-${agent.id}`,
      kind: "agent",
      title: agent.name,
      subtitle: `Hermes Agent · ${agent.role || agent.model || "Conclave"}`,
      searchText: `${agent.name} ${agent.role} ${agent.model ?? ""}`,
      run: () => {
        handlers.onClose();
        handlers.onOpenAgentDrawer(undefined, { preferredAgentName: agent.name });
      },
    });
  }
  return items;
}

export function chordForRoomPath(
  path: string,
  routes: Readonly<Record<string, string>> = CHORD_NAV_ROUTES,
): string | undefined {
  for (const [key, routePath] of Object.entries(routes)) {
    if (routePath === path) {
      return `g ${key}`;
    }
  }
  return undefined;
}

export function buildRoomPaletteItems(
  paint: PaintId,
  onSelectRoom: (path: string) => void,
  rooms: readonly DeskRoom[] = deskRooms,
  routes: Readonly<Record<string, string>> = CHORD_NAV_ROUTES,
): PaletteItem[] {
  return rooms.map((room) => {
    const coatName = wornName(room.name, room.seat, paint);
    const title = coatName !== room.name ? `${coatName} (${room.name})` : room.name;
    const chord = chordForRoomPath(room.path, routes);
    const searchParts = [room.name, coatName, room.id, room.path, room.gist];
    if (chord) {
      searchParts.push(chord);
    }
    return {
      id: `room-${room.id}`,
      kind: "room",
      roomId: room.id,
      title,
      subtitle: `Room · ${room.gist}`,
      searchText: searchParts.join(" "),
      chord,
      run: () => {
        onSelectRoom(room.path);
      },
    };
  });
}

export function fuzzyScore(haystack: string, needle: string): number {
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase().trim();
  if (!n) {
    return 1;
  }
  const idx = h.indexOf(n);
  if (idx >= 0) {
    return 100 - Math.min(idx, 50);
  }
  let pos = 0;
  let score = 0;
  for (let i = 0; i < n.length; i += 1) {
    const ch = n[i];
    if (!ch) continue;
    const found = h.indexOf(ch, pos);
    if (found < 0) {
      return 0;
    }
    score += found === pos ? 4 : 1;
    pos = found + 1;
  }
  return score;
}

export function scorePaletteItem(item: PaletteItem, query: string): number {
  const base = fuzzyScore(`${item.title} ${item.searchText}`, query);
  if (base <= 0) {
    return 0;
  }
  return item.kind === "room" ? base + ROOM_SCORE_BOOST : base;
}

export function rankPaletteItems(params: {
  query: string;
  roomItems: readonly PaletteItem[];
  slashActions: readonly PaletteItem[];
  indexedItems: readonly PaletteItem[];
}): { items: PaletteItem[]; topScore: number; truncated: boolean } {
  const trimmed = params.query.trim();
  if (!trimmed) {
    return {
      items: [
        ...params.roomItems,
        ...params.slashActions.slice(0, 6),
        ...params.indexedItems.slice(0, 12),
      ],
      topScore: 0,
      truncated:
        params.slashActions.length > 6 || params.indexedItems.length > 12,
    };
  }
  const pool = [...params.roomItems, ...params.slashActions, ...params.indexedItems];
  const matches = pool
    .map((item) => ({ item, score: scorePaletteItem(item, trimmed) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  const scored = matches.slice(0, PALETTE_CAPS.rankedResults);
  return {
    items: scored.map((entry) => entry.item),
    topScore: scored[0]?.score ?? 0,
    truncated: matches.length > PALETTE_CAPS.rankedResults,
  };
}

export function CommandPalette({
  open,
  onClose,
  onOpenAgentDrawer,
  onLockNow,
}: CommandPaletteProps) {
  const desk = useDesk();
  const { paint } = useLook();
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();
  const focusTimer = useFocusTimerControls();
  const ambient = useAmbientSound();
  const voxBell = useVoxBell();
  const { registerUndo } = useCommandUndo();

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [indexedItems, setIndexedItems] = useState<PaletteItem[]>([]);
  const [indexTruncated, setIndexTruncated] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useDismissLayer("command-palette", DISMISS_PRIORITY.blockingModal, open, onClose, {
    occludesWebview: true,
  });

  const activateWorkspaceMode = useCallback(
    (mode: WorkspaceModePreset) => {
      onClose();
      void navigate(mode.route);
      if (mode.enableQuietMode) {
        voxBell.setQuietMode(true);
      }
      if (mode.openAgentDrawer) {
        onOpenAgentDrawer();
      }
      if (mode.ambientLoop) {
        const loopKey = mode.ambientLoop.toLowerCase();
        if (isProceduralAmbientId(loopKey) && !ambient.layers[loopKey]?.active) {
          ambient.toggleLayer(loopKey);
        } else {
          const match = ambient.customLoops.find((loop) =>
            loop.label.toLowerCase().includes(loopKey),
          );
          if (match) {
            const customId = `custom:${match.filename}`;
            if (!ambient.layers[customId]?.active) {
              ambient.toggleLayer(customId);
            }
          }
        }
      }
      if (mode.openResearchBrowser) {
        const detail = { action: "open-research-browser" as const, modeId: mode.id };
        setPendingWorkspaceModeAction(detail);
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("valdorian:workspace-mode-action", { detail }),
          );
        }, 80);
      }
      pushToast(`Workspace mode: ${mode.name}`, "info");
    },
    [ambient, navigate, onClose, onOpenAgentDrawer, pushToast, voxBell],
  );

  const selectRoom = useCallback(
    (path: string) => {
      onClose();
      void navigate(path);
    },
    [navigate, onClose],
  );

  const roomItems = useMemo(
    () => buildRoomPaletteItems(paint, selectRoom),
    [paint, selectRoom],
  );

  const slashActions = useMemo<PaletteItem[]>(() => {
    const modes = listWorkspaceModes();
    const base: PaletteItem[] = [
      {
        id: "act-focus-25",
        kind: "action",
        title: "> start 25m focus",
        subtitle: "Start a 25-minute Focus Vigil countdown",
        searchText: "start 25m focus timer vigil pomodoro",
        run: () => {
          focusTimer.startMinutes(25);
          onClose();
          void navigate("/focus");
        },
      },
      {
        id: "act-teach-back",
        kind: "action",
        title: "> teach back",
        subtitle: "Open Feynman Teach-Back Arena in Lyceum",
        searchText: "teach back feynman lyceum arena",
        run: () => {
          onClose();
          void navigate("/lyceum?action=teach-back");
        },
      },
      {
        id: "act-weekly-digest",
        kind: "action",
        title: "> weekly digest",
        subtitle: "Open Weekly Synthesis Digest in Focus",
        searchText: "weekly digest synthesis summary focus",
        run: () => {
          onClose();
          void navigate("/focus?action=weekly-digest");
        },
      },
      {
        id: "act-mastery-drill",
        kind: "action",
        title: "> mastery drill",
        subtitle: "Launch 5-Min Interleaved FSRS Mastery Drill",
        searchText: "mastery drill fsrs ladder review",
        run: () => {
          onClose();
          window.dispatchEvent(new CustomEvent("valdorian:open-mastery-drill"));
        },
      },
    ];

    if (onLockNow) {
      base.push({
        id: "act-lock-desk",
        kind: "action",
        title: "> lock desk",
        subtitle: "Lock Valdorian Desk immediately",
        searchText: "lock desk security passphrase",
        run: () => {
          onClose();
          onLockNow();
        },
      });
    }

    for (const mode of modes) {
      base.push({
        id: `act-mode-${mode.id}`,
        kind: "action",
        title: `> mode: ${mode.name.toLowerCase()}`,
        subtitle: mode.description || `Switch to ${mode.name} (${mode.route})`,
        searchText: `mode ${mode.id} ${mode.name} ${mode.description}`,
        run: () => activateWorkspaceMode(mode),
      });
    }

    return base;
  }, [activateWorkspaceMode, focusTimer, navigate, onClose, onLockNow]);

  useEffect(() => {
    if (open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery("");
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    const unsubStore = desk.subscribe("store-changed", () => {
      clearCommandPaletteCache();
    });
    const unsubAuth = desk.subscribe("auth-updated", (payload) => {
      if (payload?.locked === true) {
        clearCommandPaletteCache();
        setIndexedItems([]);
        setIndexTruncated(false);
      }
    });
    return () => {
      unsubStore();
      unsubAuth();
    };
  }, [desk]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlers = {
      onNavigate: (path: string) => {
        void navigate(path);
      },
      onClose,
      onOpenAgentDrawer,
    };
    const cached = getCommandPaletteCache();
    if (cached) {
      setIndexedItems(buildPaletteItemsFromSnapshot(cached, handlers));
      setIndexTruncated(cached.truncated);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    void (async () => {
      const [boardsSnapRes, draftsRes, booksRes, calRes, agentsRes, vaultsRes] =
        await Promise.allSettled([
          loadAllBoardsAndCards(desk),
          desk.listDraftSummaries(undefined, 200),
          desk.listBooks(),
          desk.listCalendarEvents(),
          desk.listAgents(),
          desk.vaultListMounted(),
        ]);

      if (cancelled) return;

      let truncated = false;
      const cards: Array<{ board: BoardRecord; card: BoardCard }> = [];
      if (boardsSnapRes.status === "fulfilled") {
        const snap = boardsSnapRes.value;
        if (snap.boards.length > PALETTE_CAPS.boards) {
          truncated = true;
        }
        for (const b of snap.boards.slice(0, PALETTE_CAPS.boards)) {
          const boardCards = snap.cardsByBoardId.get(b.id) ?? [];
          for (const card of boardCards) {
            if (card.archived_at) continue;
            cards.push({ board: b, card });
          }
        }
      }

      const drafts: DraftSummary[] = [];
      if (draftsRes.status === "fulfilled") {
        if (draftsRes.value.length > PALETTE_CAPS.drafts) {
          truncated = true;
        }
        drafts.push(...draftsRes.value.slice(0, PALETTE_CAPS.drafts));
      }

      const vaultFiles: Array<{ vault: MountedVault; file: VaultFileEntry }> = [];
      if (vaultsRes.status === "fulfilled") {
        if (vaultsRes.value.length > PALETTE_CAPS.vaults) {
          truncated = true;
        }
        const vaultFileResults = await Promise.allSettled(
          vaultsRes.value.slice(0, PALETTE_CAPS.vaults).map(async (v) => ({
            vault: v,
            files: await desk.vaultListFiles(v.id),
          })),
        );
        for (const res of vaultFileResults) {
          if (res.status !== "fulfilled") continue;
          const { vault, files } = res.value;
          if (files.length > PALETTE_CAPS.vaultFilesPerVault) {
            truncated = true;
          }
          for (const file of files.slice(0, PALETTE_CAPS.vaultFilesPerVault)) {
            vaultFiles.push({ vault, file });
          }
        }
      }

      const books: ReaderBook[] = [];
      if (booksRes.status === "fulfilled") {
        if (booksRes.value.length > PALETTE_CAPS.books) {
          truncated = true;
        }
        books.push(...booksRes.value.slice(0, PALETTE_CAPS.books));
      }

      const calendarEvents: CalendarEvent[] = [];
      if (calRes.status === "fulfilled") {
        if (calRes.value.length > PALETTE_CAPS.calendarEvents) {
          truncated = true;
        }
        calendarEvents.push(...calRes.value.slice(0, PALETTE_CAPS.calendarEvents));
      }

      const agents: AgentSummary[] =
        agentsRes.status === "fulfilled" ? agentsRes.value : [];

      if (!cancelled) {
        const snapshot: CommandPaletteIndexSnapshot = {
          builtAt: Date.now(),
          cards,
          drafts,
          vaultFiles,
          books,
          calendarEvents,
          agents,
          truncated,
        };
        setCommandPaletteCache(snapshot);
        setIndexedItems(buildPaletteItemsFromSnapshot(snapshot, handlers));
        setIndexTruncated(truncated);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [desk, navigate, onClose, onOpenAgentDrawer, open]);

  const trimmed = query.trim();
  const isCaptureMode = trimmed.startsWith("+");
  const isActionMode = trimmed.startsWith(">");
  const parsedCapture = useMemo(
    () => (isCaptureMode ? parseQuickCapture(trimmed) : null),
    [isCaptureMode, trimmed],
  );
  const naturalCalendarIntent = useMemo(
    () => (!isCaptureMode && !isActionMode ? detectNaturalCalendarIntent(trimmed) : null),
    [isActionMode, isCaptureMode, trimmed],
  );

  const submitBoardCardCapture = useCallback(async () => {
    if (!parsedCapture || !parsedCapture.title || submitting) {
      return;
    }
    setSubmitting(true);
    try {
      const result = await executeQuickCapture(desk, { ...parsedCapture, kind: "card" });
      onClose();
      if (result.kind === "card") {
        registerUndo({
          label: `Added card "${result.card.title}"`,
          undo: async () => {
            await desk.deleteBoardCard(result.card.id);
          },
        });
        pushToast(`Captured card "${result.card.title}"`, "success", {
          actionLabel: "Open",
          onAction: () => {
            void navigate(result.jumpRoute);
          },
        });
      }
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSubmitting(false);
    }
  }, [desk, navigate, onClose, parsedCapture, pushToast, registerUndo, submitting]);

  const submitCalendarEventCapture = useCallback(
    async (parsed: ParsedQuickCapture) => {
      if (!parsed.title || submitting) {
        return;
      }
      setSubmitting(true);
      try {
        const day = parsed.date ?? isoDate(new Date());
        const title = parsed.title;
        const time = parsed.time;
        const events = await desk.addCalendarEvent(day, "note", title, time);
        window.dispatchEvent(
          new CustomEvent("valdorian:calendar-changed", { detail: { date: day } }),
        );
        const created =
          [...events]
            .reverse()
            .find((ev) => ev.day === day && ev.text === title && ev.at_time === time) ?? null;
        onClose();
        if (created) {
          registerUndo({
            label: `Added calendar event "${title}"`,
            undo: async () => {
              await desk.deleteCalendarEvent(created.id);
              window.dispatchEvent(new CustomEvent("valdorian:calendar-changed"));
            },
          });
        }
        pushToast(
          `Added calendar event "${title}" on ${day}${time ? ` at ${time}` : ""}`,
          "success",
          {
            actionLabel: "Calendar",
            onAction: () => {
              void navigate(`/calendar?date=${day}`);
            },
          },
        );
      } catch (err: unknown) {
        pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
      } finally {
        setSubmitting(false);
      }
    },
    [desk, navigate, onClose, pushToast, registerUndo, submitting],
  );

  const { visibleItems, resultsTruncated } = useMemo(() => {
    if (isCaptureMode) {
      return { visibleItems: [] as PaletteItem[], resultsTruncated: false };
    }
    if (isActionMode) {
      const actionQuery = trimmed.slice(1).trim();
      return {
        visibleItems: slashActions
          .map((item) => ({ item, score: fuzzyScore(item.searchText, actionQuery) }))
          .filter((entry) => entry.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((entry) => entry.item),
        resultsTruncated: false,
      };
    }
    const { items, topScore, truncated } = rankPaletteItems({
      query: trimmed,
      roomItems,
      slashActions,
      indexedItems,
    });
    if (!trimmed) {
      return { visibleItems: items, resultsTruncated: truncated };
    }

    if (naturalCalendarIntent) {
      const resolvedDay = naturalCalendarIntent.date ?? isoDate(new Date());
      const calendarItem: PaletteItem = {
        id: "natural-calendar-capture",
        kind: "calendar",
        title: `Add Calendar Event: "${naturalCalendarIntent.title}"`,
        subtitle: `Schedule on ${resolvedDay}${naturalCalendarIntent.time ? ` at ${naturalCalendarIntent.time}` : ""}`,
        searchText: trimmed,
        run: () => submitCalendarEventCapture(naturalCalendarIntent),
      };
      const hasHighScoreMatch = topScore >= 50;
      const hasExplicitCalOrTime =
        /^cal:\s*/i.test(trimmed) || naturalCalendarIntent.time !== null;
      if (!hasHighScoreMatch || hasExplicitCalOrTime) {
        return { visibleItems: [calendarItem, ...items], resultsTruncated: truncated };
      }
      return { visibleItems: [...items, calendarItem], resultsTruncated: truncated };
    }

    return { visibleItems: items, resultsTruncated: truncated };
  }, [
    indexedItems,
    isActionMode,
    isCaptureMode,
    naturalCalendarIntent,
    roomItems,
    slashActions,
    submitCalendarEventCapture,
    trimmed,
  ]);

  const clampedIndex = isCaptureMode
    ? Math.min(selectedIndex, 1)
    : visibleItems.length > 0
      ? Math.min(selectedIndex, visibleItems.length - 1)
      : 0;

  const submitNoteCapture = useCallback(async () => {
    if (!parsedCapture || !parsedCapture.title || submitting) {
      return;
    }
    setSubmitting(true);
    try {
      const result = await executeQuickCapture(desk, { ...parsedCapture, kind: "note" });
      onClose();
      if (result.kind === "note") {
        registerUndo({
          label: `Created draft "${result.title}"`,
          undo: async () => {
            await desk.deleteDraft(result.draftId);
          },
        });
        pushToast(`Created draft "${result.title}"`, "success", {
          actionLabel: "Open",
          onAction: () => {
            void navigate(result.jumpRoute);
          },
        });
      }
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSubmitting(false);
    }
  }, [desk, navigate, onClose, parsedCapture, pushToast, registerUndo, submitting]);

  const submitFocusCapture = useCallback(async () => {
    if (!parsedCapture || !parsedCapture.title || submitting) {
      return;
    }
    setSubmitting(true);
    try {
      const result = await executeQuickCapture(desk, { ...parsedCapture, kind: "focus" });
      onClose();
      if (result.kind === "focus") {
        registerUndo({
          label: `Added Focus line "${result.text}"`,
          undo: async () => {
            await desk.deleteFocusLine(result.lineId);
          },
        });
        pushToast(`Added Focus line "${result.text}"`, "success", {
          actionLabel: "Focus",
          onAction: () => {
            void navigate(result.jumpRoute);
          },
        });
      }
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setSubmitting(false);
    }
  }, [desk, navigate, onClose, parsedCapture, pushToast, registerUndo, submitting]);

  const captureTargets = useMemo<
    ReadonlyArray<{
      id: "card" | "calendar" | "note" | "focus";
      title: string;
      subtitle: string;
      run: () => Promise<void>;
    }>
  >(() => {
    if (!parsedCapture) {
      return [];
    }
    const resolvedDay = parsedCapture.date ?? isoDate(new Date());
    const cardTarget = {
      id: "card" as const,
      title: "Create Board Card",
      subtitle: parsedCapture.title
        ? `Save "${parsedCapture.title}" to your default board`
        : "Save to your default board",
      run: submitBoardCardCapture,
    };
    const calendarTarget = {
      id: "calendar" as const,
      title: "Add Calendar Event",
      subtitle: `Schedule on ${resolvedDay}${parsedCapture.time ? ` at ${parsedCapture.time}` : ""}`,
      run: () => submitCalendarEventCapture(parsedCapture),
    };
    const noteTarget = {
      id: "note" as const,
      title: "Create Lyceum Draft",
      subtitle: parsedCapture.title
        ? `Start "${parsedCapture.title}" in Desk Drafts`
        : "Start a new Desk Draft",
      run: submitNoteCapture,
    };
    const focusTarget = {
      id: "focus" as const,
      title: "Add Focus Line",
      subtitle: parsedCapture.title
        ? `Pin "${parsedCapture.title}" on today's Focus sheet`
        : "Add to today's Focus sheet",
      run: submitFocusCapture,
    };
    if (parsedCapture.kind === "note") {
      return [noteTarget, cardTarget, focusTarget, calendarTarget];
    }
    if (parsedCapture.kind === "focus") {
      return [focusTarget, cardTarget, noteTarget, calendarTarget];
    }
    return parsedCapture.kind === "calendar"
      ? [calendarTarget, cardTarget, noteTarget, focusTarget]
      : [cardTarget, calendarTarget, noteTarget, focusTarget];
  }, [
    parsedCapture,
    submitBoardCardCapture,
    submitCalendarEventCapture,
    submitFocusCapture,
    submitNoteCapture,
  ]);

  if (!open) {
    return null;
  }

  function iconForItem(item: PaletteItem) {
    if (item.kind === "room") {
      const room = deskRooms.find((r) => r.id === item.roomId);
      const RoomIcon = room?.icon ?? Palette;
      return <RoomIcon size={14} className="shrink-0 text-primary" aria-hidden="true" />;
    }
    switch (item.kind) {
      case "action":
        return <Sparkles size={14} className="shrink-0 text-primary" aria-hidden="true" />;
      case "card":
        return <Kanban size={14} className="shrink-0 text-sky-500" aria-hidden="true" />;
      case "note":
      case "draft":
        return <FileText size={14} className="shrink-0 text-amber-500" aria-hidden="true" />;
      case "book":
        return <BookOpen size={14} className="shrink-0 text-emerald-500" aria-hidden="true" />;
      case "calendar":
        return <CalendarIcon size={14} className="shrink-0 text-violet-500" aria-hidden="true" />;
      case "agent":
        return <Bot size={14} className="shrink-0 text-rose-500" aria-hidden="true" />;
    }
  }

  const overlay = (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[10vh] backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global Command Palette"
        className="relative faction-framed flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover text-popover-foreground shadow-2xl"
      >
        <FactionCorners paint={paint} />
        <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
          {isCaptureMode ? (
            <Plus size={16} className="shrink-0 text-primary" aria-hidden="true" />
          ) : isActionMode ? (
            <Command size={16} className="shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <Search size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                if (isCaptureMode) {
                  setSelectedIndex((prev) =>
                    captureTargets.length === 0 ? 0 : (prev + 1) % captureTargets.length,
                  );
                } else {
                  setSelectedIndex((prev) =>
                    visibleItems.length === 0 ? 0 : (prev + 1) % visibleItems.length,
                  );
                }
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                if (isCaptureMode) {
                  setSelectedIndex((prev) =>
                    captureTargets.length === 0
                      ? 0
                      : (prev - 1 + captureTargets.length) % captureTargets.length,
                  );
                } else {
                  setSelectedIndex((prev) =>
                    visibleItems.length === 0
                      ? 0
                      : (prev - 1 + visibleItems.length) % visibleItems.length,
                  );
                }
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (isCaptureMode) {
                  const chosen = captureTargets[clampedIndex];
                  if (chosen) {
                    void chosen.run();
                  }
                } else {
                  const active = visibleItems[clampedIndex];
                  if (active) {
                    void active.run();
                  }
                }
              }
            }}
            placeholder='Jump to a room, search cards/notes/books · ">" actions · "+" capture'
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {isCaptureMode && parsedCapture ? (
          <div className="p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">Quick-Capture</span>
              <span className="text-[11px] text-muted-foreground">
                ↑↓ choose destination · Enter to save
              </span>
            </div>
            <p className="mt-2 rounded border border-border/70 bg-muted/40 px-2.5 py-2 text-sm text-foreground">
              {parsedCapture.title || (
                <span className="text-muted-foreground">
                  Type a title (e.g. + Review axioms tomorrow 2pm #p1 @frey)
                </span>
              )}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {parsedCapture.date ? (
                <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-700 dark:text-sky-300">
                  Date: {parsedCapture.date}
                </span>
              ) : (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  Calendar default: {isoDate(new Date())}
                </span>
              )}
              {parsedCapture.time ? (
                <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] text-violet-700 dark:text-violet-300">
                  Time: {parsedCapture.time}
                </span>
              ) : null}
              {parsedCapture.priority ? (
                hasFactionSkin(paint) ? (
                  <FactionSeal paint={paint} label={`Priority: P${parsedCapture.priority}`} />
                ) : (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                    Priority: P{parsedCapture.priority}
                  </span>
                )
              ) : null}
              {parsedCapture.assignee ? (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                  @{parsedCapture.assignee}
                </span>
              ) : null}
            </div>
            <ul
              role="listbox"
              aria-label="Quick-capture destinations"
              className="mt-3 flex flex-col gap-1"
            >
              {captureTargets.map((target, idx) => {
                const active = idx === clampedIndex;
                return (
                  <li key={target.id} role="option" aria-selected={active}>
                    <button
                      type="button"
                      disabled={!parsedCapture.title || submitting}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => void target.run()}
                      className={`flex w-full items-center gap-2.5 rounded-[calc(var(--desk-radius)*0.6)] border px-2.5 py-2 text-left text-xs transition-colors disabled:opacity-40 ${
                        active
                          ? "border-primary/50 bg-accent text-accent-foreground"
                          : "border-border/70 bg-background/60 text-foreground hover:bg-accent/50"
                      }`}
                    >
                      {target.id === "calendar" ? (
                        <CalendarIcon size={14} className="shrink-0 text-violet-500" aria-hidden="true" />
                      ) : (
                        <Kanban size={14} className="shrink-0 text-sky-500" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{target.title}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {target.subtitle}
                        </span>
                      </span>
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {submitting && active ? "Saving…" : "Enter"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto p-1.5">
            {loading && visibleItems.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                Indexing desk...
              </p>
            ) : visibleItems.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                No matches. Type a natural date/time (e.g.{" "}
                <code className="rounded bg-muted px-1">Dentist tomorrow 2pm</code>), prefix{" "}
                <kbd className="rounded bg-muted px-1">+</kbd> to quick-capture, or{" "}
                <kbd className="rounded bg-muted px-1">&gt;</kbd> for actions.
              </p>
            ) : (
              <ul role="listbox" aria-label="Command palette results" className="flex flex-col gap-0.5">
                {visibleItems.map((item, idx) => {
                  const active = idx === clampedIndex;
                  return (
                    <li key={item.id} role="option" aria-selected={active}>
                      <button
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => void item.run()}
                        className={`flex w-full items-center gap-2.5 rounded-[calc(var(--desk-radius)*0.6)] px-2.5 py-2 text-left text-xs transition-colors ${
                          active
                            ? "bg-accent text-accent-foreground"
                            : "text-foreground hover:bg-accent/50"
                        }`}
                      >
                        {iconForItem(item)}
                        <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
                        <span className="max-w-[45%] shrink-0 truncate text-[11px] text-muted-foreground">
                          {item.subtitle}
                        </span>
                        {item.chord ? (
                          <kbd className="shrink-0 rounded border border-border/70 bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {item.chord}
                          </kbd>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {visibleItems.length > 0 && (resultsTruncated || indexTruncated) ? (
              <p className="px-2.5 pt-1.5 text-[10px] text-muted-foreground">
                {resultsTruncated
                  ? "Showing first matching items — refine your query to narrow results."
                  : "Index capped for speed — open the room to browse all items."}
              </p>
            ) : null}
          </div>
        )}

        <div className="flex items-center justify-between border-t border-border/70 bg-muted/30 px-5 py-1.5 text-[10px] text-muted-foreground">
          <span>↑↓ navigate · Enter open · Esc close</span>
          <span>
            natural date/time schedules · <code>+</code> capture · <code>&gt;</code> actions ·{" "}
            <code>?</code> shortcuts
          </span>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
}
