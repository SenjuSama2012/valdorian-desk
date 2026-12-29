export type LaneId = "today" | "week" | "routines";

export type BoardGroup = {
  id: number;
  name: string;
  position: number;
};

export type BoardTemplate = {
  id: number;
  name: string;
  columns: string[];
  created_at: string;
  updated_at: string;
};

export type BoardRecord = {
  id: number;
  name: string;
  group_id: number;
  position: number;
};

export type ColumnAccentToken =
  | "slate"
  | "indigo"
  | "sky"
  | "emerald"
  | "amber"
  | "coral"
  | "violet"
  | "rose";

export type ColumnAccentId = "neutral" | ColumnAccentToken;

export type BoardColumn = {
  id: number;
  board_id: number;
  name: string;
  position: number;
  accent: ColumnAccentToken | null;
};

export type CardDiabloLine = {
  id: number;
  card_id: number;
  role: string;
  content: string;
};

export type CardEventRecord = {
  id: number;
  field: string;
  old_value: string | null;
  new_value: string | null;
  at: string;
};

export type CalendarTurn = {
  role: string;
  content: string;
};

export type UpdateChannel = "stable" | "nightly";

export type UpdateOffer = {
  version: string;
  notes: string | null;
  channel: UpdateChannel;
  is_downgrade: boolean;
};

export type UpdateStatusInfo = {
  version: string;
  default_url: string;
  appimage_path: string | null;
  rollback_available: boolean;
  channel: UpdateChannel;
  stable_url: string;
  nightly_url: string;
  is_prerelease: boolean;
  env_url_override: boolean;
};

export type CrashKind = "rust_panic" | "webkit_process_terminated" | "webkit_crash_loop";

export type CrashReportDto = {
  id: string;
  kind: CrashKind;
  occurredAt: string;
  appVersion: string;
  os: string;
  slot: string | null;
  reason: string | null;
  detail: string;
  isWebkitCrash: boolean;
  promptRecovery: boolean;
};

export type DeskSettings = {
  mcp_port: number;
  netbird_bind_ip: string | null;
};

export type AgentPulse = "idle" | "running" | "blocked" | "needs_review" | "done";

export type BoardAssignee = {
  id: number;
  slug: string;
  display_name: string;
  kind: "person" | "role";
  created_at: string;
  updated_at: string;
};

export type AssigneeOption = {
  slug: string;
  display_name: string;
  kind: "agent" | "person" | "role";
  agent_id: number | null;
  custom_id: number | null;
};

export type PriorityPatch =
  | { mode: "keep" }
  | { mode: "clear" }
  | { mode: "set"; value: number };

export type PriorityShift = {
  id: number;
  priority: number;
};

export type DuplicateBoardOptions = {
  include_active_cards: boolean;
  include_card_assignees_and_dates: boolean;
};

export type BulkAssigneeMode = "add" | "replace" | "clear";

export type BulkCardPatch =
  | { kind: "move_column"; column_id: number }
  | { kind: "set_priority"; priority: number | null }
  | { kind: "update_assignees"; mode: BulkAssigneeMode; assignees: string[] }
  | { kind: "set_completed"; completed: boolean }
  | { kind: "archive" };

export type BulkCardUpdateResult = {
  updated_count: number;
  skipped_count: number;
  cards: BoardCard[];
};

export type BoardCard = {
  id: number;
  column_id: number;
  title: string;
  position: number;
  card_date: string | null;
  at_time: string | null;
  description: string | null;
  card_type: "simple" | "advanced";
  board_id: number;
  board_name: string;
  completed_at: string | null;
  archived_at: string | null;
  lane: string;
  diablo_marked_at: string | null;
  remind_minutes: number | null;
  reminded_at: string | null;
  cadence: "day" | "week" | "month" | null;
  assignee: string | null;
  assignees: string[];
  priority: number | null;
  external_source: string | null;
  external_key: string | null;
  agent_pulse: AgentPulse | null;
  pulse_note: string | null;
  pulse_updated_at: string | null;
  forgejo_ref?: string | null;
  linked_doc_kind?: "draft" | "vault" | null;
  linked_doc_ref?: string | null;
  linked_draft_id?: number | null;
};

