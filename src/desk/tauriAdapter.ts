import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readVerboseTimingEnabled } from "../diagnostics";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";

import type { DeskHost } from "./client";
import {
  createInProcessBus,
  parseAgentStreamPayload,
  parseAuthUpdatedPayload,
  parseCrashReportPayload,
  parseDockedWebviewErrorPayload,
  parseMcpApprovalPayload,
  parseMcpListenerErrorPayload,
  parseNavigatePayload,
  parseResearchUrlPayload,
  parseStoreChangedPayload,
  parseUpdateProgressPayload,
  parseVaultChangedPayload,
  parseVoxBellPayload,
  parseWebviewCrashLoopPayload,
} from "./eventBus";
import { normalizeSafeHttpUrl } from "./urlGuard";
import type {
  DeskHostEventName,
  DeskHostEvents,
  FileDialogOptions,
  SaveDialogOptions,
  ActiveTurnSnapshot,
  AgentMessage,
  AgentStreamPayload,
  AgentSummary,
  AgentTelemetryRow,
  AmbientLoopEntry,
  ApprovalDecisionResult,
  AssigneeOption,
  AudioDevicesSnapshot,
  CreatedAgentToken,
  CreatedExternalToken,
  DetachAudiobookResult,
  DictationStatusDto,
  ForgejoBadgeConfigView,
  ForgejoRefStatus,
  MasteryItem,
  McpTrustPolicyView,
  OfflineOutboxItem,
  BoardAssignee,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  BoardTemplate,
  BookAdlerState,
  BookAudiobookState,
  CalibreConfig,
  CalendarEvent,
  CardDiabloLine,
  CardEventRecord,
  ChatLine,
  ChatThread,
  CrashReportDto,
  DeskSettings,
  DraftRecord,
  FocusLineRecord,
  FocusSitting,
  HermesGatewayProbe,
  HermesProfileProbe,
  LibraryAdlerSnapshot,
  LibraryExportResult,
  LibrarySearchResult,
  MediaStatusSnapshot,
  MountedVault,
  ReaderBook,
  ReaderHighlight,
  ReaderNote,
  ResearchBrowserMode,
  RoomMessage,
  RoomSayResult,
  RoomSeat,
  RoomSummary,
  ScopedMessage,
  ScopedThread,
  UpdateOffer,
  UpdateStatusInfo,
  VaultFileEntry,
  VaultNoteContent,
  VaultSearchHit,
  AuthStatusDto,
  DeviceSessionDto,
  InviteDto,
  LoginOutcomeDto,
  OnboardingStateDto,
  RecoveryKeyDto,
  SyncStatusDto,
  SystemVolumeSnapshot,
  TotpConfirmDto,
  TotpSetupDto,
  TraySettings,
  UnlockOutcomeDto,
} from "./types";

const UNLOGGED_DIAGNOSTICS_COMMANDS: ReadonlySet<string> = new Set([
  "log_frontend_error",
  "read_desk_logs",
  "clear_desk_logs",
  "desk_log_path",
  "get_pending_crash_report",
  "dismiss_crash_report",
]);
const IPC_ERROR_WINDOW_MS = 30_000;
const IPC_ERROR_MAP_CAP = 64;
const recentIpcErrors = new Map<string, number>();

function shouldLogIpcError(command: string, now: number): boolean {
  if (UNLOGGED_DIAGNOSTICS_COMMANDS.has(command)) {
    return false;
  }
  const prev = recentIpcErrors.get(command);
  if (prev !== undefined && now - prev < IPC_ERROR_WINDOW_MS) {
    return false;
  }
  if (recentIpcErrors.size >= IPC_ERROR_MAP_CAP) {
    for (const [key, ts] of recentIpcErrors) {
      if (now - ts >= IPC_ERROR_WINDOW_MS) {
        recentIpcErrors.delete(key);
      }
    }
    while (recentIpcErrors.size >= IPC_ERROR_MAP_CAP) {
      const oldestKey = recentIpcErrors.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      recentIpcErrors.delete(oldestKey);
    }
  }
  recentIpcErrors.set(command, now);
  return true;
}

function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const verbose = !UNLOGGED_DIAGNOSTICS_COMMANDS.has(command) && readVerboseTimingEnabled();
  const startedAt = verbose ? performance.now() : 0;
  return tauriInvoke<T>(command, args).then(
    (result) => {
      if (verbose) {
        const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
        void tauriInvoke<void>("log_frontend_error", {
          level: "INFO",
          source: "ipc:timing",
          message: `op=${command} duration_ms=${durationMs} status=ok`,
          stack: null,
        }).catch(() => undefined);
      }
      return result;
    },
    (err: unknown) => {
      const now = Date.now();
      if (verbose) {
        const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
        void tauriInvoke<void>("log_frontend_error", {
          level: "INFO",
          source: "ipc:timing",
          message: `op=${command} duration_ms=${durationMs} status=error`,
          stack: null,
        }).catch(() => undefined);
      }
      if (shouldLogIpcError(command, now)) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        const message = sanitizeDiagnosticsText(`${command}: ${rawMsg}`);
        void tauriInvoke<void>("log_frontend_error", {
          level: "ERROR",
          source: "ipc",
          message,
          stack: null,
        }).catch(() => undefined);
      }
      throw err;
    },
  );
}

function withEvents<T>(
  command: string,
  args: Record<string, unknown>,
  onEvent: (event: AgentStreamPayload) => void,
): Promise<T> {
  const channel = new Channel<AgentStreamPayload>(onEvent);
  return invoke<T>(command, { ...args, onEvent: channel });
}

