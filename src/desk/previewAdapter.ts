import { talkDividerContent } from "../talkMidnight";
import type { DeskHost } from "./client";
import { createInProcessBus } from "./eventBus";
import { normalizeSafeHttpUrl } from "./urlGuard";
import type {
  AgentMessage,
  AgentSummary,
  AgentTelemetryRow,
  AssigneeOption,
  AudioBookmark,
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
  ChatLine,
  ChatThread,
  CrashReportDto,
  DraftRecord,
  ExternalTokenView,
  FocusLineRecord,
  FocusSitting,
  ForgejoBadgeConfigView,
  ForgejoRefStatus,
  LaneId,
  MasteryItem,
  McpAgentTokenInfo,
  McpTrustTier,
  MountedVault,
  OfflineOutboxItem,
  OfflineOutboxScopeKind,
  OfflineOutboxStatus,
  ReaderBook,
  ReaderHighlight,
  ReaderNote,
  RoomMessage,
  RoomSeat,
  RoomSummary,
  ScopedMessage,
  ScopedThread,
  UpdateChannel,
  UpdateStatusInfo,
  VaultSearchHit,
} from "./types";

const DIABLO_PREVIEW_ERROR = "Diablo answers in the Focus window.";
const UPDATES_PREVIEW_ERROR = "Updates are only available in the desktop app.";
const PREVIEW_STABLE_URL =
  "https://github.com/SenjuSama2012/valdorian-desk/releases/latest/download/latest.json";
const PREVIEW_NIGHTLY_URL =
  "https://github.com/SenjuSama2012/valdorian-desk/releases/download/nightly/nightly.json";
const NETBIRD_RANGE_ERROR =
  "Mesh VPN bind address must be inside the RFC 6598 range (Tailscale / NetBird).";
const MAX_EXTERNAL_TOKENS = 64;
const MAX_EXTERNAL_LABEL_CHARS = 64;
const MAX_FORGEJO_TOKEN_BYTES = 4096;
const MAX_OFFLINE_OUTBOX_ROWS = 50;
const MAX_OFFLINE_OUTBOX_PROMPT_BYTES = 32 * 1024;
const MAX_OFFLINE_OUTBOX_SCOPE_ID_CHARS = 128;
const MAX_OFFLINE_OUTBOX_ERROR_CHARS = 240;
const DOCKED_SLOT_ALLOWLIST: ReadonlySet<string> = new Set([
  "lyceum-research",
  "library-calibre",
]);

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function validatePreviewExternalLabel(raw: string): string {
  if (hasControlChars(raw)) {
    throw new Error("External token label cannot contain control characters or newlines.");
  }
  const trimmed = raw.trim();
  const len = Array.from(trimmed).length;
  if (len === 0 || len > MAX_EXTERNAL_LABEL_CHARS) {
    throw new Error(
      `External token label must be between 1 and ${MAX_EXTERNAL_LABEL_CHARS} characters.`,
    );
  }
  return trimmed;
}

function isValidForgejoSegment(seg: string): boolean {
  if (
    seg.length === 0 ||
    seg.length > 64 ||
    seg === "." ||
    seg === ".." ||
    seg.startsWith(".") ||
    seg.endsWith(".")
  ) {
    return false;
  }
  return /^[A-Za-z0-9_.-]+$/.test(seg);
}

function validatePreviewForgejoRef(raw: string): string {
  const trimmed = raw.trim();
  const hashIdx = trimmed.indexOf("#");
  if (hashIdx === -1) {
    throw new Error("Forgejo ref must be in the form owner/repo#number.");
  }
  const repoPart = trimmed.slice(0, hashIdx);
  const numPart = trimmed.slice(hashIdx + 1);
  const slashIdx = repoPart.indexOf("/");
  if (slashIdx === -1 || repoPart.indexOf("/", slashIdx + 1) !== -1) {
    throw new Error("Forgejo ref must be in the form owner/repo#number.");
  }
  const owner = repoPart.slice(0, slashIdx);
  const repo = repoPart.slice(slashIdx + 1);
  if (!isValidForgejoSegment(owner) || !isValidForgejoSegment(repo)) {
    throw new Error(
      "Forgejo owner and repo must be 1-64 chars of [A-Za-z0-9_.-] without leading or trailing dots.",
    );
  }
  if (!/^[0-9]+$/.test(numPart)) {
    throw new Error("Forgejo issue/PR number must be digits between 1 and 99999999.");
  }
  const num = Number(numPart);
  if (!Number.isSafeInteger(num) || num < 1 || num > 99_999_999) {
    throw new Error("Forgejo issue/PR number must be between 1 and 99999999.");
  }
  return `${owner}/${repo}#${num}`;
}

function validatePreviewForgejoBaseUrl(raw: string, allowLocalHttp: boolean): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Forgejo base URL is required.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid Forgejo base URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Forgejo base URL must use https:// or http://.");
  }
  if (parsed.protocol === "http:" && !allowLocalHttp) {
    throw new Error(
      "Forgejo base URL must use https:// unless local/mesh HTTP is explicitly enabled.",
    );
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error("Forgejo base URL must not contain credentials.");
  }
  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    throw new Error("Forgejo base URL must not contain query parameters or fragments.");
  }
  if (parsed.hostname.length === 0) {
    throw new Error("Forgejo base URL is missing a host.");
  }
  if (parsed.hostname.endsWith(".")) {
    throw new Error("Trailing-dot hostnames are not allowed.");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function validatePreviewForgejoToken(raw: string): string {
  if (hasControlChars(raw)) {
    throw new Error("Forgejo token must not contain control characters or newlines.");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Forgejo token is required.");
  }
  if (new TextEncoder().encode(trimmed).byteLength > MAX_FORGEJO_TOKEN_BYTES) {
    throw new Error("Forgejo token exceeds maximum allowed length.");
  }
  return trimmed;
}

function normalizePreviewGatewayOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Gateway endpoint is missing.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Gateway endpoint is not a valid URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Gateway endpoint must use http or https.");
  }
  if (parsed.hostname.length === 0 || parsed.origin === "null") {
    throw new Error("Gateway endpoint must include a host.");
  }
  return parsed.origin;
}

function validatePreviewOutboxPrompt(prompt: string): string {
  if (prompt.trim().length === 0) {
    throw new Error("Offline outbox prompt cannot be empty.");
  }
  if (new TextEncoder().encode(prompt).byteLength > MAX_OFFLINE_OUTBOX_PROMPT_BYTES) {
    throw new Error("Offline outbox prompt exceeds 32 KiB limit.");
  }
  return prompt;
}

function validatePreviewOutboxScope(
  scopeKind: OfflineOutboxScopeKind,
  scopeId: string | null,
): { scopeKind: OfflineOutboxScopeKind; scopeId: string | null } {
  if (scopeKind === "agent") {
    if (scopeId !== null) {
      throw new Error("scope_id must be omitted when scope_kind is 'agent'.");
    }
    return { scopeKind: "agent", scopeId: null };
  }
  if (scopeKind === "room" || scopeKind === "scoped") {
    if (scopeId === null) {
      throw new Error(`scope_id is required when scope_kind is '${scopeKind}'.`);
    }
    const trimmed = scopeId.trim();
    if (trimmed.length === 0) {
      throw new Error(`scope_id cannot be empty when scope_kind is '${scopeKind}'.`);
    }
    if (Array.from(trimmed).length > MAX_OFFLINE_OUTBOX_SCOPE_ID_CHARS) {
      throw new Error("scope_id must be 128 characters or fewer.");
    }
    if (hasControlChars(trimmed)) {
      throw new Error("scope_id cannot contain control characters.");
    }
    return { scopeKind, scopeId: trimmed };
  }
  throw new Error("scope_kind must be 'agent', 'room', or 'scoped'.");
}

function validatePreviewDockedExternalUrl(slot: string, rawUrl: string): string {
  if (!DOCKED_SLOT_ALLOWLIST.has(slot)) {
    throw new Error("Unsupported docked webview slot.");
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    throw new Error("URL must not be empty.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed.");
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }
  if (parsed.hostname.length === 0) {
    throw new Error("URL must include a host.");
  }
  return parsed.toString();
}

function previewNetbirdBind(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const text = value.trim();
  if (text.length === 0) {
    return null;
  }
  if (!previewNetbirdCgnat(text)) {
    throw new Error(NETBIRD_RANGE_ERROR);
  }
  return text;
}

function previewNetbirdCgnat(text: string): boolean {
  const parts = text.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^[0-9]{1,3}$/.test(part) || (part.length > 1 && part.startsWith("0"))) {
      return false;
    }
    const octet = Number(part);
    if (octet > 255) {
      return false;
    }
    octets.push(octet);
  }
  const first = octets[0];
  const second = octets[1];
  if (first === undefined || second === undefined) {
    return false;
  }
  return first === 100 && second >= 64 && second <= 127;
}

function laneColumn(lane: LaneId): number {
  return lane === "week" ? 2 : lane === "routines" ? 3 : 1;
}

