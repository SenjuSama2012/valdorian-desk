import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";

export const ROOM_UI_STATE_STORAGE_KEY = "valdorian:room-ui-state:v1";
export const MAX_RECORD_ENTRIES = 256;
export const MAX_RECENT_CARDS = 8;
export const APP_ZOOM_MIN = 0.8;
export const APP_ZOOM_MAX = 1.5;
export const APP_ZOOM_STEP = 0.05;
export const APP_ZOOM_DEFAULT = 1.0;
export const MAX_AUDIO_SINK_NAME_CHARS = 256;
export const MAX_PINNED_MODELS = 50;
export const MAX_MODEL_ID_CHARS = 128;
export const AGENT_DRAWER_WIDTH_MIN = 360;
export const AGENT_DRAWER_WIDTH_MAX = 760;
export const AGENT_DRAWER_WIDTH_DEFAULT = 440;
export const LYCEUM_SIDEBAR_WIDTH_MIN = 220;
export const LYCEUM_SIDEBAR_WIDTH_MAX = 480;
export const LYCEUM_SIDEBAR_WIDTH_DEFAULT = 264;
export const MAX_VAULT_ID_CHARS = 128;
export const LYCEUM_DRAFTS_STORAGE_KEY = "__drafts__";
export const MAX_LYCEUM_SESSION_PANES = 3;
export const MAX_LYCEUM_SESSION_TABS = 24;
export const MAX_LYCEUM_SESSION_STORAGES = 32;
export const MAX_LYCEUM_REL_PATH_CHARS = 512;

export type LyceumTreeSortMode = "alpha_asc" | "mtime_desc";
export type CalendarViewMode = "month" | "week" | "day";
export type PaperSurfaceId =
  | "clean-matte"
  | "cotton-vellum"
  | "ruled-linen"
  | "parchment-scriptorium"
  | "slate-felt";

export const PAPER_SURFACE_IDS: readonly PaperSurfaceId[] = [
  "clean-matte",
  "cotton-vellum",
  "ruled-linen",
  "parchment-scriptorium",
  "slate-felt",
];

const PAPER_SURFACE_SET: ReadonlySet<string> = new Set<PaperSurfaceId>(PAPER_SURFACE_IDS);

export function isPaperSurfaceId(value: unknown): value is PaperSurfaceId {
  return typeof value === "string" && PAPER_SURFACE_SET.has(value);
}

export type LyceumTabRef =
  | { kind: "draft"; draftId: number }
  | { kind: "vault"; vaultId: string; relPath: string };

export interface LyceumPaneSession {
  tabs: LyceumTabRef[];
  activeKey: string | null;
}

export interface LyceumStorageSession {
  panes: LyceumPaneSession[];
}

export type BrowserSlotKey = "research" | "calibre";
export type BrowserPreferredMode = "embedded" | "window";

export type BuiltinResearchSearchEngineId =
  | "duckduckgo"
  | "brave"
  | "google"
  | "startpage"
  | "kagi"
  | "grokipedia";

export type ResearchSearchEngineId =
  | BuiltinResearchSearchEngineId
  | `custom:${string}`;

export const CUSTOM_SEARCH_ENGINE_ID_RE = /^custom:[a-z0-9-]{1,32}$/;

export const DEFAULT_RESEARCH_SEARCH_ENGINE: BuiltinResearchSearchEngineId = "duckduckgo";

export const RESEARCH_SEARCH_ENGINES: readonly {
  id: BuiltinResearchSearchEngineId;
  label: string;
}[] = [
  { id: "duckduckgo", label: "DuckDuckGo" },
  { id: "brave", label: "Brave" },
  { id: "google", label: "Google" },
  { id: "startpage", label: "Startpage" },
  { id: "kagi", label: "Kagi" },
  { id: "grokipedia", label: "Grokipedia" },
];

const ALLOWED_BROWSER_SLOTS: readonly BrowserSlotKey[] = ["research", "calibre"];
const RESEARCH_SEARCH_ENGINE_SET: ReadonlySet<string> = new Set<BuiltinResearchSearchEngineId>(
  RESEARCH_SEARCH_ENGINES.map((entry) => entry.id),
);

export type ColumnSortMode =
  | "manual"
  | "priority_asc"
  | "priority_desc"
  | "due_asc"
  | "title_asc";

export type AgentSortMode = "recent" | "active_first" | "alpha_asc" | "alpha_desc";

export interface RecentCardRef {
  boardId: number;
  cardId: number;
  touchedAt: number;
}