export type LinkedBoardCardSummary = {
  card_id: number;
  board_id: number;
  board_name: string;
  column_id: number;
  column_name: string;
  title: string;
  card_date: string | null;
  completed_at: string | null;
  updated_at: string;
};

export type LyceumResearchItemKind = "clipping" | "takeaway" | "citation";

export type LyceumResearchItem = {
  id: number;
  doc_kind: "draft" | "vault";
  doc_ref: string;
  item_kind: LyceumResearchItemKind;
  title: string;
  url: string | null;
  excerpt: string;
  note: string;
  author: string;
  source_meta: string;
  created_at: string;
  updated_at: string;
};

export type LyceumResearchItemInput = {
  doc_kind: "draft" | "vault";
  doc_ref: string;
  item_kind: LyceumResearchItemKind;
  title: string;
  url: string | null;
  excerpt: string;
  note: string;
  author: string;
  source_meta: string;
};

export type LyceumVoiceProfile = {
  id: number;
  name: string;
  audience: string;
  pov: string;
  cadence: string;
  banned_phrases: string;
  sample_excerpt: string;
  created_at: string;
  updated_at: string;
};

export type LyceumVoiceProfileInput = {
  id: number | null;
  name: string;
  audience: string;
  pov: string;
  cadence: string;
  banned_phrases: string;
  sample_excerpt: string;
};

export type LyceumSnippet = {
  id: number;
  trigger: string;
  label: string;
  body: string;
  created_at: string;
  updated_at: string;
};

export type LyceumSnippetInput = {
  id: number | null;
  trigger: string;
  label: string;
  body: string;
};

export type LyceumMarginalia = {
  id: number;
  doc_kind: "draft" | "vault";
  doc_ref: string;
  quote_text: string;
  prefix_context: string;
  suffix_context: string;
  body: string;
  resolved: boolean;
  created_at: string;
  updated_at: string;
};

export type LyceumMarginaliaInput = {
  doc_kind: "draft" | "vault";
  doc_ref: string;
  quote_text: string;
  prefix_context: string;
  suffix_context: string;
  body: string;
};

export type LyceumMarginaliaUpdate = {
  id: number;
  body?: string | null;
  resolved?: boolean | null;
};

export type SavedAssetRef = {
  rel_path: string;
  desk_url: string;
  mime: string;
  byte_len: number;
};

export type EpubChapterInput = {
  title: string;
  xhtml_body: string;
};

export type EpubExportRequest = {
  path: string;
  title: string;
  author: string;
  chapters: EpubChapterInput[];
};

export type CalendarEvent = {
  id: number;
  day: string;
  kind: "note" | "task";
  text: string;
  at_time: string | null;
  duration_minutes?: number | null;
};

export type DraftRecord = {
  id: number;
  title: string;
  body: string;
  folder: string;
  tags: string[];
  updated_at: string;
};

export type DraftSummary = {
  id: number;
  title: string;
  folder: string;
  tags: string[];
  updated_at: string;
  word_count: number;
  excerpt: string;
  review_date: string | null;
};

export type BoardSnapshot = {
  board: BoardRecord;
  group: BoardGroup | null;
  columns: BoardColumn[];
  cards: BoardCard[];
  archived_cards?: BoardCard[];
  cards_truncated: boolean;
  archived_truncated: boolean;
};

export type FocusLineRecord = {
  id: number;
  text: string;
  done: boolean;
  position: number;
  created_at: string;
  updated_at: string;
};

export type FocusSitting = {
  id: number;
  body: string;
  pinned_card_id: number | null;
  updated_at: string;
};

export type ChatThread = {
  id: number;
  title: string;
};

export type ChatLine = {
  id: number;
  thread_id: number;
  role: "user" | "assistant";
  content: string;
};

export type ScopeType = "card" | "board" | "focus" | "draft" | "book" | "calendar" | "home";

export type ReasoningEffort = "low" | "medium" | "high" | "xhigh";

export type AgentSummary = {
  id: number;
  name: string;
  role: string;
  endpoint: string | null;
  port: number | null;
  model: string | null;
  profile: string | null;
  env_path: string | null;
  last_active: string | null;
  hermes_session_id: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  reasoning_effort: ReasoningEffort | null;
  position: number;
};

export type VerifiedHermesProfile = {
  slug: string;
  model: string;
};

