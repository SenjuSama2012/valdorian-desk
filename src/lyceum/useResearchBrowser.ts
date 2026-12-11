import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { sanitizeWebviewError, useEmbeddedWebview } from "@/components/EmbeddedWebviewDock";
import { errorMessage, type BrowserNavAction, type DeskHost } from "@/desk";
import { validateResearchUrl } from "@/desk/urlGuard";
import {
  clampResearchWidthPx,
  loadResearchWidthPx,
  saveResearchWidthPx,
} from "./lyceumLayout";
import {
  formatMarkdownCitation,
  loadResearchPrefs,
  saveResearchPrefs,
  type ResearchBrowserPrefs,
} from "./researchPrefs";

export type UseResearchBrowserOptions = {
  desk: DeskHost;
  layoutEpoch: number;
  studioBodyRef: RefObject<HTMLDivElement | null>;
  bumpLayoutEpochRaf: () => void;
  onToast: (message: string, tone: "info" | "success" | "error") => void;
};

export function useResearchBrowser({
  desk,
  layoutEpoch,
  studioBodyRef,
  bumpLayoutEpochRaf,
  onToast,
}: UseResearchBrowserOptions) {
  const [prefs, setPrefs] = useState<ResearchBrowserPrefs>(() => loadResearchPrefs());
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string>(() => prefs.homepage);
  const [inputUrl, setInputUrl] = useState<string>(() => prefs.homepage);
  const [widthPx, setWidthPx] = useState<number>(() => loadResearchWidthPx());

  const dockRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const handleUrlChange = useCallback((next: string) => {
    setUrl(next);
    setInputUrl(next);
  }, []);

  const { mode, openNow, closeNow } = useEmbeddedWebview({
    slot: "research",
    url,
    active: open,
    dockRef,
    layoutEpoch,
    onUrlChange: handleUrlChange,
  });

  const openUrl = useCallback(
    async (rawUrl: string, opts?: { external?: boolean; forceWindow?: boolean }) => {
      const safeUrl = validateResearchUrl(rawUrl);
      if (!safeUrl) {
        onToast(
          "Only public http:// or https:// URLs (no localhost or credentials) are allowed.",
          "error",
        );
        return;
      }
      if (opts?.external) {
        void desk.openExternalUrl(safeUrl);
        return;
      }
      const useWindow = opts?.forceWindow !== undefined ? opts.forceWindow : mode === "window";
      setUrl(safeUrl);
      setInputUrl(safeUrl);
      setOpen(true);
      await openNow(safeUrl, useWindow);
    },
    [desk, mode, onToast, openNow],
  );

  const close = useCallback(() => {
    setOpen(false);
    void closeNow();
  }, [closeNow]);

  const toggle = useCallback(() => {
    if (open) {
      close();
    } else {
      void openUrl(url);
    }
  }, [close, open, openUrl, url]);

  const updatePrefs = useCallback((next: ResearchBrowserPrefs) => {
    setPrefs(next);
    saveResearchPrefs(next);
  }, []);

  const navAction = useCallback(
    (action: BrowserNavAction) => {
      void desk.researchBrowserNav(action).catch((err: unknown) => {
        onToast(sanitizeWebviewError(errorMessage(err)), "error");
      });
    },
    [desk, onToast],
  );

  const buildCitation = useCallback((): string | null => {
    const citation = formatMarkdownCitation(url);
    if (!citation) {
      onToast("Current URL cannot be clipped as a citation.", "error");
      return null;
    }
    return citation;
  }, [onToast, url]);

  const onDividerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = { startX: event.clientX, startWidth: widthPx };
    },
    [widthPx],
  );

  const onDividerPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const studioWidth =
        studioBodyRef.current?.getBoundingClientRect().width ?? window.innerWidth;
      const next = clampResearchWidthPx(drag.startWidth - (event.clientX - drag.startX), studioWidth);
      setWidthPx(next);
      bumpLayoutEpochRaf();
    },
    [bumpLayoutEpochRaf, studioBodyRef],
  );

  const onDividerPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!dragRef.current) return;
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      saveResearchWidthPx(widthPx);
      bumpLayoutEpochRaf();
    },
    [bumpLayoutEpochRaf, widthPx],
  );

  const onDividerKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const studioWidth =
        studioBodyRef.current?.getBoundingClientRect().width ?? window.innerWidth;
      const delta = event.key === "ArrowLeft" ? 24 : -24;
      const next = clampResearchWidthPx(widthPx + delta, studioWidth);
      setWidthPx(next);
      saveResearchWidthPx(next);
      bumpLayoutEpochRaf();
    },
    [bumpLayoutEpochRaf, studioBodyRef, widthPx],
  );

  return {
    prefs,
    open,
    url,
    inputUrl,
    mode,
    widthPx,
    dockRef,
    setInputUrl,
    openUrl,
    close,
    toggle,
    updatePrefs,
    navAction,
    buildCitation,
    onDividerPointerDown,
    onDividerPointerMove,
    onDividerPointerUp,
    onDividerKeyDown,
  };
}
