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
  MasteryItemInput,
  MasteryRating,
  McpTrustPolicyView,
  McpTrustTier,
  OfflineOutboxItem,
  OfflineOutboxScopeKind,
  OfflineOutboxStatus,
  BoardAssignee,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  BoardTemplate,
  BookAdlerState,
  BookAudiobookState,
  BookSourceKind,
  CalibreConfig,
  CalibreEndpointKey,
  CalendarEvent,
  CalendarTurn,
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
  LaneId,
  LibraryAdlerSnapshot,
  LibraryExportResult,
  LibrarySearchResult,
  MediaAction,
  MediaStatusSnapshot,
  MountedVault,
  ReaderBook,
  ReaderHighlight,
  ReaderNote,
  ReasoningEffort,
  ResearchBrowserMode,
  RoomMessage,
  RoomSayResult,
  RoomSeat,
  RoomSummary,
  ScopeType,
  ScopedMessage,
  ScopedThread,
  UpdateChannel,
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
  PriorityPatch,
  PriorityShift,
  RecoveryKeyDto,
  SyncStatusDto,
  SystemVolumeSnapshot,
  TotpConfirmDto,
  TotpSetupDto,
  TraySettings,
  UnlockOutcomeDto,
} from "./types";

export interface DeskClient {
  // Groups & Boards
  listBoardGroups(): Promise<BoardGroup[]>;
  createBoardGroup(name: string): Promise<BoardGroup>;
  renameBoardGroup(id: number, name: string): Promise<BoardGroup>;
  deleteBoardGroup(id: number): Promise<BoardGroup[]>;
  moveBoardGroup(id: number, index: number): Promise<BoardGroup[]>;
  listBoardTemplates(): Promise<BoardTemplate[]>;
  createBoardTemplate(name: string, columns: string[]): Promise<BoardTemplate>;
  deleteBoardTemplate(id: number): Promise<BoardTemplate[]>;
  listBoardAssignees(): Promise<BoardAssignee[]>;
  listAssigneeRoster(): Promise<AssigneeOption[]>;
  createBoardAssignee(
    displayName: string,
    kind?: "person" | "role",
  ): Promise<BoardAssignee>;
  deleteBoardAssignee(id: number): Promise<BoardAssignee[]>;
  listBoards(): Promise<BoardRecord[]>;
  createBoard(name: string, groupId?: number): Promise<BoardRecord>;
  createBoardWithColumns(
    name: string,
    groupId: number | null,
    columns: string[],
  ): Promise<BoardRecord>;
  renameBoard(id: number, name: string): Promise<BoardRecord>;
  copyBoard(id: number, groupId: number): Promise<BoardRecord>;
  moveBoard(id: number, groupId: number, index: number): Promise<BoardRecord[]>;
  deleteBoard(id: number): Promise<BoardRecord[]>;

  // Columns
  listColumns(boardId: number): Promise<BoardColumn[]>;
  createColumn(boardId: number, name: string): Promise<BoardColumn[]>;
  renameColumn(id: number, name: string): Promise<BoardColumn[]>;
  deleteColumn(id: number): Promise<BoardColumn[]>;
  moveColumn(id: number, index: number): Promise<BoardColumn[]>;