export type HermesGatewayProbe = {
  ok: boolean;
  health_ok: boolean;
  endpoint: string;
  latency_ms: number;
  models: string[];
  profiles: string[];
  verified_profiles: VerifiedHermesProfile[];
  error: string | null;
};

export type HermesProfileProbe = {
  ok: boolean;
  slug: string;
  endpoint: string;
  model: string | null;
  error_code: string | null;
  error: string | null;
};

export type PersistedToolCall = {
  id: string;
  name: string;
  status: "running" | "ok" | "error";
  summary: string | null;
  duration_ms: number | null;
};

export type ApprovalRequestPayload = {
  approval_id: string;
  run_id: string;
  agent_name: string;
  host_label: string;
  tool: string;
  risk: string;
  command: string;
  description: string;
  choices: ("once" | "deny")[];
  expires_at_ms: number;
};

export type ApprovalDecisionResult = {
  status: "applied" | "expired";
  choice: "once" | "deny" | "expired";
  message: string | null;
};

export type ActiveTurnSnapshot = {
  turn_id: string;
  target_key: string;
  agent_id: number;
  agent_name: string;
  started_at_ms: number;
  content: string;
  reasoning: string;
  tool_calls: PersistedToolCall[];
  pending_approval: ApprovalRequestPayload | null;
};

export type AgentMessage = {
  id: number;
  agent_id: number;
  role: string;
  content: string;
  created_at: string;
  reasoning?: string | null;
  tool_calls?: PersistedToolCall[];
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  elapsed_ms?: number | null;
  stopped?: boolean;
};

export type RoomSummary = {
  id: number;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
};

export type RoomSeat = {
  room_id: number;
  agent_id: number;
  position: number;
  hermes_session_id: string | null;
  prompt_tokens: number;
  completion_tokens: number;
};

export type RoomMessage = {
  id: number;
  room_id: number;
  role: string;
  speaker: string;
  content: string;
  created_at: string;
  reasoning?: string | null;
  tool_calls?: PersistedToolCall[];
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  elapsed_ms?: number | null;
  stopped?: boolean;
};

export type RoomSayResult = {
  messages: RoomMessage[];
  failed_agent_id: number | null;
  error: string | null;
  stopped: boolean;
};

export type ScopedThread = {
  id: number;
  scope_type: string;
  scope_id: string;
  agent_id: number;
  hermes_session_id: string | null;
  model: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  updated_at: string;
};

export type ScopedMessage = {
  id: number;
  thread_id: number;
  role: string;
  content: string;
  created_at: string;
  reasoning?: string | null;
  tool_calls?: PersistedToolCall[];
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  elapsed_ms?: number | null;
  stopped?: boolean;
};

export type AgentStreamPayload = {
  turn_id: string;
  target_key?: string;
  seq?: number;
  agent_name?: string | null;
  kind: string;
  text: string;
  prompt_tokens: number;
  completion_tokens: number;
  tool_call?: PersistedToolCall | null;
  approval?: ApprovalRequestPayload | null;
  approval_id?: string | null;
  approval_choice?: "once" | "deny" | "expired" | null;
  stopped?: boolean | null;
};

export type BookSourceKind = "manual" | "url" | "pdf" | "epub" | "md";

export type ReaderBook = {
  id: number;
  title: string;
  author: string;
  status: string;
  note_count: number;
  source_kind: BookSourceKind;
  source_path: string;
  source_url: string;
  updated_at: string;
};

export type LibrarySearchResult = {
  books: ReaderBook[];
  notes: ReaderNote[];
  highlights: ReaderHighlight[];
};

export type ReaderNote = {
  id: number;
  book_id: number;
  content: string;
  location: string;
};

export type ReaderHighlight = {
  id: number;
  book_id: number;
  text: string;
  location: string;
};

export type MediaAction = "play-pause" | "pause" | "next" | "previous";

export type MediaPlayerInfo = {
  bus_name: string;
  name: string;
  status: string;
  title: string;
  artist: string;
  length_us?: number | null;
  position_us?: number | null;
  art_url?: string | null;
};

export type MediaStatusSnapshot = {
  supported: boolean;
  active_bus: string | null;
  players: MediaPlayerInfo[];
};

export type SystemVolumeSnapshot = {
  supported: boolean;
  volume: number;
  muted: boolean;
};