export interface RoomUiState {
  collapsedBoardGroups: Record<string, boolean>;
  columnSortById: Record<string, ColumnSortMode>;
  collapsedAssigneeGroups: Record<string, boolean>;
  collapsedChatHosts: Record<string, boolean>;
  collapsedGateways: Record<string, boolean>;
  collapsedMcpGateways: Record<string, boolean>;
  chatAgentSort: AgentSortMode;
  recentlyTouchedCards: RecentCardRef[];
  pinnedModels: string[];
  trayHintDismissed: boolean;
  appZoom: number;
  ultrawideStudio: boolean;
  factionMotion: boolean;
  ceremonies: boolean;
  pdfTwoPageSpread: boolean | null;
  preferredAudioSinkName: string | null;
  browserPreferredMode: Partial<Record<BrowserSlotKey, BrowserPreferredMode>>;
  researchSearchEngine: ResearchSearchEngineId;
  agentDrawerWidthPx: number;
  lyceumSidebarWidthPx: number;
  lyceumActiveVaultId: string;
  lyceumCollapsedFolders: Record<string, boolean>;
  lyceumTreeSort: LyceumTreeSortMode;
  lyceumSessionByStorage: Record<string, LyceumStorageSession>;
  lyceumPaperByPane: Record<string, PaperSurfaceId>;
  libraryStudyCoachAgentId: number | null;
  libraryResearchAgentId: number | null;
  calendarView: CalendarViewMode;
}

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const COLUMN_SORT_MODES: ReadonlySet<string> = new Set<ColumnSortMode>([
  "manual",
  "priority_asc",
  "priority_desc",
  "due_asc",
  "title_asc",
]);

const AGENT_SORT_MODES: ReadonlySet<string> = new Set<AgentSortMode>([
  "recent",
  "active_first",
  "alpha_asc",
  "alpha_desc",
]);

const LYCEUM_TREE_SORT_MODES: ReadonlySet<string> = new Set<LyceumTreeSortMode>([
  "alpha_asc",
  "mtime_desc",
]);

const CALENDAR_VIEW_MODES: ReadonlySet<string> = new Set<CalendarViewMode>([
  "month",
  "week",
  "day",
]);

function isLyceumTreeSortMode(value: unknown): value is LyceumTreeSortMode {
  return typeof value === "string" && LYCEUM_TREE_SORT_MODES.has(value);
}

export function isCalendarViewMode(value: unknown): value is CalendarViewMode {
  return typeof value === "string" && CALENDAR_VIEW_MODES.has(value);
}

export function lyceumTabRefKey(ref: LyceumTabRef): string {
  return ref.kind === "draft" ? `draft:${ref.draftId}` : `vault:${ref.vaultId}:${ref.relPath}`;
}

export function isValidLyceumVaultId(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  if (value.length === 0 || value.length > MAX_VAULT_ID_CHARS) {
    return false;
  }
  if (value.trim() !== value) {
    return false;
  }
  if (isForbiddenRecordKey(value)) {
    return false;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  return true;
}

export function isValidLyceumRelPath(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  if (value.length === 0 || value.length > MAX_LYCEUM_REL_PATH_CHARS) {
    return false;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  if (value.startsWith("/") || value.includes("\\")) {
    return false;
  }
  const segments = value.split("/");
  for (const seg of segments) {
    if (seg.length === 0 || seg === "." || seg === "..") {
      return false;
    }
  }
  return true;
}

export function parseLyceumTabRef(raw: unknown): LyceumTabRef | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const kind: unknown = hasOwn(raw, "kind") ? Reflect.get(raw, "kind") : null;
  if (kind === "draft") {
    const draftId: unknown = hasOwn(raw, "draftId") ? Reflect.get(raw, "draftId") : null;
    if (!isPositiveSafeInt(draftId)) {
      return null;
    }
    return { kind: "draft", draftId };
  }
  if (kind === "vault") {
    const vaultId: unknown = hasOwn(raw, "vaultId") ? Reflect.get(raw, "vaultId") : null;
    const relPath: unknown = hasOwn(raw, "relPath") ? Reflect.get(raw, "relPath") : null;
    if (!isValidLyceumVaultId(vaultId) || !isValidLyceumRelPath(relPath)) {
      return null;
    }
    return { kind: "vault", vaultId, relPath };
  }
  return null;
}

function parsePositiveAgentIdOrNull(raw: unknown): number | null {
  return isPositiveSafeInt(raw) ? raw : null;
}

export function parseLyceumStorageSession(raw: unknown): LyceumStorageSession | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const rawPanes: unknown = hasOwn(raw, "panes") ? Reflect.get(raw, "panes") : null;
  if (!Array.isArray(rawPanes)) {
    return null;
  }
  const panes: LyceumPaneSession[] = [];
  let totalTabs = 0;
  for (const rawPane of rawPanes) {
    if (panes.length >= MAX_LYCEUM_SESSION_PANES) {
      break;
    }
    if (typeof rawPane !== "object" || rawPane === null || Array.isArray(rawPane)) {
      continue;
    }
    const rawTabs: unknown = hasOwn(rawPane, "tabs") ? Reflect.get(rawPane, "tabs") : null;
    if (!Array.isArray(rawTabs)) {
      continue;
    }
    const tabs: LyceumTabRef[] = [];
    const paneKeys = new Set<string>();
    for (const item of rawTabs) {
      if (totalTabs >= MAX_LYCEUM_SESSION_TABS) {
        break;
      }
      const ref = parseLyceumTabRef(item);
      if (!ref) {
        continue;
      }
      const key = lyceumTabRefKey(ref);
      if (paneKeys.has(key)) {
        continue;
      }
      paneKeys.add(key);
      tabs.push(ref);
      totalTabs += 1;
    }
    const rawActive: unknown = hasOwn(rawPane, "activeKey")
      ? Reflect.get(rawPane, "activeKey")
      : null;
    const activeKey =
      typeof rawActive === "string" && paneKeys.has(rawActive)
        ? rawActive
        : tabs[0]
          ? lyceumTabRefKey(tabs[0])
          : null;
    panes.push({ tabs, activeKey });
  }
  return { panes };
}