  // Cards
  listBoardCards(boardId: number): Promise<BoardCard[]>;
  listArchivedBoardCards(boardId: number): Promise<BoardCard[]>;
  addBoardCard(boardId: number, columnId: number, title: string): Promise<BoardCard[]>;
  addBoardCardWithDetails(
    boardId: number,
    columnId: number,
    title: string,
    description: string | null,
    priority: number | null,
    assignees?: string[] | null,
  ): Promise<BoardCard[]>;
  updateBoardCard(id: number, title: string): Promise<BoardCard[]>;
  moveBoardCard(cardId: number, columnId: number, position: number | null): Promise<BoardCard[]>;
  moveBoardCardToBoard(
    cardId: number,
    targetBoardId: number,
    targetColumnId: number,
  ): Promise<BoardCard>;
  placeBoardCard(
    id: number,
    columnId: number,
    index: number | null,
    assignee: BoardCard["assignee"],
  ): Promise<BoardCard[]>;
  setBoardCardAssignees(id: number, assignees: string[]): Promise<BoardCard[]>;
  addBoardCardAssignee(id: number, assignee: string): Promise<BoardCard[]>;
  removeBoardCardAssignee(id: number, assignee: string): Promise<BoardCard[]>;
  placeBoardCardWithAssignees(
    id: number,
    columnId: number,
    index: number | null,
    assignees: string[],
    priority: PriorityPatch,
    shiftedPriorities: PriorityShift[],
  ): Promise<BoardCard[]>;
  listAssignedCards(
    assignee: string,
    boardId?: number | null,
    includeCompleted?: boolean,
  ): Promise<BoardCard[]>;
  deleteBoardCard(id: number): Promise<BoardCard[]>;
  setBoardCardDate(id: number, day: string | null): Promise<BoardCard[]>;
  setBoardCardTime(id: number, at: string | null): Promise<BoardCard[]>;
  setBoardCardDescription(id: number, description: string): Promise<BoardCard[]>;
  setBoardCardType(id: number, cardType: BoardCard["card_type"]): Promise<BoardCard[]>;
  setBoardCardCompleted(id: number, completed: boolean): Promise<BoardCard[]>;
  setBoardCardCadence(id: number, cadence: BoardCard["cadence"]): Promise<BoardCard[]>;
  setBoardCardAssignee(id: number, assignee: BoardCard["assignee"]): Promise<BoardCard[]>;
  setBoardCardPriority(id: number, priority: number | null): Promise<BoardCard[]>;
  setBoardCardForgejoRef(cardId: number, forgejoRef: string | null): Promise<BoardCard>;
  setBoardCardDiabloMark(id: number, marked: boolean): Promise<BoardCard[]>;
  setBoardCardReminder(id: number, minutes: number | null): Promise<BoardCard[]>;
  dismissBoardCardReminder(id: number): Promise<BoardCard[]>;
  dueBoardCards(now: string): Promise<BoardCard[]>;
  archiveBoardCard(id: number): Promise<BoardCard[]>;
  restoreBoardCard(id: number): Promise<BoardCard[]>;
  listCardEvents(cardId: number): Promise<CardEventRecord[]>;
  listCardDiabloLines(cardId: number): Promise<CardDiabloLine[]>;
  confirmDiabloCard(id: number): Promise<CardDiabloLine[]>;
  replyDiabloCard(id: number, text: string): Promise<CardDiabloLine[]>;
  listQueuedDiabloCards(): Promise<BoardCard[]>;

  // Calendar & Diablo
  listCalendarEvents(): Promise<CalendarEvent[]>;
  listDatedBoardCards(): Promise<BoardCard[]>;
  addCalendarEvent(
    day: string,
    kind: CalendarEvent["kind"],
    text: string,
    at: string | null,
    durationMinutes?: number | null,
  ): Promise<CalendarEvent[]>;
  updateCalendarEvent(
    id: number,
    text: string,
    at: string | null,
    durationMinutes?: number | null,
  ): Promise<CalendarEvent[]>;
  deleteCalendarEvent(id: number): Promise<CalendarEvent[]>;
  calendarAskDiablo(turns: CalendarTurn[]): Promise<string>;
  hermesNewSession(): Promise<string>;

  // Chat
  listChatThreads(): Promise<ChatThread[]>;
  createChatThread(): Promise<ChatThread>;
  chatLines(threadId: number): Promise<ChatLine[]>;
  sendChat(threadId: number, content: string): Promise<ChatLine[]>;