function advancePreviewDate(day: string, cadence: string): string {
  const date = new Date(`${day}T00:00:00`);
  if (cadence === "week") {
    date.setDate(date.getDate() + 7);
  } else if (cadence === "month") {
    date.setMonth(date.getMonth() + 1);
  } else {
    date.setDate(date.getDate() + 1);
  }
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const nextDay = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${nextDay}`;
}

export function createPreviewDeskClient(): DeskHost {
  const bus = createInProcessBus();
  let masteryItems: MasteryItem[] = [];
  let nextMasteryId = 1;
  let mcpGlobalTier: McpTrustTier = "standard";
  let mcpAgentTokens: McpAgentTokenInfo[] = [];
  let mcpExternalTokens: ExternalTokenView[] = [];
  let nextExternalTokenSeq = 1;
  let previewForgejoConfig: { baseUrl: string; token: string; allowLocalHttp: boolean } | null =
    null;
  let previewOfflineOutbox: OfflineOutboxItem[] = [];
  let nextOutboxId = 1;
  let detachedAudiobookUndo: { token: string; bookId: number; audiobook: BookAudiobookState } | null = null;
  const emitStoreChanged = (domain: string, action: string, ids: readonly (string | number)[] = []) => {
    bus.emit("store-changed", {
      domain,
      action,
      ids: ids.map(String),
      at: Date.now(),
    });
  };
  let mcpPort = 14210;
  let netbirdBindIp: string | null = null;
  let diagLogs: string[] = [];
  let previewLinuxCompatMode = false;
  let previewUpdateChannel: UpdateChannel = "stable";
  let previewPendingCrashReport: CrashReportDto | null = null;
  let previewOnboardingCompleted = true;
  let previewCalibreConfig: CalibreConfig = {
    primaryUrl: "",
    lanUrl: "",
    activeEndpoint: "primary",
  };
  const previewAdlerBooks: Record<string, BookAdlerState> = {};
  let groups: BoardGroup[] = [{ id: 1, name: "General", position: 0 }];
  let nextGroupId = 2;
  let boards: BoardRecord[] = [{ id: 1, name: "Board", group_id: 1, position: 0 }];
  let columns: BoardColumn[] = [
    { id: 1, board_id: 1, name: "Today", position: 0 },
    { id: 2, board_id: 1, name: "Week", position: 1 },
    { id: 3, board_id: 1, name: "Routines", position: 2 },
  ];
  let nextBoardId = 2;
  let nextColumnId = 4;
  let nextTemplateId = 1;
  let boardTemplates: BoardTemplate[] = [];
  let nextAssigneeId = 1;
  let boardAssignees: BoardAssignee[] = [];
  let cards: BoardCard[] = [];
  let drafts: DraftRecord[] = [];
  let focusLines: FocusLineRecord[] = [];
  let nextFocusLineId = 1;
  let nextVaultId = 1;
  let vaultClockMs = 1_700_000_000_000;
  const vaults = new Map<
    string,
    {
      meta: MountedVault;
      files: Map<string, { body: string; mtimeMs: number }>;
    }
  >();

  const nextVaultMtimeMs = (): number => {
    vaultClockMs += 1;
    return vaultClockMs;
  };

  const normalizeVaultRelPath = (raw: string): string => {
    const trimmed = raw.trim().replace(/\\/g, "/");
    if (trimmed.length === 0 || trimmed.startsWith("/") || trimmed.includes("\0")) {
      throw new Error("Invalid vault path.");
    }
    const parts = trimmed.split("/").filter((part) => part.length > 0);
    if (parts.length === 0 || parts.some((part) => part === "." || part === "..")) {
      throw new Error("Path traversal is not allowed in vault paths.");
    }
    return parts.join("/");
  };

  const vaultFileTitle = (relPath: string): string => {
    const slash = relPath.lastIndexOf("/");
    const base = slash >= 0 ? relPath.slice(slash + 1) : relPath;
    return base.replace(/\.md$/i, "");
  };

  const vaultFileFolder = (relPath: string): string => {
    const slash = relPath.lastIndexOf("/");
    return slash >= 0 ? relPath.slice(0, slash) : "";
  };
  let sitting: FocusSitting = {
    id: 1,
    body: "",
    pinned_card_id: null,
    updated_at: "2026-12-08T00:00:00.000Z",
  };
  let events: CalendarEvent[] = [];
  let readerBooks: ReaderBook[] = [
    {
      id: 1,
      title: "How to Read a Book",
      author: "Mortimer J. Adler",
      status: "reading",
      note_count: 0,
      source_kind: "manual",
      source_path: "",
      source_url: "",
      updated_at: "2026-12-08T00:00:00.000Z",
    },
  ];
  let readerNotes: ReaderNote[] = [];
  let readerMarks: ReaderHighlight[] = [];
  let nextNoteId = 1;
  let nextMarkId = 1;
  let nextBookId = 2;
  let chatThreads: ChatThread[] = [];
  let chatLines: ChatLine[] = [];
  let nextCardId = 1;
  let nextDraftId = 1;
  let nextEventId = 1;
  let nextChatThreadId = 1;
  const scopeTypes = ["card", "board", "focus", "draft", "book", "calendar", "home"];
  let agents: AgentSummary[] = [
    {
      id: 1,
      name: "Diablo",
      role: "calendar",
      endpoint: "http://127.0.0.1:8642/p/diablo/v1",
      port: 8642,
      model: "hermes-agent",
      profile: "diablo",
      env_path: null,
      last_active: null,
      hermes_session_id: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      reasoning_effort: null,
      position: 1,
    },
    {
      id: 2,
      name: "Frey",
      role: "agent",
      endpoint: "http://127.0.0.1:8642/p/frey/v1",
      port: 8642,
      model: null,
      profile: "frey",
      env_path: null,
      last_active: null,
      hermes_session_id: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      reasoning_effort: null,
      position: 2,
    },
    {
      id: 3,
      name: "Gabiru",
      role: "code",
      endpoint: "http://127.0.0.1:8642/v1",
      port: 8642,
      model: null,
      profile: "gabiru",
      env_path: null,
      last_active: null,
      hermes_session_id: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      reasoning_effort: null,
      position: 3,
    },
  ];
  let nextAgentId = 4;
  let rooms: RoomSummary[] = [];
  let nextRoomId = 1;
  let seats: RoomSeat[] = [];
  let roomLines: RoomMessage[] = [];
  let nextRoomLineId = 1;
  let agentLines: AgentMessage[] = [];
  let nextAgentLineId = 1;
  let threads: ScopedThread[] = [];
  let nextThreadId = 1;
  let scopedLines: ScopedMessage[] = [];
  let nextScopedLineId = 1;
  const roomLocks = new Set<number>();
  const cancelledTurns = new Set<string>();

  function nowStamp(): string {
    return new Date().toISOString();
  }

  function notePreviewDivider(
    threadId: number,
    midnight: { optIn: boolean; offsetEastSeconds: number } | undefined,
  ): void {
    const thread = threads.find((item) => item.id === threadId);
    if (!thread) {
      return;
    }
    const existing = scopedLines.filter((line) => line.thread_id === threadId);
    const today = talkDividerContent(
      existing.map((line) => ({
        role: line.role,
        content: line.content,
        createdAt: line.created_at,
      })),
      thread.scope_type,
      midnight?.optIn ?? false,
      Math.floor(Date.now() / 1000),
      midnight?.offsetEastSeconds ?? 0,
    );
    if (today === null) {
      return;
    }
    scopedLines = [
      ...scopedLines,
      {
        id: nextScopedLineId,
        thread_id: threadId,
        role: "system",
        content: today,
        created_at: nowStamp(),
      },
    ];
    nextScopedLineId += 1;
  }

  function requireHost(endpoint: string): string {
    const trimmed = endpoint.trim();
    if (!trimmed.includes(":8642")) {
      throw new Error("Endpoint must include port 8642.");
    }
    return trimmed;
  }

  function requireAgent(agentId: number): AgentSummary {
    const agent = agents.find((item) => item.id === agentId);
    if (!agent) {
      throw new Error(`No agent with id ${agentId}`);
    }
    return agent;
  }

  function roomThreadSync(roomId: number): RoomMessage[] {
    return roomLines
      .filter((line) => line.room_id === roomId)
      .sort((left, right) => left.id - right.id)
      .map((line) => ({ ...line }));
  }

  function seatsInOrder(roomId: number): RoomSeat[] {
    return seats
      .filter((seat) => seat.room_id === roomId)
      .sort((left, right) => left.position - right.position || left.agent_id - right.agent_id)
      .map((seat) => ({ ...seat }));
  }

  function listGroupsSync(): BoardGroup[] {
    return [...groups].sort((left, right) => left.position - right.position || left.id - right.id);
  }

  function listBoardsSync(): BoardRecord[] {
    const order = new Map(listGroupsSync().map((group, index) => [group.id, index]));
    return boards
      .map((board) => ({ ...board }))
      .sort((left, right) => {
        const leftGroup = order.get(left.group_id) ?? 0;
        const rightGroup = order.get(right.group_id) ?? 0;
        return leftGroup - rightGroup || left.position - right.position || left.id - right.id;
      });
  }

  function listColumnsSync(boardId: number): BoardColumn[] {
    return columns
      .filter((column) => column.board_id === boardId)
      .sort((left, right) => left.position - right.position || left.id - right.id)
      .map((column) => ({ ...column }));
  }

  function listBoardCardsSync(boardId = 1): BoardCard[] {
    return cards
      .filter((card) => card.board_id === boardId && card.archived_at === null)
      .map((card) => ({ ...card }));
  }

  function listArchivedSync(boardId = 1): BoardCard[] {
    return cards
      .filter((card) => card.board_id === boardId && card.archived_at !== null)
      .map((card) => ({ ...card }));
  }

  function moveCardSync(id: number, columnId: number, index: number | null): BoardCard[] {
    const card = cards.find((item) => item.id === id);
    if (!card) {
      return listBoardCardsSync(1);
    }
    const column = columns.find((item) => item.id === columnId);
    if (!column || column.board_id !== card.board_id) {
      return listBoardCardsSync(card.board_id);
    }
    if (card.column_id === columnId && index === null) {
      return listBoardCardsSync(card.board_id);
    }
    const others = cards
      .filter((item) => item.column_id === columnId && item.id !== id)
      .sort((left, right) => left.position - right.position || left.id - right.id);
    const placed: BoardCard[] = [];
    let inserted = index === null;
    let seen = 0;
    for (const item of others) {
      if (index !== null && !inserted && item.archived_at === null && seen === index) {
        placed.push({ ...card, column_id: columnId, lane: column.name });
        inserted = true;
      }
      if (item.archived_at === null) {
        seen += 1;
      }
      placed.push(item);
    }
    if (!inserted) {
      placed.push({ ...card, column_id: columnId, lane: column.name });
    }
    const placedIds = new Set(placed.map((item) => item.id));
    const rest = cards.filter((item) => item.id !== id && !placedIds.has(item.id));
    cards = [...rest, ...placed.map((item, position) => ({ ...item, position }))];
    return listBoardCardsSync(card.board_id);
  }

  function normalizePreviewAssigneeKey(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new Error("Assignee key cannot be empty.");
    }
    const slug = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^[-_]+|[-_]+$/g, "");
    if (slug.length === 0 || slug.length > 64) {
      throw new Error("Assignee key must contain at least one letter or digit.");
    }
    return slug;
  }

  function normalizePreviewAssignees(raw: readonly string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const slug = normalizePreviewAssigneeKey(item);
      if (!seen.has(slug)) {
        if (out.length >= 5) {
          throw new Error("A card can have at most 5 assignees.");
        }
        seen.add(slug);
        out.push(slug);
      }
    }
    return out;
  }

  function setAssigneesSync(id: number, raw: readonly string[]): BoardCard[] {
    const clean = normalizePreviewAssignees(raw);
    const card = cards.find((item) => item.id === id);
    cards = cards.map((item) =>
      item.id === id
        ? { ...item, assignee: clean[0] ?? null, assignees: clean }
        : item,
    );
    return listBoardCardsSync(card?.board_id ?? 1);
  }

  function setAssigneeSync(id: number, assignee: BoardCard["assignee"]): BoardCard[] {
    const list = assignee && assignee.trim().length > 0 ? [assignee] : [];
    return setAssigneesSync(id, list);
  }

  function listBooksSync(): ReaderBook[] {
    return readerBooks.map((book) => ({ ...book }));
  }

  function listNotesSync(bookId: number): ReaderNote[] {
    return readerNotes.filter((note) => note.book_id === bookId).map((note) => ({ ...note }));
  }

  function listHighlightsSync(bookId: number): ReaderHighlight[] {
    return readerMarks.filter((mark) => mark.book_id === bookId).map((mark) => ({ ...mark }));
  }

  let previewCloseToTray = true;

  function listEventsSync(): CalendarEvent[] {
    return events.map((event) => ({ ...event }));
  }

  function listChatLinesSync(threadId: number): ChatLine[] {
    return chatLines.filter((line) => line.thread_id === threadId).map((line) => ({ ...line }));
  }

  return {
    isDesktop: false,
    subscribe: bus.subscribe,
    subscribeReady: async (topic, handler) => bus.subscribe(topic, handler),
    pickFile: async () => null,
    pickDirectory: async () => null,
    saveFile: async () => null,
    openExternalUrl: async (url) => {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        return false;
      }
      if (typeof window !== "undefined") {
        window.open(canonical, "_blank", "noopener,noreferrer");
      }
      return true;
    },
    setWindowTheme: async () => undefined,
    mcpApprove: async () => undefined,
    mcpDeny: async () => undefined,
    mcpListenerError: async () => null,

    async listBoardGroups() {
      return listGroupsSync();
    },

    async createBoardGroup(name) {
      const group = { id: nextGroupId, name, position: groups.length };
      nextGroupId += 1;
      groups = [...groups, group];
      return group;
    },

    async renameBoardGroup(id, name) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("A group needs a name.");
      }
      const group = groups.find((item) => item.id === id);
      if (!group) {
        throw new Error(`No group with id ${id}`);
      }
      groups = groups.map((item) => (item.id === id ? { ...item, name: trimmed } : item));
      return { ...group, name: trimmed };
    },

    async deleteBoardGroup(id) {
      const home = groups.find((group) => group.name === "General") ?? groups[0];
      if (!home || home.id === id) {
        throw new Error("General stays so boards have a home.");
      }
      if (!groups.some((group) => group.id === id)) {
        throw new Error(`No group with id ${id}`);
      }
      const leaving = boards
        .filter((board) => board.group_id === id)
        .sort((left, right) => left.position - right.position || left.id - right.id);
      const start =
        boards
          .filter((board) => board.group_id === home.id)
          .reduce((max, board) => Math.max(max, board.position), -1) + 1;
      const moved = new Map(
        leaving.map((board, index) => [
          board.id,
          { ...board, group_id: home.id, position: start + index },
        ]),
      );
      boards = boards.map((board) => moved.get(board.id) ?? board);
      groups = groups.filter((group) => group.id !== id);
      return listGroupsSync();
    },

    async moveBoardGroup(id, index) {
      const ordered = listGroupsSync();
      const currentIdx = ordered.findIndex((g) => g.id === id);
      if (currentIdx < 0) {
        throw new Error("That board group does not exist.");
      }
      const [moved] = ordered.splice(currentIdx, 1);
      const slot = Math.max(0, Math.min(index, ordered.length));
      ordered.splice(slot, 0, moved);
      groups = ordered.map((g, position) => ({ ...g, position }));
      return listGroupsSync();
    },

    async listBoardTemplates() {
      return [...boardTemplates].sort(
        (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
      );
    },

    async createBoardTemplate(name, columnNames) {
      const cleanName = name.trim();
      if (cleanName.length === 0 || cleanName.length > 80) {
        throw new Error("Template name must be between 1 and 80 characters.");
      }
      if (columnNames.length > 20) {
        throw new Error("A board template can hold at most 20 columns.");
      }
      const seen = new Set<string>();
      const cleanColumns: string[] = [];
      for (const raw of columnNames) {
        const trimmed = raw.trim();
        if (trimmed.length === 0 || trimmed.length > 60) {
          throw new Error("Column names must be between 1 and 60 characters.");
        }
        const key = trimmed.toLowerCase();
        if (seen.has(key)) {
          throw new Error("Column names in a template must be unique.");
        }
        seen.add(key);
        cleanColumns.push(trimmed);
      }
      const now = new Date().toISOString();
      const created: BoardTemplate = {
        id: nextTemplateId,
        name: cleanName,
        columns: cleanColumns,
        created_at: now,
        updated_at: now,
      };
      nextTemplateId += 1;
      boardTemplates = [...boardTemplates, created];
      return created;
    },

    async deleteBoardTemplate(id) {
      boardTemplates = boardTemplates.filter((item) => item.id !== id);
      return [...boardTemplates].sort(
        (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
      );
    },

    async listBoards() {
      return listBoardsSync();
    },

    async createBoard(name, groupId) {
      const groupIdChosen = groupId ?? groups[0]?.id ?? 1;
      const boardPosition = boards.filter((item) => item.group_id === groupIdChosen).length;
      const board = { id: nextBoardId, name, group_id: groupIdChosen, position: boardPosition };
      nextBoardId += 1;
      boards = [...boards, board];
      const names = ["Today", "Week", "Routines"];
      names.forEach((columnName, position) => {
        columns = [
          ...columns,
          { id: nextColumnId, board_id: board.id, name: columnName, position },
        ];
        nextColumnId += 1;
      });
      return board;
    },

    async createBoardWithColumns(name, groupId, columnNames) {
      const cleanName = name.trim();
      if (cleanName.length === 0) {
        throw new Error("A board needs a name.");
      }
      const groupIdChosen = groupId ?? groups[0]?.id ?? 1;
      if (!groups.some((g) => g.id === groupIdChosen)) {
        throw new Error("That board group does not exist.");
      }
      const boardPosition = boards.filter((item) => item.group_id === groupIdChosen).length;
      const board = { id: nextBoardId, name: cleanName, group_id: groupIdChosen, position: boardPosition };
      nextBoardId += 1;
      boards = [...boards, board];
      columnNames.forEach((columnName, position) => {
        columns = [
          ...columns,
          { id: nextColumnId, board_id: board.id, name: columnName.trim(), position },
        ];
        nextColumnId += 1;
      });
      return board;
    },

    async listBoardAssignees() {
      return [...boardAssignees].sort(
        (a, b) => a.display_name.localeCompare(b.display_name) || a.id - b.id,
      );
    },

    async listAssigneeRoster() {
      const seen = new Set<string>();
      const roster: AssigneeOption[] = [];
      for (const agent of agents) {
        const source =
          agent.profile && agent.profile.trim().length > 0 ? agent.profile.trim() : agent.name;
        try {
          const slug = normalizePreviewAssigneeKey(source);
          if (!seen.has(slug)) {
            seen.add(slug);
            roster.push({
              slug,
              display_name: agent.name,
              kind: "agent",
              agent_id: agent.id,
              custom_id: null,
            });
          }
        } catch {
          // Skip unsluggable agent names
        }
      }
      for (const custom of [...boardAssignees].sort((a, b) => a.id - b.id)) {
        if (!seen.has(custom.slug)) {
          seen.add(custom.slug);
          roster.push({
            slug: custom.slug,
            display_name: custom.display_name,
            kind: custom.kind,
            agent_id: null,
            custom_id: custom.id,
          });
        }
      }
      return roster;
    },

    async createBoardAssignee(displayName, kind) {
      const cleanName = displayName.trim();
      if (cleanName.length === 0 || cleanName.length > 64) {
        throw new Error("Assignee name must be 1 to 64 characters.");
      }
      const cleanKind: "person" | "role" = kind === "role" ? "role" : "person";
      const slug = normalizePreviewAssigneeKey(cleanName);
      if (boardAssignees.some((a) => a.slug === slug)) {
        throw new Error("An assignee with that slug already exists.");
      }
      if (boardAssignees.length >= 100) {
        throw new Error("You can save at most 100 custom assignees.");
      }
      const now = new Date().toISOString();
      const created: BoardAssignee = {
        id: nextAssigneeId,
        slug,
        display_name: cleanName,
        kind: cleanKind,
        created_at: now,
        updated_at: now,
      };
      nextAssigneeId += 1;
      boardAssignees = [...boardAssignees, created];
      return { ...created };
    },

    async deleteBoardAssignee(id) {
      boardAssignees = boardAssignees.filter((a) => a.id !== id);
      return [...boardAssignees];
    },

    async renameBoard(id, name) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("A board needs a name.");
      }
      const board = boards.find((item) => item.id === id);
      if (!board) {
        throw new Error(`No board with id ${id}`);
      }
      boards = boards.map((item) => (item.id === id ? { ...item, name: trimmed } : item));
      cards = cards.map((card) => (card.board_id === id ? { ...card, board_name: trimmed } : card));
      return { ...board, name: trimmed };
    },

    async copyBoard(id, groupId) {
      const source = boards.find((item) => item.id === id);
      if (!source || !groups.some((group) => group.id === groupId)) {
        throw new Error("That board could not be copied.");
      }
      const position = boards.filter((item) => item.group_id === groupId).length;
      const board = { id: nextBoardId, name: source.name, group_id: groupId, position };
      nextBoardId += 1;
      boards = [...boards, board];
      const columnIds = new Map<number, number>();
      for (const column of columns.filter((item) => item.board_id === id)) {
        const copy = {
          id: nextColumnId,
          board_id: board.id,
          name: column.name,
          position: column.position,
        };
        nextColumnId += 1;
        columnIds.set(column.id, copy.id);
        columns = [...columns, copy];
      }
      for (const card of cards.filter((item) => item.board_id === id)) {
        const columnId = columnIds.get(card.column_id);
        if (columnId === undefined) {
          continue;
        }
        cards = [
          ...cards,
          {
            ...card,
            id: nextCardId,
            column_id: columnId,
            board_id: board.id,
            board_name: board.name,
            assignees: [...card.assignees],
            external_source: null,
            external_key: null,
            agent_pulse: null,
            pulse_note: null,
            pulse_updated_at: null,
          },
        ];
        nextCardId += 1;
      }
      return board;
    },

    async moveBoard(id, groupId, index) {
      const board = boards.find((item) => item.id === id);
      if (!board || !groups.some((group) => group.id === groupId)) {
        return listBoardsSync();
      }
      const oldGroup = board.group_id;
      const target = boards
        .filter((item) => item.group_id === groupId && item.id !== id)
        .sort((left, right) => left.position - right.position || left.id - right.id);
      const slot = Math.max(0, Math.min(index, target.length));
      target.splice(slot, 0, { ...board, group_id: groupId });
      const placed = new Map(target.map((item, position) => [item.id, { ...item, position }]));
      boards = boards
        .filter((item) => item.id !== id && item.group_id !== groupId)
        .concat([...placed.values()]);
      if (oldGroup !== groupId) {
        const left = boards
          .filter((item) => item.group_id === oldGroup)
          .sort((a, b) => a.position - b.position || a.id - b.id)
          .map((item, position) => ({ ...item, position }));
        const others = boards.filter((item) => item.group_id !== oldGroup);
        boards = [...others, ...left];
      }
      return listBoardsSync();
    },

    async deleteBoard(id) {
      boards = boards.filter((board) => board.id !== id);
      columns = columns.filter((column) => column.board_id !== id);
      cards = cards.filter((card) => card.board_id !== id);
      return listBoardsSync();
    },

    async listColumns(boardId) {
      return listColumnsSync(boardId);
    },

    async createColumn(boardId, name) {
      const position = columns.filter((column) => column.board_id === boardId).length;
      columns = [...columns, { id: nextColumnId, board_id: boardId, name, position }];
      nextColumnId += 1;
      return listColumnsSync(boardId);
    },

    async renameColumn(id, name) {
      const column = columns.find((item) => item.id === id);
      columns = columns.map((item) => (item.id === id ? { ...item, name } : item));
      return listColumnsSync(column?.board_id ?? 0);
    },

    async deleteColumn(id) {
      const column = columns.find((item) => item.id === id);
      if (!column) {
        return listColumnsSync(1);
      }
      if (cards.some((card) => card.column_id === id)) {
        throw new Error("Move the cards off this column first.");
      }
      const total = columns.filter((item) => item.board_id === column.board_id).length;
      if (total <= 1) {
        throw new Error("A board keeps at least one column.");
      }
      columns = columns.filter((item) => item.id !== id);
      return listColumnsSync(column.board_id);
    },

    async moveColumn(id, index) {
      const column = columns.find((item) => item.id === id);
      if (!column) {
        return listColumnsSync(1);
      }
      const ordered = columns
        .filter((item) => item.board_id === column.board_id && item.id !== id)
        .sort((left, right) => left.position - right.position || left.id - right.id);
      const slot = Math.max(0, Math.min(index, ordered.length));
      ordered.splice(slot, 0, column);
      columns = columns.map((item) => {
        if (item.board_id !== column.board_id) {
          return item;
        }
        const position = ordered.findIndex((entry) => entry.id === item.id);
        return { ...item, position };
      });
      return listColumnsSync(column.board_id);
    },

    async listBoardCards(boardId) {
      return listBoardCardsSync(boardId);
    },

    async listArchivedBoardCards(boardId) {
      return listArchivedSync(boardId);
    },

    async addBoardCard(boardId, columnId, title) {
      const board = boards.find((item) => item.id === boardId);
      const position = cards.filter((card) => card.column_id === columnId).length + 1;
      cards = [
        ...cards,
        {
          id: nextCardId,
          column_id: columnId,
          title,
          position,
          card_date: null,
          at_time: null,
          description: null,
          card_type: "simple",
          board_id: boardId,
          board_name: board?.name ?? "Board",
          completed_at: null,
          archived_at: null,
          lane: columns.find((item) => item.id === columnId)?.name ?? "Today",
          diablo_marked_at: null,
          remind_minutes: null,
          reminded_at: null,
          cadence: null,
          assignee: null,
          assignees: [],
          priority: null,
          external_source: null,
          external_key: null,
          agent_pulse: null,
          pulse_note: null,
          pulse_updated_at: null,
        },
      ];
      nextCardId += 1;
      return listBoardCardsSync(boardId);
    },

    async addBoardCardWithDetails(boardId, columnId, title, description, priority, assignees) {
      const cleanTitle = title.trim();
      if (cleanTitle.length === 0) {
        throw new Error("A card needs a title.");
      }
      if (priority !== null && (priority < 1 || priority > 99)) {
        throw new Error("Priority must be between 1 and 99.");
      }
      const cleanAssignees = assignees ? normalizePreviewAssignees(assignees) : [];
      const board = boards.find((item) => item.id === boardId);
      const col = columns.find((item) => item.id === columnId);
      cards = cards.map((card) =>
        card.column_id === columnId && card.archived_at === null
          ? { ...card, position: card.position + 1 }
          : card,
      );
      const cleanDesc = description && description.trim().length > 0 ? description.trim() : null;
      cards = [
        ...cards,
        {
          id: nextCardId,
          column_id: columnId,
          title: cleanTitle,
          position: 0,
          card_date: null,
          at_time: null,
          description: cleanDesc,
          card_type: "simple",
          board_id: boardId,
          board_name: board?.name ?? "Board",
          completed_at: null,
          archived_at: null,
          lane: col?.name ?? "Today",
          diablo_marked_at: null,
          remind_minutes: null,
          reminded_at: null,
          cadence: null,
          assignee: cleanAssignees[0] ?? null,
          assignees: cleanAssignees,
          priority,
          external_source: null,
          external_key: null,
          agent_pulse: null,
          pulse_note: null,
          pulse_updated_at: null,
        },
      ];
      nextCardId += 1;
      return listBoardCardsSync(boardId);
    },

    async updateBoardCard(id, title) {
      const trimmed = title.trim();
      if (trimmed.length === 0) {
        throw new Error("A card needs a title.");
      }
      const card = cards.find((item) => item.id === id);
      if (!card) {
        return listBoardCardsSync(1);
      }
      cards = cards.map((item) => (item.id === id ? { ...item, title: trimmed } : item));
      return listBoardCardsSync(card.board_id);
    },

    async moveBoardCard(cardId, columnId, position) {
      return moveCardSync(cardId, columnId, position);
    },

    async moveBoardCardToBoard(cardId, targetBoardId, targetColumnId) {
      const card = cards.find((item) => item.id === cardId && item.archived_at === null);
      if (!card) {
        throw new Error(`No active card with id ${cardId}`);
      }
      const targetBoard = boards.find((item) => item.id === targetBoardId);
      if (!targetBoard) {
        throw new Error(`No board with id ${targetBoardId}`);
      }
      const targetColumn = columns.find(
        (item) => item.id === targetColumnId && item.board_id === targetBoardId,
      );
      if (!targetColumn) {
        throw new Error(`No column with id ${targetColumnId} on board ${targetBoardId}`);
      }
      const movedCard: BoardCard = {
        ...card,
        board_id: targetBoardId,
        board_name: targetBoard.name,
        column_id: targetColumnId,
        lane: targetColumn.name,
        position: 0,
      };
      cards = cards.map((item) => {
        if (item.id === cardId) {
          return movedCard;
        }
        if (item.column_id === targetColumnId) {
          return { ...item, position: item.position + 1 };
        }
        return item;
      });
      return { ...movedCard };
    },

    async placeBoardCard(id, columnId, index, assignee) {
      moveCardSync(id, columnId, index);
      return setAssigneeSync(id, assignee);
    },

    async setBoardCardAssignees(id, assignees) {
      return setAssigneesSync(id, assignees);
    },

    async addBoardCardAssignee(id, assignee) {
      const card = cards.find((item) => item.id === id);
      const slug = normalizePreviewAssigneeKey(assignee);
      if (!card || card.assignees.includes(slug)) {
        return listBoardCardsSync(card?.board_id ?? 1);
      }
      return setAssigneesSync(id, [...card.assignees, slug]);
    },

    async removeBoardCardAssignee(id, assignee) {
      const card = cards.find((item) => item.id === id);
      const slug = normalizePreviewAssigneeKey(assignee);
      if (!card) {
        return listBoardCardsSync(1);
      }
      return setAssigneesSync(
        id,
        card.assignees.filter((item) => item !== slug),
      );
    },

    async placeBoardCardWithAssignees(
      id,
      columnId,
      index,
      assignees,
      priority,
      shiftedPriorities,
    ) {
      const card = cards.find((item) => item.id === id);
      if (!card) {
        throw new Error(`No card with id ${id}`);
      }
      moveCardSync(id, columnId, index);
      setAssigneesSync(id, assignees);
      const shiftMap = new Map<number, number>();
      for (const shift of shiftedPriorities) {
        if (shift.priority >= 1 && shift.priority <= 99) {
          shiftMap.set(shift.id, shift.priority);
        }
      }
      cards = cards.map((item) => {
        if (item.id === id) {
          if (priority.mode === "clear") {
            return { ...item, priority: null };
          }
          if (priority.mode === "set") {
            return { ...item, priority: priority.value };
          }
          return item;
        }
        const shifted = shiftMap.get(item.id);
        return shifted !== undefined ? { ...item, priority: shifted } : item;
      });
      return listBoardCardsSync(card.board_id);
    },

    async listAssignedCards(assignee, boardId, includeCompleted) {
      const slug = normalizePreviewAssigneeKey(assignee);
      return cards
        .filter((card) => {
          if (card.archived_at !== null) {
            return false;
          }
          if (boardId !== undefined && boardId !== null && card.board_id !== boardId) {
            return false;
          }
          if (!includeCompleted && card.completed_at !== null) {
            return false;
          }
          return card.assignees.includes(slug);
        })
        .slice(0, 200);
    },

    async deleteBoardCard(id) {
      const card = cards.find((item) => item.id === id);
      if (card && card.archived_at !== null) {
        cards = cards.filter((item) => item.id !== id);
      }
      return listArchivedSync(card?.board_id ?? 1);
    },

    async setBoardCardDate(id, day) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => (item.id === id ? { ...item, card_date: day } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardTime(id, at) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => (item.id === id ? { ...item, at_time: at } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardDescription(id, description) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => (item.id === id ? { ...item, description } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardType(id, cardType) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => (item.id === id ? { ...item, card_type: cardType } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardCompleted(id, completed) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => {
        if (item.id !== id) {
          return item;
        }
        if (completed && item.cadence && item.card_date) {
          return {
            ...item,
            card_date: advancePreviewDate(item.card_date, item.cadence),
            completed_at: null,
            reminded_at: null,
          };
        }
        if (completed) {
          return { ...item, completed_at: item.completed_at ?? new Date().toISOString() };
        }
        return { ...item, completed_at: null };
      });
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardCadence(id, cadence) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => (item.id === id ? { ...item, cadence } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardAssignee(id, assignee) {
      return setAssigneeSync(id, assignee);
    },

    async setBoardCardPriority(id, priority) {
      const card = cards.find((item) => item.id === id);
      const next = priority !== null && priority >= 1 && priority <= 99 ? priority : null;
      cards = cards.map((item) => (item.id === id ? { ...item, priority: next } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardForgejoRef(cardId, forgejoRef) {
      const existing = cards.find((item) => item.id === cardId);
      if (!existing) {
        throw new Error(`No board card with id ${cardId}`);
      }
      const nextRef =
        forgejoRef === null || forgejoRef.trim().length === 0
          ? null
          : validatePreviewForgejoRef(forgejoRef);
      const updated: BoardCard = { ...existing, forgejo_ref: nextRef };
      cards = cards.map((item) => (item.id === cardId ? updated : item));
      emitStoreChanged("boards", "card-updated", [cardId]);
      return { ...updated };
    },

    async setBoardCardDiabloMark(id, marked) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => {
        if (item.id !== id) {
          return item;
        }
        if (marked) {
          return { ...item, diablo_marked_at: item.diablo_marked_at ?? new Date().toISOString() };
        }
        return { ...item, diablo_marked_at: null };
      });
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardReminder(id, minutes) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) =>
        item.id === id ? { ...item, remind_minutes: minutes, reminded_at: null } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async dismissBoardCardReminder(id) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) =>
        item.id === id ? { ...item, reminded_at: new Date().toISOString() } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async dueBoardCards(now) {
      const clock = new Date(`${now.replace(" ", "T")}:00`);
      return cards
        .filter((card) => {
          if (card.card_type !== "advanced" || card.card_date === null || card.at_time === null) {
            return false;
          }
          if (
            card.completed_at !== null ||
            card.archived_at !== null ||
            card.remind_minutes === null
          ) {
            return false;
          }
          if (card.reminded_at !== null) {
            return false;
          }
          const due = new Date(`${card.card_date}T${card.at_time}:00`);
          due.setMinutes(due.getMinutes() - card.remind_minutes);
          return clock.getTime() >= due.getTime();
        })
        .map((card) => ({ ...card }));
    },

    async archiveBoardCard(id) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) =>
        item.id === id ? { ...item, archived_at: item.archived_at ?? new Date().toISOString() } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async restoreBoardCard(id) {
      const card = cards.find((item) => item.id === id);
      cards = cards.map((item) => (item.id === id ? { ...item, archived_at: null } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async listCardEvents() {
      return [];
    },

    async listCardDiabloLines() {
      return [];
    },

    async confirmDiabloCard() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async replyDiabloCard() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async listCalendarEvents() {
      return listEventsSync();
    },

    async listDatedBoardCards() {
      return cards
        .filter((card) => card.card_type === "advanced" && card.card_date && card.archived_at === null)
        .map((card) => ({ ...card }));
    },

    async addCalendarEvent(day, kind, text, at, durationMinutes) {
      let cleanDuration: number | null = null;
      if (durationMinutes !== undefined && durationMinutes !== null) {
        if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
          throw new Error("Calendar event duration must be between 1 and 1440 minutes.");
        }
        cleanDuration = durationMinutes;
      }
      events = [
        ...events,
        { id: nextEventId, day, kind, text, at_time: at, duration_minutes: cleanDuration },
      ];
      nextEventId += 1;
      return listEventsSync();
    },

    async updateCalendarEvent(id, text, at, durationMinutes) {
      const normalizedDuration = durationMinutes ?? null;
      let cleanDuration: number | null = null;
      if (normalizedDuration !== null) {
        if (
          !Number.isInteger(normalizedDuration) ||
          normalizedDuration < 1 ||
          normalizedDuration > 1440
        ) {
          throw new Error("Calendar event duration must be between 1 and 1440 minutes.");
        }
        cleanDuration = normalizedDuration;
      }
      events = events.map((event) =>
        event.id === id
          ? {
              ...event,
              text,
              at_time: at,
              duration_minutes: cleanDuration,
            }
          : event,
      );
      return listEventsSync();
    },

    async deleteCalendarEvent(id) {
      events = events.filter((event) => event.id !== id);
      return listEventsSync();
    },

    async calendarAskDiablo() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async hermesNewSession() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async listChatThreads() {
      return chatThreads.map((thread) => ({ ...thread }));
    },

    async createChatThread() {
      const thread = { id: nextChatThreadId, title: "New chat" };
      nextChatThreadId += 1;
      chatThreads = [thread, ...chatThreads];
      return { ...thread };
    },

    async chatLines(threadId) {
      return listChatLinesSync(threadId);
    },

    async sendChat(threadId, _content) {
      if (!chatThreads.some((thread) => thread.id === threadId)) {
        throw new Error(`No chat with id ${threadId}`);
      }
      throw new Error("This chat thread is read-only.");
    },

    async listBooks() {
      return listBooksSync();
    },

    async addBook(title, author) {
      const next: ReaderBook = {
        id: nextBookId,
        title: title.trim(),
        author: author.trim(),
        status: "reading",
        note_count: 0,
        source_kind: "manual",
        source_path: "",
        source_url: "",
        updated_at: nowStamp(),
      };
      readerBooks = [...readerBooks, next];
      nextBookId += 1;
      return listBooksSync();
    },

    async addBookWithSource(title, author, sourceKind, sourcePath, sourceUrl) {
      const trimmed = title.trim();
      if (trimmed.length === 0) {
        throw new Error("A book needs a title.");
      }
      const next: ReaderBook = {
        id: nextBookId,
        title: trimmed,
        author: author.trim(),
        status: "reading",
        note_count: 0,
        source_kind: sourceKind,
        source_path: sourcePath.trim(),
        source_url: sourceUrl.trim(),
        updated_at: nowStamp(),
      };
      nextBookId += 1;
      readerBooks = [next, ...readerBooks];
      return { ...next };
    },

    async updateBook(id, title, author, status, sourcePath, sourceUrl) {
      const trimmed = title.trim();
      if (trimmed.length === 0) {
        throw new Error("A book needs a title.");
      }
      const existing = readerBooks.find((book) => book.id === id);
      if (!existing) {
        throw new Error(`No book with id ${id}`);
      }
      const updated: ReaderBook = {
        ...existing,
        title: trimmed,
        author: author.trim(),
        status: status.trim().length > 0 ? status.trim() : existing.status,
        source_path: sourcePath !== null ? sourcePath.trim() : existing.source_path,
        source_url: sourceUrl !== null ? sourceUrl.trim() : existing.source_url,
        updated_at: nowStamp(),
      };
      readerBooks = readerBooks.map((book) => (book.id === id ? updated : book));
      return { ...updated };
    },

    async deleteBook(id) {
      const before = readerBooks.length;
      readerBooks = readerBooks.filter((book) => book.id !== id);
      if (readerBooks.length === before) {
        throw new Error(`No book with id ${id}`);
      }
      readerNotes = readerNotes.filter((note) => note.book_id !== id);
      readerMarks = readerMarks.filter((mark) => mark.book_id !== id);
    },

    async searchLibrary(query) {
      const needle = query.trim().toLowerCase();
      if (needle.length === 0) {
        return { books: listBooksSync(), notes: [], highlights: [] };
      }
      return {
        books: listBooksSync().filter(
          (book) =>
            book.title.toLowerCase().includes(needle) ||
            book.author.toLowerCase().includes(needle) ||
            book.source_url.toLowerCase().includes(needle),
        ),
        notes: readerNotes
          .filter(
            (note) =>
              note.content.toLowerCase().includes(needle) ||
              note.location.toLowerCase().includes(needle),
          )
          .map((note) => ({ ...note })),
        highlights: readerMarks
          .filter(
            (mark) =>
              mark.text.toLowerCase().includes(needle) ||
              mark.location.toLowerCase().includes(needle),
          )
          .map((mark) => ({ ...mark })),
      };
    },

    async listBookNotes(bookId) {
      return listNotesSync(bookId);
    },

    async addBookNote(bookId, content, location) {
      readerNotes = [
        ...readerNotes,
        { id: nextNoteId, book_id: bookId, content: content.trim(), location: location.trim() },
      ];
      nextNoteId += 1;
      return listNotesSync(bookId);
    },

    async updateBookNote(id, content, location) {
      const existing = readerNotes.find((note) => note.id === id);
      if (!existing) {
        throw new Error(`No note with id ${id}`);
      }
      const updated = { ...existing, content: content.trim(), location: location.trim() };
      readerNotes = readerNotes.map((note) => (note.id === id ? updated : note));
      return { ...updated };
    },

    async deleteBookNote(id) {
      readerNotes = readerNotes.filter((note) => note.id !== id);
    },

    async listBookHighlights(bookId) {
      return listHighlightsSync(bookId);
    },

    async addBookHighlight(bookId, text, location) {
      readerMarks = [
        ...readerMarks,
        { id: nextMarkId, book_id: bookId, text: text.trim(), location: location.trim() },
      ];
      nextMarkId += 1;
      return listHighlightsSync(bookId);
    },

    async updateBookHighlight(id, text, location) {
      const existing = readerMarks.find((mark) => mark.id === id);
      if (!existing) {
        throw new Error(`No highlight with id ${id}`);
      }
      const updated = { ...existing, text: text.trim(), location: location.trim() };
      readerMarks = readerMarks.map((mark) => (mark.id === id ? updated : mark));
      return { ...updated };
    },

    async deleteBookHighlight(id) {
      readerMarks = readerMarks.filter((mark) => mark.id !== id);
    },

    async readBookFile() {
      throw new Error("Local file reading is only available in the desktop app.");
    },

    async latestDraft() {
      const latest = drafts[0];
      return latest ? { ...latest, tags: [...latest.tags] } : null;
    },

    async listDrafts(query) {
      const needle = query?.trim().toLowerCase() ?? "";
      const filtered =
        needle.length === 0
          ? drafts
          : drafts.filter(
              (item) =>
                item.title.toLowerCase().includes(needle) ||
                item.body.toLowerCase().includes(needle) ||
                item.folder.toLowerCase().includes(needle) ||
                item.tags.some((tag) => tag.toLowerCase().includes(needle)),
            );
      return filtered.map((item) => ({ ...item, tags: [...item.tags] }));
    },

    async getDraft(id) {
      const found = drafts.find((item) => item.id === id);
      if (!found) {
        throw new Error(`No draft with id ${id}`);
      }
      return { ...found, tags: [...found.tags] };
    },

    async saveDraft(id, title, body) {
      const existing = id !== null ? drafts.find((item) => item.id === id) : undefined;
      const folder = existing?.folder ?? "";
      const tags = existing?.tags ?? [];
      return this.saveDraftMeta(id, title, body, folder, tags);
    },

    async saveDraftMeta(id, title, body, folder, tags) {
      const cleanTags = tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0);
      if (id !== null && drafts.some((item) => item.id === id)) {
        const updated: DraftRecord = {
          id,
          title,
          body,
          folder: folder.trim(),
          tags: cleanTags,
          updated_at: nowStamp(),
        };
        drafts = [updated, ...drafts.filter((item) => item.id !== id)];
        return { ...updated, tags: [...updated.tags] };
      }
      const created: DraftRecord = {
        id: nextDraftId,
        title,
        body,
        folder: folder.trim(),
        tags: cleanTags,
        updated_at: nowStamp(),
      };
      nextDraftId += 1;
      drafts = [created, ...drafts];
      return { ...created, tags: [...created.tags] };
    },

    async deleteDraft(id) {
      const before = drafts.length;
      drafts = drafts.filter((item) => item.id !== id);
      if (drafts.length === before) {
        throw new Error(`No draft with id ${id}`);
      }
    },

    async pushDraftToBoard(id, lane) {
      const matched = drafts.find((item) => item.id === id) ?? drafts[0];
      const trimmed = matched?.title.trim() ?? "";
      const cardTitle = trimmed.length > 0 ? trimmed : "Untitled draft";
      const columnId = laneColumn(lane);
      const position = cards.filter((card) => card.column_id === columnId).length + 1;
      cards = [
        ...cards,
        {
          id: nextCardId,
          column_id: columnId,
          title: cardTitle,
          position,
          card_date: null,
          at_time: null,
          description: null,
          card_type: "simple",
          board_id: 1,
          board_name: boards.find((b) => b.id === 1)?.name ?? "Board",
          completed_at: null,
          archived_at: null,
          lane: columns.find((c) => c.id === columnId)?.name ?? "Today",
          diablo_marked_at: null,
          remind_minutes: null,
          reminded_at: null,
          cadence: null,
          assignee: null,
          assignees: [],
          priority: null,
          external_source: null,
          external_key: null,
          agent_pulse: null,
          pulse_note: null,
          pulse_updated_at: null,
        },
      ];
      nextCardId += 1;
    },

    async pushDraftToBoardColumn(draftId, boardId, columnId, includeBody) {
      const found = drafts.find((item) => item.id === draftId);
      if (!found) {
        throw new Error(`No draft with id ${draftId}`);
      }
      const cardTitle = found.title.trim();
      if (cardTitle.length === 0) {
        throw new Error("A card needs a title.");
      }
      const position = cards.filter((card) => card.column_id === columnId).length + 1;
      const excerpt = includeBody ? found.body.trim().slice(0, 500) : "";
      const created: BoardCard = {
        id: nextCardId,
        column_id: columnId,
        title: cardTitle,
        position,
        card_date: null,
        at_time: null,
        description: excerpt.length > 0 ? excerpt : null,
        card_type: "simple",
        board_id: boardId,
        board_name: boards.find((b) => b.id === boardId)?.name ?? "Board",
        completed_at: null,
        archived_at: null,
        lane: columns.find((c) => c.id === columnId)?.name ?? "Today",
        diablo_marked_at: null,
        remind_minutes: null,
        reminded_at: null,
        cadence: null,
        assignee: null,
        assignees: [],
        priority: null,
        external_source: null,
        external_key: null,
        agent_pulse: null,
        pulse_note: null,
        pulse_updated_at: null,
      };
      nextCardId += 1;
      cards = [...cards, created];
      return { ...created };
    },

    async exportDraftMarkdown() {},

    async listFocusLines() {
      return [...focusLines]
        .sort((a, b) => a.position - b.position || b.id - a.id)
        .map((line) => ({ ...line }));
    },

    async addFocusLine(text) {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw new Error("A Focus line needs text.");
      }
      const minPos = focusLines.reduce((min, line) => Math.min(min, line.position), 0);
      const stamp = nowStamp();
      const created: FocusLineRecord = {
        id: nextFocusLineId,
        text: trimmed,
        done: false,
        position: focusLines.length === 0 ? 0 : minPos - 1,
        created_at: stamp,
        updated_at: stamp,
      };
      nextFocusLineId += 1;
      focusLines = [created, ...focusLines];
      bus.emit("focus-changed", undefined);
      emitStoreChanged("focus", "add", [created.id]);
      return { ...created };
    },

    async setFocusLineDone(id, done) {
      const existing = focusLines.find((line) => line.id === id);
      if (!existing) {
        throw new Error(`No Focus line with id ${id}`);
      }
      const updated = { ...existing, done, updated_at: nowStamp() };
      focusLines = focusLines.map((line) => (line.id === id ? updated : line));
      bus.emit("focus-changed", undefined);
      emitStoreChanged("focus", "done", [id]);
      return { ...updated };
    },

    async updateFocusLine(id, text) {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw new Error("A Focus line needs text.");
      }
      const existing = focusLines.find((line) => line.id === id);
      if (!existing) {
        throw new Error(`No Focus line with id ${id}`);
      }
      const updated = { ...existing, text: trimmed, updated_at: nowStamp() };
      focusLines = focusLines.map((line) => (line.id === id ? updated : line));
      bus.emit("focus-changed", undefined);
      emitStoreChanged("focus", "update", [id]);
      return { ...updated };
    },

    async deleteFocusLine(id) {
      focusLines = focusLines.filter((line) => line.id !== id);
      bus.emit("focus-changed", undefined);
      emitStoreChanged("focus", "delete", [id]);
    },

    async reorderFocusLines(orderedIds) {
      if (orderedIds.length > 512) {
        throw new Error("Cannot reorder more than 512 Focus lines at once.");
      }
      const seen = new Set<number>();
      for (const id of orderedIds) {
        if (seen.has(id)) {
          throw new Error(`Duplicate Focus line id ${id} in reorder request.`);
        }
        seen.add(id);
      }
      if (orderedIds.length === 0) {
        return this.listFocusLines();
      }
      const existing = [...focusLines].sort((a, b) => a.position - b.position || b.id - a.id);
      const byId = new Map(existing.map((line) => [line.id, line]));
      const ordered: FocusLineRecord[] = [];
      const placed = new Set<number>();
      for (const id of orderedIds) {
        const line = byId.get(id);
        if (line && !placed.has(id)) {
          placed.add(id);
          ordered.push(line);
        }
      }
      for (const line of existing) {
        if (!placed.has(line.id)) {
          placed.add(line.id);
          ordered.push(line);
        }
      }
      const stamp = nowStamp();
      const changedIds: number[] = [];
      focusLines = ordered.map((line, index) => {
        if (line.position === index) {
          return line;
        }
        changedIds.push(line.id);
        return { ...line, position: index, updated_at: stamp };
      });
      bus.emit("focus-changed", undefined);
      if (changedIds.length > 0) {
        emitStoreChanged("focus", "reorder", changedIds);
      }
      return this.listFocusLines();
    },

    async focusSitting() {
      if (sitting.pinned_card_id !== null) {
        const active = cards.some(
          (card) => card.id === sitting.pinned_card_id && card.archived_at === null,
        );
        if (!active) {
          sitting = { ...sitting, pinned_card_id: null };
        }
      }
      return { ...sitting };
    },

    async saveFocusSitting(body) {
      sitting = { ...sitting, body, updated_at: nowStamp() };
      return { ...sitting };
    },

    async setFocusPinnedCard(cardId) {
      if (cardId !== null) {
        const active = cards.some((card) => card.id === cardId && card.archived_at === null);
        if (!active) {
          throw new Error(`No active board card with id ${cardId}`);
        }
      }
      sitting = { ...sitting, pinned_card_id: cardId, updated_at: nowStamp() };
      return { ...sitting };
    },

    async graduateFocusLine(lineId, boardId, columnId) {
      const line = focusLines.find((item) => item.id === lineId);
      if (!line) {
        throw new Error(`No Focus line with id ${lineId}`);
      }
      const position = cards.filter((card) => card.column_id === columnId).length + 1;
      const created: BoardCard = {
        id: nextCardId,
        column_id: columnId,
        title: line.text,
        position,
        card_date: null,
        at_time: null,
        description: null,
        card_type: "simple",
        board_id: boardId,
        board_name: boards.find((b) => b.id === boardId)?.name ?? "Board",
        completed_at: null,
        archived_at: null,
        lane: columns.find((c) => c.id === columnId)?.name ?? "Today",
        diablo_marked_at: null,
        remind_minutes: null,
        reminded_at: null,
        cadence: null,
        assignee: null,
        assignees: [],
        priority: null,
        external_source: null,
        external_key: null,
        agent_pulse: null,
        pulse_note: null,
        pulse_updated_at: null,
      };
      nextCardId += 1;
      cards = [...cards, created];
      focusLines = focusLines.map((item) =>
        item.id === lineId ? { ...item, done: true, updated_at: nowStamp() } : item,
      );
      bus.emit("focus-changed", undefined);
      emitStoreChanged("focus", "graduate", [lineId]);
      emitStoreChanged("cards", "add", [created.id]);
      return { ...created };
    },

    async importFocusLegacy(lines, sittingBody) {
      for (const item of lines) {
        const trimmed = item.text.trim();
        if (trimmed.length === 0) {
          continue;
        }
        if (focusLines.some((line) => line.text.toLowerCase() === trimmed.toLowerCase())) {
          continue;
        }
        const stamp = nowStamp();
        focusLines = [
          ...focusLines,
          {
            id: nextFocusLineId,
            text: trimmed,
            done: item.done,
            position: focusLines.length,
            created_at: stamp,
            updated_at: stamp,
          },
        ];
        nextFocusLineId += 1;
      }
      if (sitting.body.trim().length === 0 && sittingBody.trim().length > 0) {
        sitting = { ...sitting, body: sittingBody, updated_at: nowStamp() };
      }
      bus.emit("focus-changed", undefined);
      emitStoreChanged("focus", "import", []);
      return this.listFocusLines();
    },

    async listQueuedDiabloCards() {
      return cards
        .filter((card) => card.diablo_marked_at !== null)
        .map((card) => ({ ...card }));
    },

    async listAgents() {
      return [...agents]
        .sort((a, b) => a.position - b.position || a.id - b.id)
        .map((agent) => ({ ...agent }));
    },

    async addAgent(name, role, endpoint, model, profile, envPath) {
      const trimmedName = name.trim();
      const trimmedRole = role.trim();
      if (trimmedName.length === 0 || trimmedRole.length === 0) {
        throw new Error("Name and role are required.");
      }
      const host = requireHost(endpoint);
      const cleanEnv = envPath?.trim() ? envPath.trim() : null;
      const maxPos = agents.reduce((max, item) => Math.max(max, item.position), 0);
      const agent: AgentSummary = {
        id: nextAgentId,
        name: trimmedName,
        role: trimmedRole,
        endpoint: host,
        port: 8642,
        model: model.trim().length === 0 ? null : model.trim(),
        profile: profile.trim().length === 0 ? null : profile.trim(),
        env_path: cleanEnv,
        last_active: null,
        hermes_session_id: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        reasoning_effort: null,
        position: maxPos + 1,
      };
      nextAgentId += 1;
      agents = [...agents, agent];
      return { ...agent };
    },

    async updateAgent(id, name, role, endpoint, model, profile, envPath) {
      requireAgent(id);
      const trimmedName = name.trim();
      const trimmedRole = role.trim();
      if (trimmedName.length === 0 || trimmedRole.length === 0) {
        throw new Error("Name and role are required.");
      }
      const host = requireHost(endpoint);
      const cleanEnv = envPath === undefined ? undefined : envPath?.trim() ? envPath.trim() : null;
      agents = agents.map((agent) => {
        if (agent.id !== id) {
          return agent;
        }
        return {
          ...agent,
          name: trimmedName,
          role: trimmedRole,
          endpoint: host,
          port: 8642,
          model: model.trim().length === 0 ? null : model.trim(),
          profile: profile.trim().length === 0 ? null : profile.trim(),
          env_path: cleanEnv === undefined ? agent.env_path : cleanEnv,
        };
      });
      const saved = agents.find((agent) => agent.id === id);
      if (!saved) {
        throw new Error(`No agent with id ${id}`);
      }
      return { ...saved };
    },

    async deleteAgent(id) {
      requireAgent(id);
      agents = agents.filter((agent) => agent.id !== id);
      seats = seats.filter((seat) => seat.agent_id !== id);
    },

    async setAgentModelAndEffort(id, model, reasoningEffort) {
      requireAgent(id);
      const cleanModel = model?.trim() ? model.trim() : null;
      if (cleanModel !== null && (cleanModel.length > 128 || /[\x00-\x1f\x7f]/.test(cleanModel))) {
        throw new Error("Model ID must be 128 characters or fewer with no control characters.");
      }
      const cleanEffort = reasoningEffort === null ? null : reasoningEffort;
      if (
        cleanEffort !== null &&
        cleanEffort !== "low" &&
        cleanEffort !== "medium" &&
        cleanEffort !== "high" &&
        cleanEffort !== "xhigh"
      ) {
        throw new Error("Reasoning effort must be low, medium, high, or xhigh.");
      }
      agents = agents.map((agent) =>
        agent.id === id
          ? { ...agent, model: cleanModel, reasoning_effort: cleanEffort }
          : agent,
      );
      return { ...requireAgent(id) };
    },

    async reorderAgents(orderedIds) {
      const existingIds = new Set(agents.map((a) => a.id));
      const seen = new Set<number>();
      for (const id of orderedIds) {
        if (seen.has(id)) {
          throw new Error(`Reorder lists agent ${id} more than once.`);
        }
        if (!existingIds.has(id)) {
          throw new Error(`No agent with id ${id}`);
        }
        seen.add(id);
      }
      if (seen.size !== existingIds.size) {
        throw new Error("Reorder must include every agent exactly once.");
      }
      const posById = new Map<number, number>();
      orderedIds.forEach((id, idx) => posById.set(id, idx + 1));
      agents = agents.map((agent) => ({
        ...agent,
        position: posById.get(agent.id) ?? agent.position,
      }));
      return [...agents]
        .sort((a, b) => a.position - b.position || a.id - b.id)
        .map((agent) => ({ ...agent }));
    },

    async updateGatewayAgentsEnvPath(origin, envPath) {
      let targetOrigin: string;
      try {
        const parsed = new URL(origin.trim());
        targetOrigin = `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}:${parsed.port || (parsed.protocol === "https:" ? "443" : "80")}`;
      } catch {
        throw new Error("Enter a valid http:// or https:// Hermes gateway URL.");
      }
      const trimmedEnv = envPath.trim();
      if (
        trimmedEnv.length > 0 &&
        (!trimmedEnv.startsWith("peers/") ||
          !trimmedEnv.endsWith(".env") ||
          trimmedEnv === "peers/.env" ||
          trimmedEnv.slice("peers/".length).includes("/") ||
          trimmedEnv.includes("\\") ||
          trimmedEnv.includes(".."))
      ) {
        throw new Error("Gateway env_path must be a single .env file under peers/.");
      }
      const nextEnv = trimmedEnv.length === 0 ? null : trimmedEnv;
      let count = 0;
      agents = agents.map((agent) => {
        if (!agent.endpoint) {
          return agent;
        }
        try {
          const ep = new URL(agent.endpoint);
          const epOrigin = `${ep.protocol.toLowerCase()}//${ep.hostname.toLowerCase()}:${ep.port || (ep.protocol === "https:" ? "443" : "80")}`;
          if (epOrigin === targetOrigin) {
            count += 1;
            return { ...agent, env_path: nextEnv };
          }
        } catch {
          // ignore invalid endpoint
        }
        return agent;
      });
      return count;
    },

    async saveGatewayApiKey(label, apiKey, hostUrl) {
      let normalizedKey = apiKey.trim();
      if (/^export\s+/i.test(normalizedKey)) {
        normalizedKey = normalizedKey.replace(/^export\s+/i, "").trim();
      }
      if (normalizedKey.startsWith("API_SERVER_KEY=")) {
        normalizedKey = normalizedKey.slice("API_SERVER_KEY=".length).trim();
      }
      if (
        normalizedKey.length >= 2 &&
        ((normalizedKey.startsWith('"') && normalizedKey.endsWith('"')) ||
          (normalizedKey.startsWith("'") && normalizedKey.endsWith("'")))
      ) {
        normalizedKey = normalizedKey.slice(1, -1).trim();
      }
      const trimmedKey = normalizedKey;
      if (trimmedKey.length === 0) {
        throw new Error("API key cannot be empty.");
      }
      if (trimmedKey.length > 4096) {
        throw new Error("API key exceeds maximum allowed length.");
      }
      if (/[\s\x00-\x1f\x7f]/.test(trimmedKey)) {
        throw new Error("API key must be a single line without whitespace or control characters.");
      }
      const slug = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 55)
        .replace(/-+$/g, "");
      if (slug.length === 0) {
        throw new Error("Name needs a letter or number so the key file can be named.");
      }
      if (hostUrl && hostUrl.trim().length > 0) {
        let hash = 0x811c9dc5;
        const normalized = hostUrl.trim().toLowerCase();
        for (let i = 0; i < normalized.length; i += 1) {
          hash ^= normalized.charCodeAt(i);
          hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return `peers/${slug}-${hash.toString(16).padStart(8, "0")}.env`;
      }
      return `peers/${slug}.env`;
    },

    async probeHermesGateway(endpoint) {
      const clean = endpoint.trim().replace(/\/+$/, "");
      if (!clean.includes(":8642")) {
        throw new Error("Hermes gateway URL must explicitly use port 8642.");
      }
      return {
        ok: true,
        health_ok: true,
        endpoint: clean.endsWith("/models") ? clean : clean.endsWith("/v1") ? `${clean}/models` : `${clean}/v1/models`,
        latency_ms: 12,
        models: ["hermes-agent"],
        profiles: ["frey", "gabiru", "hakuro"],
        verified_profiles: [],
        error: null,
      };
    },

    async probeHermesProfile(endpoint, slug) {
      const cleanSlug = slug.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(cleanSlug)) {
        throw new Error(
          "Profile slug must start with a letter or number and contain only letters, numbers, '-' or '_'.",
        );
      }
      const base = endpoint.trim().replace(/\/+$/, "").replace(/\/v1$/i, "");
      if (!base.includes(":8642")) {
        throw new Error("Hermes gateway URL must explicitly use port 8642.");
      }
      const profileEndpoint = `${base}/p/${cleanSlug}/v1`;
      if (cleanSlug.toLowerCase() === "unknown") {
        return {
          ok: false,
          slug: cleanSlug,
          endpoint: profileEndpoint,
          model: null,
          error_code: "profile_unknown",
          error:
            "This gateway is not serving that name. It may be stopped, or it may live on another machine.",
        };
      }
      return {
        ok: true,
        slug: cleanSlug,
        endpoint: profileEndpoint,
        model: cleanSlug,
        error_code: null,
        error: null,
      };
    },

    async setAgentSession(agentId, sessionId) {
      requireAgent(agentId);
      const nextSession = sessionId.trim().length === 0 ? null : sessionId.trim();
      agents = agents.map((agent) =>
        agent.id === agentId ? { ...agent, hermes_session_id: nextSession } : agent,
      );
      const saved = agents.find((agent) => agent.id === agentId);
      if (!saved) {
        throw new Error(`No agent with id ${agentId}`);
      }
      return { ...saved };
    },

    async agentThread(agentId) {
      requireAgent(agentId);
      return agentLines
        .filter((line) => line.agent_id === agentId)
        .sort((left, right) => left.id - right.id)
        .map((line) => ({ ...line }));
    },

    async streamAgentChat(agentId, content, turnId, onEvent, options) {
      const agent = requireAgent(agentId);
      const skipUserAppend = options?.skipUserAppend === true;
      const text = content.trim();
      if (!skipUserAppend && text.length === 0) {
        throw new Error("Say something.");
      }
      const targetKey = `agent:${agentId}`;
      let seq = 0;
      const emit = (payload: Parameters<typeof onEvent>[0]) => {
        seq += 1;
        const stamped = payload.seq === undefined ? { ...payload, seq } : payload;
        onEvent(stamped);
        bus.emit("agent-stream", stamped);
      };
      try {
        if (!skipUserAppend) {
          const user: AgentMessage = {
            id: nextAgentLineId,
            agent_id: agentId,
            role: "user",
            content: text,
            created_at: nowStamp(),
          };
          nextAgentLineId += 1;
          agentLines = [...agentLines, user];
        }
        const stopped = cancelledTurns.has(turnId);
        const reply = `Reply from ${agent.name}`;
        if (!stopped) {
          emit({
            turn_id: turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "delta",
            text: reply,
            prompt_tokens: 0,
            completion_tokens: 0,
          });
        }
        const assistant: AgentMessage = {
          id: nextAgentLineId,
          agent_id: agentId,
          role: "assistant",
          content: reply,
          created_at: nowStamp(),
          stopped,
        };
        nextAgentLineId += 1;
        agentLines = [...agentLines, assistant];
        emit({
          turn_id: turnId,
          target_key: targetKey,
          kind: "done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
          stopped,
        });
        return agentLines
          .filter((line) => line.agent_id === agentId)
          .map((line) => ({ ...line }));
      } finally {
        cancelledTurns.delete(turnId);
      }
    },

    async listRooms() {
      return rooms.map((room) => ({ ...room }));
    },

    async createRoom(name, description) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("Room name is required.");
      }
      const room: RoomSummary = {
        id: nextRoomId,
        name: trimmed,
        description: description.trim(),
        created_at: nowStamp(),
        updated_at: nowStamp(),
      };
      nextRoomId += 1;
      rooms = [...rooms, room];
      return { ...room };
    },

    async renameRoom(roomId, name) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("Room name is required.");
      }
      rooms = rooms.map((room) =>
        room.id === roomId ? { ...room, name: trimmed, updated_at: nowStamp() } : room,
      );
      const saved = rooms.find((room) => room.id === roomId);
      if (!saved) {
        throw new Error(`No room with id ${roomId}`);
      }
      return { ...saved };
    },

    async deleteRoom(roomId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      rooms = rooms.filter((room) => room.id !== roomId);
      seats = seats.filter((seat) => seat.room_id !== roomId);
      roomLines = roomLines.filter((line) => line.room_id !== roomId);
    },

    async roomAgentIds(roomId) {
      return seatsInOrder(roomId).map((seat) => seat.agent_id);
    },

    async addRoomAgent(roomId, agentId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      requireAgent(agentId);
      if (seats.some((seat) => seat.room_id === roomId && seat.agent_id === agentId)) {
        return;
      }
      const position = seats
        .filter((seat) => seat.room_id === roomId)
        .reduce((max, seat) => Math.max(max, seat.position), -1);
      seats = [
        ...seats,
        {
          room_id: roomId,
          agent_id: agentId,
          position: position + 1,
          hermes_session_id: null,
          prompt_tokens: 0,
          completion_tokens: 0,
        },
      ];
    },

    async removeRoomAgent(roomId, agentId) {
      seats = seats.filter((seat) => !(seat.room_id === roomId && seat.agent_id === agentId));
    },

    async reorderRoomAgents(roomId, agentIds) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      const seated = seatsInOrder(roomId);
      const seen: number[] = [];
      for (const agentId of agentIds) {
        if (seen.includes(agentId)) {
          throw new Error(`Reorder lists agent ${agentId} more than once.`);
        }
        if (!seated.some((seat) => seat.agent_id === agentId)) {
          throw new Error(`Agent ${agentId} is not seated in this room.`);
        }
        seen.push(agentId);
      }
      if (seen.length !== seated.length) {
        throw new Error("Reorder must list each seated agent once.");
      }
      seats = seats.map((seat) => {
        if (seat.room_id !== roomId) {
          return seat;
        }
        return { ...seat, position: agentIds.indexOf(seat.agent_id) };
      });
    },

    async listRoomSeats(roomId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      return seatsInOrder(roomId);
    },

    async setRoomAgentSession(roomId, agentId, sessionId) {
      if (!seats.some((seat) => seat.room_id === roomId && seat.agent_id === agentId)) {
        throw new Error("That agent is not seated in this room.");
      }
      const nextSession = sessionId.trim().length === 0 ? null : sessionId.trim();
      seats = seats.map((seat) =>
        seat.room_id === roomId && seat.agent_id === agentId
          ? { ...seat, hermes_session_id: nextSession }
          : seat,
      );
    },

    async roomThread(roomId) {
      return roomThreadSync(roomId);
    },

    async roomSay(input) {
      if (roomLocks.has(input.roomId)) {
        throw new Error("A chain is already running in this room.");
      }
      if (!rooms.some((room) => room.id === input.roomId)) {
        throw new Error(`No room with id ${input.roomId}`);
      }
      const targetKey = `room:${input.roomId}`;
      let seq = 0;
      const emit = (payload: Parameters<typeof input.onEvent>[0]) => {
        seq += 1;
        const stamped = payload.seq === undefined ? { ...payload, seq } : payload;
        input.onEvent(stamped);
        bus.emit("agent-stream", stamped);
      };
      roomLocks.add(input.roomId);
      try {
        if (input.fromAgentId === null && input.skipUserAppend !== true) {
          const text = input.content.trim();
          if (text.length === 0) {
            throw new Error("Say something.");
          }
          roomLines = [
            ...roomLines,
            {
              id: nextRoomLineId,
              room_id: input.roomId,
              role: "user",
              speaker: "You",
              content: text,
              created_at: nowStamp(),
            },
          ];
          nextRoomLineId += 1;
        }
        let ordered = seatsInOrder(input.roomId)
          .map((seat) => agents.find((agent) => agent.id === seat.agent_id))
          .filter((agent): agent is AgentSummary => agent !== undefined);
        if (input.agentIds !== null) {
          const wanted = input.agentIds;
          for (const id of wanted) {
            if (!ordered.some((agent) => agent.id === id)) {
              throw new Error("Unknown mention.");
            }
          }
          ordered = ordered.filter((agent) => wanted.includes(agent.id));
        }
        if (input.fromAgentId !== null) {
          const start = ordered.findIndex((agent) => agent.id === input.fromAgentId);
          if (start < 0) {
            throw new Error("That agent is not in this turn.");
          }
          ordered = ordered.slice(start);
        }
        let stopped = false;
        for (const agent of ordered) {
          if (cancelledTurns.has(input.turnId)) {
            stopped = true;
            break;
          }
          emit({
            turn_id: input.turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "speaker_start",
            text: "",
            prompt_tokens: 0,
            completion_tokens: 0,
          });
          const reply = `Reply from ${agent.name}`;
          emit({
            turn_id: input.turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "delta",
            text: reply,
            prompt_tokens: 0,
            completion_tokens: 0,
          });
          if (cancelledTurns.has(input.turnId)) {
            stopped = true;
          }
          roomLines = [
            ...roomLines,
            {
              id: nextRoomLineId,
              room_id: input.roomId,
              role: "assistant",
              speaker: agent.name,
              content: reply,
              created_at: nowStamp(),
              stopped,
            },
          ];
          nextRoomLineId += 1;
          emit({
            turn_id: input.turnId,
            target_key: targetKey,
            agent_name: agent.name,
            kind: "step_done",
            text: "",
            prompt_tokens: 0,
            completion_tokens: 0,
          });
          if (stopped) {
            break;
          }
        }
        const outcome = {
          messages: roomThreadSync(input.roomId),
          failed_agent_id: null,
          error: null,
          stopped,
        };
        roomLocks.delete(input.roomId);
        cancelledTurns.delete(input.turnId);
        emit({
          turn_id: input.turnId,
          target_key: targetKey,
          kind: "done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
          stopped,
        });
        return outcome;
      } finally {
        roomLocks.delete(input.roomId);
        cancelledTurns.delete(input.turnId);
      }
    },

    async openScopedThread(scopeType, scopeId, agentId) {
      if (!scopeTypes.includes(scopeType)) {
        throw new Error(`Unknown scope type '${scopeType}'.`);
      }
      const trimmed = scopeId.trim();
      if (trimmed.length === 0) {
        throw new Error("A scoped thread needs a scope id.");
      }
      requireAgent(agentId);
      const existing = threads.find(
        (thread) =>
          thread.scope_type === scopeType && thread.scope_id === trimmed && thread.agent_id === agentId,
      );
      if (existing) {
        return { ...existing };
      }
      const thread: ScopedThread = {
        id: nextThreadId,
        scope_type: scopeType,
        scope_id: trimmed,
        agent_id: agentId,
        hermes_session_id: null,
        model: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        updated_at: nowStamp(),
      };
      nextThreadId += 1;
      threads = [...threads, thread];
      return { ...thread };
    },

    async scopedThread(threadId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      return { ...thread };
    },

    async scopedMessages(threadId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      return scopedLines
        .filter((line) => line.thread_id === threadId)
        .sort((left, right) => left.id - right.id)
        .map((line) => ({ ...line }));
    },

    async setScopedSession(threadId, sessionId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      const nextSession = sessionId.trim().length === 0 ? null : sessionId.trim();
      threads = threads.map((item) =>
        item.id === threadId ? { ...item, hermes_session_id: nextSession } : item,
      );
      const saved = threads.find((item) => item.id === threadId);
      if (!saved) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      return { ...saved };
    },

    async settleTalkMidnight(threadId, optIn, offsetEastSeconds) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      // Preview has no Hermes port, so a divider stays and the session is not rotated.
      notePreviewDivider(threadId, { optIn, offsetEastSeconds });
      return scopedLines
        .filter((line) => line.thread_id === threadId)
        .map((line) => ({ ...line }));
    },

    async streamScopedTurn(threadId, content, turnId, onEvent, midnight, options) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      const skipUserAppend = options?.skipUserAppend === true;
      const text = content.trim();
      if (!skipUserAppend && text.length === 0) {
        throw new Error("Say something.");
      }
      const targetKey = `drawer:${threadId}`;
      let seq = 0;
      const emit = (payload: Parameters<typeof onEvent>[0]) => {
        seq += 1;
        const stamped = payload.seq === undefined ? { ...payload, seq } : payload;
        onEvent(stamped);
        bus.emit("agent-stream", stamped);
      };
      try {
        notePreviewDivider(threadId, midnight);
        if (!skipUserAppend) {
          scopedLines = [
            ...scopedLines,
            {
              id: nextScopedLineId,
              thread_id: threadId,
              role: "user",
              content: text,
              created_at: nowStamp(),
            },
          ];
          nextScopedLineId += 1;
        }
        const stopped = cancelledTurns.has(turnId);
        const reply = "Preview reply.";
        if (!stopped) {
          emit({
            turn_id: turnId,
            target_key: targetKey,
            kind: "delta",
            text: reply,
            prompt_tokens: 0,
            completion_tokens: 0,
          });
        }
        scopedLines = [
          ...scopedLines,
          {
            id: nextScopedLineId,
            thread_id: threadId,
            role: "assistant",
            content: reply,
            created_at: nowStamp(),
            stopped,
          },
        ];
        nextScopedLineId += 1;
        threads = threads.map((item) =>
          item.id === threadId ? { ...item, updated_at: nowStamp() } : item,
        );
        emit({
          turn_id: turnId,
          target_key: targetKey,
          kind: "done",
          text: "",
          prompt_tokens: 0,
          completion_tokens: 0,
          stopped,
        });
        return scopedLines
          .filter((line) => line.thread_id === threadId)
          .map((line) => ({ ...line }));
      } finally {
        cancelledTurns.delete(turnId);
      }
    },

    async cancelAgentTurn(turnId) {
      cancelledTurns.add(turnId);
    },

    async hermesRespondApproval(_turnId, _runId, _approvalId, decision) {
      return {
        status: "applied",
        choice: decision,
        message: null,
      };
    },

    async listActiveTurns() {
      return [];
    },

    async clearScopedMessages(threadId) {
      const thread = threads.find((item) => item.id === threadId);
      if (!thread) {
        throw new Error(`No scoped thread with id ${threadId}`);
      }
      scopedLines = scopedLines.filter((line) => line.thread_id !== threadId);
    },

    async clearAgentMessages(agentId) {
      requireAgent(agentId);
      agentLines = agentLines.filter((line) => line.agent_id !== agentId);
    },

    async clearRoomMessages(roomId) {
      if (!rooms.some((room) => room.id === roomId)) {
        throw new Error(`No room with id ${roomId}`);
      }
      roomLines = roomLines.filter((line) => line.room_id !== roomId);
    },

    async updateStatus(): Promise<UpdateStatusInfo> {
      return {
        version: "0.1.0-preview",
        default_url:
          previewUpdateChannel === "nightly" ? PREVIEW_NIGHTLY_URL : PREVIEW_STABLE_URL,
        appimage_path: null,
        rollback_available: false,
        channel: previewUpdateChannel,
        stable_url: PREVIEW_STABLE_URL,
        nightly_url: PREVIEW_NIGHTLY_URL,
        is_prerelease: previewUpdateChannel === "nightly",
        env_url_override: false,
      };
    },

    async setUpdateChannel(channel): Promise<UpdateStatusInfo> {
      previewUpdateChannel = channel === "nightly" ? "nightly" : "stable";
      return {
        version: "0.1.0-preview",
        default_url:
          previewUpdateChannel === "nightly" ? PREVIEW_NIGHTLY_URL : PREVIEW_STABLE_URL,
        appimage_path: null,
        rollback_available: false,
        channel: previewUpdateChannel,
        stable_url: PREVIEW_STABLE_URL,
        nightly_url: PREVIEW_NIGHTLY_URL,
        is_prerelease: previewUpdateChannel === "nightly",
        env_url_override: false,
      };
    },

    async checkForUpdate() {
      throw new Error(UPDATES_PREVIEW_ERROR);
    },

    async installUpdate() {
      throw new Error(UPDATES_PREVIEW_ERROR);
    },

    async rollbackUpdate() {
      throw new Error(UPDATES_PREVIEW_ERROR);
    },

    async deskSettings() {
      return { mcp_port: mcpPort, netbird_bind_ip: netbirdBindIp };
    },

    async setDeskSettings(port, bind) {
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("MCP port must be from 1 to 65535.");
      }
      const nextBind = previewNetbirdBind(bind);
      mcpPort = port;
      netbirdBindIp = nextBind;
      return { mcp_port: mcpPort, netbird_bind_ip: netbirdBindIp };
    },

    async rebindMcpListener() {},
    async detectMeshBindIps() {
      return [];
    },
    async connectLocalHermesMcp(port) {
      return `Preview mode: would connect local Hermes to http://127.0.0.1:${port}/mcp.`;
    },
    async readMcpTokenForCopy() {
      throw new Error("MCP token is only available in the desktop app.");
    },
    async createMcpPairingCode() {
      return { code: "482917", expires_in_secs: 300 };
    },

    async logFrontendError(level, source, message, stack) {
      const trace = stack && stack.trim().length > 0 ? ` | stack: ${stack.replace(/\n/g, " ↳ ")}` : "";
      diagLogs = [...diagLogs.slice(-499), `${nowStamp()} [${level}] [${source}] ${message}${trace}`];
    },

    async readDeskLogs(tailLines = 200) {
      return diagLogs.slice(-Math.max(1, tailLines));
    },

    async clearDeskLogs() {
      diagLogs = [];
    },

    async deskLogPath() {
      return "(browser preview — in-memory log)";
    },

    async getLinuxCompatMode() {
      return previewLinuxCompatMode;
    },

    async setLinuxCompatMode(enabled) {
      previewLinuxCompatMode = enabled;
      return previewLinuxCompatMode;
    },

    async getPendingCrashReport() {
      return previewPendingCrashReport ? { ...previewPendingCrashReport } : null;
    },

    async dismissCrashReport(id) {
      if (!id || previewPendingCrashReport?.id === id) {
        previewPendingCrashReport = null;
      }
    },

    async setAppZoom(factor) {
      if (!Number.isFinite(factor)) {
        throw new Error("Zoom factor must be a finite number.");
      }
      return Math.min(1.5, Math.max(0.8, factor));
    },

    async detectDictationCompanion() {
      return {
        detected_tool: null,
        candidates_checked: ["superwhisper", "voxtype"],
      };
    },

    async mediaStatus() {
      return { supported: false, active_bus: null, players: [] };
    },

    async mediaControl() {
      throw new Error("System media control requires the desktop app.");
    },

    async listAudioDevices() {
      return { supported: false, devices: [] };
    },

    async mediaVolumeGet(_targetSink) {
      return { supported: false, volume: 0, muted: false };
    },

    async mediaVolumeSet(_volume, _targetSink) {
      return { supported: false, volume: 0, muted: false };
    },

    async mediaVolumeToggleMute(_targetSink) {
      return { supported: false, volume: 0, muted: false };
    },

    async listAmbientLoops() {
      return [];
    },

    async openAmbientLoopsFolder() {},

    async vaultListMounted() {
      return Array.from(vaults.values()).map((entry) => ({ ...entry.meta }));
    },
    async vaultMount(name, rootPath, readOnly) {
      const cleanName = name.trim() || "Vault";
      const cleanRoot = rootPath.trim();
      if (cleanRoot.length === 0) {
        throw new Error("Vault root path is required.");
      }
      const id = `vault-${nextVaultId++}`;
      const meta: MountedVault = {
        id,
        name: cleanName,
        root_path: cleanRoot,
        read_only: readOnly,
      };
      vaults.set(id, { meta, files: new Map() });
      return { ...meta };
    },
    async vaultSetReadOnly(vaultId, readOnly) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      entry.meta = { ...entry.meta, read_only: readOnly };
      return { ...entry.meta };
    },
    async vaultUnmount(vaultId) {
      vaults.delete(vaultId);
      return Array.from(vaults.values()).map((entry) => ({ ...entry.meta }));
    },
    async vaultListFiles(vaultId) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      const encoder = new TextEncoder();
      return Array.from(entry.files.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([relPath, file]) => ({
          rel_path: relPath,
          title: vaultFileTitle(relPath),
          folder: vaultFileFolder(relPath),
          mtime_ms: file.mtimeMs,
          size_bytes: encoder.encode(file.body).byteLength,
        }));
    },
    async vaultReadNote(vaultId, relPath) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      const safePath = normalizeVaultRelPath(relPath);
      const file = entry.files.get(safePath);
      if (!file) {
        throw new Error(`Vault note not found: ${safePath}`);
      }
      return {
        rel_path: safePath,
        title: vaultFileTitle(safePath),
        body: file.body,
        mtime_ms: file.mtimeMs,
      };
    },
    async vaultWriteNote(vaultId, relPath, body, expectedMtimeMs) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safePath = normalizeVaultRelPath(relPath);
      const existing = entry.files.get(safePath);
      if (
        expectedMtimeMs !== undefined &&
        expectedMtimeMs !== null &&
        existing &&
        existing.mtimeMs !== expectedMtimeMs
      ) {
        throw new Error(
          `CONFLICT: File modified externally on disk (expected ${expectedMtimeMs}, actual ${existing.mtimeMs}).`,
        );
      }
      const nextMtime = nextVaultMtimeMs();
      entry.files.set(safePath, { body, mtimeMs: nextMtime });
      return {
        rel_path: safePath,
        title: vaultFileTitle(safePath),
        body,
        mtime_ms: nextMtime,
      };
    },
    async vaultCreateNote(vaultId, relPath, body) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safePath = normalizeVaultRelPath(relPath);
      if (entry.files.has(safePath)) {
        throw new Error(`Vault note already exists: ${safePath}`);
      }
      const nextMtime = nextVaultMtimeMs();
      entry.files.set(safePath, { body, mtimeMs: nextMtime });
      return {
        rel_path: safePath,
        title: vaultFileTitle(safePath),
        body,
        mtime_ms: nextMtime,
      };
    },
    async vaultSearchFiles(vaultId, query, limit = 50) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      const needle = query.trim().toLowerCase();
      if (needle.length === 0) {
        return [];
      }
      const hits: VaultSearchHit[] = [];
      for (const [relPath, file] of entry.files.entries()) {
        const lines = file.body.split("\n");
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i] ?? "";
          if (line.toLowerCase().includes(needle)) {
            hits.push({
              rel_path: relPath,
              title: vaultFileTitle(relPath),
              snippet: line.trim().slice(0, 140),
              line: i + 1,
            });
            if (hits.length >= limit) {
              return hits;
            }
          }
        }
      }
      return hits;
    },
    async vaultWatchStart() {},
    async vaultWatchStop() {},

    async researchBrowserOpen(url) {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        throw new Error("Only http:// and https:// URLs without embedded credentials are allowed.");
      }
      if (typeof window !== "undefined") {
        window.open(canonical, "_blank", "noopener,noreferrer");
      }
      return "external";
    },
    async researchBrowserNav() {},
    async researchBrowserBounds() {},
    async researchBrowserSetVisible() {},
    async researchBrowserPark() {},
    async researchBrowserClose() {},

    async libraryAdlerLoad() {
      return {
        schemaVersion: 1,
        calibre: { ...previewCalibreConfig },
        books: { ...previewAdlerBooks },
      };
    },
    async libraryAdlerSaveBook(bookId, bookState) {
      previewAdlerBooks[String(bookId)] = bookState;
      return bookState;
    },
    async libraryAdlerDeleteBook(bookId) {
      delete previewAdlerBooks[String(bookId)];
    },
    async libraryAttachAudiobook() {
      throw new Error("Attaching local audiobooks requires the desktop app.");
    },
    async libraryDetachAudiobook(bookId) {
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing) {
        throw new Error("Book study state not found.");
      }
      const prevAudio = existing.audiobook ?? null;
      const undoToken = prevAudio ? `preview-undo-${bookId}-${Date.now()}` : "";
      if (prevAudio) {
        detachedAudiobookUndo = { token: undoToken, bookId, audiobook: { ...prevAudio } };
      }
      const next: BookAdlerState = { ...existing, audiobook: null };
      previewAdlerBooks[String(bookId)] = next;
      return { book: next, undoToken };
    },
    async libraryUndoDetachAudiobook(token) {
      if (!detachedAudiobookUndo || detachedAudiobookUndo.token !== token) {
        throw new Error("Audiobook undo token is invalid or expired.");
      }
      const { bookId, audiobook } = detachedAudiobookUndo;
      detachedAudiobookUndo = null;
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing) {
        throw new Error("Book study state not found.");
      }
      const restored: BookAdlerState = { ...existing, audiobook };
      previewAdlerBooks[String(bookId)] = restored;
      return restored;
    },
    async libraryAudiobookAddBookmark(bookId, trackIndex, positionSeconds, label) {
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing || !existing.audiobook) {
        throw new Error("No audiobook attached to this book.");
      }
      if (!Number.isFinite(positionSeconds) || positionSeconds < 0) {
        throw new Error("Bookmark position must be a non-negative finite number.");
      }
      const trimmedLabel = label.trim().slice(0, 240);
      const nextBookmark: AudioBookmark = {
        id: `abm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        trackIndex,
        positionSeconds,
        label: trimmedLabel || "Audio bookmark",
        createdAt: new Date().toISOString(),
      };
      const prevBookmarks = existing.audiobook.audioBookmarks ?? [];
      if (prevBookmarks.length >= 500) {
        throw new Error("Maximum audio bookmark limit reached.");
      }
      const next: BookAdlerState = {
        ...existing,
        audiobook: {
          ...existing.audiobook,
          audioBookmarks: [...prevBookmarks, nextBookmark],
        },
      };
      previewAdlerBooks[String(bookId)] = next;
      return next;
    },
    async libraryAudiobookDeleteBookmark(bookId, bookmarkId) {
      const existing = previewAdlerBooks[String(bookId)];
      if (!existing || !existing.audiobook) {
        throw new Error("No audiobook attached to this book.");
      }
      const prevBookmarks = existing.audiobook.audioBookmarks ?? [];
      const next: BookAdlerState = {
        ...existing,
        audiobook: {
          ...existing.audiobook,
          audioBookmarks: prevBookmarks.filter((b) => b.id !== bookmarkId),
        },
      };
      previewAdlerBooks[String(bookId)] = next;
      return next;
    },
    async libraryAudiobookSaveProgress() {
      throw new Error("Audiobook playback requires the desktop app.");
    },
    async libraryCalibreSaveConfig(primaryUrl, lanUrl, activeEndpoint) {
      if (activeEndpoint !== "primary" && activeEndpoint !== "lan") {
        throw new Error("Calibre active endpoint must be 'primary' or 'lan'.");
      }
      const cleanPrimary = primaryUrl.trim();
      const cleanLan = lanUrl.trim();
      if (cleanPrimary && !normalizeSafeHttpUrl(cleanPrimary)) {
        throw new Error("Only http:// and https:// URLs without embedded credentials are allowed.");
      }
      if (cleanLan && !normalizeSafeHttpUrl(cleanLan)) {
        throw new Error("Only http:// and https:// URLs without embedded credentials are allowed.");
      }
      const clearingAll = !cleanPrimary && !cleanLan;
      if (!clearingAll) {
        const activeUrl = activeEndpoint === "primary" ? cleanPrimary : cleanLan;
        if (!activeUrl) {
          throw new Error("The selected active Calibre-Web endpoint URL cannot be empty.");
        }
      }
      previewCalibreConfig = {
        primaryUrl: cleanPrimary,
        lanUrl: cleanLan,
        activeEndpoint,
      };
      return { ...previewCalibreConfig };
    },
    async libraryExportDossierFile() {
      throw new Error("Exporting dossier files to a local folder requires the desktop app.");
    },
    async calibreBrowserOpen(url) {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        throw new Error("Only http:// and https:// URLs without embedded credentials are allowed.");
      }
      if (typeof window !== "undefined") {
        window.open(canonical, "_blank", "noopener,noreferrer");
      }
      return "external";
    },
    async calibreBrowserNav() {},
    async calibreBrowserBounds() {},
    async calibreBrowserSetVisible() {},
    async calibreBrowserPark() {},
    async calibreBrowserClose() {},

    async listMasteryItems(limit) {
      const cap = limit ?? 500;
      return masteryItems.slice(0, cap).map((item) => ({ ...item }));
    },
    async listDueMasteryItems(nowIso, limit) {
      const cap = limit ?? 100;
      const nowMs = Date.parse(nowIso);
      if (Number.isNaN(nowMs)) {
        throw new Error("Timestamp must be valid RFC 3339.");
      }
      return masteryItems
        .filter((item) => Date.parse(item.dueAt) <= nowMs)
        .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))
        .slice(0, cap)
        .map((item) => ({ ...item }));
    },
    async upsertMasteryItem(input) {
      const title = input.title.trim();
      const prompt = input.prompt.trim();
      if (!title || title.length > 240) {
        throw new Error("Mastery title must be 1..=240 chars.");
      }
      if (!prompt || prompt.length > 4000) {
        throw new Error("Mastery prompt must be 1..=4000 chars.");
      }
      const referenceAnswer = (input.referenceAnswer ?? "").slice(0, 8000);
      const sourceRef = (input.sourceRef ?? "").trim();
      const rung = input.rung ?? 1;
      if (rung < 1 || rung > 4) {
        throw new Error("Mastery rung must be 1..=4.");
      }
      const nowIso = new Date().toISOString();
      if (input.id !== undefined && input.id !== null) {
        const idx = masteryItems.findIndex((item) => item.id === input.id);
        if (idx >= 0) {
          const prev = masteryItems[idx];
          if (prev) {
            const updated: MasteryItem = {
              ...prev,
              title,
              prompt,
              referenceAnswer,
              sourceRef,
              rung,
              updatedAt: nowIso,
            };
            masteryItems = masteryItems.map((item, i) => (i === idx ? updated : item));
            return { ...updated };
          }
        }
      }
      const created: MasteryItem = {
        id: nextMasteryId,
        title,
        prompt,
        referenceAnswer,
        sourceRef,
        rung,
        stability: 1.0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        dueAt: nowIso,
        lastReviewedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextMasteryId += 1;
      masteryItems = [created, ...masteryItems];
      return { ...created };
    },
    async recordMasteryReview(id, rating, advanceRung, nowIso) {
      const nowMs = Date.parse(nowIso);
      if (Number.isNaN(nowMs)) {
        throw new Error("Timestamp must be valid RFC 3339.");
      }
      const existing = masteryItems.find((item) => item.id === id);
      if (!existing) {
        throw new Error(`No mastery item with id ${id}`);
      }
      let { reps, lapses, stability, difficulty, rung } = existing;
      let intervalDays = 1;
      if (rating === 1) {
        lapses += 1;
        reps = 0;
        stability = Math.max(stability * 0.5, 0.5);
        difficulty = Math.min(difficulty + 1.0, 10.0);
        intervalDays = 1;
      } else if (rating === 2) {
        reps += 1;
        stability = Math.min(Math.max(stability * 1.2, 1.0), 36500.0);
        difficulty = Math.min(difficulty + 0.3, 10.0);
        intervalDays = Math.max(Math.round(stability), 1);
      } else if (rating === 3) {
        reps += 1;
        stability = reps === 1 ? 2.0 : Math.min(Math.max(stability * 2.1, 1.0), 36500.0);
        difficulty = Math.max(difficulty - 0.1, 1.0);
        intervalDays = Math.max(Math.round(stability), 1);
      } else {
        reps += 1;
        stability = reps === 1 ? 4.0 : Math.min(Math.max(stability * 2.8, 1.0), 36500.0);
        difficulty = Math.max(difficulty - 0.5, 1.0);
        intervalDays = Math.max(Math.round(stability), 2);
      }
      if (advanceRung && (rating === 3 || rating === 4) && rung < 4) {
        rung += 1;
      }
      const dueAt = new Date(nowMs + intervalDays * 86_400_000).toISOString();
      const updated: MasteryItem = {
        ...existing,
        reps,
        lapses,
        stability,
        difficulty,
        rung,
        dueAt,
        lastReviewedAt: nowIso,
        updatedAt: nowIso,
      };
      masteryItems = masteryItems.map((item) => (item.id === id ? updated : item));
      return { ...updated };
    },
    async deleteMasteryItem(id) {
      masteryItems = masteryItems.filter((item) => item.id !== id);
    },
    async mcpTrustGetPolicy() {
      return {
        globalTier: mcpGlobalTier,
        agentTokens: mcpAgentTokens.map((entry) => ({ ...entry })),
        externalTokens: mcpExternalTokens.map((entry) => ({ ...entry })),
      };
    },
    async mcpTrustSetGlobalTier(tier) {
      mcpGlobalTier = tier;
      return {
        globalTier: mcpGlobalTier,
        agentTokens: mcpAgentTokens.map((entry) => ({ ...entry })),
        externalTokens: mcpExternalTokens.map((entry) => ({ ...entry })),
      };
    },
    async mcpTrustCreateAgentToken(agentId, tier) {
      const exists = agents.some((a) => a.id === agentId);
      if (!exists) {
        throw new Error(`No agent with id ${agentId}`);
      }
      const createdAt = new Date().toISOString();
      mcpAgentTokens = [
        ...mcpAgentTokens.filter((entry) => entry.agentId !== agentId),
        { agentId, tier, createdAt },
      ];
      return {
        agentId,
        tier,
        token: `preview-mcp-token-${agentId}-${Date.now()}`,
      };
    },
    async mcpTrustRevokeAgentToken(agentId) {
      const before = mcpAgentTokens.length;
      mcpAgentTokens = mcpAgentTokens.filter((entry) => entry.agentId !== agentId);
      return mcpAgentTokens.length < before;
    },
    async mcpTrustCreateExternalToken(label, tier) {
      const cleanLabel = validatePreviewExternalLabel(label);
      if (mcpExternalTokens.length >= MAX_EXTERNAL_TOKENS) {
        throw new Error(`Maximum of ${MAX_EXTERNAL_TOKENS} external MCP tokens reached.`);
      }
      const resolvedTier: McpTrustTier = tier ?? "read_only";
      const seq = nextExternalTokenSeq++;
      const hexSeq = seq.toString(16).padStart(12, "0");
      const id = `00000000-0000-4000-8000-${hexSeq}`;
      const record: ExternalTokenView = {
        id,
        label: cleanLabel,
        tier: resolvedTier,
        createdAt: new Date().toISOString(),
      };
      mcpExternalTokens = [...mcpExternalTokens, record];
      const token = `previewext${seq.toString(16).padStart(54, "0")}`;
      return {
        token,
        record: { ...record },
      };
    },
    async mcpTrustRevokeExternalToken(id) {
      const before = mcpExternalTokens.length;
      mcpExternalTokens = mcpExternalTokens.filter((entry) => entry.id !== id);
      return mcpExternalTokens.length < before;
    },
    async getForgejoBadgeConfig(): Promise<ForgejoBadgeConfigView> {
      if (!previewForgejoConfig) {
        return { configured: false, base_url: null, allow_local_http: false };
      }
      return {
        configured: true,
        base_url: previewForgejoConfig.baseUrl,
        allow_local_http: previewForgejoConfig.allowLocalHttp,
      };
    },
    async setForgejoBadgeConfig(baseUrl, token, allowLocalHttp): Promise<ForgejoBadgeConfigView> {
      const normalizedUrl = validatePreviewForgejoBaseUrl(baseUrl, allowLocalHttp);
      const cleanToken = validatePreviewForgejoToken(token);
      previewForgejoConfig = {
        baseUrl: normalizedUrl,
        token: cleanToken,
        allowLocalHttp,
      };
      return {
        configured: true,
        base_url: normalizedUrl,
        allow_local_http: allowLocalHttp,
      };
    },
    async clearForgejoBadgeConfig() {
      previewForgejoConfig = null;
    },
    async fetchForgejoRefStatus(forgejoRef): Promise<ForgejoRefStatus> {
      const canonical = validatePreviewForgejoRef(forgejoRef);
      if (!previewForgejoConfig) {
        throw new Error("Forgejo badges are not configured.");
      }
      const [repoPart = "", numPart = "0"] = canonical.split("#");
      const [owner = "", repo = ""] = repoPart.split("/");
      const number = Number(numPart);
      return {
        forgejo_ref: canonical,
        number,
        title: `Preview issue #${number}`,
        state: "open",
        is_pr: false,
        merged: false,
        url: `${previewForgejoConfig.baseUrl}/${owner}/${repo}/issues/${number}`,
        fetched_at: new Date().toISOString(),
      };
    },
    async enqueueOfflineTurn(agentId, scopeKind, scopeId, prompt) {
      const scope = validatePreviewOutboxScope(scopeKind, scopeId);
      const validPrompt = validatePreviewOutboxPrompt(prompt);
      const agent = agents.find((a) => a.id === agentId);
      if (!agent) {
        throw new Error(`No agent with id ${agentId}`);
      }
      if (!agent.endpoint) {
        throw new Error(`Agent ${agentId} does not have a valid gateway endpoint.`);
      }
      const gatewayOrigin = normalizePreviewGatewayOrigin(agent.endpoint);
      if (previewOfflineOutbox.length >= MAX_OFFLINE_OUTBOX_ROWS) {
        throw new Error(`Offline outbox is full (maximum ${MAX_OFFLINE_OUTBOX_ROWS} items).`);
      }
      const item: OfflineOutboxItem = {
        id: nextOutboxId++,
        agent_id: agentId,
        gateway_origin: gatewayOrigin,
        scope_kind: scope.scopeKind,
        scope_id: scope.scopeId,
        prompt: validPrompt,
        created_at: new Date().toISOString(),
        status: "queued",
        last_error: null,
      };
      previewOfflineOutbox = [...previewOfflineOutbox, item];
      return { ...item };
    },
    async listOfflineOutbox() {
      return previewOfflineOutbox
        .slice()
        .sort((a, b) => a.id - b.id)
        .map((item) => ({ ...item }));
    },
    async updateOfflineOutboxPrompt(id, prompt) {
      const validPrompt = validatePreviewOutboxPrompt(prompt);
      const existing = previewOfflineOutbox.find((item) => item.id === id);
      if (!existing) {
        throw new Error(`No offline outbox item with id ${id}`);
      }
      if (existing.status === "sending") {
        throw new Error("Cannot edit an offline outbox item while it is sending.");
      }
      const updated: OfflineOutboxItem = {
        ...existing,
        prompt: validPrompt,
        status: existing.status === "failed" ? "queued" : existing.status,
        last_error: existing.status === "failed" ? null : existing.last_error,
      };
      previewOfflineOutbox = previewOfflineOutbox.map((item) => (item.id === id ? updated : item));
      return { ...updated };
    },
    async claimNextOfflineOutboxItem(gatewayOrigin) {
      const normalized = normalizePreviewGatewayOrigin(gatewayOrigin);
      const next = previewOfflineOutbox
        .slice()
        .sort((a, b) => a.id - b.id)
        .find((item) => item.gateway_origin === normalized && item.status === "queued");
      if (!next) {
        return null;
      }
      const claimed: OfflineOutboxItem = { ...next, status: "sending" };
      previewOfflineOutbox = previewOfflineOutbox.map((item) =>
        item.id === next.id ? claimed : item,
      );
      return { ...claimed };
    },
    async updateOfflineOutboxStatus(id, status, lastError) {
      const validStatus: OfflineOutboxStatus =
        status === "queued" || status === "sending" || status === "failed"
          ? status
          : (() => {
              throw new Error(
                "Offline outbox status must be 'queued', 'sending', or 'failed'.",
              );
            })();
      const existing = previewOfflineOutbox.find((item) => item.id === id);
      if (!existing) {
        throw new Error(`No offline outbox item with id ${id}`);
      }
      const trimmedErr = lastError?.trim() ?? "";
      const sanitizedErr =
        trimmedErr.length > 0
          ? Array.from(trimmedErr).slice(0, MAX_OFFLINE_OUTBOX_ERROR_CHARS).join("")
          : null;
      const updated: OfflineOutboxItem = {
        ...existing,
        status: validStatus,
        last_error: sanitizedErr,
      };
      previewOfflineOutbox = previewOfflineOutbox.map((item) => (item.id === id ? updated : item));
      return { ...updated };
    },
    async deleteOfflineOutboxItem(id) {
      const existing = previewOfflineOutbox.find((item) => item.id === id);
      if (!existing || existing.status === "sending") {
        return false;
      }
      previewOfflineOutbox = previewOfflineOutbox.filter((item) => item.id !== id);
      return true;
    },
    async openDockedSlotExternal(slot, url) {
      validatePreviewDockedExternalUrl(slot, url);
    },
    async agentTelemetrySummary() {
      const rows: AgentTelemetryRow[] = [];
      for (const agent of agents) {
        const msgs = agentLines.filter(
          (m) => m.agent_id === agent.id && m.role === "assistant",
        );
        if (msgs.length === 0) {
          continue;
        }
        const totalPromptTokens = msgs.reduce((sum, m) => sum + (m.prompt_tokens ?? 0), 0);
        const totalCompletionTokens = msgs.reduce((sum, m) => sum + (m.completion_tokens ?? 0), 0);
        const elapsedSum = msgs.reduce((sum, m) => sum + (m.elapsed_ms ?? 0), 0);
        rows.push({
          agentId: agent.id,
          turnCount: msgs.length,
          totalPromptTokens,
          totalCompletionTokens,
          avgElapsedMs: Math.round(elapsedSum / msgs.length),
        });
      }
      return rows;
    },
    async streamCouncilTurn(turnId, sessionId, agentId, roleLens, _prompt, onEvent) {
      const agent = agents.find((a) => a.id === agentId);
      const targetKey = `council:${sessionId}:${agentId}`;
      const text = `[${roleLens || "Council"}] Preview response from ${agent?.name ?? `Agent #${agentId}`}.`;
      onEvent({
        turn_id: turnId,
        target_key: targetKey,
        agent_name: agent?.name ?? null,
        kind: "delta",
        text,
        prompt_tokens: 12,
        completion_tokens: 18,
      });
      onEvent({
        turn_id: turnId,
        target_key: targetKey,
        agent_name: agent?.name ?? null,
        kind: "done",
        text: "",
        prompt_tokens: 12,
        completion_tokens: 18,
      });
    },

    async authGetStatus() {
      return {
        signed_in: false,
        needs_reauth: false,
        server_url: "",
        account_id: "",
        username: "",
        is_owner: false,
        totp_enabled: false,
        device_id: "",
        device_name: "",
        using_local_http: false,
        keychain_available: true,
        local_lock_enabled: false,
        local_lock_timeout_secs: 0,
        is_locked: false,
      };
    },
    async authRegister() {
      throw new Error("Sync Account registration requires the desktop app.");
    },
    async authLogin() {
      throw new Error("Sync Account sign-in requires the desktop app.");
    },
    async authVerifyTotp() {
      throw new Error("2FA verification requires the desktop app.");
    },
    async authLogout() {
      bus.emit("auth-updated", undefined);
    },
    async authTotpBegin() {
      throw new Error("2FA setup requires the desktop app.");
    },
    async authTotpConfirm() {
      throw new Error("2FA setup requires the desktop app.");
    },
    async authTotpDisable() {
      throw new Error("2FA management requires the desktop app.");
    },
    async authListDevices() {
      return [];
    },
    async authRevokeDevice() {
      throw new Error("Device management requires the desktop app.");
    },
    async authCreateInvite() {
      throw new Error("Creating invites requires the desktop app.");
    },
    async localLockEnable() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockChangePassphrase() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockUpdateTimeout() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockDisable() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockLockNow() {
      throw new Error("Local App Lock requires the desktop app.");
    },
    async localLockUnlock() {
      bus.emit("auth-updated", undefined);
      return { unlocked: true, attempts_remaining: 5, cooldown_secs_remaining: 0 };
    },
    async syncGetStatus() {
      return {
        enabled: false,
        key_loaded: false,
        server_key_check_initialized: null,
        syncing: false,
        last_synced_at: null,
        pending_outbox_count: 0,
        last_error: null,
        account_bytes: null,
        quota_bytes: null,
        held_entity_types: [],
        held_notice: null,
        quarantined_count: 0,
        quarantined_notice: null,
      };
    },
    async syncGenerateRecoveryKey() {
      throw new Error("E2EE Sync requires the desktop app.");
    },
    async syncImportRecoveryKey() {
      throw new Error("E2EE Sync requires the desktop app.");
    },
    async syncNow() {
      throw new Error("E2EE Sync requires the desktop app.");
    },
    async onboardingGetState() {
      return {
        completed: previewOnboardingCompleted,
        completed_at: previewOnboardingCompleted ? nowStamp() : null,
        local_hermes_detected: false,
      };
    },
    async onboardingComplete() {
      previewOnboardingCompleted = true;
      bus.emit("onboarding-updated", undefined);
      return { completed: true, completed_at: nowStamp(), local_hermes_detected: false };
    },
    async onboardingReset() {
      previewOnboardingCompleted = false;
      bus.emit("onboarding-updated", undefined);
      return { completed: false, completed_at: null, local_hermes_detected: false };
    },
    async getTraySettings() {
      return {
        close_to_tray: previewCloseToTray,
        tray_available: false,
      };
    },
    async setTraySettings(closeToTray) {
      previewCloseToTray = Boolean(closeToTray);
      return {
        close_to_tray: previewCloseToTray,
        tray_available: false,
      };
    },
    async quitApp() {
      // No-op in browser preview mode.
    },
  };
}