export type AudioDeviceInfo = {
  id: number;
  name: string;
  kind: "sink" | "source";
  is_default: boolean;
};

export type AudioDevicesSnapshot = {
  supported: boolean;
  devices: AudioDeviceInfo[];
};

export type DictationStatusDto = {
  detected_tool: string | null;
  candidates_checked: string[];
};

export type AmbientLoopEntry = {
  filename: string;
  label: string;
  sizeBytes: number;
};

export type VaultKind = "standard" | "okf_first_principles";

export type MountedVault = {
  id: string;
  name: string;
  root_path: string;
  read_only: boolean;
  kind?: VaultKind;
};

export type OkfEntrySummary = {
  rel_path: string;
  doc_type: string;
  title: string;
  standing: string | null;
  is_principle: boolean;
  foundation_changed_lantern: boolean;
  status: string | null;
  tags: string[];
  updated_at: string;
};

export type OkfRawExcerpt = {
  rel_path: string;
  title: string;
  origin_uri: string | null;
  excerpt: string;
};

export type OkfHoldingPacket = {
  rel_path: string;
  title: string;
  standing: string | null;
  is_principle: boolean;
  status: string | null;
  holding_body_excerpt: string;
  breaker: string | null;
  foundation: string | null;
  end_vs_instrument: string | null;
  cost_who_pays: string | null;
  impartial_spectator_note: string | null;
  scope_qualifier: string | null;
  primary_locator: string | null;
  revisit_trigger: string | null;
  tensions: string[];
  raw_excerpts: OkfRawExcerpt[];
  truncated: boolean;
};

export type UrlMetadataPreview = {
  final_url: string;
  title: string;
  description: string;
  author: string;
};

export type VaultFileEntry = {
  rel_path: string;
  title: string;
  folder: string;
  mtime_ms: number;
  size_bytes: number;
};

export type VaultNoteContent = {
  rel_path: string;
  title: string;
  body: string;
  mtime_ms: number;
};

export type VaultSearchHit = {
  rel_path: string;
  title: string;
  snippet: string;
  line: number;
};

export type VaultReviewDateEntry = {
  vault_id: string;
  vault_name: string;
  rel_path: string;
  title: string;
  review_date: string;
};

export type ResearchBrowserMode = "embedded" | "window" | "external";
export type BrowserNavAction = "back" | "forward" | "reload";

export type AdlerLevel = "elementary" | "inspectional" | "analytical" | "syntopical";
export type BookGenre = "philosophy" | "practical" | "history" | "science" | "literature" | "general";
export type PyramidTier = "skim" | "one-read" | "inexhaustible";
export type MarkInk = "gold" | "indigo" | "amber" | "emerald";
export type MarkRole = "quote" | "term" | "proposition" | "argument" | "question" | "synthesis";
export type CriticismCriterion = "uninformed" | "misinformed" | "illogical" | "incomplete";
export type CalibreEndpointKey = "primary" | "lan";

export type CalibreConfig = {
  primaryUrl: string;
  lanUrl: string;
  activeEndpoint: CalibreEndpointKey;
};

export type BookXRay = {
  classification: string;
  wholeSummary: string;
  skeletonOutline: string;
};

export type FourQuestionsState = {
  q1Whole: string;
  q2Detail: string;
  q3Truth: string;
  q4Significance: string;
  understoodClaimed: boolean;
  verdict: "" | "agree" | "disagree" | "suspend";
  criteria: CriticismCriterion[];
};

export type BookTerm = {
  id: string;
  term: string;
  meaning: string;
  location: string;
};

export type BookArgument = {
  id: string;
  premise: string;
  conclusion: string;
  location: string;
};

export type ReturnPin = {
  id: string;
  label: string;
  location: string;
  resolved: boolean;
  createdAt: string;
};

export type ReadingSitting = {
  id: string;
  date: string;
  minutes: number;
  recall: string;
  adlerLevel: AdlerLevel;
};

export type MarkMeta = {
  ink: MarkInk;
  role: MarkRole;
  synthesis: string;
  topics: string[];
};

export type AudiobookTrack = {
  index: number;
  title: string;
  relName: string;
  sizeBytes: number;
};

export type AudioBookmark = {
  id: string;
  trackIndex: number;
  positionSeconds: number;
  label: string;
  createdAt: string;
};