  // Focus
  listFocusLines(): Promise<FocusLineRecord[]>;
  addFocusLine(text: string): Promise<FocusLineRecord>;
  setFocusLineDone(id: number, done: boolean): Promise<FocusLineRecord>;
  updateFocusLine(id: number, text: string): Promise<FocusLineRecord>;
  deleteFocusLine(id: number): Promise<void>;
  reorderFocusLines(orderedIds: number[]): Promise<FocusLineRecord[]>;
  focusSitting(): Promise<FocusSitting>;
  saveFocusSitting(body: string): Promise<FocusSitting>;
  setFocusPinnedCard(cardId: number | null): Promise<FocusSitting>;
  graduateFocusLine(lineId: number, boardId: number, columnId: number): Promise<BoardCard>;
  importFocusLegacy(
    lines: Array<{ text: string; done: boolean }>,
    sittingBody: string,
  ): Promise<FocusLineRecord[]>;

  // Library (Reader)
  listBooks(): Promise<ReaderBook[]>;
  addBook(title: string, author: string): Promise<ReaderBook[]>;
  addBookWithSource(
    title: string,
    author: string,
    sourceKind: BookSourceKind,
    sourcePath: string,
    sourceUrl: string,
  ): Promise<ReaderBook>;
  updateBook(
    id: number,
    title: string,
    author: string,
    status: string,
    sourcePath: string | null,
    sourceUrl: string | null,
  ): Promise<ReaderBook>;
  deleteBook(id: number): Promise<void>;
  searchLibrary(query: string): Promise<LibrarySearchResult>;
  listBookNotes(bookId: number): Promise<ReaderNote[]>;
  addBookNote(bookId: number, content: string, location: string): Promise<ReaderNote[]>;
  updateBookNote(id: number, content: string, location: string): Promise<ReaderNote>;
  deleteBookNote(id: number): Promise<void>;
  listBookHighlights(bookId: number): Promise<ReaderHighlight[]>;
  addBookHighlight(bookId: number, text: string, location: string): Promise<ReaderHighlight[]>;
  updateBookHighlight(id: number, text: string, location: string): Promise<ReaderHighlight>;
  deleteBookHighlight(id: number): Promise<void>;
  readBookFile(bookId: number): Promise<Uint8Array>;

  // Lyceum (Writer)
  latestDraft(): Promise<DraftRecord | null>;
  listDrafts(query?: string): Promise<DraftRecord[]>;
  getDraft(id: number): Promise<DraftRecord>;
  saveDraft(id: number | null, title: string, body: string): Promise<DraftRecord>;
  saveDraftMeta(
    id: number | null,
    title: string,
    body: string,
    folder: string,
    tags: string[],
  ): Promise<DraftRecord>;
  deleteDraft(id: number): Promise<void>;
  pushDraftToBoard(id: number, lane: LaneId): Promise<void>;
  pushDraftToBoardColumn(
    draftId: number,
    boardId: number,
    columnId: number,
    includeBody: boolean,
  ): Promise<BoardCard>;
  exportDraftMarkdown(path: string, content: string): Promise<void>;

