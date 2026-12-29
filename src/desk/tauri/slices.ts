import type { InProcessBus } from "../eventBus";
import type {
  BoardsHost,
  ConclaveHost,
  DeskClientSlices,
  FocusHost,
  LibraryHost,
  LyceumHost,
  SyncHost,
  SystemHost,
} from "../slices";
import { invoke, invokeBinary, tauriCmd, tauriCmd1, tauriCmd2, tauriCmd3, tauriCmd4, withEvents } from "./invoke";

export function createTauriBoardsHost(): BoardsHost {
  return {
    listBoardGroups: tauriCmd("list_board_groups"),
    createBoardGroup: tauriCmd1("create_board_group", "name"),
    renameBoardGroup: tauriCmd2("rename_board_group", "id", "name"),
    deleteBoardGroup: tauriCmd1("delete_board_group", "id"),
    moveBoardGroup: tauriCmd2("move_board_group", "id", "index"),
    listBoardTemplates: tauriCmd("list_board_templates"),
    createBoardTemplate: tauriCmd2("create_board_template", "name", "columns"),
    deleteBoardTemplate: tauriCmd1("delete_board_template", "id"),
    listBoardAssignees: tauriCmd("list_board_assignees"),
    listAssigneeRoster: tauriCmd("list_assignee_roster"),
    createBoardAssignee: (displayName, kind) =>
      invoke("create_board_assignee", { displayName, kind: kind ?? null }),
    deleteBoardAssignee: tauriCmd1("delete_board_assignee", "id"),
    listBoards: tauriCmd("list_boards"),
    createBoard: (name, groupId) => invoke("create_board", { name, groupId }),
    createBoardWithColumns: tauriCmd3("create_board_with_columns", "name", "groupId", "columns"),
    renameBoard: tauriCmd2("rename_board", "id", "name"),
    copyBoard: tauriCmd2("copy_board", "id", "groupId"),
    duplicateBoard: (sourceBoardId, name, groupId, options) =>
      invoke("duplicate_board", { sourceBoardId, name, groupId, options }),
    bulkUpdateBoardCards: (boardId, cardIds, patch) =>
      invoke("bulk_update_board_cards", { boardId, cardIds, patch }),
    moveBoard: tauriCmd3("move_board", "id", "groupId", "index"),
    deleteBoard: tauriCmd1("delete_board", "id"),

    listColumns: tauriCmd1("list_columns", "boardId"),
    createColumn: tauriCmd2("create_column", "boardId", "name"),
    renameColumn: tauriCmd2("rename_column", "id", "name"),
    deleteColumn: tauriCmd1("delete_column", "id"),
    moveColumn: tauriCmd2("move_column", "id", "index"),
    setColumnAccent: (columnId, accent) =>
      invoke("set_column_accent", { columnId, accent }),

    listBoardCards: tauriCmd1("list_board_cards", "boardId"),
    getBoardSnapshot: (boardId, includeArchived) =>
      invoke("get_board_snapshot", {
        boardId,
        includeArchived: includeArchived ?? false,
      }),
    listArchivedBoardCards: tauriCmd1("list_archived_board_cards", "boardId"),
    addBoardCard: tauriCmd3("add_board_card", "boardId", "columnId", "title"),
    addBoardCardWithDetails: (boardId, columnId, title, description, priority, assignees) =>
      invoke("add_board_card_with_details", {
        boardId,
        columnId,
        title,
        description,
        priority,
        assignees: assignees ?? null,
      }),
    updateBoardCard: tauriCmd2("update_board_card", "id", "title"),
    moveBoardCard: (cardId, columnId, position) =>
      invoke("move_board_card", { id: cardId, columnId, index: position ?? null }),
    moveBoardCardToBoard: tauriCmd3(
      "move_board_card_to_board",
      "cardId",
      "targetBoardId",
      "targetColumnId",
    ),
    placeBoardCard: tauriCmd4("place_board_card", "id", "columnId", "index", "assignee"),
    setBoardCardAssignees: tauriCmd2("set_board_card_assignees", "id", "assignees"),
    addBoardCardAssignee: tauriCmd2("add_board_card_assignee", "id", "assignee"),
    removeBoardCardAssignee: tauriCmd2("remove_board_card_assignee", "id", "assignee"),
    placeBoardCardWithAssignees: (
      id,
      columnId,
      index,
      assignees,
      priority,
      shiftedPriorities,
    ) =>
      invoke("place_board_card_with_assignees", {
        id,
        columnId,
        index,
        assignees,
        priority,
        shiftedPriorities,
      }),
    listAssignedCards: (assignee, boardId, includeCompleted) =>
      invoke("list_assigned_cards", {
        assignee,
        boardId: boardId ?? null,
        includeCompleted: includeCompleted ?? false,
      }),
    deleteBoardCard: tauriCmd1("delete_board_card", "id"),
    setBoardCardDate: tauriCmd2("set_board_card_date", "id", "day"),
    setBoardCardTime: tauriCmd2("set_board_card_time", "id", "at"),
    setBoardCardDescription: tauriCmd2("set_board_card_description", "id", "description"),
    setBoardCardType: tauriCmd2("set_board_card_type", "id", "cardType"),
    setBoardCardCompleted: tauriCmd2("set_board_card_completed", "id", "completed"),
    setBoardCardCadence: tauriCmd2("set_board_card_cadence", "id", "cadence"),
    setBoardCardAssignee: tauriCmd2("set_board_card_assignee", "id", "assignee"),
    setBoardCardPriority: tauriCmd2("set_board_card_priority", "id", "priority"),
    setBoardCardForgejoRef: tauriCmd2("set_board_card_forgejo_ref", "cardId", "forgejoRef"),
    setBoardCardLinkedDoc: (cardId, docKind, docRef) =>
      invoke("set_board_card_linked_doc", { cardId, docKind, docRef }),
    listCardsForLinkedDoc: (docKind, docRef) =>
      invoke("list_cards_for_linked_doc", { docKind, docRef }),
    spawnCardForDoc: (docKind, docRef, boardId, columnId, title, excerpt) =>
      invoke("spawn_card_for_doc", { docKind, docRef, boardId, columnId, title, excerpt }),
    setBoardCardDiabloMark: tauriCmd2("set_board_card_diablo_mark", "id", "marked"),
    setBoardCardReminder: tauriCmd2("set_board_card_reminder", "id", "minutes"),
    dismissBoardCardReminder: tauriCmd1("dismiss_board_card_reminder", "id"),
    dueBoardCards: tauriCmd1("due_board_cards", "now"),
    archiveBoardCard: tauriCmd1("archive_board_card", "id"),
    restoreBoardCard: tauriCmd1("restore_board_card", "id"),
    listCardEvents: tauriCmd1("list_card_events", "cardId"),
    listCardDiabloLines: tauriCmd1("list_card_diablo_lines", "cardId"),
    confirmDiabloCard: tauriCmd1("confirm_diablo_card", "id"),
    replyDiabloCard: tauriCmd2("reply_diablo_card", "id", "text"),
    listQueuedDiabloCards: tauriCmd("list_queued_diablo_cards"),

    listCalendarEvents: tauriCmd("list_calendar_events"),
    listCalendarEventsRange: (fromDay, toDay, limit) =>
      invoke("list_calendar_events_range", {
        fromDay,
        toDay,
        limit: limit ?? null,
      }),
    listDatedBoardCards: tauriCmd("list_dated_board_cards"),
    addCalendarEvent: (day, kind, text, at, durationMinutes) =>
      invoke("add_calendar_event", {
        day,
        kind,
        text,
        at,
        durationMinutes: durationMinutes ?? null,
      }),
    updateCalendarEvent: (id, text, at, durationMinutes) =>
      invoke("update_calendar_event", {
        id,
        text,
        at,
        durationMinutes: durationMinutes ?? null,
      }),
    deleteCalendarEvent: tauriCmd1("delete_calendar_event", "id"),
    calendarAskDiablo: tauriCmd1("calendar_ask_diablo", "turns"),
    hermesNewSession: tauriCmd("hermes_new_session"),

    getForgejoBadgeConfig: tauriCmd("get_forgejo_badge_config"),
    setForgejoBadgeConfig: tauriCmd3(
      "set_forgejo_badge_config",
      "baseUrl",
      "token",
      "allowLocalHttp",
    ),
    clearForgejoBadgeConfig: tauriCmd("clear_forgejo_badge_config"),
    fetchForgejoRefStatus: tauriCmd1("fetch_forgejo_ref_status", "forgejoRef"),
  };
}

