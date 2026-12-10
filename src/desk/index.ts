import type { DeskClient } from "./client";
import { createTauriDeskClient } from "./tauriAdapter";

export type { DeskClient } from "./client";
export { createTauriDeskClient } from "./tauriAdapter";
export type {
  ActiveTurnSnapshot,
  AdlerLevel,
  AgentMessage,
  AgentStreamPayload,
  AgentSummary,
  ApprovalDecisionResult,
  ApprovalRequestPayload,
  AuthStatusDto,
  PersistedToolCall,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  BookAdlerState,
  BookArgument,
  BookGenre,
  BookSourceKind,
  BookTerm,
  BookXRay,
  CalibreConfig,
  CalibreEndpointKey,
  CalendarEvent,
  CalendarTurn,
  CardDiabloLine,
  CardEventRecord,
  ChatLine,
  ChatThread,
  CriticismCriterion,
  DeskSettings,
  DraftRecord,
  FocusLineRecord,
  FocusSitting,
  FourQuestionsState,
  HermesGatewayProbe,
  HermesProfileProbe,
  VerifiedHermesProfile,
  LaneId,
  LibraryAdlerSnapshot,
  LibraryExportResult,
  LibrarySearchResult,
  MarkInk,
  MarkMeta,
  MarkRole,
  MediaAction,
  MediaPlayerInfo,
  MediaStatusSnapshot,
  MountedVault,
  PyramidTier,
  ReaderBook,
  ReaderHighlight,
  ReaderNote,
  ReadingSitting,
  ResearchBrowserMode,
  ReturnPin,
  RoomMessage,
  RoomSayResult,
  RoomSeat,
  RoomSummary,
  ScopeType,
  ScopedMessage,
  ScopedThread,
  UpdateOffer,
  UpdateStatusInfo,
  VaultFileEntry,
  VaultNoteContent,
  VaultSearchHit,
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

export function deskBridge(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window &&
    window.__TAURI_INTERNALS__ != null
  );
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export const desk: DeskClient = deskBridge()
  ? createTauriDeskClient()
  : (await import("./previewAdapter")).createPreviewDeskClient();
