import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useDeskToast } from "@/components/ui/toast";
import { errorMessage, useDesk, type DeskHost, type ResearchBrowserMode } from "@/desk";
import {
  readRoomUiState,
  setBrowserPreferredMode,
  useRoomUiState,
} from "@/desk/roomUiState";
import { normalizeSafeHttpUrl } from "@/desk/urlGuard";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { useWebviewOcclusionCount } from "@/hooks/use-global-shortcuts";

export type EmbeddedWebviewSlot = "research" | "calibre";

export type UseEmbeddedWebviewOptions = {
  slot: EmbeddedWebviewSlot;
  url: string;
  active: boolean;
  dockRef: RefObject<HTMLElement | null>;
  layoutEpoch?: number;
  onUrlChange?: (url: string) => void;
};

export type UseEmbeddedWebviewResult = {
  mode: ResearchBrowserMode | null;
  openNow: (url: string, forceWindow?: boolean) => Promise<void>;
  parkNow: (clearPage: boolean) => Promise<void>;
  closeNow: () => Promise<void>;
};

const URL_CREDENTIALS_OR_QUERY_RE = /\b(https?:\/\/)([^\s/]*@)?([^\s/?#]+)([^\s?#]*)(\?[^\s#]*)?(#[^\s]*)?/gi;

/** Strips URL userinfo and query strings before running `sanitizeDiagnosticsText`. */
export function sanitizeWebviewError(raw: string): string {
  const scrubbedUrls = raw.replace(
    URL_CREDENTIALS_OR_QUERY_RE,
    (_match, proto: string, _userinfo: string | undefined, host: string, path: string) =>
      `${proto}${host}${path}`,
  );
  return sanitizeDiagnosticsText(scrubbedUrls) || "Unable to open embedded browser.";
}

export type DockRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
};

export type WebviewControllerDeps = {
  host: DeskHost;
  slot: EmbeddedWebviewSlot;
  getRect: () => DockRect;
  getOcclusionCount: () => number;
  onModeChange: (mode: ResearchBrowserMode | null) => void;
  onError: (message: string) => void;
};

/**
 * Pure, testable controller managing a single native child-webview slot (`research` or `calibre`)
 * with shared generation/mounted cancellation, URL validation, and deduplicated visibility sync.
 */
export function createWebviewController(deps: WebviewControllerDeps) {
  let mounted = true;
  let closed = false;
  let generation = 0;
  let openingUrl: string | null = null;
  let mode: ResearchBrowserMode | null = null;
  let lastOpenedUrl: string | null = null;
  let lastVisible: boolean | null = null;

  const closeSlot = (): Promise<void> =>
    deps.slot === "research"
      ? deps.host.researchBrowserClose()
      : deps.host.calibreBrowserClose();

  const parkSlot = (clearPage: boolean): Promise<void> =>
    deps.slot === "research"
      ? deps.host.researchBrowserPark(clearPage)
      : deps.host.calibreBrowserPark(clearPage);

  const setSlotBounds = (rect: DockRect): Promise<void> =>
    deps.slot === "research"
      ? deps.host.researchBrowserBounds(
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          rect.viewportWidth,
          rect.viewportHeight,
        )
      : deps.host.calibreBrowserBounds(
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          rect.viewportWidth,
          rect.viewportHeight,
        );

  const setSlotVisible = (visible: boolean): Promise<void> =>
    deps.slot === "research"
      ? deps.host.researchBrowserSetVisible(visible)
      : deps.host.calibreBrowserSetVisible(visible);

  function reconcileVisibility(force = false): void {
    if (!mounted || mode !== "embedded") {
      return;
    }
    const nextVisible = deps.getOcclusionCount() === 0;
    if (!force && lastVisible === nextVisible) {
      return;
    }
    lastVisible = nextVisible;
    void setSlotVisible(nextVisible).catch(() => undefined);
  }

  function syncBounds(): void {
    if (!mounted || mode !== "embedded") {
      return;
    }
    const rect = deps.getRect();
    void setSlotBounds(rect).catch(() => undefined);
  }

  async function open(rawUrl: string, forceWindow = false): Promise<void> {
    const safeUrl = normalizeSafeHttpUrl(rawUrl);
    if (!safeUrl) {
      deps.onError("Only valid http:// or https:// URLs can be opened in the embedded browser.");
      return;
    }
    const myGen = ++generation;
    closed = false;
    openingUrl = safeUrl;
    lastOpenedUrl = safeUrl;
    const rect = deps.getRect();

    try {
      const nextMode =
        deps.slot === "research"
          ? await deps.host.researchBrowserOpen(
              safeUrl,
              rect.x,
              rect.y,
              rect.width,
              rect.height,
              forceWindow,
              rect.viewportWidth,
              rect.viewportHeight,
            )
          : await deps.host.calibreBrowserOpen(
              safeUrl,
              rect.x,
              rect.y,
              rect.width,
              rect.height,
              forceWindow,
              rect.viewportWidth,
              rect.viewportHeight,
            );

      if (!mounted || closed) {
        if (generation === myGen) {
          openingUrl = null;
        }
        await parkSlot(false).catch(() => undefined);
        return;
      }

      if (generation !== myGen) {
        // Superseded by a newer open() call — do NOT close the active slot.
        return;
      }

      openingUrl = null;
      mode = nextMode;
      deps.onModeChange(nextMode);
      if (nextMode === "embedded") {
        lastVisible = null;
        reconcileVisibility(true);
      }
    } catch (err: unknown) {
      if (generation === myGen) {
        openingUrl = null;
      }
      if (mounted && !closed && generation === myGen) {
        deps.onError(sanitizeWebviewError(errorMessage(err)));
      }
    }
  }

  async function park(clearPage: boolean): Promise<void> {
    closed = true;
    openingUrl = null;
    generation += 1;
    mode = null;
    if (clearPage) {
      lastOpenedUrl = null;
    }
    lastVisible = null;
    if (mounted) {
      deps.onModeChange(null);
    }
    await parkSlot(clearPage).catch(() => undefined);
  }

  async function close(): Promise<void> {
    closed = true;
    openingUrl = null;
    generation += 1;
    mode = null;
    lastOpenedUrl = null;
    lastVisible = null;
    if (mounted) {
      deps.onModeChange(null);
    }
    await closeSlot().catch(() => undefined);
  }

  function mount(): void {
    mounted = true;
  }

  function dispose(): void {
    mounted = false;
    closed = true;
    openingUrl = null;
    generation += 1;
    mode = null;
    lastOpenedUrl = null;
    lastVisible = null;
    void parkSlot(false).catch(() => undefined);
  }

  function syncExternalUrl(rawUrl: string): void {
    const safeUrl = normalizeSafeHttpUrl(rawUrl);
    if (safeUrl) {
      lastOpenedUrl = safeUrl;
    }
  }

  return {
    open,
    park,
    close,
    mount,
    dispose,
    syncBounds,
    syncExternalUrl,
    reconcileVisibility,
    getLastOpenedUrl: () => lastOpenedUrl,
    getMode: () => mode,
    isOpening: () => openingUrl !== null,
  };
}

export function useEmbeddedWebview({
  slot,
  url,
  active,
  dockRef,
  layoutEpoch = 0,
  onUrlChange,
}: UseEmbeddedWebviewOptions): UseEmbeddedWebviewResult {
  const host = useDesk();
  const { pushToast } = useDeskToast();
  const { state: roomUiState } = useRoomUiState();
  const appZoom = roomUiState.appZoom;
  const occlusionCount = useWebviewOcclusionCount();
  const [mode, setMode] = useState<ResearchBrowserMode | null>(null);

  const occlusionCountRef = useRef(occlusionCount);
  occlusionCountRef.current = occlusionCount;

  const onUrlChangeRef = useRef(onUrlChange);
  onUrlChangeRef.current = onUrlChange;

  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const getRect = useCallback((): DockRect => {
    const rect = dockRef.current?.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    if (slot === "research") {
      return {
        x: rect ? rect.left : 600,
        y: rect ? rect.top : 100,
        width: rect && rect.width > 50 ? rect.width : 480,
        height: rect && rect.height > 50 ? rect.height : 600,
        viewportWidth,
        viewportHeight,
      };
    }
    return {
      x: rect ? rect.left : 280,
      y: rect ? rect.top : 110,
      width: rect && rect.width > 50 ? rect.width : 820,
      height: rect && rect.height > 50 ? rect.height : 640,
      viewportWidth,
      viewportHeight,
    };
  }, [dockRef, slot]);

  const controllerRef = useRef<ReturnType<typeof createWebviewController> | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createWebviewController({
      host,
      slot,
      getRect,
      getOcclusionCount: () => occlusionCountRef.current,
      onModeChange: setMode,
      onError: (msg) => pushToastRef.current(msg, "error"),
    });
  }

  // Guarantee StrictMode remount recovery & unmount cleanup
  useEffect(() => {
    const ctrl = controllerRef.current;
    ctrl?.mount();
    return () => {
      ctrl?.dispose();
    };
  }, []);

  // Declarative open/park driven by `active` + `url` + occlusion state
  const occluded = occlusionCount > 0;
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) {
      return;
    }
    if (!active || url.trim().length === 0) {
      void ctrl.park(false);
      return;
    }
    const safeUrl = normalizeSafeHttpUrl(url);
    if (!safeUrl) {
      void ctrl.park(false);
      return;
    }
    // Defer opening while a blocking modal/drawer occludes the webview so we never paint a 1-frame flash over it.
    if (occluded) {
      return;
    }
    // Skip duplicate open when imperative `openNow` already opened or is opening this exact URL
    if (ctrl.getLastOpenedUrl() === safeUrl && (ctrl.getMode() !== null || ctrl.isOpening())) {
      return;
    }
    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled || occlusionCountRef.current > 0) {
        return;
      }
      const preferred = readRoomUiState().browserPreferredMode[slot];
      const keepWindow =
        ctrl.getMode() === "window" ||
        (ctrl.getMode() === null && preferred === "window");
      void ctrl.open(safeUrl, keepWindow);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [active, occluded, slot, url]);

  // Reactive visibility driven strictly by DismissStackProvider occlusion count
  useEffect(() => {
    controllerRef.current?.reconcileVisibility(false);
  }, [occlusionCount, mode]);

  // Bounds sync via ResizeObserver + window resize + capturing scroll (rAF) + layoutEpoch + 220ms settle timer
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl || !active || mode !== "embedded") {
      return;
    }
    let scrollRafId: number | null = null;
    const sync = () => ctrl.syncBounds();
    const rafSync = () => {
      if (scrollRafId !== null) {
        return;
      }
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        ctrl.syncBounds();
      });
    };
    sync();
    const settleTimer = window.setTimeout(sync, 220);
    const ro = new ResizeObserver(sync);
    if (dockRef.current) {
      ro.observe(dockRef.current);
    }
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", rafSync, true);
    return () => {
      window.clearTimeout(settleTimer);
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId);
      }
      ro.disconnect();
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", rafSync, true);
    };
  }, [active, mode, dockRef, layoutEpoch, appZoom]);

  // Subscribe to Rust research-url / calibre-url events
  useEffect(() => {
    if (!host.isDesktop) {
      return;
    }
    const topic = slot === "research" ? "research-url" : "calibre-url";
    return host.subscribe(topic, (payload) => {
      const next = payload.url;
      if (typeof next === "string" && next.length > 0) {
        controllerRef.current?.syncExternalUrl(next);
        onUrlChangeRef.current?.(next);
      }
    });
  }, [slot, host]);

  const openNow = useCallback(
    async (nextUrl: string, forceWindow?: boolean) => {
      const ctrl = controllerRef.current;
      if (!ctrl) {
        return;
      }
      const preferred = readRoomUiState().browserPreferredMode[slot];
      const resolvedForceWindow =
        forceWindow !== undefined
          ? forceWindow
          : ctrl.getMode() === "window" || (ctrl.getMode() === null && preferred === "window");
      if (forceWindow !== undefined) {
        setBrowserPreferredMode(slot, forceWindow ? "window" : "embedded");
      }
      await ctrl.open(nextUrl, resolvedForceWindow);
    },
    [slot],
  );

  const parkNow = useCallback(async (clearPage: boolean) => {
    const ctrl = controllerRef.current;
    if (!ctrl) {
      return;
    }
    await ctrl.park(clearPage);
  }, []);

  const closeNow = useCallback(async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) {
      return;
    }
    await ctrl.close();
  }, []);

  return { mode, openNow, parkNow, closeNow };
}
