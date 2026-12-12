import type { DeskHost } from "./client";
import { createTauriDeskClient } from "./tauriAdapter";

export type { DeskClient, DeskHost } from "./client";
export { DeskProvider, useDesk } from "./DeskProvider";
export { createTauriDeskClient } from "./tauriAdapter";
export {
  isSafeHttpUrl,
  normalizeResearchInputUrl,
  normalizeSafeHttpUrl,
  resolveResearchInput,
  validateHermesGatewayUrl,
  validateResearchUrl,
} from "./urlGuard";
export type {
  ActiveTurnSnapshot,
  AdlerLevel,
  AgentMessage,
  AgentPulse,
  AgentStreamPayload,
  AgentSummary,
  AgentTelemetryRow,
  AmbientLoopEntry,
  ApprovalDecisionResult,
  ApprovalRequestPayload,
  AssigneeOption,
  AudioBookmark,
  AudioDeviceInfo,
  AudioDevicesSnapshot,
  AudiobookTrack,
  AuthStatusDto,
  PersistedToolCall,
  BoardAssignee,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  BoardTemplate,
  BrowserNavAction,
  BookAdlerState,
  BookArgument,
  BookAudiobookState,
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
  CrashKind,
  CrashReportDto,
  CreatedAgentToken,
  CriticismCriterion,
  DeskHostEventName,
  DeskHostEvents,
  DeskMcpProposal,
  DeskSettings,
  DeskStoreNote,
  DetachAudiobookResult,
  DictationStatusDto,
  DraftRecord,
  FileDialogFilter,
  FileDialogOptions,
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
  MasteryItem,
  MasteryItemInput,
  MasteryRating,
  McpAgentTokenInfo,
  McpTrustPolicyView,
  McpTrustTier,
  MediaAction,
  MediaPlayerInfo,
  MediaStatusSnapshot,
  MountedVault,
  PriorityPatch,
  PriorityShift,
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
  SaveDialogOptions,
  ScopeType,
  ScopedMessage,
  ScopedThread,
  UpdateChannel,
  UpdateOffer,
  UpdateProgressPayload,
  UpdateStatusInfo,
  VaultChangedPayload,
  VaultFileEntry,
  VaultNoteContent,
  VaultSearchHit,
  VoxBellCategory,
  VoxBellEventPayload,
  VoxBellSeverity,
  DeviceSessionDto,
  InviteDto,
  LoginOutcomeDto,
  OnboardingStateDto,
  RecoveryKeyDto,
  SyncStatusDto,
  SystemVolumeSnapshot,
  TotpConfirmDto,
  TotpSetupDto,
  UnlockOutcomeDto,
} from "./types";

function hasTauriInternals(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window &&
    window.__TAURI_INTERNALS__ != null
  );
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function createDeskHost(): Promise<DeskHost> {
  if (hasTauriInternals()) {
    return createTauriDeskClient();
  }
  const { createPreviewDeskClient } = await import("./previewAdapter");
  return createPreviewDeskClient();
}