export function parseLyceumSessionByStorage(
  raw: unknown,
): Record<string, LyceumStorageSession> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, LyceumStorageSession> = {};
  let count = 0;
  for (const key of Object.keys(raw)) {
    if (count >= MAX_LYCEUM_SESSION_STORAGES) {
      break;
    }
    if (isForbiddenRecordKey(key) || !hasOwn(raw, key)) {
      continue;
    }
    if (key !== LYCEUM_DRAFTS_STORAGE_KEY && !isValidLyceumVaultId(key)) {
      continue;
    }
    const session = parseLyceumStorageSession(Reflect.get(raw, key));
    if (session) {
      Object.defineProperty(out, key, {
        value: session,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      count += 1;
    }
  }
  return out;
}

export function clampLyceumSidebarWidth(raw: unknown, viewportWidth?: number): number {
  const safeViewport =
    viewportWidth !== undefined && Number.isFinite(viewportWidth) && viewportWidth > 0
      ? viewportWidth
      : 1440;
  const maxWidth = Math.min(
    LYCEUM_SIDEBAR_WIDTH_MAX,
    Math.max(LYCEUM_SIDEBAR_WIDTH_MIN, Math.floor(safeViewport * 0.45)),
  );
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return Math.min(Math.max(LYCEUM_SIDEBAR_WIDTH_DEFAULT, LYCEUM_SIDEBAR_WIDTH_MIN), maxWidth);
  }
  return Math.min(Math.max(Math.round(raw), LYCEUM_SIDEBAR_WIDTH_MIN), maxWidth);
}

export function sanitizeLyceumActiveVaultId(value: unknown): string {
  if (typeof value !== "string") {
    return "desk";
  }
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_VAULT_ID_CHARS ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return "desk";
  }
  return trimmed;
}

export function isForbiddenRecordKey(key: string): boolean {
  return key.length === 0 || FORBIDDEN_KEYS.has(key);
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isColumnSortMode(value: unknown): value is ColumnSortMode {
  return typeof value === "string" && COLUMN_SORT_MODES.has(value);
}

function isAgentSortMode(value: unknown): value is AgentSortMode {
  return typeof value === "string" && AGENT_SORT_MODES.has(value);
}

export function isResearchSearchEngineId(value: unknown): value is ResearchSearchEngineId {
  return (
    typeof value === "string" &&
    (RESEARCH_SEARCH_ENGINE_SET.has(value) || CUSTOM_SEARCH_ENGINE_ID_RE.test(value))
  );
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isFiniteNonNegNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function clampAppZoom(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return APP_ZOOM_DEFAULT;
  }
  const clamped = Math.min(APP_ZOOM_MAX, Math.max(APP_ZOOM_MIN, value));
  return Math.round(clamped * 100) / 100;
}

export function sanitizeAudioSinkName(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_AUDIO_SINK_NAME_CHARS) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return null;
    }
  }
  return trimmed;
}