export type BookAudiobookState = {
  sourceKind: string;
  sourcePath: string;
  tracks: AudiobookTrack[];
  trackIndex: number;
  positionSeconds: number;
  playbackRate: number;
  audioBookmarks?: AudioBookmark[];
};

export type DetachAudiobookResult = {
  book: BookAdlerState;
  undoToken: string;
};

export type BookAdlerState = {
  pinned: boolean;
  description: string;
  coverDataUrl: string;
  adlerLevel: AdlerLevel;
  genre: BookGenre;
  pyramidTier: PyramidTier;
  lastLocation: string;
  progressPercent: number;
  xray: BookXRay;
  fourQuestions: FourQuestionsState;
  terms: BookTerm[];
  arguments: BookArgument[];
  returnPins: ReturnPin[];
  sittings: ReadingSitting[];
  markMetas: Record<string, MarkMeta>;
  audiobook?: BookAudiobookState | null;
};

export type LibraryAdlerSnapshot = {
  schemaVersion: number;
  calibre: CalibreConfig;
  books: Record<string, BookAdlerState>;
};

export type LibraryExportResult = {
  markdownPath: string;
  jsonPath: string | null;
  bytesWritten: number;
};

// Phase 4: Sync Account Auth, TOTP 2FA, Local App Lock, E2EE Sync & Onboarding
export type AuthStatusDto = {
  signed_in: boolean;
  needs_reauth: boolean;
  server_url: string;
  account_id: string;
  username: string;
  is_owner: boolean;
  totp_enabled: boolean;
  device_id: string;
  device_name: string;
  using_local_http: boolean;
  keychain_available: boolean;
  local_lock_enabled: boolean;
  local_lock_timeout_secs: number;
  is_locked: boolean;
};

export type LoginOutcomeDto =
  | { status: "authenticated"; auth: AuthStatusDto }
  | { status: "mfa_required"; challenge_id: string };

export type TotpSetupDto = {
  otpauth_uri: string;
  secret_base32: string;
  qr_png_base64: string;
};

export type TotpConfirmDto = {
  totp_enabled: boolean;
  backup_codes: string[];
};

export type DeviceSessionDto = {
  id: string;
  device_name: string;
  platform: string;
  created_at: number;
  last_seen_at: number;
  is_current: boolean;
};

export type InviteDto = {
  invite_code: string;
  expires_at: number;
};

export type UnlockOutcomeDto = {
  unlocked: boolean;
  attempts_remaining: number;
  cooldown_secs_remaining: number;
};

export type RecoveryKeyDto = {
  formatted_key: string;
  qr_png_base64: string;
};

export type SyncStatusDto = {
  enabled: boolean;
  key_loaded: boolean;
  server_key_check_initialized: boolean | null;
  syncing: boolean;
  last_synced_at: string | null;
  pending_outbox_count: number;
  last_error: string | null;
  account_bytes: number | null;
  quota_bytes: number | null;
  held_entity_types?: string[];
  held_notice?: string | null;
  quarantined_count?: number;
  quarantined_notice?: string | null;
  deferred_count?: number;
  deferred_notice?: string | null;
};

export type LinuxGraphicsMode = "auto" | "wayland" | "x11" | "software";
export type LinuxEffectiveGraphicsMode = "wayland" | "x11" | "software";

export type LinuxGraphicsModeStatusDto = {
  mode: LinuxGraphicsMode;
  effective_mode: LinuxEffectiveGraphicsMode;
  hybrid_gpu_detected: boolean;
  env_override: string | null;
  restart_required: boolean;
  is_linux: boolean;
};

export type OnboardingStateDto = {
  completed: boolean;
  completed_at: string | null;
  local_hermes_detected: boolean;
};

export type UpdateProgressPayload = {
  stage: string;
  downloaded: number;
  total: number | null;
};

export type FileDialogFilter = {
  name: string;
  extensions: string[];
};

export type FileDialogOptions = {
  title?: string;
  defaultPath?: string;
  filters?: FileDialogFilter[];
};

export type SaveDialogOptions = {
  title?: string;
  defaultPath?: string;
  filters?: FileDialogFilter[];
};

export type DeskStoreNote = {
  domain: string;
  action: string;
  ids: string[];
  at: number;
};