  // Agents, rooms, and scoped drawer threads
  listAgents(): Promise<AgentSummary[]>;
  addAgent(
    name: string,
    role: string,
    endpoint: string,
    model: string,
    profile: string,
    envPath?: string | null,
    apiKey?: string | null,
  ): Promise<AgentSummary>;
  updateAgent(
    id: number,
    name: string,
    role: string,
    endpoint: string,
    model: string,
    profile: string,
    envPath?: string | null,
    apiKey?: string | null,
  ): Promise<AgentSummary>;
  deleteAgent(id: number): Promise<void>;
  setAgentModelAndEffort(
    id: number,
    model: string | null,
    reasoningEffort: ReasoningEffort | null,
  ): Promise<AgentSummary>;
  reorderAgents(orderedIds: number[]): Promise<AgentSummary[]>;
  updateGatewayAgentsEnvPath(origin: string, envPath: string): Promise<number>;
  saveGatewayApiKey(label: string, apiKey: string, hostUrl?: string | null): Promise<string>;
  probeHermesGateway(
    endpoint: string,
    envPath?: string | null,
  ): Promise<HermesGatewayProbe>;
  probeHermesProfile(
    endpoint: string,
    slug: string,
    envPath?: string | null,
  ): Promise<HermesProfileProbe>;
  setAgentSession(agentId: number, sessionId: string): Promise<AgentSummary>;
  agentThread(agentId: number): Promise<AgentMessage[]>;
  streamAgentChat(
    agentId: number,
    content: string,
    turnId: string,
    onEvent: (event: AgentStreamPayload) => void,
    options?: { skipUserAppend?: boolean },
  ): Promise<AgentMessage[]>;
  listRooms(): Promise<RoomSummary[]>;
  createRoom(name: string, description: string): Promise<RoomSummary>;
  renameRoom(roomId: number, name: string): Promise<RoomSummary>;
  deleteRoom(roomId: number): Promise<void>;
  roomAgentIds(roomId: number): Promise<number[]>;
  addRoomAgent(roomId: number, agentId: number): Promise<void>;
  removeRoomAgent(roomId: number, agentId: number): Promise<void>;
  reorderRoomAgents(roomId: number, agentIds: number[]): Promise<void>;
  listRoomSeats(roomId: number): Promise<RoomSeat[]>;
  setRoomAgentSession(roomId: number, agentId: number, sessionId: string): Promise<void>;
  roomThread(roomId: number): Promise<RoomMessage[]>;
  roomSay(input: {
    roomId: number;
    content: string;
    agentIds: number[] | null;
    fromAgentId: number | null;
    turnId: string;
    onEvent: (event: AgentStreamPayload) => void;
    skipUserAppend?: boolean;
  }): Promise<RoomSayResult>;
  openScopedThread(scopeType: ScopeType, scopeId: string, agentId: number): Promise<ScopedThread>;
  scopedThread(threadId: number): Promise<ScopedThread>;
  scopedMessages(threadId: number): Promise<ScopedMessage[]>;
  setScopedSession(threadId: number, sessionId: string): Promise<ScopedThread>;
  streamScopedTurn(
    threadId: number,
    content: string,
    turnId: string,
    onEvent: (event: AgentStreamPayload) => void,
    midnight?: { optIn: boolean; offsetEastSeconds: number },
    options?: { skipUserAppend?: boolean },
  ): Promise<ScopedMessage[]>;
  settleTalkMidnight(
    threadId: number,
    optIn: boolean,
    offsetEastSeconds: number,
  ): Promise<ScopedMessage[]>;
  cancelAgentTurn(turnId: string): Promise<void>;
  hermesRespondApproval(
    turnId: string,
    runId: string,
    approvalId: string,
    decision: "once" | "deny",
  ): Promise<ApprovalDecisionResult>;
  listActiveTurns(): Promise<ActiveTurnSnapshot[]>;
  clearScopedMessages(threadId: number): Promise<void>;
  clearAgentMessages(agentId: number): Promise<void>;
  clearRoomMessages(roomId: number): Promise<void>;

  // Updater
  updateStatus(): Promise<UpdateStatusInfo>;
  setUpdateChannel(channel: UpdateChannel): Promise<UpdateStatusInfo>;
  checkForUpdate(url: string): Promise<UpdateOffer | null>;
  installUpdate(url: string): Promise<void>;
  rollbackUpdate(): Promise<void>;

  // MCP listener
  deskSettings(): Promise<DeskSettings>;
  setDeskSettings(mcpPort: number, netbirdBindIp: string | null): Promise<DeskSettings>;
  rebindMcpListener(): Promise<void>;
  detectMeshBindIps(): Promise<string[]>;
  connectLocalHermesMcp(port: number): Promise<string>;
  readMcpTokenForCopy(): Promise<string>;
  createMcpPairingCode(): Promise<{ code: string; expires_in_secs: number }>;