function parseBrowserPreferredMode(
  raw: unknown,
): Partial<Record<BrowserSlotKey, BrowserPreferredMode>> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: Partial<Record<BrowserSlotKey, BrowserPreferredMode>> = {};
  for (const slot of ALLOWED_BROWSER_SLOTS) {
    if (!hasOwn(raw, slot)) {
      continue;
    }
    const value: unknown = Reflect.get(raw, slot);
    if (value === "embedded" || value === "window") {
      Object.defineProperty(out, slot, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

/**
 * Prototype-pollution-safe plain record sanitizer.
 * Rejects `__proto__`, `constructor`, and `prototype`, reads own properties via `Object.hasOwn`,
 * validates each value with `valueGuard`, and caps entries at `<= 256`.
 */
export function safeParseRecord<T>(
  raw: unknown,
  valueGuard: (value: unknown) => value is T,
  maxEntries: number = MAX_RECORD_ENTRIES,
): Record<string, T> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, T> = {};
  const limit = Math.max(0, Math.min(Math.floor(maxEntries), MAX_RECORD_ENTRIES));
  let count = 0;
  for (const key of Object.keys(raw)) {
    if (count >= limit) {
      break;
    }
    if (isForbiddenRecordKey(key) || !hasOwn(raw, key)) {
      continue;
    }
    const value: unknown = Reflect.get(raw, key);
    if (valueGuard(value)) {
      Object.defineProperty(out, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      count += 1;
    }
  }
  return out;
}

/**
 * Convenience helper for other `localStorage` JSON maps (e.g., focus estimates, word goals)
 * to share the exact same prototype-pollution & entry-cap hardening.
 */
export function safeParseStorageRecord<T>(
  rawJson: string | null,
  valueGuard: (value: unknown) => value is T,
  maxEntries: number = MAX_RECORD_ENTRIES,
): Record<string, T> {
  if (!rawJson) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(rawJson);
    return safeParseRecord(parsed, valueGuard, maxEntries);
  } catch {
    return {};
  }
}

export function createDefaultRoomUiState(): RoomUiState {
  return {
    collapsedBoardGroups: {},
    columnSortById: {},
    collapsedAssigneeGroups: {},
    collapsedChatHosts: {},
    collapsedGateways: {},
    collapsedMcpGateways: {},
    chatAgentSort: "recent",
    recentlyTouchedCards: [],
    pinnedModels: [],
    trayHintDismissed: false,
    appZoom: APP_ZOOM_DEFAULT,
    ultrawideStudio: false,
    factionMotion: true,
    ceremonies: true,
    pdfTwoPageSpread: null,
    preferredAudioSinkName: null,
    browserPreferredMode: {},
    researchSearchEngine: DEFAULT_RESEARCH_SEARCH_ENGINE,
    agentDrawerWidthPx: AGENT_DRAWER_WIDTH_DEFAULT,
    lyceumSidebarWidthPx: LYCEUM_SIDEBAR_WIDTH_DEFAULT,
    lyceumActiveVaultId: "desk",
    lyceumCollapsedFolders: {},
    lyceumTreeSort: "alpha_asc",
    lyceumSessionByStorage: {},
    lyceumPaperByPane: {},
    libraryStudyCoachAgentId: null,
    libraryResearchAgentId: null,
    calendarView: "month",
  };
}

export function clampAgentDrawerWidth(raw: unknown, viewportWidth: number): number {
  const safeViewport = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const maxWidth = Math.min(AGENT_DRAWER_WIDTH_MAX, Math.max(0, Math.floor(safeViewport * 0.8)));
  const effectiveMin = Math.min(AGENT_DRAWER_WIDTH_MIN, maxWidth);
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return Math.min(Math.max(AGENT_DRAWER_WIDTH_DEFAULT, effectiveMin), maxWidth);
  }
  return Math.min(Math.max(Math.round(raw), effectiveMin), maxWidth);
}

function parseRecentCards(raw: unknown): RecentCardRef[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: RecentCardRef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_RECENT_CARDS) {
      break;
    }
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      continue;
    }
    const boardId: unknown = hasOwn(item, "boardId") ? Reflect.get(item, "boardId") : null;
    const cardId: unknown = hasOwn(item, "cardId") ? Reflect.get(item, "cardId") : null;
    const touchedAt: unknown = hasOwn(item, "touchedAt")
      ? Reflect.get(item, "touchedAt")
      : null;
    if (
      !isPositiveSafeInt(boardId) ||
      !isPositiveSafeInt(cardId) ||
      !isFiniteNonNegNumber(touchedAt)
    ) {
      continue;
    }
    const dedupeKey = `${boardId}:${cardId}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    // Intentionally IDs + timestamp only — zero plaintext titles.
    out.push({ boardId, cardId, touchedAt });
  }
  return out;
}

export function sanitizeModelId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const stripped = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (stripped.length === 0 || stripped.length > MAX_MODEL_ID_CHARS) {
    return null;
  }
  return stripped;
}

export function parsePinnedModels(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_PINNED_MODELS) {
      break;
    }
    const clean = sanitizeModelId(item);
    if (!clean || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function sanitizeRoomUiState(raw: unknown): RoomUiState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return createDefaultRoomUiState();
  }
  const getOwn = (key: string): unknown =>
    hasOwn(raw, key) ? Reflect.get(raw, key) : undefined;

  const rawChatSort = getOwn("chatAgentSort");
  const rawUltrawide = getOwn("ultrawideStudio");
  const rawFactionMotion = getOwn("factionMotion");
  const rawCeremonies = getOwn("ceremonies");
  const rawPdfSpread = getOwn("pdfTwoPageSpread");
  const rawSearchEngine = getOwn("researchSearchEngine");
  const rawTrayHintDismissed = getOwn("trayHintDismissed");
  return {
    collapsedBoardGroups: safeParseRecord(getOwn("collapsedBoardGroups"), isBoolean),
    columnSortById: safeParseRecord(getOwn("columnSortById"), isColumnSortMode),
    collapsedAssigneeGroups: safeParseRecord(getOwn("collapsedAssigneeGroups"), isBoolean),
    collapsedChatHosts: safeParseRecord(getOwn("collapsedChatHosts"), isBoolean),
    collapsedGateways: safeParseRecord(getOwn("collapsedGateways"), isBoolean),
    collapsedMcpGateways: safeParseRecord(getOwn("collapsedMcpGateways"), isBoolean),
    chatAgentSort: isAgentSortMode(rawChatSort) ? rawChatSort : "recent",
    recentlyTouchedCards: parseRecentCards(getOwn("recentlyTouchedCards")),
    pinnedModels: parsePinnedModels(getOwn("pinnedModels")),
    trayHintDismissed: typeof rawTrayHintDismissed === "boolean" ? rawTrayHintDismissed : false,
    appZoom: clampAppZoom(getOwn("appZoom")),
    ultrawideStudio: typeof rawUltrawide === "boolean" ? rawUltrawide : false,
    factionMotion: typeof rawFactionMotion === "boolean" ? rawFactionMotion : true,
    ceremonies: typeof rawCeremonies === "boolean" ? rawCeremonies : true,
    pdfTwoPageSpread: typeof rawPdfSpread === "boolean" ? rawPdfSpread : null,
    preferredAudioSinkName: sanitizeAudioSinkName(getOwn("preferredAudioSinkName")),
    browserPreferredMode: parseBrowserPreferredMode(getOwn("browserPreferredMode")),
    researchSearchEngine: isResearchSearchEngineId(rawSearchEngine)
      ? rawSearchEngine
      : DEFAULT_RESEARCH_SEARCH_ENGINE,
    agentDrawerWidthPx: (() => {
      const rawWidth = getOwn("agentDrawerWidthPx");
      if (typeof rawWidth !== "number" || !Number.isFinite(rawWidth)) {
        return AGENT_DRAWER_WIDTH_DEFAULT;
      }
      return Math.min(Math.max(Math.round(rawWidth), AGENT_DRAWER_WIDTH_MIN), AGENT_DRAWER_WIDTH_MAX);
    })(),
    lyceumSidebarWidthPx: clampLyceumSidebarWidth(getOwn("lyceumSidebarWidthPx")),
    lyceumActiveVaultId: sanitizeLyceumActiveVaultId(getOwn("lyceumActiveVaultId")),
    lyceumCollapsedFolders: safeParseRecord(getOwn("lyceumCollapsedFolders"), isBoolean),
    lyceumTreeSort: (() => {
      const rawSort = getOwn("lyceumTreeSort");
      return isLyceumTreeSortMode(rawSort) ? rawSort : "alpha_asc";
    })(),
    lyceumSessionByStorage: parseLyceumSessionByStorage(getOwn("lyceumSessionByStorage")),
    lyceumPaperByPane: (() => {
      const raw = safeParseRecord(getOwn("lyceumPaperByPane"), isPaperSurfaceId);
      const filtered: Record<string, PaperSurfaceId> = {};
      for (const slot of ["0", "1", "2"]) {
        if (Object.prototype.hasOwnProperty.call(raw, slot)) {
          const val = raw[slot];
          if (val !== undefined && val !== "clean-matte") {
            Object.defineProperty(filtered, slot, {
              value: val,
              enumerable: true,
              writable: true,
              configurable: true,
            });
          }
        }
      }
      return filtered;
    })(),
    libraryStudyCoachAgentId: parsePositiveAgentIdOrNull(getOwn("libraryStudyCoachAgentId")),
    libraryResearchAgentId: parsePositiveAgentIdOrNull(getOwn("libraryResearchAgentId")),
    calendarView: (() => {
      const rawView = getOwn("calendarView");
      return isCalendarViewMode(rawView) ? rawView : "month";
    })(),
  };
}

export function parseRoomUiState(raw: string | null): RoomUiState {
  if (!raw) {
    return createDefaultRoomUiState();
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return sanitizeRoomUiState(parsed);
  } catch {
    return createDefaultRoomUiState();
  }
}

export function recordRecentCard(
  list: readonly RecentCardRef[],
  boardId: number,
  cardId: number,
  touchedAt: number = Date.now(),
): RecentCardRef[] {
  if (!isPositiveSafeInt(boardId) || !isPositiveSafeInt(cardId)) {
    return [...list].slice(0, MAX_RECENT_CARDS);
  }
  const safeTouchedAt = isFiniteNonNegNumber(touchedAt) ? touchedAt : Date.now();
  const filtered = list.filter(
    (entry) => !(entry.boardId === boardId && entry.cardId === cardId),
  );
  return [{ boardId, cardId, touchedAt: safeTouchedAt }, ...filtered].slice(0, MAX_RECENT_CARDS);
}

export function toggleCollapsedKey(
  record: Readonly<Record<string, boolean>>,
  key: string,
  defaultCollapsed = false,
): Record<string, boolean> {
  if (isForbiddenRecordKey(key)) {
    return safeParseRecord(record, isBoolean);
  }
  const current = safeParseRecord(record, isBoolean);
  const existing = hasOwn(current, key) ? current[key] : undefined;
  const nextVal = existing === undefined ? !defaultCollapsed : !existing;
  const keys = Object.keys(current);
  if (existing === undefined && keys.length >= MAX_RECORD_ENTRIES) {
    const oldestKey = keys[0];
    if (oldestKey !== undefined) {
      delete current[oldestKey];
    }
  }
  Object.defineProperty(current, key, {
    value: nextVal,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return current;
}

const SERVER_SNAPSHOT: RoomUiState = createDefaultRoomUiState();
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined = undefined;
let cachedState: RoomUiState = SERVER_SNAPSHOT;
let storageListenerAttached = false;

function readRawStorage(): string | null {
  if (typeof globalThis.localStorage === "undefined") {
    return null;
  }
  try {
    return globalThis.localStorage.getItem(ROOM_UI_STATE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeRawStorage(serialized: string): void {
  if (typeof globalThis.localStorage === "undefined") {
    return;
  }
  try {
    globalThis.localStorage.setItem(ROOM_UI_STATE_STORAGE_KEY, serialized);
  } catch {
    // Ignore quota or storage unavailability errors.
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function ensureStorageListener(): void {
  if (storageListenerAttached || typeof window === "undefined") {
    return;
  }
  storageListenerAttached = true;
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === ROOM_UI_STATE_STORAGE_KEY) {
      cachedRaw = undefined;
      notifyListeners();
    }
  });
}

export function readRoomUiState(): RoomUiState {
  if (typeof globalThis.localStorage === "undefined") {
    return cachedState;
  }
  const raw = readRawStorage();
  if (cachedRaw !== undefined && raw === cachedRaw) {
    return cachedState;
  }
  cachedRaw = raw;
  cachedState = parseRoomUiState(raw);
  return cachedState;
}

export function updateRoomUiState(updater: (prev: RoomUiState) => RoomUiState): RoomUiState {
  const prev = readRoomUiState();
  const next = sanitizeRoomUiState(updater(prev));
  const serialized = JSON.stringify(next);
  writeRawStorage(serialized);
  cachedRaw = serialized;
  cachedState = next;
  notifyListeners();
  return next;
}

export function subscribeRoomUiState(listener: () => void): () => void {
  ensureStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setAppZoomState(factor: number): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    appZoom: clampAppZoom(factor),
  }));
}

export function stepAppZoom(delta: number): RoomUiState {
  if (!Number.isFinite(delta)) {
    return readRoomUiState();
  }
  return updateRoomUiState((prev) => ({
    ...prev,
    appZoom: clampAppZoom(prev.appZoom + delta),
  }));
}

export function setUltrawideStudio(enabled: boolean): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    ultrawideStudio: Boolean(enabled),
  }));
}

export function setFactionMotion(enabled: boolean): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    factionMotion: Boolean(enabled),
  }));
}

export function setCeremonies(enabled: boolean): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    ceremonies: Boolean(enabled),
  }));
}

export function setLyceumPaperForPane(slotKey: string, surface: PaperSurfaceId): RoomUiState {
  if (!["0", "1", "2"].includes(slotKey) || !isPaperSurfaceId(surface)) {
    return readRoomUiState();
  }
  return updateRoomUiState((prev) => {
    const next = safeParseRecord(prev.lyceumPaperByPane, isPaperSurfaceId);
    if (surface === "clean-matte") {
      delete next[slotKey];
    } else {
      Object.defineProperty(next, slotKey, {
        value: surface,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return {
      ...prev,
      lyceumPaperByPane: next,
    };
  });
}

export function setPdfTwoPageSpread(enabled: boolean | null): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    pdfTwoPageSpread: typeof enabled === "boolean" ? enabled : null,
  }));
}

export function setPreferredAudioSinkName(name: string | null): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    preferredAudioSinkName: sanitizeAudioSinkName(name),
  }));
}

export function setBrowserPreferredMode(
  slot: BrowserSlotKey,
  mode: BrowserPreferredMode,
): RoomUiState {
  if (slot !== "research" && slot !== "calibre") {
    return readRoomUiState();
  }
  if (mode !== "embedded" && mode !== "window") {
    return readRoomUiState();
  }
  return updateRoomUiState((prev) => {
    const nextMap = parseBrowserPreferredMode(prev.browserPreferredMode);
    Object.defineProperty(nextMap, slot, {
      value: mode,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    return {
      ...prev,
      browserPreferredMode: nextMap,
    };
  });
}

export function setResearchSearchEngine(engine: ResearchSearchEngineId): RoomUiState {
  if (!isResearchSearchEngineId(engine)) {
    return readRoomUiState();
  }
  return updateRoomUiState((prev) => ({
    ...prev,
    researchSearchEngine: engine,
  }));
}

export function setTrayHintDismissed(dismissed: boolean): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    trayHintDismissed: Boolean(dismissed),
  }));
}

export function pinCustomModel(modelId: string): RoomUiState {
  const clean = sanitizeModelId(modelId);
  if (!clean) {
    return readRoomUiState();
  }
  return updateRoomUiState((prev) => ({
    ...prev,
    pinnedModels: [clean, ...prev.pinnedModels.filter((m) => m !== clean)].slice(
      0,
      MAX_PINNED_MODELS,
    ),
  }));
}

export function unpinCustomModel(modelId: string): RoomUiState {
  return updateRoomUiState((prev) => ({
    ...prev,
    pinnedModels: prev.pinnedModels.filter((m) => m !== modelId),
  }));
}

export function setGatewayCollapsed(gatewayId: string, collapsed: boolean): RoomUiState {
  if (isForbiddenRecordKey(gatewayId)) {
    return readRoomUiState();
  }
  return updateRoomUiState((prev) => {
    const next = safeParseRecord(prev.collapsedGateways, isBoolean);
    const keys = Object.keys(next);
    if (!hasOwn(next, gatewayId) && keys.length >= MAX_RECORD_ENTRIES) {
      const oldest = keys[0];
      if (oldest !== undefined) {
        delete next[oldest];
      }
    }
    Object.defineProperty(next, gatewayId, {
      value: Boolean(collapsed),
      enumerable: true,
      writable: true,
      configurable: true,
    });
    return { ...prev, collapsedGateways: next };
  });
}

export const CALIBRE_SESSION_URL_PREFIX = "valdorian:calibre-url:v1:";

export function readCalibreSessionUrl(endpointKey: string): string | null {
  if (!endpointKey || typeof globalThis.sessionStorage === "undefined") {
    return null;
  }
  try {
    const val = globalThis.sessionStorage.getItem(`${CALIBRE_SESSION_URL_PREFIX}${endpointKey}`);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function writeCalibreSessionUrl(endpointKey: string, url: string): void {
  if (!endpointKey || !url || typeof globalThis.sessionStorage === "undefined") {
    return;
  }
  try {
    globalThis.sessionStorage.setItem(`${CALIBRE_SESSION_URL_PREFIX}${endpointKey}`, url);
  } catch {
    // Ignore sessionStorage quota or availability errors.
  }
}

export function clearCalibreSessionUrl(endpointKey: string): void {
  if (!endpointKey || typeof globalThis.sessionStorage === "undefined") {
    return;
  }
  try {
    globalThis.sessionStorage.removeItem(`${CALIBRE_SESSION_URL_PREFIX}${endpointKey}`);
  } catch {
    // Ignore sessionStorage availability errors.
  }
}

export function purgeCalibreUrlsFromSessionStorage(): void {
  if (typeof globalThis.sessionStorage === "undefined") {
    return;
  }
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < globalThis.sessionStorage.length; i += 1) {
      const key = globalThis.sessionStorage.key(i);
      if (key && key.startsWith(CALIBRE_SESSION_URL_PREFIX)) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      globalThis.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore sessionStorage availability errors.
  }
}

export function createRoomUiSnapshotGetter<T>(
  selector: (state: RoomUiState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): () => T {
  let last: { has: false } | { has: true; value: T } = { has: false };
  return () => {
    const next = selector(readRoomUiState());
    if (last.has && isEqual(last.value, next)) {
      return last.value;
    }
    last = { has: true, value: next };
    return next;
  };
}

export function useRoomUiSelector<T>(
  selector: (state: RoomUiState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const isEqualRef = useRef(isEqual);
  isEqualRef.current = isEqual;
  const getSnapshot = useMemo(
    () =>
      createRoomUiSnapshotGetter(
        (state) => selectorRef.current(state),
        (a, b) => isEqualRef.current(a, b),
      ),
    [],
  );

  const getServerSnapshot = useCallback((): T => selectorRef.current(SERVER_SNAPSHOT), []);

  return useSyncExternalStore(subscribeRoomUiState, getSnapshot, getServerSnapshot);
}

export function useRoomUiActions() {

  const toggleBoardGroup = useCallback((groupKey: string) => {
    updateRoomUiState((prev) => ({
      ...prev,
      collapsedBoardGroups: toggleCollapsedKey(prev.collapsedBoardGroups, groupKey),
    }));
  }, []);

  const setColumnSort = useCallback((columnId: number | string, mode: ColumnSortMode) => {
    const key = String(columnId);
    if (isForbiddenRecordKey(key)) {
      return;
    }
    updateRoomUiState((prev) => {
      const nextMap = safeParseRecord(prev.columnSortById, isColumnSortMode);
      if (mode === "manual") {
        delete nextMap[key];
      } else {
        const keys = Object.keys(nextMap);
        if (!hasOwn(nextMap, key) && keys.length >= MAX_RECORD_ENTRIES) {
          const oldest = keys[0];
          if (oldest !== undefined) {
            delete nextMap[oldest];
          }
        }
        Object.defineProperty(nextMap, key, {
          value: mode,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return { ...prev, columnSortById: nextMap };
    });
  }, []);

  const toggleAssigneeGroup = useCallback((groupKey: string) => {
    updateRoomUiState((prev) => ({
      ...prev,
      collapsedAssigneeGroups: toggleCollapsedKey(prev.collapsedAssigneeGroups, groupKey),
    }));
  }, []);

  const toggleChatHost = useCallback((hostKey: string) => {
    updateRoomUiState((prev) => ({
      ...prev,
      collapsedChatHosts: toggleCollapsedKey(prev.collapsedChatHosts, hostKey),
    }));
  }, []);

  const toggleGateway = useCallback((gatewayId: string, defaultCollapsed = false) => {
    updateRoomUiState((prev) => ({
      ...prev,
      collapsedGateways: toggleCollapsedKey(prev.collapsedGateways, gatewayId, defaultCollapsed),
    }));
  }, []);

  const toggleMcpGateway = useCallback((gatewayKey: string, defaultCollapsed = false) => {
    updateRoomUiState((prev) => ({
      ...prev,
      collapsedMcpGateways: toggleCollapsedKey(
        prev.collapsedMcpGateways,
        gatewayKey,
        defaultCollapsed,
      ),
    }));
  }, []);

  const setChatAgentSort = useCallback((mode: AgentSortMode) => {
    updateRoomUiState((prev) => ({
      ...prev,
      chatAgentSort: mode,
    }));
  }, []);

  const touchRecentCard = useCallback((boardId: number, cardId: number) => {
    updateRoomUiState((prev) => ({
      ...prev,
      recentlyTouchedCards: recordRecentCard(prev.recentlyTouchedCards, boardId, cardId),
    }));
  }, []);

  const setAgentDrawerWidthPx = useCallback((widthPx: number) => {
    if (!Number.isFinite(widthPx)) {
      return;
    }
    const clamped = Math.min(
      Math.max(Math.round(widthPx), AGENT_DRAWER_WIDTH_MIN),
      AGENT_DRAWER_WIDTH_MAX,
    );
    updateRoomUiState((prev) => ({
      ...prev,
      agentDrawerWidthPx: clamped,
    }));
  }, []);

  const setLyceumSidebarWidthPx = useCallback((widthPx: number) => {
    const clamped = clampLyceumSidebarWidth(widthPx);
    updateRoomUiState((prev) => ({
      ...prev,
      lyceumSidebarWidthPx: clamped,
    }));
  }, []);

  const setLyceumActiveVaultId = useCallback((vaultId: string) => {
    const clean = sanitizeLyceumActiveVaultId(vaultId);
    updateRoomUiState((prev) => ({
      ...prev,
      lyceumActiveVaultId: clean,
    }));
  }, []);

  const toggleLyceumFolderCollapsed = useCallback((folderKey: string) => {
    updateRoomUiState((prev) => ({
      ...prev,
      lyceumCollapsedFolders: toggleCollapsedKey(prev.lyceumCollapsedFolders, folderKey),
    }));
  }, []);

  const setLyceumFoldersCollapsedBulk = useCallback(
    (vaultId: string, folderPaths: readonly string[], collapsed: boolean) => {
      updateRoomUiState((prev) => {
        const next = safeParseRecord(prev.lyceumCollapsedFolders, isBoolean);
        const prefix = `${vaultId}:`;
        if (!collapsed) {
          for (const key of Object.keys(next)) {
            if (key.startsWith(prefix)) {
              delete next[key];
            }
          }
          return { ...prev, lyceumCollapsedFolders: next };
        }
        for (const folderPath of folderPaths) {
          const fullKey = `${prefix}${folderPath}`;
          if (isForbiddenRecordKey(fullKey)) continue;
          const keys = Object.keys(next);
          if (!hasOwn(next, fullKey) && keys.length >= MAX_RECORD_ENTRIES) {
            const oldest = keys[0];
            if (oldest !== undefined) delete next[oldest];
          }
          Object.defineProperty(next, fullKey, {
            value: true,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        return { ...prev, lyceumCollapsedFolders: next };
      });
    },
    [],
  );

  const setLyceumTreeSort = useCallback((mode: LyceumTreeSortMode) => {
    if (!isLyceumTreeSortMode(mode)) return;
    updateRoomUiState((prev) => ({
      ...prev,
      lyceumTreeSort: mode,
    }));
  }, []);

  const setLyceumSessionForStorage = useCallback(
    (storageKey: string, session: LyceumStorageSession) => {
      if (storageKey !== LYCEUM_DRAFTS_STORAGE_KEY && !isValidLyceumVaultId(storageKey)) {
        return;
      }
      const cleanSession = parseLyceumStorageSession(session);
      if (!cleanSession) {
        return;
      }
      updateRoomUiState((prev) => {
        const next = parseLyceumSessionByStorage(prev.lyceumSessionByStorage);
        const keys = Object.keys(next);
        if (!hasOwn(next, storageKey) && keys.length >= MAX_LYCEUM_SESSION_STORAGES) {
          const oldest = keys[0];
          if (oldest !== undefined) {
            delete next[oldest];
          }
        }
        Object.defineProperty(next, storageKey, {
          value: cleanSession,
          enumerable: true,
          writable: true,
          configurable: true,
        });
        return { ...prev, lyceumSessionByStorage: next };
      });
    },
    [],
  );

  const setLyceumPaperForPaneAction = useCallback(
    (slotKey: string, surface: PaperSurfaceId) => {
      setLyceumPaperForPane(slotKey, surface);
    },
    [],
  );

  const setLibraryStudyCoachAgentId = useCallback((agentId: number | null) => {
    updateRoomUiState((prev) => ({
      ...prev,
      libraryStudyCoachAgentId: parsePositiveAgentIdOrNull(agentId),
    }));
  }, []);

  const setLibraryResearchAgentId = useCallback((agentId: number | null) => {
    updateRoomUiState((prev) => ({
      ...prev,
      libraryResearchAgentId: parsePositiveAgentIdOrNull(agentId),
    }));
  }, []);

  const setCalendarView = useCallback((view: CalendarViewMode) => {
    if (!isCalendarViewMode(view)) return;
    updateRoomUiState((prev) => ({
      ...prev,
      calendarView: view,
    }));
  }, []);

  return useMemo(
    () => ({
      update: updateRoomUiState,
      toggleBoardGroup,
      setColumnSort,
      toggleAssigneeGroup,
      toggleChatHost,
      toggleGateway,
      toggleMcpGateway,
      setChatAgentSort,
      touchRecentCard,
      setAgentDrawerWidthPx,
      setLyceumSidebarWidthPx,
      setLyceumActiveVaultId,
      toggleLyceumFolderCollapsed,
      setLyceumFoldersCollapsedBulk,
      setLyceumTreeSort,
      setLyceumSessionForStorage,
      setLyceumPaperForPane: setLyceumPaperForPaneAction,
      setLibraryStudyCoachAgentId,
      setLibraryResearchAgentId,
      setCalendarView,
    }),
    [
      toggleBoardGroup,
      setColumnSort,
      toggleAssigneeGroup,
      toggleChatHost,
      toggleGateway,
      toggleMcpGateway,
      setChatAgentSort,
      touchRecentCard,
      setAgentDrawerWidthPx,
      setLyceumSidebarWidthPx,
      setLyceumActiveVaultId,
      toggleLyceumFolderCollapsed,
      setLyceumFoldersCollapsedBulk,
      setLyceumTreeSort,
      setLyceumSessionForStorage,
      setLyceumPaperForPaneAction,
      setLibraryStudyCoachAgentId,
      setLibraryResearchAgentId,
      setCalendarView,
    ],
  );
}

export function useRoomUiState() {
  const state = useSyncExternalStore(
    subscribeRoomUiState,
    readRoomUiState,
    () => SERVER_SNAPSHOT,
  );
  const actions = useRoomUiActions();
  return useMemo(() => ({ state, ...actions }), [state, actions]);
}
