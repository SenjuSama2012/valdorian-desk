import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";

import type { DeskClient } from "./client";
import type {
  ActiveTurnSnapshot,
  AgentMessage,
  AgentStreamPayload,
  AgentSummary,
  ApprovalDecisionResult,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  BookAdlerState,
  CalibreConfig,
  CalendarEvent,
  CardDiabloLine,
  CardEventRecord,
  ChatLine,
  ChatThread,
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
  TotpConfirmDto,
  TotpSetupDto,
  UnlockOutcomeDto,
} from "./types";

const UNLOGGED_DIAGNOSTICS_COMMANDS: ReadonlySet<string> = new Set([
  "log_frontend_error",
  "read_desk_logs",
  "clear_desk_logs",
  "desk_log_path",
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
  return tauriInvoke<T>(command, args).catch((err: unknown) => {
    const now = Date.now();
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
  });
}

function withEvents<T>(
  command: string,
  args: Record<string, unknown>,
  onEvent: (event: AgentStreamPayload) => void,
): Promise<T> {
  const channel = new Channel<AgentStreamPayload>(onEvent);
  return invoke<T>(command, { ...args, onEvent: channel });
}

export function createTauriDeskClient(): DeskClient {
  return {
    listBoardGroups: () => invoke<BoardGroup[]>("list_board_groups"),
    createBoardGroup: (name) => invoke<BoardGroup>("create_board_group", { name }),
    renameBoardGroup: (id, name) => invoke<BoardGroup>("rename_board_group", { id, name }),
    deleteBoardGroup: (id) => invoke<BoardGroup[]>("delete_board_group", { id }),
    listBoards: () => invoke<BoardRecord[]>("list_boards"),
    createBoard: (name, groupId) => invoke<BoardRecord>("create_board", { name, groupId }),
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
    updateBoardCard: (id, title) => invoke<BoardCard[]>("update_board_card", { id, title }),
    placeBoardCard: (id, columnId, index, assignee) =>
      invoke<BoardCard[]>("place_board_card", { id, columnId, index, assignee }),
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
    addCalendarEvent: (day, kind, text, at) =>
      invoke<CalendarEvent[]>("add_calendar_event", { day, kind, text, at }),
    updateCalendarEvent: (id, text, at) =>
      invoke<CalendarEvent[]>("update_calendar_event", { id, text, at }),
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
    addFocusLine: (text) => invoke<FocusLineRecord>("add_focus_line", { text }),
    setFocusLineDone: (id, done) => invoke<FocusLineRecord>("set_focus_line_done", { id, done }),
    updateFocusLine: (id, text) => invoke<FocusLineRecord>("update_focus_line", { id, text }),
    deleteFocusLine: (id) => invoke<void>("delete_focus_line", { id }),
    focusSitting: () => invoke<FocusSitting>("focus_sitting"),
    saveFocusSitting: (body) => invoke<FocusSitting>("save_focus_sitting", { body }),
    setFocusPinnedCard: (cardId) => invoke<FocusSitting>("set_focus_pinned_card", { cardId }),
    graduateFocusLine: (lineId, boardId, columnId) =>
      invoke<BoardCard>("graduate_focus_line", { lineId, boardId, columnId }),
    importFocusLegacy: (lines, sittingBody) =>
      invoke<FocusLineRecord[]>("import_focus_legacy", { lines, sittingBody }),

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

    mediaStatus: (preferredBus) =>
      invoke<MediaStatusSnapshot>("media_status", { preferredBus: preferredBus ?? null }),
    mediaControl: (busName, action) =>
      invoke<MediaStatusSnapshot>("media_control", { busName, action }),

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

    researchBrowserOpen: (url, x, y, width, height) =>
      invoke<ResearchBrowserMode>("research_browser_open", { url, x, y, width, height }),
    researchBrowserBounds: (x, y, width, height) =>
      invoke<void>("research_browser_bounds", { x, y, width, height }),
    researchBrowserSetVisible: (visible) =>
      invoke<void>("research_browser_set_visible", { visible }),
    researchBrowserClose: () => invoke<void>("research_browser_close"),

    libraryAdlerLoad: () => invoke<LibraryAdlerSnapshot>("library_adler_load"),
    libraryAdlerSaveBook: (bookId, bookState) =>
      invoke<BookAdlerState>("library_adler_save_book", { bookId, bookState }),
    libraryAdlerDeleteBook: (bookId) =>
      invoke<void>("library_adler_delete_book", { bookId }),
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
    calibreBrowserOpen: (url, x, y, width, height, forceWindow) =>
      invoke<ResearchBrowserMode>("calibre_browser_open", {
        url,
        x,
        y,
        width,
        height,
        forceWindow: forceWindow ?? false,
      }),
    calibreBrowserBounds: (x, y, width, height) =>
      invoke<void>("calibre_browser_bounds", { x, y, width, height }),
    calibreBrowserSetVisible: (visible) =>
      invoke<void>("calibre_browser_set_visible", { visible }),
    calibreBrowserClose: () => invoke<void>("calibre_browser_close"),

    authGetStatus: () => invoke<AuthStatusDto>("auth_get_status"),
    authRegister: (
      serverUrl,
      allowLocalHttp,
      username,
      password,
      deviceName,
      bootstrapToken,
      inviteCode,
    ) =>
      invoke<AuthStatusDto>("auth_register", {
        serverUrl,
        allowLocalHttp,
        username,
        password,
        deviceName,
        bootstrapToken: bootstrapToken ?? null,
        inviteCode: inviteCode ?? null,
      }),
    authLogin: (serverUrl, allowLocalHttp, username, password, deviceName) =>
      invoke<LoginOutcomeDto>("auth_login", {
        serverUrl,
        allowLocalHttp,
        username,
        password,
        deviceName,
      }),
    authVerifyTotp: (challengeId, code) =>
      invoke<AuthStatusDto>("auth_verify_totp", { challengeId, code }),
    authLogout: () => invoke<void>("auth_logout"),
    authTotpBegin: (currentPassword) =>
      invoke<TotpSetupDto>("auth_totp_begin", { currentPassword }),
    authTotpConfirm: (code) => invoke<TotpConfirmDto>("auth_totp_confirm", { code }),
    authTotpDisable: (currentPassword, code) =>
      invoke<AuthStatusDto>("auth_totp_disable", { currentPassword, code }),
    authListDevices: () => invoke<DeviceSessionDto[]>("auth_list_devices"),
    authRevokeDevice: (deviceId) =>
      invoke<AuthStatusDto>("auth_revoke_device", { deviceId }),
    authCreateInvite: (ttlHours) =>
      invoke<InviteDto>("auth_create_invite", { ttlHours: ttlHours ?? null }),
    localLockEnable: (passphrase, idleTimeoutSecs) =>
      invoke<AuthStatusDto>("local_lock_enable", { passphrase, idleTimeoutSecs }),
    localLockChangePassphrase: (currentPassphrase, newPassphrase) =>
      invoke<AuthStatusDto>("local_lock_change_passphrase", { currentPassphrase, newPassphrase }),
    localLockUpdateTimeout: (idleTimeoutSecs) =>
      invoke<AuthStatusDto>("local_lock_update_timeout", { idleTimeoutSecs }),
    localLockDisable: (currentPassphrase) =>
      invoke<AuthStatusDto>("local_lock_disable", { currentPassphrase }),
    localLockLockNow: () => invoke<void>("local_lock_lock_now"),
    localLockUnlock: (passphrase) =>
      invoke<UnlockOutcomeDto>("local_lock_unlock", { passphrase }),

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
