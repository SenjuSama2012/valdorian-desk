import type {
  BoardsHost,
  ConclaveHost,
  DeskClientSlices,
  DeskSliceName,
  FocusHost,
  LibraryHost,
  LyceumHost,
  SyncHost,
  SystemHost,
} from "./slices";
import type {
  DeskHostEventName,
  DeskHostEvents,
  FileDialogOptions,
  SaveDialogOptions,
} from "./types";

export type {
  BoardsHost,
  ConclaveHost,
  DeskClientSlices,
  DeskSliceName,
  FocusHost,
  LibraryHost,
  LyceumHost,
  SyncHost,
  SystemHost,
};

/**
 * Full flat Desk client composed from all seven domain sub-interfaces.
 * Any `DeskClient` or `DeskHost` is directly assignable to a narrow domain slice
 * (e.g., `BoardsHost`, `ConclaveHost`, `FocusHost`, `LibraryHost`, `LyceumHost`,
 * `SyncHost`, `SystemHost`), while preserving 100% backward compatibility with
 * flat `desk.<method>(...)` call sites.
 */
export interface DeskClient
  extends BoardsHost,
    ConclaveHost,
    FocusHost,
    LibraryHost,
    LyceumHost,
    SyncHost,
    SystemHost {}

/**
 * Compose the seven domain slices into a single flat `DeskClient`.
 */
export function composeDeskClient(slices: DeskClientSlices): DeskClient {
  return {
    ...slices.boards,
    ...slices.conclave,
    ...slices.focus,
    ...slices.library,
    ...slices.lyceum,
    ...slices.sync,
    ...slices.system,
  };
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