  // Diagnostics & error logs
  logFrontendError(
    level: "INFO" | "WARN" | "ERROR",
    source: string,
    message: string,
    stack?: string | null,
  ): Promise<void>;
  readDeskLogs(tailLines?: number): Promise<string[]>;
  clearDeskLogs(): Promise<void>;
  deskLogPath(): Promise<string>;
  getLinuxCompatMode(): Promise<boolean>;
  setLinuxCompatMode(enabled: boolean): Promise<boolean>;
  getPendingCrashReport(): Promise<CrashReportDto | null>;
  dismissCrashReport(id?: string): Promise<void>;
  setAppZoom(factor: number): Promise<number>;
  detectDictationCompanion(): Promise<DictationStatusDto>;
  getTraySettings(): Promise<TraySettings>;
  setTraySettings(closeToTray: boolean): Promise<TraySettings>;
  quitApp(): Promise<void>;

  // System media (MPRIS2 & PipeWire on Linux) & local ambient loops
  mediaStatus(preferredBus?: string | null): Promise<MediaStatusSnapshot>;
  mediaControl(busName: string, action: MediaAction): Promise<MediaStatusSnapshot>;
  listAudioDevices(): Promise<AudioDevicesSnapshot>;
  mediaVolumeGet(targetSink?: string | null): Promise<SystemVolumeSnapshot>;
  mediaVolumeSet(volume: number, targetSink?: string | null): Promise<SystemVolumeSnapshot>;
  mediaVolumeToggleMute(targetSink?: string | null): Promise<SystemVolumeSnapshot>;
  listAmbientLoops(): Promise<AmbientLoopEntry[]>;
  openAmbientLoopsFolder(): Promise<void>;

  // Mounted local Obsidian vaults (Lyceum)
  vaultListMounted(): Promise<MountedVault[]>;
  vaultMount(name: string, rootPath: string, readOnly: boolean): Promise<MountedVault>;
  vaultSetReadOnly(vaultId: string, readOnly: boolean): Promise<MountedVault>;
  vaultUnmount(vaultId: string): Promise<MountedVault[]>;
  vaultListFiles(vaultId: string): Promise<VaultFileEntry[]>;
  vaultReadNote(vaultId: string, relPath: string): Promise<VaultNoteContent>;
  vaultWriteNote(
    vaultId: string,
    relPath: string,
    body: string,
    expectedMtimeMs?: number | null,
  ): Promise<VaultNoteContent>;
  vaultCreateNote(vaultId: string, relPath: string, body: string): Promise<VaultNoteContent>;
  vaultSearchFiles(vaultId: string, query: string, limit?: number): Promise<VaultSearchHit[]>;
  vaultWatchStart(vaultId: string): Promise<void>;
  vaultWatchStop(): Promise<void>;

  // Embedded Research Browser (Lyceum)
  researchBrowserOpen(
    url: string,
    x: number,
    y: number,
    width: number,
    height: number,
    forceWindow?: boolean,
    viewportWidth?: number,
    viewportHeight?: number,
  ): Promise<ResearchBrowserMode>;
  researchBrowserNav(action: "back" | "forward" | "reload"): Promise<void>;
  researchBrowserBounds(
    x: number,
    y: number,
    width: number,
    height: number,
    viewportWidth?: number,
    viewportHeight?: number,
  ): Promise<void>;
  researchBrowserSetVisible(visible: boolean): Promise<void>;
  researchBrowserPark(clearPage: boolean): Promise<void>;
  researchBrowserClose(): Promise<void>;

