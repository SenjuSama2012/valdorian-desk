import { composeDeskClient, type DeskClientSlices, type DeskHost } from "./client";
import { createPreviewBoardsHost } from "./preview/boards";
import { createPreviewConclaveHost } from "./preview/conclave";
import { createPreviewFocusHost } from "./preview/focus";
import { createPreviewLibraryHost } from "./preview/library";
import { createPreviewLyceumHost } from "./preview/lyceum";
import { createPreviewState, type PreviewState } from "./preview/state";
import { createPreviewSyncHost } from "./preview/sync";
import { createPreviewSystemHost } from "./preview/system";
import { normalizeSafeHttpUrl } from "./urlGuard";

/**
 * Create the seven modular in-memory domain slices sharing one isolated `PreviewState`.
 */
export function createPreviewDeskSlices(state: PreviewState = createPreviewState()): DeskClientSlices {
  return {
    boards: createPreviewBoardsHost(state),
    conclave: createPreviewConclaveHost(state),
    focus: createPreviewFocusHost(state),
    library: createPreviewLibraryHost(state),
    lyceum: createPreviewLyceumHost(state),
    sync: createPreviewSyncHost(state),
    system: createPreviewSystemHost(state),
  };
}

/**
 * In-memory preview implementation of `DeskHost`, composed from the seven domain stores
 * under `src/desk/preview/`. Each call returns an isolated state instance.
 */
export function createPreviewDeskClient(): DeskHost {
  const state = createPreviewState();
  const slices = createPreviewDeskSlices(state);

  return {
    isDesktop: false,
    subscribe: state.bus.subscribe,
    subscribeReady: async (topic, handler) => state.bus.subscribe(topic, handler),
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

    ...composeDeskClient(slices),
  };
}