export type DeskMcpProposal = {
  proposalId: string;
  summary: string;
  tool: string;
  actor?: string | null;
  createdAt?: string;
  expiresAt?: string;
};

export type PendingMcpProposal = {
  proposalId: string;
  tool: string;
  summary: string;
  actor: string | null;
  createdAt: string;
  expiresAt: string;
};

export type McpAuditOutcome = "ok" | "pending" | "approved" | "denied" | "stale" | "error";

export type McpAuditEntry = {
  id: number;
  tool_name: string;
  args_json: string;
  outcome: string;
  created_at: string;
  actor: string | null;
};

export type McpAuditLogOptions = {
  limit?: number;
  beforeId?: number | null;
  outcome?: string | null;
  actor?: string | null;
};

export type VaultChangedPayload = {
  vaultId: string;
  changedRelPaths: string[];
  overflow: boolean;
};

export type MasteryRating = 1 | 2 | 3 | 4;

export type MasteryItem = {
  id: number;
  title: string;
  prompt: string;
  referenceAnswer: string;
  sourceRef: string;
  rung: number;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MasteryItemInput = {
  id?: number | null;
  title: string;
  prompt: string;
  referenceAnswer?: string | null;
  sourceRef?: string | null;
  rung?: number | null;
};

export type AgentTelemetryRow = {
  agentId: number;
  turnCount: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  avgElapsedMs: number;
};

export type McpTrustTier = "standard" | "boards_calendar_write" | "read_only";

export type McpAgentTokenInfo = {
  agentId: number;
  tier: McpTrustTier;
  createdAt: string;
};

export type ExternalTokenView = {
  id: string;
  label: string;
  tier: McpTrustTier;
  createdAt: string;
};

export type McpTrustPolicyView = {
  globalTier: McpTrustTier;
  allowVaultRead: boolean;
  agentTokens: McpAgentTokenInfo[];
  externalTokens: ExternalTokenView[];
};

export type CreatedAgentToken = {
  agentId: number;
  tier: McpTrustTier;
  token: string;
};

export type CreatedExternalToken = {
  token: string;
  record: ExternalTokenView;
};

export type ForgejoBadgeConfigView = {
  configured: boolean;
  base_url: string | null;
  allow_local_http: boolean;
};

export type ForgejoRefStatus = {
  forgejo_ref: string;
  number: number;
  title: string;
  state: string;
  is_pr: boolean;
  merged: boolean;
  url: string;
  fetched_at: string;
};

export type OfflineOutboxScopeKind = "agent" | "room" | "scoped";

export type OfflineOutboxStatus = "queued" | "sending" | "failed";

export type OfflineOutboxItem = {
  id: number;
  agent_id: number;
  gateway_origin: string;
  scope_kind: OfflineOutboxScopeKind;
  scope_id: string | null;
  prompt: string;
  created_at: string;
  status: OfflineOutboxStatus;
  last_error: string | null;
};

export type DockedWebviewErrorEvent = {
  slot: string;
  message: string;
};

export type VoxBellCategory = "agent" | "mcp" | "focus" | "sync" | "system";
export type VoxBellSeverity = "info" | "warn" | "error";

export type VoxBellEventPayload = {
  id: string;
  category: VoxBellCategory;
  severity: VoxBellSeverity;
  title: string;
  detail: string;
  jumpRoute?: string;
  createdAt: string;
};

export type TraySettings = {
  close_to_tray: boolean;
  tray_available: boolean;
};

export type DeskHostEvents = {
  "store-changed": DeskStoreNote | null;
  "sync-updated": void;
  "focus-changed": void;
  "agent-stream": AgentStreamPayload;
  "onboarding-updated": void;
  "auth-updated": { locked?: boolean } | undefined;
  "research-url": { url?: string };
  "calibre-url": { url?: string };
  "vault-changed": VaultChangedPayload;
  "mcp-approval-requested": DeskMcpProposal;
  "mcp-listener-error": string | null;
  "update-progress": UpdateProgressPayload;
  "vox-bell": VoxBellEventPayload;
  "webview-crash-loop": { slot: string };
  "docked-webview-error": DockedWebviewErrorEvent;
  "crash-captured": CrashReportDto;
  "minimized-to-tray": void;
  "tray-restored": void;
  "navigate": { path: string };
};

export type DeskHostEventName = keyof DeskHostEvents;