  // Library (Athenaeum) Adler sidecar, export & Calibre-Web webview
  libraryAdlerLoad(): Promise<LibraryAdlerSnapshot>;
  libraryAdlerSaveBook(bookId: number, bookState: BookAdlerState): Promise<BookAdlerState>;
  libraryAdlerDeleteBook(bookId: number): Promise<void>;
  libraryAttachAudiobook(bookId: number, path: string): Promise<BookAdlerState>;
  libraryDetachAudiobook(bookId: number): Promise<DetachAudiobookResult>;
  libraryUndoDetachAudiobook(token: string): Promise<BookAdlerState>;
  libraryAudiobookAddBookmark(
    bookId: number,
    trackIndex: number,
    positionSeconds: number,
    label: string,
  ): Promise<BookAdlerState>;
  libraryAudiobookDeleteBookmark(bookId: number, bookmarkId: string): Promise<BookAdlerState>;
  libraryAudiobookSaveProgress(
    bookId: number,
    trackIndex: number,
    positionSeconds: number,
    playbackRate: number,
  ): Promise<BookAudiobookState>;
  libraryCalibreSaveConfig(
    primaryUrl: string,
    lanUrl: string,
    activeEndpoint: CalibreEndpointKey,
  ): Promise<CalibreConfig>;
  libraryExportDossierFile(
    dirPath: string,
    fileStem: string,
    markdown: string,
    jsonPayload: string | null,
    overwrite: boolean,
  ): Promise<LibraryExportResult>;
  calibreBrowserOpen(
    url: string,
    x: number,
    y: number,
    width: number,
    height: number,
    forceWindow?: boolean,
    viewportWidth?: number,
    viewportHeight?: number,
  ): Promise<ResearchBrowserMode>;
  calibreBrowserNav(action: "back" | "forward" | "reload"): Promise<void>;
  calibreBrowserBounds(
    x: number,
    y: number,
    width: number,
    height: number,
    viewportWidth?: number,
    viewportHeight?: number,
  ): Promise<void>;
  calibreBrowserSetVisible(visible: boolean): Promise<void>;
  calibreBrowserPark(clearPage: boolean): Promise<void>;
  calibreBrowserClose(): Promise<void>;

  // Phase 11: Mastery Engine, MCP Trust Policy, Telemetry & Ephemeral Council Turns
  listMasteryItems(limit?: number): Promise<MasteryItem[]>;
  listDueMasteryItems(nowIso: string, limit?: number): Promise<MasteryItem[]>;
  upsertMasteryItem(input: MasteryItemInput): Promise<MasteryItem>;
  recordMasteryReview(
    id: number,
    rating: MasteryRating,
    advanceRung: boolean,
    nowIso: string,
  ): Promise<MasteryItem>;
  deleteMasteryItem(id: number): Promise<void>;
  mcpTrustGetPolicy(): Promise<McpTrustPolicyView>;
  mcpTrustSetGlobalTier(tier: McpTrustTier): Promise<McpTrustPolicyView>;
  mcpTrustCreateAgentToken(agentId: number, tier: McpTrustTier): Promise<CreatedAgentToken>;
  mcpTrustRevokeAgentToken(agentId: number): Promise<boolean>;
  mcpTrustCreateExternalToken(label: string, tier?: McpTrustTier): Promise<CreatedExternalToken>;
  mcpTrustRevokeExternalToken(id: string): Promise<boolean>;
  getForgejoBadgeConfig(): Promise<ForgejoBadgeConfigView>;
  setForgejoBadgeConfig(
    baseUrl: string,
    token: string,
    allowLocalHttp: boolean,
  ): Promise<ForgejoBadgeConfigView>;
  clearForgejoBadgeConfig(): Promise<void>;
  fetchForgejoRefStatus(forgejoRef: string): Promise<ForgejoRefStatus>;
  enqueueOfflineTurn(
    agentId: number,
    scopeKind: OfflineOutboxScopeKind,
    scopeId: string | null,
    prompt: string,
  ): Promise<OfflineOutboxItem>;
  listOfflineOutbox(): Promise<OfflineOutboxItem[]>;
  updateOfflineOutboxPrompt(id: number, prompt: string): Promise<OfflineOutboxItem>;
  claimNextOfflineOutboxItem(gatewayOrigin: string): Promise<OfflineOutboxItem | null>;
  updateOfflineOutboxStatus(
    id: number,
    status: OfflineOutboxStatus,
    lastError: string | null,
  ): Promise<OfflineOutboxItem>;
  deleteOfflineOutboxItem(id: number): Promise<boolean>;
  openDockedSlotExternal(slot: string, url: string): Promise<void>;
  agentTelemetrySummary(): Promise<AgentTelemetryRow[]>;
  streamCouncilTurn(
    turnId: string,
    sessionId: string,
    agentId: number,
    roleLens: string,
    prompt: string,
    onEvent: (event: AgentStreamPayload) => void,
  ): Promise<void>;