export function createTauriConclaveHost(): ConclaveHost {
  return {
    listChatThreads: tauriCmd("list_chat_threads"),
    createChatThread: tauriCmd("create_chat_thread"),
    chatLines: tauriCmd1("chat_lines", "threadId"),
    sendChat: tauriCmd2("send_chat", "threadId", "content"),

    listAgents: tauriCmd("list_agents"),
    addAgent: (name, role, endpoint, model, profile, envPath, apiKey) =>
      invoke("add_agent", {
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
      invoke("update_agent", {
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
    deleteAgent: tauriCmd1("delete_agent", "id"),
    setAgentModelAndEffort: tauriCmd3("set_agent_model_and_effort", "id", "model", "reasoningEffort"),
    reorderAgents: tauriCmd1("reorder_agents", "orderedIds"),
    updateGatewayAgentsEnvPath: tauriCmd2("update_gateway_agents_env_path", "origin", "envPath"),
    saveGatewayApiKey: (label, apiKey, hostUrl) =>
      invoke("save_gateway_api_key", {
        label,
        apiKey,
        hostUrl: hostUrl?.trim() ? hostUrl.trim() : null,
      }),
    probeHermesGateway: (endpoint, envPath) =>
      invoke("probe_hermes_gateway", {
        endpoint,
        envPath: envPath?.trim() ? envPath.trim() : null,
      }),
    probeHermesProfile: (endpoint, slug, envPath) =>
      invoke("probe_hermes_profile", {
        endpoint,
        slug,
        envPath: envPath?.trim() ? envPath.trim() : null,
      }),
    setAgentSession: tauriCmd2("set_agent_session", "agentId", "sessionId"),
    agentThread: tauriCmd1("agent_thread", "agentId"),
    streamAgentChat: (agentId, content, turnId, onEvent, options) =>
      withEvents(
        "stream_agent_chat",
        {
          agentId,
          content,
          turnId,
          skipUserAppend: options?.skipUserAppend ?? false,
        },
        onEvent,
      ),
    listRooms: tauriCmd("list_rooms"),
    createRoom: tauriCmd2("create_room", "name", "description"),
    renameRoom: tauriCmd2("rename_room", "roomId", "name"),
    deleteRoom: tauriCmd1("delete_room", "roomId"),
    roomAgentIds: tauriCmd1("room_agent_ids", "roomId"),
    addRoomAgent: tauriCmd2("add_room_agent", "roomId", "agentId"),
    removeRoomAgent: tauriCmd2("remove_room_agent", "roomId", "agentId"),
    reorderRoomAgents: tauriCmd2("reorder_room_agents", "roomId", "agentIds"),
    listRoomSeats: tauriCmd1("list_room_seats", "roomId"),
    setRoomAgentSession: tauriCmd3("set_room_agent_session", "roomId", "agentId", "sessionId"),
    roomThread: tauriCmd1("room_thread", "roomId"),
    roomSay: ({ roomId, content, agentIds, fromAgentId, turnId, onEvent, skipUserAppend }) =>
      withEvents(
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
    openScopedThread: tauriCmd3("open_scoped_thread", "scopeType", "scopeId", "agentId"),
    scopedThread: tauriCmd1("scoped_thread", "threadId"),
    scopedMessages: tauriCmd1("scoped_messages", "threadId"),
    setScopedSession: tauriCmd2("set_scoped_session", "threadId", "sessionId"),
    streamScopedTurn: (threadId, content, turnId, onEvent, midnight, options) =>
      withEvents(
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
      invoke("settle_talk_midnight", {
        threadId,
        midnightOptIn: optIn,
        tzOffsetSeconds: offsetEastSeconds,
      }),
    cancelAgentTurn: tauriCmd1("cancel_agent_turn", "turnId"),
    hermesRespondApproval: tauriCmd4(
      "hermes_respond_approval",
      "turnId",
      "runId",
      "approvalId",
      "decision",
    ),
    listActiveTurns: tauriCmd("list_active_turns"),
    clearScopedMessages: tauriCmd1("clear_scoped_messages", "threadId"),
    clearAgentMessages: tauriCmd1("clear_agent_messages", "agentId"),
    clearRoomMessages: tauriCmd1("clear_room_messages", "roomId"),

    enqueueOfflineTurn: tauriCmd4(
      "enqueue_offline_turn",
      "agentId",
      "scopeKind",
      "scopeId",
      "prompt",
    ),
    listOfflineOutbox: tauriCmd("list_offline_outbox"),
    updateOfflineOutboxPrompt: tauriCmd2("update_offline_outbox_prompt", "id", "prompt"),
    claimNextOfflineOutboxItem: tauriCmd1("claim_next_offline_outbox_item", "gatewayOrigin"),
    updateOfflineOutboxStatus: tauriCmd3("update_offline_outbox_status", "id", "status", "lastError"),
    deleteOfflineOutboxItem: tauriCmd1("delete_offline_outbox_item", "id"),
    agentTelemetrySummary: tauriCmd("agent_telemetry_summary"),
    streamCouncilTurn: (turnId, sessionId, agentId, roleLens, prompt, onEvent) =>
      withEvents(
        "stream_council_turn",
        { turnId, sessionId, agentId, roleLens, prompt },
        onEvent,
      ),
  };
}

export function createTauriFocusHost(bus: InProcessBus): FocusHost {
  return {
    listFocusLines: tauriCmd("list_focus_lines"),
    addFocusLine: async (text) => {
      const res = await invoke<Awaited<ReturnType<FocusHost["addFocusLine"]>>>("add_focus_line", {
        text,
      });
      bus.emit("focus-changed", undefined);
      return res;
    },
    setFocusLineDone: async (id, done) => {
      const res = await invoke<Awaited<ReturnType<FocusHost["setFocusLineDone"]>>>(
        "set_focus_line_done",
        { id, done },
      );
      bus.emit("focus-changed", undefined);
      return res;
    },
    updateFocusLine: async (id, text) => {
      const res = await invoke<Awaited<ReturnType<FocusHost["updateFocusLine"]>>>(
        "update_focus_line",
        { id, text },
      );
      bus.emit("focus-changed", undefined);
      return res;
    },
    deleteFocusLine: async (id) => {
      await invoke<void>("delete_focus_line", { id });
      bus.emit("focus-changed", undefined);
    },
    reorderFocusLines: async (orderedIds) => {
      const res = await invoke<Awaited<ReturnType<FocusHost["reorderFocusLines"]>>>(
        "reorder_focus_lines",
        { orderedIds },
      );
      bus.emit("focus-changed", undefined);
      return res;
    },
    focusSitting: tauriCmd("focus_sitting"),
    saveFocusSitting: tauriCmd1("save_focus_sitting", "body"),
    appendFocusSittingLine: tauriCmd1("append_focus_sitting_line", "line"),
    setFocusPinnedCard: tauriCmd1("set_focus_pinned_card", "cardId"),
    graduateFocusLine: async (lineId, boardId, columnId) => {
      const res = await invoke<Awaited<ReturnType<FocusHost["graduateFocusLine"]>>>(
        "graduate_focus_line",
        { lineId, boardId, columnId },
      );
      bus.emit("focus-changed", undefined);
      return res;
    },
    importFocusLegacy: async (lines, sittingBody) => {
      const res = await invoke<Awaited<ReturnType<FocusHost["importFocusLegacy"]>>>(
        "import_focus_legacy",
        { lines, sittingBody },
      );
      bus.emit("focus-changed", undefined);
      return res;
    },
  };
}

export function createTauriLibraryHost(): LibraryHost {
  return {
    listBooks: tauriCmd("list_books"),
    addBook: tauriCmd2("add_book", "title", "author"),
    addBookWithSource: (title, author, sourceKind, sourcePath, sourceUrl) =>
      invoke("add_book_with_source", { title, author, sourceKind, sourcePath, sourceUrl }),
    updateBook: (id, title, author, status, sourcePath, sourceUrl) =>
      invoke("update_book", { id, title, author, status, sourcePath, sourceUrl }),
    deleteBook: tauriCmd1("delete_book", "id"),
    searchLibrary: tauriCmd1("search_library", "query"),
    listBookNotes: tauriCmd1("list_book_notes", "bookId"),
    addBookNote: tauriCmd3("add_book_note", "bookId", "content", "location"),
    updateBookNote: tauriCmd3("update_book_note", "id", "content", "location"),
    deleteBookNote: tauriCmd1("delete_book_note", "id"),
    listBookHighlights: tauriCmd1("list_book_highlights", "bookId"),
    addBookHighlight: tauriCmd3("add_book_highlight", "bookId", "text", "location"),
    updateBookHighlight: tauriCmd3("update_book_highlight", "id", "text", "location"),
    deleteBookHighlight: tauriCmd1("delete_book_highlight", "id"),
    readBookFile: async (bookId) => {
      const raw = await invoke<ArrayBuffer | Uint8Array | number[]>("read_book_file", { bookId });
      if (raw instanceof Uint8Array) {
        return raw;
      }
      if (raw instanceof ArrayBuffer) {
        return new Uint8Array(raw);
      }
      return new Uint8Array(raw);
    },

    libraryAdlerLoad: tauriCmd("library_adler_load"),
    libraryAdlerSaveBook: tauriCmd2("library_adler_save_book", "bookId", "bookState"),
    libraryAdlerDeleteBook: tauriCmd1("library_adler_delete_book", "bookId"),
    libraryAttachAudiobook: tauriCmd2("library_attach_audiobook", "bookId", "path"),
    libraryDetachAudiobook: tauriCmd1("library_detach_audiobook", "bookId"),
    libraryUndoDetachAudiobook: tauriCmd1("library_undo_detach_audiobook", "token"),
    libraryAudiobookAddBookmark: tauriCmd4(
      "library_audiobook_add_bookmark",
      "bookId",
      "trackIndex",
      "positionSeconds",
      "label",
    ),
    libraryAudiobookDeleteBookmark: tauriCmd2(
      "library_audiobook_delete_bookmark",
      "bookId",
      "bookmarkId",
    ),
    libraryAudiobookSaveProgress: (bookId, trackIndex, positionSeconds, playbackRate, options) =>
      invoke("library_audiobook_save_progress", {
        bookId,
        trackIndex,
        positionSeconds,
        playbackRate,
        flush: options?.flush ?? false,
      }),
    libraryCalibreSaveConfig: tauriCmd3(
      "library_calibre_save_config",
      "primaryUrl",
      "lanUrl",
      "activeEndpoint",
    ),
    libraryExportDossierFile: (dirPath, fileStem, markdown, jsonPayload, overwrite) =>
      invoke("library_export_dossier_file", {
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
      invoke("calibre_browser_open", {
        url,
        x,
        y,
        width,
        height,
        forceWindow: forceWindow ?? false,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    calibreBrowserNav: tauriCmd1("calibre_browser_nav", "action"),
    calibreBrowserBounds: (x, y, width, height, viewportWidth, viewportHeight) =>
      invoke("calibre_browser_bounds", {
        x,
        y,
        width,
        height,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    calibreBrowserSetVisible: tauriCmd1("calibre_browser_set_visible", "visible"),
    calibreBrowserPark: tauriCmd1("calibre_browser_park", "clearPage"),
    calibreBrowserClose: tauriCmd("calibre_browser_close"),

    listMasteryItems: (limit) => invoke("mastery_list_items", { limit: limit ?? null }),
    listDueMasteryItems: (nowIso, limit) =>
      invoke("mastery_list_due_items", { nowIso, limit: limit ?? null }),
    upsertMasteryItem: tauriCmd1("mastery_upsert_item", "input"),
    recordMasteryReview: tauriCmd4("mastery_record_review", "id", "rating", "advanceRung", "nowIso"),
    deleteMasteryItem: tauriCmd1("mastery_delete_item", "id"),
  };
}

export function createTauriLyceumHost(): LyceumHost {
  return {
    latestDraft: tauriCmd("latest_draft"),
    listDrafts: (query) => invoke("list_drafts", { query: query ?? null }),
    listDraftSummaries: (query, limit) =>
      invoke("list_draft_summaries", {
        query: query ?? null,
        limit: limit ?? null,
      }),
    getDraft: tauriCmd1("get_draft", "id"),
    getDraftBySyncId: tauriCmd1("get_draft_by_sync_id", "syncId"),
    saveDraft: tauriCmd3("save_draft", "id", "title", "body"),
    saveDraftMeta: (id, title, body, folder, tags) =>
      invoke("save_draft_meta", { id, title, body, folder, tags }),
    deleteDraft: tauriCmd1("delete_draft", "id"),
    pushDraftToBoard: tauriCmd2("push_draft_to_board", "id", "lane"),
    pushDraftToBoardColumn: tauriCmd4(
      "push_draft_to_board_column",
      "draftId",
      "boardId",
      "columnId",
      "includeBody",
    ),
    listLyceumResearchItems: (docKind, docRef) =>
      invoke("list_lyceum_research_items", { docKind, docRef }),
    addLyceumResearchItem: (input) => invoke("add_lyceum_research_item", { input }),
    updateLyceumResearchItem: (id, title, excerpt, note, author, url, sourceMeta) =>
      invoke("update_lyceum_research_item", {
        id,
        title,
        excerpt,
        note,
        author,
        url,
        sourceMeta,
      }),
    deleteLyceumResearchItem: tauriCmd1("delete_lyceum_research_item", "id"),
    listLyceumVoiceProfiles: tauriCmd("list_lyceum_voice_profiles"),
    upsertLyceumVoiceProfile: tauriCmd1("upsert_lyceum_voice_profile", "input"),
    deleteLyceumVoiceProfile: tauriCmd1("delete_lyceum_voice_profile", "id"),
    listLyceumSnippets: tauriCmd("list_lyceum_snippets"),
    upsertLyceumSnippet: tauriCmd1("upsert_lyceum_snippet", "input"),
    deleteLyceumSnippet: tauriCmd1("delete_lyceum_snippet", "id"),
    listLyceumMarginalia: (docKind, docRef) =>
      invoke("list_lyceum_marginalia", { docKind, docRef }),
    addLyceumMarginalia: tauriCmd1("add_lyceum_marginalia", "input"),
    updateLyceumMarginalia: tauriCmd1("update_lyceum_marginalia", "input"),
    deleteLyceumMarginalia: tauriCmd1("delete_lyceum_marginalia", "id"),
    lyceumSaveImageAsset: (targetKind, targetId, bytes) =>
      invokeBinary("lyceum_save_image_asset", bytes, {
        "x-desk-target-kind": targetKind,
        "x-desk-target-id": targetId,
      }),
    exportDraftMarkdown: tauriCmd2("export_draft_markdown", "path", "content"),
    exportDraftHtml: tauriCmd2("export_draft_html", "path", "content"),
    exportDraftPng: (path, bytes) =>
      invokeBinary("export_draft_png", bytes, { "x-desk-export-path": path }),
    exportDraftEpub: tauriCmd1("export_draft_epub", "payload"),

    vaultListMounted: tauriCmd("vault_list_mounted"),
    vaultMount: tauriCmd3("vault_mount", "name", "rootPath", "readOnly"),
    vaultSetReadOnly: tauriCmd2("vault_set_read_only", "vaultId", "readOnly"),
    vaultUnmount: tauriCmd1("vault_unmount", "vaultId"),
    vaultListFiles: tauriCmd1("vault_list_files", "vaultId"),
    vaultListFolders: tauriCmd1("vault_list_folders", "vaultId"),
    vaultCreateFolder: tauriCmd2("vault_create_folder", "vaultId", "relFolder"),
    vaultRenameNote: tauriCmd3("vault_rename_note", "vaultId", "oldRelPath", "newRelPath"),
    vaultRenameFolder: tauriCmd3("vault_rename_folder", "vaultId", "oldRelFolder", "newRelFolder"),
    vaultDeleteNote: tauriCmd2("vault_delete_note", "vaultId", "relPath"),
    vaultDeleteFolder: tauriCmd2("vault_delete_folder", "vaultId", "relFolder"),
    vaultRevealInOs: (vaultId, relPath) =>
      invoke("vault_reveal_in_os", { vaultId, relPath: relPath ?? null }),
    vaultReadNote: tauriCmd2("vault_read_note", "vaultId", "relPath"),
    vaultWriteNote: (vaultId, relPath, body, expectedMtimeMs) =>
      invoke("vault_write_note", {
        vaultId,
        relPath,
        body,
        expectedMtimeMs: expectedMtimeMs ?? null,
      }),
    vaultCreateNote: tauriCmd3("vault_create_note", "vaultId", "relPath", "body"),
    vaultSearchFiles: (vaultId, query, limit) =>
      invoke("vault_search_files", { vaultId, query, limit: limit ?? 50 }),
    vaultScanReviewDates: tauriCmd("vault_scan_review_dates"),
    vaultScanOkfIndex: tauriCmd1("vault_scan_okf_index", "vaultId"),
    vaultReadOkfHoldingPacket: tauriCmd2("vault_read_okf_holding_packet", "vaultId", "relPath"),
    vaultWatchStart: tauriCmd1("vault_watch_start", "vaultId"),
    vaultWatchStop: tauriCmd("vault_watch_stop"),
    researchFetchUrlMetadata: tauriCmd1("research_fetch_url_metadata", "url"),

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
      invoke("research_browser_open", {
        url,
        x,
        y,
        width,
        height,
        forceWindow: forceWindow ?? false,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    researchBrowserNav: tauriCmd1("research_browser_nav", "action"),
    researchBrowserBounds: (x, y, width, height, viewportWidth, viewportHeight) =>
      invoke("research_browser_bounds", {
        x,
        y,
        width,
        height,
        viewportWidth: viewportWidth ?? null,
        viewportHeight: viewportHeight ?? null,
      }),
    researchBrowserSetVisible: tauriCmd1("research_browser_set_visible", "visible"),
    researchBrowserPark: tauriCmd1("research_browser_park", "clearPage"),
    researchBrowserClose: tauriCmd("research_browser_close"),
  };
}

export function createTauriSyncHost(bus: InProcessBus): SyncHost {
  return {
    authGetStatus: tauriCmd("auth_get_status"),
    authRegister: async (
      serverUrl,
      allowLocalHttp,
      username,
      password,
      deviceName,
      bootstrapToken,
      inviteCode,
    ) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["authRegister"]>>>("auth_register", {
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
      const res = await invoke<Awaited<ReturnType<SyncHost["authLogin"]>>>("auth_login", {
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
      const res = await invoke<Awaited<ReturnType<SyncHost["authVerifyTotp"]>>>(
        "auth_verify_totp",
        { challengeId, code },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    authLogout: async () => {
      await invoke<void>("auth_logout");
      bus.emit("auth-updated", undefined);
    },
    authTotpBegin: tauriCmd1("auth_totp_begin", "currentPassword"),
    authTotpConfirm: async (code) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["authTotpConfirm"]>>>(
        "auth_totp_confirm",
        { code },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    authTotpDisable: async (currentPassword, code, typedConfirmation) => {
      const trimmedCode = code.trim();
      const trimmedConfirm = typedConfirmation?.trim() ?? "";
      const res = await invoke<Awaited<ReturnType<SyncHost["authTotpDisable"]>>>(
        "auth_totp_disable",
        {
          currentPassword,
          code: trimmedCode.length > 0 ? trimmedCode : null,
          typedConfirmation: trimmedConfirm.length > 0 ? trimmedConfirm : null,
        },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    authListDevices: tauriCmd("auth_list_devices"),
    authRevokeDevice: async (deviceId) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["authRevokeDevice"]>>>(
        "auth_revoke_device",
        { deviceId },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    authCreateInvite: (ttlHours) => invoke("auth_create_invite", { ttlHours: ttlHours ?? null }),
    localLockEnable: async (passphrase, idleTimeoutSecs) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["localLockEnable"]>>>(
        "local_lock_enable",
        { passphrase, idleTimeoutSecs },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockChangePassphrase: async (currentPassphrase, newPassphrase) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["localLockChangePassphrase"]>>>(
        "local_lock_change_passphrase",
        { currentPassphrase, newPassphrase },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockUpdateTimeout: async (idleTimeoutSecs) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["localLockUpdateTimeout"]>>>(
        "local_lock_update_timeout",
        { idleTimeoutSecs },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockDisable: async (currentPassphrase) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["localLockDisable"]>>>(
        "local_lock_disable",
        { currentPassphrase },
      );
      bus.emit("auth-updated", undefined);
      return res;
    },
    localLockLockNow: async () => {
      await invoke<void>("local_lock_lock_now");
    },
    localLockUnlock: async (passphrase) => {
      const res = await invoke<Awaited<ReturnType<SyncHost["localLockUnlock"]>>>(
        "local_lock_unlock",
        { passphrase },
      );
      if (res.unlocked) {
        bus.emit("auth-updated", undefined);
      }
      return res;
    },

    syncGetStatus: tauriCmd("sync_get_status"),
    syncGenerateRecoveryKey: tauriCmd("sync_generate_recovery_key"),
    syncImportRecoveryKey: tauriCmd1("sync_import_recovery_key", "formattedKey"),
    syncNow: tauriCmd("sync_now"),

    onboardingGetState: tauriCmd("onboarding_get_state"),
    onboardingComplete: tauriCmd("onboarding_complete"),
    onboardingReset: tauriCmd("onboarding_reset"),
  };
}

export function createTauriSystemHost(): SystemHost {
  return {
    updateStatus: tauriCmd("update_status"),
    setUpdateChannel: tauriCmd1("set_update_channel", "channel"),
    checkForUpdate: tauriCmd1("check_for_update", "url"),
    installUpdate: tauriCmd1("install_update", "url"),
    rollbackUpdate: tauriCmd("rollback_update"),

    deskSettings: tauriCmd("desk_settings"),
    setDeskSettings: tauriCmd2("set_desk_settings", "mcpPort", "netbirdBindIp"),
    rebindMcpListener: tauriCmd("rebind_mcp_listener"),
    detectMeshBindIps: tauriCmd("detect_mesh_bind_ips"),
    connectLocalHermesMcp: tauriCmd1("connect_local_hermes_mcp", "port"),
    readMcpTokenForCopy: tauriCmd("read_mcp_token_for_copy"),
    createMcpPairingCode: tauriCmd("create_mcp_pairing_code"),
    mcpTrustGetPolicy: tauriCmd("mcp_trust_get_policy"),
    mcpTrustSetGlobalTier: tauriCmd1("mcp_trust_set_global_tier", "tier"),
    mcpTrustSetAllowVaultRead: tauriCmd1("mcp_trust_set_allow_vault_read", "enabled"),
    mcpTrustCreateAgentToken: tauriCmd2("mcp_trust_create_agent_token", "agentId", "tier"),
    mcpTrustRevokeAgentToken: tauriCmd1("mcp_trust_revoke_agent_token", "agentId"),
    mcpTrustCreateExternalToken: (label, tier) =>
      invoke("mcp_trust_create_external_token", { label, tier: tier ?? null }),
    mcpTrustRevokeExternalToken: tauriCmd1("mcp_trust_revoke_external_token", "id"),
    listPendingMcpProposals: tauriCmd("list_pending_mcp_proposals"),
    listMcpAuditLog: (options) =>
      invoke("list_mcp_audit_log", {
        limit: options?.limit ?? null,
        beforeId: options?.beforeId ?? null,
        outcome: options?.outcome ?? null,
        actor: options?.actor ?? null,
      }),
    listMcpAuditActors: tauriCmd("list_mcp_audit_actors"),

    logFrontendError: (level, source, message, stack) =>
      invoke("log_frontend_error", { level, source, message, stack: stack ?? null }),
    readDeskLogs: (tailLines) => invoke("read_desk_logs", { tailLines: tailLines ?? 200 }),
    clearDeskLogs: tauriCmd("clear_desk_logs"),
    deskLogPath: tauriCmd("desk_log_path"),
    getLinuxGraphicsMode: tauriCmd("get_linux_graphics_mode"),
    setLinuxGraphicsMode: tauriCmd1("set_linux_graphics_mode", "mode"),
    restartDeskApp: tauriCmd("restart_desk_app"),
    getPendingCrashReport: tauriCmd("get_pending_crash_report"),
    dismissCrashReport: (id) => invoke("dismiss_crash_report", { id: id ?? null }),
    setAppZoom: tauriCmd1("set_app_zoom", "factor"),
    detectDictationCompanion: tauriCmd("detect_dictation_companion"),
    getTraySettings: tauriCmd("get_tray_settings"),
    setTraySettings: tauriCmd1("set_tray_settings", "closeToTray"),
    quitApp: tauriCmd("quit_app"),

    mediaStatus: (preferredBus) => invoke("media_status", { preferredBus: preferredBus ?? null }),
    mediaControl: tauriCmd2("media_control", "busName", "action"),
    listAudioDevices: tauriCmd("list_audio_devices"),
    mediaVolumeGet: (targetSink) =>
      invoke("media_volume_get", { targetSink: targetSink ?? null }),
    mediaVolumeSet: (volume, targetSink) =>
      invoke("media_volume_set", { volume, targetSink: targetSink ?? null }),
    mediaVolumeToggleMute: (targetSink) =>
      invoke("media_volume_toggle_mute", { targetSink: targetSink ?? null }),
    listAmbientLoops: tauriCmd("list_ambient_loops"),
    openAmbientLoopsFolder: tauriCmd("open_ambient_loops_folder"),

    openDockedSlotExternal: tauriCmd2("open_docked_slot_external", "slot", "url"),
  };
}

export function createTauriDeskSlices(bus: InProcessBus): DeskClientSlices {
  return {
    boards: createTauriBoardsHost(),
    conclave: createTauriConclaveHost(),
    focus: createTauriFocusHost(bus),
    library: createTauriLibraryHost(),
    lyceum: createTauriLyceumHost(),
    sync: createTauriSyncHost(bus),
    system: createTauriSystemHost(),
  };
}