export function createTauriDeskClient(): DeskHost {
  const bus = createInProcessBus();
  const bridgeRefs = new Map<DeskHostEventName, number>();
  const bridgeUnlistens = new Map<DeskHostEventName, () => void>();
  const bridgePending = new Map<DeskHostEventName, Promise<() => void>>();

  function attachTauriBridge(topic: DeskHostEventName): Promise<() => void> | null {
    switch (topic) {
      case "focus-changed":
        return null;
      case "auth-updated":
        return listen<unknown>("desk://auth-updated", (event) => {
          bus.emit("auth-updated", parseAuthUpdatedPayload(event.payload));
        });
      case "store-changed":
        return listen<unknown>("desk://store-changed", (event) => {
          bus.emit("store-changed", parseStoreChangedPayload(event.payload));
        });
      case "agent-stream":
        return listen<unknown>("desk://agent-stream", (event) => {
          const parsed = parseAgentStreamPayload(event.payload);
          if (parsed) {
            bus.emit("agent-stream", parsed);
          }
        });
      case "onboarding-updated":
        return listen<unknown>("desk://onboarding-updated", () => {
          bus.emit("onboarding-updated", undefined);
        });
      case "research-url":
        return listen<unknown>("desk://research-url", (event) => {
          const parsed = parseResearchUrlPayload(event.payload);
          if (parsed) {
            bus.emit("research-url", parsed);
          }
        });
      case "calibre-url":
        return listen<unknown>("desk://calibre-url", (event) => {
          const parsed = parseResearchUrlPayload(event.payload);
          if (parsed) {
            bus.emit("calibre-url", parsed);
          }
        });
      case "vault-changed":
        return listen<unknown>("desk://vault-changed", (event) => {
          const parsed = parseVaultChangedPayload(event.payload);
          if (parsed) {
            bus.emit("vault-changed", parsed);
          }
        });
      case "mcp-approval-requested":
        return listen<unknown>("desk://mcp-approval-requested", (event) => {
          const parsed = parseMcpApprovalPayload(event.payload);
          if (parsed) {
            bus.emit("mcp-approval-requested", parsed);
          }
        });
      case "mcp-listener-error":
        return listen<unknown>("desk://mcp-listener-error", (event) => {
          const parsed = parseMcpListenerErrorPayload(event.payload);
          if (parsed !== undefined) {
            bus.emit("mcp-listener-error", parsed);
          }
        });
      case "update-progress":
        return listen<unknown>("desk://update-progress", (event) => {
          const parsed = parseUpdateProgressPayload(event.payload);
          if (parsed) {
            bus.emit("update-progress", parsed);
          }
        });
      case "vox-bell":
        return listen<unknown>("desk://vox-bell", (event) => {
          const parsed = parseVoxBellPayload(event.payload);
          if (parsed) {
            bus.emit("vox-bell", parsed);
          }
        });
      case "webview-crash-loop":
        return listen<unknown>("desk://webview-crash-loop", (event) => {
          const parsed = parseWebviewCrashLoopPayload(event.payload);
          if (parsed) {
            bus.emit("webview-crash-loop", parsed);
          }
        });
      case "docked-webview-error":
        return listen<unknown>("desk://docked-webview-error", (event) => {
          const parsed = parseDockedWebviewErrorPayload(event.payload);
          if (parsed) {
            bus.emit("docked-webview-error", parsed);
          }
        });
      case "crash-captured":
        return listen<unknown>("desk://crash-captured", (event) => {
          const parsed = parseCrashReportPayload(event.payload);
          if (parsed) {
            bus.emit("crash-captured", parsed);
          }
        });
      case "minimized-to-tray":
        return listen<unknown>("desk://minimized-to-tray", () => {
          bus.emit("minimized-to-tray", undefined);
        });
      case "tray-restored":
        return listen<unknown>("desk://tray-restored", () => {
          bus.emit("tray-restored", undefined);
        });
      case "navigate":
        return listen<unknown>("desk://navigate", (event) => {
          const parsed = parseNavigatePayload(event.payload);
          if (parsed) {
            bus.emit("navigate", parsed);
          }
        });
    }
  }

  function releaseBridge(topic: DeskHostEventName): void {
    const next = (bridgeRefs.get(topic) ?? 1) - 1;
    if (next > 0) {
      bridgeRefs.set(topic, next);
      return;
    }
    bridgeRefs.delete(topic);
    const fn = bridgeUnlistens.get(topic);
    if (fn) {
      bridgeUnlistens.delete(topic);
      fn();
    }
  }

  async function subscribeReady<K extends DeskHostEventName>(
    topic: K,
    handler: (payload: DeskHostEvents[K]) => void,
  ): Promise<() => void> {
    const unsubBus = bus.subscribe(topic, handler);
    if (topic === "focus-changed") {
      return unsubBus;
    }

    const prevCount = bridgeRefs.get(topic) ?? 0;
    bridgeRefs.set(topic, prevCount + 1);

    if (!bridgeUnlistens.has(topic)) {
      let pending = bridgePending.get(topic);
      if (!pending) {
        const attached = attachTauriBridge(topic);
        if (attached) {
          pending = attached.then((unlisten) => {
            bridgePending.delete(topic);
            if ((bridgeRefs.get(topic) ?? 0) === 0) {
              unlisten();
            } else {
              bridgeUnlistens.set(topic, unlisten);
            }
            return unlisten;
          });
          bridgePending.set(topic, pending);
        }
      }
      if (pending) {
        try {
          await pending;
        } catch {
          bridgePending.delete(topic);
        }
      }
    }

    let disposed = false;
    return () => {
      if (disposed) {
        return;
      }
      disposed = true;
      unsubBus();
      releaseBridge(topic);
    };
  }

  function subscribe<K extends DeskHostEventName>(
    topic: K,
    handler: (payload: DeskHostEvents[K]) => void,
  ): () => void {
    if (topic === "focus-changed") {
      return bus.subscribe(topic, handler);
    }
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void subscribeReady(topic, handler)
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
      unlisten = null;
    };
  }

  return {
    isDesktop: true,
    subscribe,
    subscribeReady,

    pickFile: async (options?: FileDialogOptions) => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        multiple: false,
        directory: false,
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      });
      return typeof picked === "string" && picked.trim().length > 0 ? picked : null;
    },
    pickDirectory: async (options?: FileDialogOptions) => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        multiple: false,
        directory: true,
        title: options?.title,
        defaultPath: options?.defaultPath,
      });
      return typeof picked === "string" && picked.trim().length > 0 ? picked : null;
    },
    saveFile: async (options?: SaveDialogOptions) => {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const picked = await save({
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      });
      return typeof picked === "string" && picked.trim().length > 0 ? picked : null;
    },
    openExternalUrl: async (url: string) => {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        return false;
      }
      try {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(canonical);
        return true;
      } catch {
        return false;
      }
    },
    setWindowTheme: async (theme) => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        await getCurrentWindow().setTheme(theme);
      } catch {
        // Ignore non-Tauri or unsupported platform window theme calls.
      }
    },
    mcpApprove: (proposalId) => invoke<void>("mcp_approve", { proposalId }),
    mcpDeny: (proposalId) => invoke<void>("mcp_deny", { proposalId }),
    mcpListenerError: async () => {
      const raw = await invoke<string | null>("mcp_listener_error");
      return typeof raw === "string" && raw.trim().length > 0 ? raw : null;
    },
    listBoardGroups: () => invoke<BoardGroup[]>("list_board_groups"),
    createBoardGroup: (name) => invoke<BoardGroup>("create_board_group", { name }),
    renameBoardGroup: (id, name) => invoke<BoardGroup>("rename_board_group", { id, name }),
    deleteBoardGroup: (id) => invoke<BoardGroup[]>("delete_board_group", { id }),
    moveBoardGroup: (id, index) => invoke<BoardGroup[]>("move_board_group", { id, index }),
    listBoardTemplates: () => invoke<BoardTemplate[]>("list_board_templates"),
    createBoardTemplate: (name, columns) =>
      invoke<BoardTemplate>("create_board_template", { name, columns }),
    deleteBoardTemplate: (id) => invoke<BoardTemplate[]>("delete_board_template", { id }),
    listBoardAssignees: () => invoke<BoardAssignee[]>("list_board_assignees"),
    listAssigneeRoster: () => invoke<AssigneeOption[]>("list_assignee_roster"),
    createBoardAssignee: (displayName, kind) =>
      invoke<BoardAssignee>("create_board_assignee", { displayName, kind: kind ?? null }),
    deleteBoardAssignee: (id) => invoke<BoardAssignee[]>("delete_board_assignee", { id }),
    listBoards: () => invoke<BoardRecord[]>("list_boards"),
    createBoard: (name, groupId) => invoke<BoardRecord>("create_board", { name, groupId }),
    createBoardWithColumns: (name, groupId, columns) =>
      invoke<BoardRecord>("create_board_with_columns", { name, groupId, columns }),
    renameBoard: (id, name) => invoke<BoardRecord>("rename_board", { id, name }),
    copyBoard: (id, groupId) => invoke<BoardRecord>("copy_board", { id, groupId }),
    moveBoard: (id, groupId, index) => invoke<BoardRecord[]>("move_board", { id, groupId, index }),
    deleteBoard: (id) => invoke<BoardRecord[]>("delete_board", { id }),

    listColumns: (boardId) => invoke<BoardColumn[]>("list_columns", { boardId }),
    createColumn: (boardId, name) => invoke<BoardColumn[]>("create_column", { boardId, name }),
    renameColumn: (id, name) => invoke<BoardColumn[]>("rename_column", { id, name }),
    deleteColumn: (id) => invoke<BoardColumn[]>("delete_column", { id }),
    moveColumn: (id, index) => invoke<BoardColumn[]>("move_column", { id, index }),

    listBoardCards: (boardId) => invoke<BoardCard[]>("list_board_cards", { boardId }),
    listArchivedBoardCards: (boardId) =>
      invoke<BoardCard[]>("list_archived_board_cards", { boardId }),
    addBoardCard: (boardId, columnId, title) =>
      invoke<BoardCard[]>("add_board_card", { boardId, columnId, title }),
    addBoardCardWithDetails: (boardId, columnId, title, description, priority, assignees) =>
      invoke<BoardCard[]>("add_board_card_with_details", {
        boardId,
        columnId,
        title,
        description,
        priority,
        assignees: assignees ?? null,
      }),
    updateBoardCard: (id, title) => invoke<BoardCard[]>("update_board_card", { id, title }),
    moveBoardCard: (cardId, columnId, position) =>
      invoke<BoardCard[]>("move_board_card", { id: cardId, columnId, index: position ?? null }),
    moveBoardCardToBoard: (cardId, targetBoardId, targetColumnId) =>
      invoke<BoardCard>("move_board_card_to_board", {
        cardId,
        targetBoardId,
        targetColumnId,
      }),
    placeBoardCard: (id, columnId, index, assignee) =>
      invoke<BoardCard[]>("place_board_card", { id, columnId, index, assignee }),
    setBoardCardAssignees: (id, assignees) =>
      invoke<BoardCard[]>("set_board_card_assignees", { id, assignees }),
    addBoardCardAssignee: (id, assignee) =>
      invoke<BoardCard[]>("add_board_card_assignee", { id, assignee }),
    removeBoardCardAssignee: (id, assignee) =>
      invoke<BoardCard[]>("remove_board_card_assignee", { id, assignee }),
    placeBoardCardWithAssignees: (
      id,
      columnId,
      index,
      assignees,
      priority,
      shiftedPriorities,
    ) =>
      invoke<BoardCard[]>("place_board_card_with_assignees", {
        id,
        columnId,
        index,
        assignees,
        priority,
        shiftedPriorities,
      }),
    listAssignedCards: (assignee, boardId, includeCompleted) =>
      invoke<BoardCard[]>("list_assigned_cards", {
        assignee,
        boardId: boardId ?? null,
        includeCompleted: includeCompleted ?? false,
      }),
    deleteBoardCard: (id) => invoke<BoardCard[]>("delete_board_card", { id }),
    setBoardCardDate: (id, day) => invoke<BoardCard[]>("set_board_card_date", { id, day }),
    setBoardCardTime: (id, at) => invoke<BoardCard[]>("set_board_card_time", { id, at }),
    setBoardCardDescription: (id, description) =>
      invoke<BoardCard[]>("set_board_card_description", { id, description }),
    setBoardCardType: (id, cardType) =>
      invoke<BoardCard[]>("set_board_card_type", { id, cardType }),
    setBoardCardCompleted: (id, completed) =>
      invoke<BoardCard[]>("set_board_card_completed", { id, completed }),
    setBoardCardCadence: (id, cadence) =>
      invoke<BoardCard[]>("set_board_card_cadence", { id, cadence }),
    setBoardCardAssignee: (id, assignee) =>
      invoke<BoardCard[]>("set_board_card_assignee", { id, assignee }),
    setBoardCardPriority: (id, priority) =>
      invoke<BoardCard[]>("set_board_card_priority", { id, priority }),
    setBoardCardForgejoRef: (cardId, forgejoRef) =>
      invoke<BoardCard>("set_board_card_forgejo_ref", { cardId, forgejoRef }),
    setBoardCardDiabloMark: (id, marked) =>
      invoke<BoardCard[]>("set_board_card_diablo_mark", { id, marked }),
    setBoardCardReminder: (id, minutes) =>
      invoke<BoardCard[]>("set_board_card_reminder", { id, minutes }),
    dismissBoardCardReminder: (id) => invoke<BoardCard[]>("dismiss_board_card_reminder", { id }),
    dueBoardCards: (now) => invoke<BoardCard[]>("due_board_cards", { now }),
    archiveBoardCard: (id) => invoke<BoardCard[]>("archive_board_card", { id }),
    restoreBoardCard: (id) => invoke<BoardCard[]>("restore_board_card", { id }),
    listCardEvents: (cardId) => invoke<CardEventRecord[]>("list_card_events", { cardId }),
    listCardDiabloLines: (cardId) =>
      invoke<CardDiabloLine[]>("list_card_diablo_lines", { cardId }),
    confirmDiabloCard: (id) => invoke<CardDiabloLine[]>("confirm_diablo_card", { id }),
    replyDiabloCard: (id, text) => invoke<CardDiabloLine[]>("reply_diablo_card", { id, text }),
    listQueuedDiabloCards: () => invoke<BoardCard[]>("list_queued_diablo_cards"),

    listCalendarEvents: () => invoke<CalendarEvent[]>("list_calendar_events"),
    listDatedBoardCards: () => invoke<BoardCard[]>("list_dated_board_cards"),
    addCalendarEvent: (day, kind, text, at, durationMinutes) =>
      invoke<CalendarEvent[]>("add_calendar_event", {
        day,
        kind,
        text,
        at,
        durationMinutes: durationMinutes ?? null,
      }),
    updateCalendarEvent: (id, text, at, durationMinutes) =>
      invoke<CalendarEvent[]>("update_calendar_event", {
        id,
        text,
        at,
        durationMinutes: durationMinutes ?? null,
      }),
    deleteCalendarEvent: (id) => invoke<CalendarEvent[]>("delete_calendar_event", { id }),
    calendarAskDiablo: (turns) => invoke<string>("calendar_ask_diablo", { turns }),
    hermesNewSession: () => invoke<string>("hermes_new_session"),

    listChatThreads: () => invoke<ChatThread[]>("list_chat_threads"),
    createChatThread: () => invoke<ChatThread>("create_chat_thread"),
    chatLines: (threadId) => invoke<ChatLine[]>("chat_lines", { threadId }),
    sendChat: (threadId, content) => invoke<ChatLine[]>("send_chat", { threadId, content }),

    listBooks: () => invoke<ReaderBook[]>("list_books"),
    addBook: (title, author) => invoke<ReaderBook[]>("add_book", { title, author }),
    listBookNotes: (bookId) => invoke<ReaderNote[]>("list_book_notes", { bookId }),
    addBookNote: (bookId, content, location) =>
      invoke<ReaderNote[]>("add_book_note", { bookId, content, location }),
    listBookHighlights: (bookId) => invoke<ReaderHighlight[]>("list_book_highlights", { bookId }),
    addBookHighlight: (bookId, text, location) =>
      invoke<ReaderHighlight[]>("add_book_highlight", { bookId, text, location }),

    latestDraft: () => invoke<DraftRecord | null>("latest_draft"),
    saveDraft: (id, title, body) => invoke<DraftRecord>("save_draft", { id, title, body }),
    pushDraftToBoard: (id, lane) => invoke<void>("push_draft_to_board", { id, lane }),

    listAgents: () => invoke<AgentSummary[]>("list_agents"),
    addAgent: (name, role, endpoint, model, profile, envPath, apiKey) =>
      invoke<AgentSummary>("add_agent", {
        name,
        role,
        endpoint,
        port: 8642,
        model,
        profile,
        envPath: envPath?.trim() ? envPath.trim() : null,
        apiKey: apiKey?.trim() ? apiKey.trim() : null,
      }),
    updateAgent: (id, name, role, endpoint, model, profile, envPath, apiKey) =>
      invoke<AgentSummary>("update_agent", {
        id,
        name,
        role,
        endpoint,
        port: 8642,
        model,
        profile,
        envPath: envPath?.trim() ? envPath.trim() : null,
        apiKey: apiKey?.trim() ? apiKey.trim() : null,
      }),
    deleteAgent: (id) => invoke<void>("delete_agent", { id }),
    setAgentModelAndEffort: (id, model, reasoningEffort) =>
      invoke<AgentSummary>("set_agent_model_and_effort", {
        id,
        model,
        reasoningEffort,
      }),
    reorderAgents: (orderedIds) => invoke<AgentSummary[]>("reorder_agents", { orderedIds }),
    updateGatewayAgentsEnvPath: (origin, envPath) =>
      invoke<number>("update_gateway_agents_env_path", { origin, envPath }),
    saveGatewayApiKey: (label, apiKey, hostUrl) =>
      invoke<string>("save_gateway_api_key", {
        label,
        apiKey,
        hostUrl: hostUrl?.trim() ? hostUrl.trim() : null,
      }),
    probeHermesGateway: (endpoint, envPath) =>
      invoke<HermesGatewayProbe>("probe_hermes_gateway", {
        endpoint,
        envPath: envPath?.trim() ? envPath.trim() : null,
      }),
    probeHermesProfile: (endpoint, slug, envPath) =>
      invoke<HermesProfileProbe>("probe_hermes_profile", {
        endpoint,
        slug,
        envPath: envPath?.trim() ? envPath.trim() : null,
      }),
    setAgentSession: (agentId, sessionId) =>
      invoke<AgentSummary>("set_agent_session", { agentId, sessionId }),
    agentThread: (agentId) => invoke<AgentMessage[]>("agent_thread", { agentId }),
    streamAgentChat: (agentId, content, turnId, onEvent, options) =>
      withEvents<AgentMessage[]>(
        "stream_agent_chat",
        {
          agentId,
          content,
          turnId,
          skipUserAppend: options?.skipUserAppend ?? false,
        },
        onEvent,
      ),
    listRooms: () => invoke<RoomSummary[]>("list_rooms"),
    createRoom: (name, description) => invoke<RoomSummary>("create_room", { name, description }),
    renameRoom: (roomId, name) => invoke<RoomSummary>("rename_room", { roomId, name }),
    deleteRoom: (roomId) => invoke<void>("delete_room", { roomId }),
    roomAgentIds: (roomId) => invoke<number[]>("room_agent_ids", { roomId }),
    addRoomAgent: (roomId, agentId) => invoke<void>("add_room_agent", { roomId, agentId }),
    removeRoomAgent: (roomId, agentId) => invoke<void>("remove_room_agent", { roomId, agentId }),
    reorderRoomAgents: (roomId, agentIds) =>
      invoke<void>("reorder_room_agents", { roomId, agentIds }),
    listRoomSeats: (roomId) => invoke<RoomSeat[]>("list_room_seats", { roomId }),
    setRoomAgentSession: (roomId, agentId, sessionId) =>
      invoke<void>("set_room_agent_session", { roomId, agentId, sessionId }),
    roomThread: (roomId) => invoke<RoomMessage[]>("room_thread", { roomId }),
    roomSay: ({ roomId, content, agentIds, fromAgentId, turnId, onEvent, skipUserAppend }) =>
      withEvents<RoomSayResult>(
        "room_say",
        {
          roomId,
          content,
          agentIds,
          fromAgentId,
          turnId,
          skipUserAppend: skipUserAppend ?? false,
        },
        onEvent,
      ),
    openScopedThread: (scopeType, scopeId, agentId) =>
      invoke<ScopedThread>("open_scoped_thread", { scopeType, scopeId, agentId }),
    scopedThread: (threadId) => invoke<ScopedThread>("scoped_thread", { threadId }),
    scopedMessages: (threadId) => invoke<ScopedMessage[]>("scoped_messages", { threadId }),
    setScopedSession: (threadId, sessionId) =>
      invoke<ScopedThread>("set_scoped_session", { threadId, sessionId }),
    streamScopedTurn: (threadId, content, turnId, onEvent, midnight, options) =>
      withEvents<ScopedMessage[]>(
        "stream_scoped_turn",
        {
          threadId,
          content,
          turnId,
          midnightOptIn: midnight?.optIn ?? false,
          tzOffsetSeconds: midnight?.offsetEastSeconds ?? 0,
          skipUserAppend: options?.skipUserAppend ?? false,
        },
        onEvent,
      ),
    settleTalkMidnight: (threadId, optIn, offsetEastSeconds) =>
      invoke<ScopedMessage[]>("settle_talk_midnight", {
        threadId,
        midnightOptIn: optIn,
        tzOffsetSeconds: offsetEastSeconds,
      }),
    cancelAgentTurn: (turnId) => invoke<void>("cancel_agent_turn", { turnId }),
    hermesRespondApproval: (turnId, runId, approvalId, decision) =>
      invoke<ApprovalDecisionResult>("hermes_respond_approval", {
        turnId,
        runId,
        approvalId,
        decision,
      }),
    listActiveTurns: () => invoke<ActiveTurnSnapshot[]>("list_active_turns"),
    clearScopedMessages: (threadId) => invoke<void>("clear_scoped_messages", { threadId }),
    clearAgentMessages: (agentId) => invoke<void>("clear_agent_messages", { agentId }),
    clearRoomMessages: (roomId) => invoke<void>("clear_room_messages", { roomId }),

    updateStatus: () => invoke<UpdateStatusInfo>("update_status"),
    setUpdateChannel: (channel) => invoke<UpdateStatusInfo>("set_update_channel", { channel }),
    checkForUpdate: (url) => invoke<UpdateOffer | null>("check_for_update", { url }),
    installUpdate: (url) => invoke<void>("install_update", { url }),
    rollbackUpdate: () => invoke<void>("rollback_update"),

    deskSettings: () => invoke<DeskSettings>("desk_settings"),
    setDeskSettings: (mcpPort, netbirdBindIp) =>
      invoke<DeskSettings>("set_desk_settings", { mcpPort, netbirdBindIp }),
    rebindMcpListener: () => invoke<void>("rebind_mcp_listener"),
    detectMeshBindIps: () => invoke<string[]>("detect_mesh_bind_ips"),
    connectLocalHermesMcp: (port) => invoke<string>("connect_local_hermes_mcp", { port }),
    readMcpTokenForCopy: () => invoke<string>("read_mcp_token_for_copy"),
    createMcpPairingCode: () =>
      invoke<{ code: string; expires_in_secs: number }>("create_mcp_pairing_code"),

    listFocusLines: () => invoke<FocusLineRecord[]>("list_focus_lines"),
    addFocusLine: async (text) => {
      const res = await invoke<FocusLineRecord>("add_focus_line", { text });
      bus.emit("focus-changed", undefined);
      return res;
    },
    setFocusLineDone: async (id, done) => {
      const res = await invoke<FocusLineRecord>("set_focus_line_done", { id, done });
      bus.emit("focus-changed", undefined);
      return res;
    },
    updateFocusLine: async (id, text) => {
      const res = await invoke<FocusLineRecord>("update_focus_line", { id, text });
      bus.emit("focus-changed", undefined);
      return res;
    },
    deleteFocusLine: async (id) => {
      await invoke<void>("delete_focus_line", { id });
      bus.emit("focus-changed", undefined);
    },
    reorderFocusLines: async (orderedIds) => {
      const res = await invoke<FocusLineRecord[]>("reorder_focus_lines", { orderedIds });
      bus.emit("focus-changed", undefined);
      return res;
    },
    focusSitting: () => invoke<FocusSitting>("focus_sitting"),
    saveFocusSitting: (body) => invoke<FocusSitting>("save_focus_sitting", { body }),
    setFocusPinnedCard: (cardId) => invoke<FocusSitting>("set_focus_pinned_card", { cardId }),
    graduateFocusLine: async (lineId, boardId, columnId) => {
      const res = await invoke<BoardCard>("graduate_focus_line", { lineId, boardId, columnId });
      bus.emit("focus-changed", undefined);
      return res;
    },
    importFocusLegacy: async (lines, sittingBody) => {
      const res = await invoke<FocusLineRecord[]>("import_focus_legacy", { lines, sittingBody });
      bus.emit("focus-changed", undefined);
      return res;
    },

    addBookWithSource: (title, author, sourceKind, sourcePath, sourceUrl) =>
      invoke<ReaderBook>("add_book_with_source", {
        title,
        author,
        sourceKind,
        sourcePath,
        sourceUrl,
      }),
    updateBook: (id, title, author, status, sourcePath, sourceUrl) =>
      invoke<ReaderBook>("update_book", { id, title, author, status, sourcePath, sourceUrl }),
    deleteBook: (id) => invoke<void>("delete_book", { id }),
    searchLibrary: (query) => invoke<LibrarySearchResult>("search_library", { query }),
    updateBookNote: (id, content, location) =>
      invoke<ReaderNote>("update_book_note", { id, content, location }),
    deleteBookNote: (id) => invoke<void>("delete_book_note", { id }),
    updateBookHighlight: (id, text, location) =>
      invoke<ReaderHighlight>("update_book_highlight", { id, text, location }),
    deleteBookHighlight: (id) => invoke<void>("delete_book_highlight", { id }),
    readBookFile: async (bookId) => {
      const raw = await invoke<number[]>("read_book_file", { bookId });
      return new Uint8Array(raw);
    },

    listDrafts: (query) => invoke<DraftRecord[]>("list_drafts", { query: query ?? null }),
    getDraft: (id) => invoke<DraftRecord>("get_draft", { id }),
    saveDraftMeta: (id, title, body, folder, tags) =>
      invoke<DraftRecord>("save_draft_meta", { id, title, body, folder, tags }),
    deleteDraft: (id) => invoke<void>("delete_draft", { id }),
    pushDraftToBoardColumn: (draftId, boardId, columnId, includeBody) =>
      invoke<BoardCard>("push_draft_to_board_column", {
        draftId,
        boardId,
        columnId,
        includeBody,
      }),
    exportDraftMarkdown: (path, content) =>
      invoke<void>("export_draft_markdown", { path, content }),

    logFrontendError: (level, source, message, stack) =>
      invoke<void>("log_frontend_error", { level, source, message, stack: stack ?? null }),
    readDeskLogs: (tailLines) =>
      invoke<string[]>("read_desk_logs", { tailLines: tailLines ?? 200 }),
    clearDeskLogs: () => invoke<void>("clear_desk_logs"),
    deskLogPath: () => invoke<string>("desk_log_path"),
    getLinuxCompatMode: () => invoke<boolean>("get_linux_compat_mode"),
    setLinuxCompatMode: (enabled) => invoke<boolean>("set_linux_compat_mode", { enabled }),
    getPendingCrashReport: () => invoke<CrashReportDto | null>("get_pending_crash_report"),
    dismissCrashReport: (id) => invoke<void>("dismiss_crash_report", { id: id ?? null }),
    setAppZoom: (factor) => invoke<number>("set_app_zoom", { factor }),
    detectDictationCompanion: () => invoke<DictationStatusDto>("detect_dictation_companion"),
    getTraySettings: () => invoke<TraySettings>("get_tray_settings"),
    setTraySettings: (closeToTray) => invoke<TraySettings>("set_tray_settings", { closeToTray }),
    quitApp: () => invoke<void>("quit_app"),

    mediaStatus: (preferredBus) =>
      invoke<MediaStatusSnapshot>("media_status", { preferredBus: preferredBus ?? null }),
    mediaControl: (busName, action) =>
      invoke<MediaStatusSnapshot>("media_control", { busName, action }),
    listAudioDevices: () => invoke<AudioDevicesSnapshot>("list_audio_devices"),
    mediaVolumeGet: (targetSink) =>
      invoke<SystemVolumeSnapshot>("media_volume_get", { targetSink: targetSink ?? null }),
    mediaVolumeSet: (volume, targetSink) =>
      invoke<SystemVolumeSnapshot>("media_volume_set", { volume, targetSink: targetSink ?? null }),
    mediaVolumeToggleMute: (targetSink) =>
      invoke<SystemVolumeSnapshot>("media_volume_toggle_mute", { targetSink: targetSink ?? null }),
    listAmbientLoops: () => invoke<AmbientLoopEntry[]>("list_ambient_loops"),
    openAmbientLoopsFolder: () => invoke<void>("open_ambient_loops_folder"),

    vaultListMounted: () => invoke<MountedVault[]>("vault_list_mounted"),
    vaultMount: (name, rootPath, readOnly) =>
      invoke<MountedVault>("vault_mount", { name, rootPath, readOnly }),
    vaultSetReadOnly: (vaultId, readOnly) =>
      invoke<MountedVault>("vault_set_read_only", { vaultId, readOnly }),
    vaultUnmount: (vaultId) => invoke<MountedVault[]>("vault_unmount", { vaultId }),
    vaultListFiles: (vaultId) => invoke<VaultFileEntry[]>("vault_list_files", { vaultId }),
    vaultReadNote: (vaultId, relPath) =>
      invoke<VaultNoteContent>("vault_read_note", { vaultId, relPath }),
    vaultWriteNote: (vaultId, relPath, body, expectedMtimeMs) =>
      invoke<VaultNoteContent>("vault_write_note", {
        vaultId,
        relPath,
        body,
        expectedMtimeMs: expectedMtimeMs ?? null,
      }),
    vaultCreateNote: (vaultId, relPath, body) =>
      invoke<VaultNoteContent>("vault_create_note", { vaultId, relPath, body }),
    vaultSearchFiles: (vaultId, query, limit) =>
      invoke<VaultSearchHit[]>("vault_search_files", { vaultId, query, limit: limit ?? 50 }),
    vaultWatchStart: (vaultId) => invoke<void>("vault_watch_start", { vaultId }),
    vaultWatchStop: () => invoke<void>("vault_watch_stop"),

    researchBrowserOpen: (
      url,
      x,
      y,
      width,
      height,
      forceWindow,
      viewportWidth,
      viewportHeight,
    ) =>
      invoke<ResearchBrowserMode>("research_browser_open", {
        url,
        x,
        y,
        width,
        height,
        forceWindow: forceWindow ?? false,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    researchBrowserNav: (action) => invoke<void>("research_browser_nav", { action }),
    researchBrowserBounds: (x, y, width, height, viewportWidth, viewportHeight) =>
      invoke<void>("research_browser_bounds", {
        x,
        y,
        width,
        height,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    researchBrowserSetVisible: (visible) =>
      invoke<void>("research_browser_set_visible", { visible }),
    researchBrowserPark: (clearPage) => invoke<void>("research_browser_park", { clearPage }),
    researchBrowserClose: () => invoke<void>("research_browser_close"),

    libraryAdlerLoad: () => invoke<LibraryAdlerSnapshot>("library_adler_load"),
    libraryAdlerSaveBook: (bookId, bookState) =>
      invoke<BookAdlerState>("library_adler_save_book", { bookId, bookState }),
    libraryAdlerDeleteBook: (bookId) =>
      invoke<void>("library_adler_delete_book", { bookId }),
    libraryAttachAudiobook: (bookId, path) =>
      invoke<BookAdlerState>("library_attach_audiobook", { bookId, path }),
    libraryDetachAudiobook: (bookId) =>
      invoke<DetachAudiobookResult>("library_detach_audiobook", { bookId }),
    libraryUndoDetachAudiobook: (token) =>
      invoke<BookAdlerState>("library_undo_detach_audiobook", { token }),
    libraryAudiobookAddBookmark: (bookId, trackIndex, positionSeconds, label) =>
      invoke<BookAdlerState>("library_audiobook_add_bookmark", {
        bookId,
        trackIndex,
        positionSeconds,
        label,
      }),
    libraryAudiobookDeleteBookmark: (bookId, bookmarkId) =>
      invoke<BookAdlerState>("library_audiobook_delete_bookmark", { bookId, bookmarkId }),
    libraryAudiobookSaveProgress: (bookId, trackIndex, positionSeconds, playbackRate) =>
      invoke<BookAudiobookState>("library_audiobook_save_progress", {
        bookId,
        trackIndex,
        positionSeconds,
        playbackRate,
      }),
    libraryCalibreSaveConfig: (primaryUrl, lanUrl, activeEndpoint) =>
      invoke<CalibreConfig>("library_calibre_save_config", {
        primaryUrl,
        lanUrl,
        activeEndpoint,
      }),
    libraryExportDossierFile: (dirPath, fileStem, markdown, jsonPayload, overwrite) =>
      invoke<LibraryExportResult>("library_export_dossier_file", {
        dirPath,
        fileStem,
        markdown,
        jsonPayload,
        overwrite,
      }),
    calibreBrowserOpen: (
      url,
      x,
      y,
      width,
      height,
      forceWindow,
      viewportWidth,
      viewportHeight,
    ) =>
      invoke<ResearchBrowserMode>("calibre_browser_open", {
        url,
        x,
        y,
        width,
        height,
        forceWindow: forceWindow ?? false,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    calibreBrowserNav: (action) => invoke<void>("calibre_browser_nav", { action }),
    calibreBrowserBounds: (x, y, width, height, viewportWidth, viewportHeight) =>
      invoke<void>("calibre_browser_bounds", {
        x,
        y,
        width,
        height,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    calibreBrowserSetVisible: (visible) =>
      invoke<void>("calibre_browser_set_visible", { visible }),
    calibreBrowserPark: (clearPage) => invoke<void>("calibre_browser_park", { clearPage }),
    calibreBrowserClose: () => invoke<void>("calibre_browser_close"),

    listMasteryItems: (limit) =>
      invoke<MasteryItem[]>("mastery_list_items", { limit: limit ?? null }),
    listDueMasteryItems: (nowIso, limit) =>
      invoke<MasteryItem[]>("mastery_list_due_items", { nowIso, limit: limit ?? null }),
    upsertMasteryItem: (input) => invoke<MasteryItem>("mastery_upsert_item", { input }),
    recordMasteryReview: (id, rating, advanceRung, nowIso) =>
      invoke<MasteryItem>("mastery_record_review", { id, rating, advanceRung, nowIso }),
    deleteMasteryItem: (id) => invoke<void>("mastery_delete_item", { id }),
    mcpTrustGetPolicy: () => invoke<McpTrustPolicyView>("mcp_trust_get_policy"),
    mcpTrustSetGlobalTier: (tier) =>
      invoke<McpTrustPolicyView>("mcp_trust_set_global_tier", { tier }),
    mcpTrustCreateAgentToken: (agentId, tier) =>
      invoke<CreatedAgentToken>("mcp_trust_create_agent_token", { agentId, tier }),
    mcpTrustRevokeAgentToken: (agentId) =>
      invoke<boolean>("mcp_trust_revoke_agent_token", { agentId }),
    mcpTrustCreateExternalToken: (label, tier) =>
      invoke<CreatedExternalToken>("mcp_trust_create_external_token", {
        label,
        tier: tier ?? null,
      }),
    mcpTrustRevokeExternalToken: (id) =>
      invoke<boolean>("mcp_trust_revoke_external_token", { id }),
    getForgejoBadgeConfig: () => invoke<ForgejoBadgeConfigView>("get_forgejo_badge_config"),
    setForgejoBadgeConfig: (baseUrl, token, allowLocalHttp) =>
      invoke<ForgejoBadgeConfigView>("set_forgejo_badge_config", {
        baseUrl,
        token,
        allowLocalHttp,
      }),
    clearForgejoBadgeConfig: () => invoke<void>("clear_forgejo_badge_config"),
    fetchForgejoRefStatus: (forgejoRef) =>
      invoke<ForgejoRefStatus>("fetch_forgejo_ref_status", { forgejoRef }),
    enqueueOfflineTurn: (agentId, scopeKind, scopeId, prompt) =>
      invoke<OfflineOutboxItem>("enqueue_offline_turn", {
        agentId,
        scopeKind,
        scopeId,
        prompt,
      }),
    listOfflineOutbox: () => invoke<OfflineOutboxItem[]>("list_offline_outbox"),
    updateOfflineOutboxPrompt: (id, prompt) =>
      invoke<OfflineOutboxItem>("update_offline_outbox_prompt", { id, prompt }),
    claimNextOfflineOutboxItem: (gatewayOrigin) =>
      invoke<OfflineOutboxItem | null>("claim_next_offline_outbox_item", { gatewayOrigin }),
    updateOfflineOutboxStatus: (id, status, lastError) =>
      invoke<OfflineOutboxItem>("update_offline_outbox_status", { id, status, lastError }),
    deleteOfflineOutboxItem: (id) => invoke<boolean>("delete_offline_outbox_item", { id }),
    openDockedSlotExternal: (slot, url) =>
      invoke<void>("open_docked_slot_external", { slot, url }),
    agentTelemetrySummary: () => invoke<AgentTelemetryRow[]>("agent_telemetry_summary"),
    streamCouncilTurn: (turnId, sessionId, agentId, roleLens, prompt, onEvent) =>
      withEvents<void>(
        "stream_council_turn",
        { turnId, sessionId, agentId, roleLens, prompt },
        onEvent,
      ),

    authGetStatus: () => invoke<AuthStatusDto>("auth_get_status"),
    authRegister: async (
      serverUrl,
      allowLocalHttp,
      username,
      password,
      deviceName,
      bootstrapToken,
      inviteCode,
    ) => {
      const res = await invoke<AuthStatusDto>("auth_register", {
        serverUrl,
        allowLocalHttp,
        username,
        password,
        deviceName,
        bootstrapToken: bootstrapToken ?? null,
        inviteCode: inviteCode ?? null,
      });
      bus.emit("auth-updated", undefined);
      return res;
    },
    authLogin: async (serverUrl, allowLocalHttp, username, password, deviceName) => {
      const res = await invoke<LoginOutcomeDto>("auth_login", {
        serverUrl,
        allowLocalHttp,
        username,
        password,
        deviceName,
      });
      if (res.status === "authenticated") {
        bus.emit("auth-updated", undefined);
      }
      return res;
    },
    authVerifyTotp: async (challengeId, code) => {
      const res = await invoke<AuthStatusDto>("auth_verify_totp", { challengeId, code });
      bus.emit("auth-updated", undefined);
      return res;
    },
    authLogout: async () => {
      await invoke<void>("auth_logout");
      bus.emit("auth-updated", undefined);
    },
    authTotpBegin: (currentPassword) =>
      invoke<TotpSetupDto>("auth_totp_begin", { currentPassword }),
    authTotpConfirm: async (code) => {
      const res = await invoke<TotpConfirmDto>("auth_totp_confirm", { code });
      bus.emit("auth-updated", undefined);
      return res;
    },
    authTotpDisable: async (currentPassword, code, typedConfirmation) => {
      const trimmedCode = code.trim();
      const trimmedConfirm = typedConfirmation?.trim() ?? "";
      const res = await invoke<AuthStatusDto>("auth_totp_disable", {
        currentPassword,
        code: trimmedCode.length > 0 ? trimmedCode : null,
        typedConfirmation: trimmedConfirm.length > 0 ? trimmedConfirm : null,
      });
      bus.emit("auth-updated", undefined);
      return res;
    },
    authListDevices: () => invoke<DeviceSessionDto[]>("auth_list_devices"),
    authRevokeDevice: async (deviceId) => {
      const res = await invoke<AuthStatusDto>("auth_revoke_device", { deviceId });
      bus.emit("auth-updated", undefined);
      return res;
    },
    authCreateInvite: (ttlHours) =>
      invoke<InviteDto>("auth_create_invite", { ttlHours: ttlHours ?? null }),
    localLockEnable: async (passphrase, idleTimeoutSecs) => {
      const res = await invoke<AuthStatusDto>("local_lock_enable", { passphrase, idleTimeoutSecs });
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockChangePassphrase: async (currentPassphrase, newPassphrase) => {
      const res = await invoke<AuthStatusDto>("local_lock_change_passphrase", {
        currentPassphrase,
        newPassphrase,
      });
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockUpdateTimeout: async (idleTimeoutSecs) => {
      const res = await invoke<AuthStatusDto>("local_lock_update_timeout", { idleTimeoutSecs });
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockDisable: async (currentPassphrase) => {
      const res = await invoke<AuthStatusDto>("local_lock_disable", { currentPassphrase });
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockLockNow: async () => {
      await invoke<void>("local_lock_lock_now");
    },
    localLockUnlock: async (passphrase) => {
      const res = await invoke<UnlockOutcomeDto>("local_lock_unlock", { passphrase });
      if (res.unlocked) {
        bus.emit("auth-updated", undefined);
      }
      return res;
    },

    syncGetStatus: () => invoke<SyncStatusDto>("sync_get_status"),
    syncGenerateRecoveryKey: () => invoke<RecoveryKeyDto>("sync_generate_recovery_key"),
    syncImportRecoveryKey: (formattedKey) =>
      invoke<SyncStatusDto>("sync_import_recovery_key", { formattedKey }),
    syncNow: () => invoke<SyncStatusDto>("sync_now"),

    onboardingGetState: () => invoke<OnboardingStateDto>("onboarding_get_state"),
    onboardingComplete: () => invoke<OnboardingStateDto>("onboarding_complete"),
    onboardingReset: () => invoke<OnboardingStateDto>("onboarding_reset"),
  };
}