  // Phase 4.1: Sync Account Auth, TOTP 2FA & Local App Lock
  authGetStatus(): Promise<AuthStatusDto>;
  authRegister(
    serverUrl: string,
    allowLocalHttp: boolean,
    username: string,
    password: string,
    deviceName: string,
    bootstrapToken?: string | null,
    inviteCode?: string | null,
  ): Promise<AuthStatusDto>;
  authLogin(
    serverUrl: string,
    allowLocalHttp: boolean,
    username: string,
    password: string,
    deviceName: string,
  ): Promise<LoginOutcomeDto>;
  authVerifyTotp(challengeId: string, code: string): Promise<AuthStatusDto>;
  authLogout(): Promise<void>;
  authTotpBegin(currentPassword: string): Promise<TotpSetupDto>;
  authTotpConfirm(code: string): Promise<TotpConfirmDto>;
  authTotpDisable(
    currentPassword: string,
    code: string,
    typedConfirmation?: string,
  ): Promise<AuthStatusDto>;
  authListDevices(): Promise<DeviceSessionDto[]>;
  authRevokeDevice(deviceId: string): Promise<AuthStatusDto>;
  authCreateInvite(ttlHours?: number | null): Promise<InviteDto>;
  localLockEnable(passphrase: string, idleTimeoutSecs: number): Promise<AuthStatusDto>;
  localLockChangePassphrase(currentPassphrase: string, newPassphrase: string): Promise<AuthStatusDto>;
  localLockUpdateTimeout(idleTimeoutSecs: number): Promise<AuthStatusDto>;
  localLockDisable(currentPassphrase: string): Promise<AuthStatusDto>;
  localLockLockNow(): Promise<void>;
  localLockUnlock(passphrase: string): Promise<UnlockOutcomeDto>;

  // Phase 4.2: E2EE Multi-Device Sync
  syncGetStatus(): Promise<SyncStatusDto>;
  syncGenerateRecoveryKey(): Promise<RecoveryKeyDto>;
  syncImportRecoveryKey(formattedKey: string): Promise<SyncStatusDto>;
  syncNow(): Promise<SyncStatusDto>;

  // Phase 4.3: First-Run Onboarding
  onboardingGetState(): Promise<OnboardingStateDto>;
  onboardingComplete(): Promise<OnboardingStateDto>;
  onboardingReset(): Promise<OnboardingStateDto>;
}

/**
 * Sealed host-to-glass seam. Every frontend module talks to Tauri (or preview)
 * exclusively through an injected `DeskHost` instance.
 */
export interface DeskHost extends DeskClient {
  readonly isDesktop: boolean;

  subscribe<K extends DeskHostEventName>(
    topic: K,
    handler: (payload: DeskHostEvents[K]) => void,
  ): () => void;

  subscribeReady<K extends DeskHostEventName>(
    topic: K,
    handler: (payload: DeskHostEvents[K]) => void,
  ): Promise<() => void>;

  pickFile(options?: FileDialogOptions): Promise<string | null>;
  pickDirectory(options?: FileDialogOptions): Promise<string | null>;
  saveFile(options?: SaveDialogOptions): Promise<string | null>;
  openExternalUrl(url: string): Promise<boolean>;
  setWindowTheme(theme: "light" | "dark" | null): Promise<void>;

  mcpApprove(proposalId: string): Promise<void>;
  mcpDeny(proposalId: string): Promise<void>;
  mcpListenerError(): Promise<string | null>;
}
