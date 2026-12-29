import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Globe,
  Headphones,
  Home,
  Moon,
  PanelRight,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import {
  DockedWebviewErrorBanner,
  sanitizeWebviewError,
  useEmbeddedWebview,
} from "@/components/EmbeddedWebviewDock";
import { useDeskToast } from "@/components/ui/toast";
import { ReadingSprintChip } from "@/focus/SprintDeltaChip";
import {
  clearCalibreSessionUrl,
  purgeCalibreUrlsFromSessionStorage,
  readCalibreSessionUrl,
  writeCalibreSessionUrl,
} from "@/desk/roomUiState";
import {
  AUDIOBOOK_SPEEDS,
  formatAudioTime,
  useAudiobookClock,
  useAudiobookControls,
  type SleepTimerPreset,
} from "@/focus/audiobookPlayer";
import {
  DISMISS_PRIORITY,
  isEditableTarget,
  useDismissLayer,
  useHasBlockingModal,
} from "@/hooks/use-global-shortcuts";
import {
  errorMessage,
  useDesk,
  type AudioBookmark,
  type BoardRecord,
  type BookAdlerState,
  type CalibreConfig,
  type CalibreEndpointKey,
  type MarkInk,
  type MarkRole,
  type ReaderBook,
  type ReaderHighlight,
  type ReaderNote,
} from "../desk";
import { AdlerStudyRail } from "./AdlerStudyRail";
import type { LibraryAgentRole } from "./libraryAgents";
import { LocalBookViewer, type ReaderSelectionCapture } from "./LocalBookViewer";

export type CarrelSourceMode = "local" | "calibre";

type ReadingCarrelProps = {
  books: ReadonlyArray<ReaderBook>;
  activeBook: ReaderBook | null;
  adler: BookAdlerState | null;
  notes: ReadonlyArray<ReaderNote>;
  highlights: ReadonlyArray<ReaderHighlight>;
  boards: ReadonlyArray<BoardRecord>;
  sourceMode: CarrelSourceMode;
  calibreConfig: CalibreConfig;
  onBackToHall: () => void;
  onChangeSourceMode: (mode: CarrelSourceMode) => void;
  onSelectBook: (bookId: number) => void;
  onSaveCalibreConfig: (
    primaryUrl: string,
    lanUrl: string,
    activeEndpoint: CalibreEndpointKey,
  ) => Promise<boolean>;
  onUpdateAdler: (bookId: number, updater: (cur: BookAdlerState) => BookAdlerState) => void;
  onPositionChange: (bookId: number, location: string, percent: number) => void;
  onAddHighlight: (
    bookId: number,
    text: string,
    location: string,
    meta: { ink: MarkInk; role: MarkRole; synthesis: string; topics: string[] },
  ) => Promise<void>;
  onDeleteHighlight: (id: number) => Promise<void>;
  onAddNote: (bookId: number, content: string, location: string) => Promise<void>;
  onDeleteNote: (id: number) => Promise<void>;
  onAddAudioBookmark: (
    bookId: number,
    trackIndex: number,
    positionSeconds: number,
    label: string,
  ) => Promise<void>;
  onDeleteAudioBookmark: (bookId: number, bookmark: AudioBookmark) => Promise<void>;
  onOpenExport: () => void;
  onRelocateBook: () => void;
  onAskAgent: (role: LibraryAgentRole, prompt: string) => void;
  studyCoachLabel: string;
  researchLabel: string;
};

function AudiobookScrubberBar({
  isLoaded,
  fallbackPos,
  onSeek,
}: {
  isLoaded: boolean;
  fallbackPos: number;
  onSeek: (seconds: number) => void;
}) {
  const clock = useAudiobookClock();
  const currentPos = isLoaded ? clock.currentTime : fallbackPos;
  const totalDur = isLoaded ? clock.duration : 0;
  return (
    <div className="flex min-w-32 flex-1 items-center gap-2">
      <span className="font-mono text-[10px] text-muted-foreground">
        {formatAudioTime(currentPos)}
      </span>
      <input
        type="range"
        min={0}
        max={Math.max(1, Math.floor(totalDur || Math.max(currentPos, 1)))}
        value={Math.floor(currentPos)}
        aria-label="Audiobook position"
        disabled={!isLoaded || totalDur <= 0}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="h-1.5 flex-1 cursor-pointer accent-primary disabled:opacity-40"
      />
      <span className="font-mono text-[10px] text-muted-foreground">
        {totalDur > 0 ? formatAudioTime(totalDur) : "--:--"}
      </span>
    </div>
  );
}

export function ReadingCarrel({
  books,
  activeBook,
  adler,
  notes,
  highlights,
  boards,
  sourceMode,
  calibreConfig,
  onBackToHall,
  onChangeSourceMode,
  onSelectBook,
  onSaveCalibreConfig,
  onUpdateAdler,
  onPositionChange,
  onAddHighlight,
  onDeleteHighlight,
  onAddNote,
  onDeleteNote,
  onAddAudioBookmark,
  onDeleteAudioBookmark,
  onOpenExport,
  onRelocateBook,
  onAskAgent,
  studyCoachLabel,
  researchLabel,
}: ReadingCarrelProps) {
  const host = useDesk();
  const { pushToast } = useDeskToast();
  const audiobook = useAudiobookControls();
  const hasBlockingModal = useHasBlockingModal();
  const instanceId = useId();

  const [isCompact, setIsCompact] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false,
  );
  const [scholarly, setScholarly] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );

  // Calibre-Web webview state
  const calibreDockRef = useRef<HTMLDivElement | null>(null);
  const [calibreToolbarHidden, setCalibreToolbarHidden] = useState(false);
  const [calibreSettingsOpen, setCalibreSettingsOpen] = useState(false);
  const [cfgPrimary, setCfgPrimary] = useState(calibreConfig.primaryUrl);
  const [cfgLan, setCfgLan] = useState(calibreConfig.lanUrl);
  const [calibreLayoutEpoch, setCalibreLayoutEpoch] = useState(0);
  const [navigatedCalibre, setNavigatedCalibre] = useState<{
    endpoint: string;
    url: string;
  } | null>(null);
  const hideCalibreBar = sourceMode === "calibre" && calibreToolbarHidden;

  // Reader -> Study Rail handoffs
  const [prefillQuote, setPrefillQuote] = useState<{ text: string; location: string; nonce: number } | null>(null);
  const [prefillTerm, setPrefillTerm] = useState<{ text: string; location: string; nonce: number } | null>(null);
  const [jumpTarget, setJumpTarget] = useState<{ location: string; nonce: number } | null>(null);

  useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth < 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Alt+B shortcut to capture an audio bookmark (obeys isEditableTarget & hasBlockingModal)
  useEffect(() => {
    if (!activeBook || !adler?.audiobook) return;
    const bookId = activeBook.id;
    const bookAudio = adler.audiobook;
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasBlockingModal() || isEditableTarget(event.target)) return;
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        const isLoaded = audiobook.activeBookId === bookId;
        const trackIdx = isLoaded ? audiobook.trackIndex : bookAudio.trackIndex;
        const pos = isLoaded ? audiobook.getCurrentTime() : bookAudio.positionSeconds;
        const stamp = formatAudioTime(pos);
        const label = `Track ${trackIdx + 1} · ${stamp}`;
        void onAddAudioBookmark(bookId, trackIdx, pos, label);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeBook, adler?.audiobook, audiobook, hasBlockingModal, onAddAudioBookmark]);

  const closeCalibreSettings = useCallback(() => setCalibreSettingsOpen(false), []);
  const toggleScholarly = useCallback(
    (next?: boolean) => {
      const resolved = next === undefined ? !scholarly : next;
      if (resolved === scholarly) return;
      setScholarly(resolved);
      setCalibreLayoutEpoch((epoch) => epoch + 1);
    },
    [scholarly],
  );
  const closeCompactRail = useCallback(() => toggleScholarly(false), [toggleScholarly]);
  const handleHideCalibreBar = useCallback(() => {
    setCalibreSettingsOpen(false);
    setCalibreToolbarHidden(true);
    setCalibreLayoutEpoch((epoch) => epoch + 1);
  }, []);
  const handleShowCalibreBar = useCallback(() => {
    setCalibreToolbarHidden(false);
    setCalibreLayoutEpoch((epoch) => epoch + 1);
  }, []);

  useDismissLayer(
    `${instanceId}-calibre-settings`,
    DISMISS_PRIORITY.contextMenu,
    calibreSettingsOpen,
    closeCalibreSettings,
    { occludesWebview: true },
  );
  useDismissLayer(
    `${instanceId}-compact-study-rail`,
    DISMISS_PRIORITY.agentDrawer,
    isCompact && scholarly && activeBook !== null && adler !== null,
    closeCompactRail,
    { occludesWebview: true },
  );

  const activeCalibreUrl =
    calibreConfig.activeEndpoint === "lan" && calibreConfig.lanUrl.trim()
      ? calibreConfig.lanUrl.trim()
      : calibreConfig.primaryUrl.trim() || calibreConfig.lanUrl.trim();

  const effectiveCalibreUrl =
    (navigatedCalibre && navigatedCalibre.endpoint === activeCalibreUrl
      ? navigatedCalibre.url
      : readCalibreSessionUrl(activeCalibreUrl)) || activeCalibreUrl;

  const handleCalibreUrlChange = useCallback(
    (nextUrl: string) => {
      if (!activeCalibreUrl) {
        return;
      }
      writeCalibreSessionUrl(activeCalibreUrl, nextUrl);
      setNavigatedCalibre({ endpoint: activeCalibreUrl, url: nextUrl });
    },
    [activeCalibreUrl],
  );

  const {
    mode: calibreMode,
    dockError: calibreDockError,
    openNow: openCalibreNow,
    parkNow: parkCalibreNow,
    openExternal: openCalibreExternal,
    dismissError: dismissCalibreError,
  } = useEmbeddedWebview({
    slot: "calibre",
    url: effectiveCalibreUrl,
    active: sourceMode === "calibre" && activeCalibreUrl.length > 0,
    dockRef: calibreDockRef,
    layoutEpoch: calibreLayoutEpoch,
    onUrlChange: handleCalibreUrlChange,
  });

  const handleCaptureQuote = useCallback(
    (capture: ReaderSelectionCapture) => {
      toggleScholarly(true);
      setPrefillQuote({ ...capture, nonce: Date.now() });
    },
    [toggleScholarly],
  );

  const handleCaptureTerm = useCallback(
    (capture: ReaderSelectionCapture) => {
      toggleScholarly(true);
      setPrefillTerm({ ...capture, nonce: Date.now() });
    },
    [toggleScholarly],
  );

  const handleAskFromSelection = useCallback(
    (role: LibraryAgentRole, capture: ReaderSelectionCapture) => {
      const title = activeBook?.title ?? "Current Book";
      const prompt =
        role === "study_coach"
          ? `[Passage from "${title}" (${capture.location})]\n> ${capture.text}\n\nPress my understanding of this passage with 2-3 Socratic questions. Do not summarize ahead.`
          : `[Passage from "${title}" (${capture.location})]\n> ${capture.text}\n\nSearch my Obsidian wiki for notes, terms, or sources connected to this passage.`;
      onAskAgent(role, prompt);
    },
    [activeBook, onAskAgent],
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Carrel Top Toolbar */}
      {!hideCalibreBar ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/85 px-3 py-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCalibreToolbarHidden(false);
                setCalibreSettingsOpen(false);
                onBackToHall();
              }}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 font-medium hover:bg-accent"
            >
              <ArrowLeft size={12} aria-hidden="true" />
              Athenaeum Hall
            </button>

            {/* Local Book <-> Calibre-Web switcher */}
            <div className="inline-flex rounded border border-border bg-background p-0.5">
              <button
                type="button"
                onClick={() => {
                  setCalibreToolbarHidden(false);
                  setCalibreSettingsOpen(false);
                  onChangeSourceMode("local");
                }}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                  sourceMode === "local" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <BookOpen size={11} aria-hidden="true" />
                Local Book
              </button>
              <button
                type="button"
                onClick={() => onChangeSourceMode("calibre")}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                  sourceMode === "calibre" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Globe size={11} aria-hidden="true" />
                Calibre-Web
              </button>
            </div>

            {/* Active Book Dossier Pairing Selector */}
            <select
              aria-label="Active Book Dossier"
              value={activeBook?.id ?? ""}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (Number.isInteger(nextId) && nextId > 0) {
                  onSelectBook(nextId);
                }
              }}
              className="max-w-52 rounded border border-border bg-background px-2 py-1 text-[11px] font-medium"
            >
              {books.length === 0 ? (
                <option value="">No book dossier yet</option>
              ) : (
                books.map((b) => (
                  <option key={b.id} value={b.id}>
                    Dossier: {b.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {sourceMode === "calibre" ? (
              <>
                {/* Lyceum-style navigation cluster */}
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    title="Back"
                    aria-label="Calibre-Web Back"
                    disabled={!activeCalibreUrl}
                    onClick={() => {
                      void host.calibreBrowserNav("back").catch((err: unknown) => {
                        pushToast(sanitizeWebviewError(errorMessage(err)), "error");
                      });
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    <ArrowLeft size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Forward"
                    aria-label="Calibre-Web Forward"
                    disabled={!activeCalibreUrl}
                    onClick={() => {
                      void host.calibreBrowserNav("forward").catch((err: unknown) => {
                        pushToast(sanitizeWebviewError(errorMessage(err)), "error");
                      });
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Reload Calibre-Web"
                    aria-label="Reload Calibre-Web"
                    disabled={!activeCalibreUrl}
                    onClick={() => {
                      void host.calibreBrowserNav("reload").catch((err: unknown) => {
                        pushToast(sanitizeWebviewError(errorMessage(err)), "error");
                      });
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={`Calibre-Web Home (${activeCalibreUrl || "not configured"})`}
                    aria-label="Calibre-Web Home"
                    disabled={!activeCalibreUrl}
                    onClick={() => {
                      if (!activeCalibreUrl) return;
                      writeCalibreSessionUrl(activeCalibreUrl, activeCalibreUrl);
                      setNavigatedCalibre({ endpoint: activeCalibreUrl, url: activeCalibreUrl });
                      void openCalibreNow(activeCalibreUrl, calibreMode === "window");
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    <Home size={13} aria-hidden="true" />
                  </button>
                </div>

                {effectiveCalibreUrl ? (
                  <span
                    title={effectiveCalibreUrl}
                    className="hidden max-w-[220px] truncate rounded border border-border/80 bg-background/80 px-2 py-1 font-mono text-[10px] text-muted-foreground xl:inline-block"
                  >
                    {effectiveCalibreUrl}
                  </span>
                ) : null}

                <div className="inline-flex rounded border border-border bg-background p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      void onSaveCalibreConfig(calibreConfig.primaryUrl, calibreConfig.lanUrl, "primary")
                    }
                    className={`rounded px-2 py-0.5 ${
                      calibreConfig.activeEndpoint === "primary"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Proxy
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onSaveCalibreConfig(calibreConfig.primaryUrl, calibreConfig.lanUrl, "lan")
                    }
                    className={`rounded px-2 py-0.5 ${
                      calibreConfig.activeEndpoint === "lan"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    LAN
                  </button>
                </div>

                <button
                  type="button"
                  title={
                    calibreMode === "window"
                      ? "Re-dock Calibre-Web inside Reading Carrel"
                      : "Pop out Calibre-Web into companion window"
                  }
                  disabled={!activeCalibreUrl}
                  onClick={() => {
                    if (!activeCalibreUrl) return;
                    void openCalibreNow(effectiveCalibreUrl, calibreMode !== "window");
                  }}
                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-40"
                >
                  {calibreMode === "window" ? (
                    <>
                      <ArrowDownToLine size={11} aria-hidden="true" />
                      Re-dock
                    </>
                  ) : (
                    <>
                      <ExternalLink size={11} aria-hidden="true" />
                      Pop Out
                    </>
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Configure Calibre-Web URLs"
                  title="Configure Calibre-Web URLs"
                  onClick={() => {
                    setCfgPrimary(calibreConfig.primaryUrl);
                    setCfgLan(calibreConfig.lanUrl);
                    setCalibreSettingsOpen((v) => !v);
                  }}
                  className="rounded border border-border bg-background p-1 hover:bg-accent"
                >
                  <Settings size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="Hide Calibre-Web toolbar"
                  aria-label="Hide Bar"
                  onClick={handleHideCalibreBar}
                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                >
                  <ChevronUp size={11} aria-hidden="true" />
                  Hide Bar
                </button>
                <button
                  type="button"
                  title="Close Calibre-Web"
                  aria-label="Close Calibre-Web"
                  onClick={() => {
                    setCalibreToolbarHidden(false);
                    setCalibreSettingsOpen(false);
                    clearCalibreSessionUrl(activeCalibreUrl);
                    setNavigatedCalibre(null);
                    void parkCalibreNow(true);
                    onChangeSourceMode("local");
                  }}
                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                >
                  <X size={11} aria-hidden="true" />
                  Close
                </button>
              </>
            ) : null}

            {activeBook ? (
              <ReadingSprintChip
                bookId={activeBook.id}
                title={activeBook.title}
                currentPage={(() => {
                  const raw = adler?.lastLocation ?? "";
                  const m = /(\d+)/.exec(raw);
                  return m ? Number(m[1]) : null;
                })()}
              />
            ) : null}

            {activeBook ? (
              <button
                type="button"
                onClick={onOpenExport}
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
              >
                <Download size={11} aria-hidden="true" />
                Export
              </button>
            ) : null}

            {/* Basic <-> Scholarly Toggle */}
            <button
              type="button"
              onClick={() => toggleScholarly()}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                scholarly ? "border-primary bg-accent text-foreground" : "border-border bg-background hover:bg-accent"
              }`}
            >
              <PanelRight size={12} aria-hidden="true" />
              {scholarly ? "Scholarly" : "Basic"}
            </button>
          </div>
        </div>
      ) : null}

      {/* Calibre-Web Settings Popover (marked with data-calibre-overlay so native webview auto-hides) */}
      {calibreSettingsOpen && sourceMode === "calibre" && !hideCalibreBar ? (
        <form
          data-calibre-overlay="true"
          className="relative z-30 flex flex-wrap items-end gap-2 border-b border-border bg-card p-3 text-xs shadow-lg"
          onSubmit={(e) => {
            e.preventDefault();
            void onSaveCalibreConfig(cfgPrimary, cfgLan, calibreConfig.activeEndpoint).then((ok) => {
              if (ok) {
                setCalibreSettingsOpen(false);
                pushToast("Calibre-Web endpoints saved.", "success");
              }
            });
          }}
        >
          <label className="min-w-52 flex-1 space-y-1">
            <span className="text-[11px] text-muted-foreground">Primary Reverse Proxy URL</span>
            <input
              value={cfgPrimary}
              onChange={(e) => setCfgPrimary(e.target.value)}
              placeholder="https://books.example.com/"
              className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
            />
          </label>
          <label className="min-w-52 flex-1 space-y-1">
            <span className="text-[11px] text-muted-foreground">LAN / NetBird Fallback URL</span>
            <input
              value={cfgLan}
              onChange={(e) => setCfgLan(e.target.value)}
              placeholder="http://192.0.2.10:8083"
              className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
            />
          </label>
          <button
            type="submit"
            className="rounded bg-primary px-3 py-1 font-medium text-primary-foreground"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              void (async () => {
                const ok = await onSaveCalibreConfig("", "", "primary");
                if (ok) {
                  setCfgPrimary("");
                  setCfgLan("");
                  purgeCalibreUrlsFromSessionStorage();
                  setNavigatedCalibre(null);
                  try {
                    await parkCalibreNow(true);
                  } catch {
                    // Best-effort park after URL revocation.
                  }
                  setCalibreSettingsOpen(false);
                  pushToast("Calibre-Web URLs cleared.", "info");
                }
              })();
            }}
            className="rounded border border-destructive/40 bg-background px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/10"
          >
            Clear URL
          </button>
          <button
            type="button"
            aria-label="Close Calibre settings"
            onClick={() => setCalibreSettingsOpen(false)}
            className="rounded p-1 hover:bg-accent"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </form>
      ) : null}

      {/* Carrel Split Body */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Left / Main Reading Surface */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {hideCalibreBar ? (
            <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/85 px-2.5 text-[11px]">
              <button
                type="button"
                onClick={handleShowCalibreBar}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ChevronDown size={12} aria-hidden="true" />
                Show Calibre Bar
              </button>
              <button
                type="button"
                onClick={() => toggleScholarly()}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                  scholarly
                    ? "border-primary bg-accent text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                <PanelRight size={11} aria-hidden="true" />
                Adler Rail
              </button>
            </div>
          ) : null}
          {sourceMode === "calibre" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <DockedWebviewErrorBanner
                error={calibreDockError}
                onOpenExternal={() => void openCalibreExternal()}
                onDismiss={dismissCalibreError}
              />
              {calibreMode === "window" ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                  <Globe size={24} className="opacity-50" aria-hidden="true" />
                  <p className="font-medium text-foreground">
                    Calibre-Web is open in a companion Valdorian Desk window.
                  </p>
                  <p className="font-mono text-[11px]">{effectiveCalibreUrl}</p>
                  <p>Use the Adler Study Rail on the right to capture quotes and notes as you read.</p>
                </div>
              ) : (
                <div
                  ref={calibreDockRef}
                  className="relative flex min-h-0 flex-1 flex-col items-center justify-center bg-background/50 p-6 text-center text-xs text-muted-foreground"
                >
                  {activeCalibreUrl ? (
                    calibreMode === null ? (
                      <div className="space-y-1.5">
                        <Globe size={22} className="mx-auto opacity-45" aria-hidden="true" />
                        <p className="font-medium text-foreground">Loading Calibre-Web…</p>
                        <p className="max-w-md truncate font-mono text-[11px]">{effectiveCalibreUrl}</p>
                      </div>
                    ) : null
                  ) : (
                    <div className="space-y-2">
                      <Globe size={22} className="mx-auto opacity-45" aria-hidden="true" />
                      <p>Configure your Calibre-Web URL using the gear button above.</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : activeBook ? (
            <LocalBookViewer
              book={activeBook}
              initialLocation={adler?.lastLocation ?? ""}
              hasCover={Boolean(adler?.coverDataUrl)}
              jumpToLocation={jumpTarget}
              highlightLocations={highlights.map((h) => h.location)}
              onPositionChange={(loc, pct) => onPositionChange(activeBook.id, loc, pct)}
              onCoverExtracted={(dataUrl) =>
                onUpdateAdler(activeBook.id, (cur) =>
                  cur.coverDataUrl ? cur : { ...cur, coverDataUrl: dataUrl },
                )
              }
              onCaptureQuote={handleCaptureQuote}
              onCaptureTerm={handleCaptureTerm}
              onAskAgent={handleAskFromSelection}
              studyCoachLabel={studyCoachLabel}
              researchLabel={researchLabel}
              onRelocate={onRelocateBook}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
              <BookOpen size={24} className="opacity-40" aria-hidden="true" />
              <p>Select a book from Athenaeum Hall or switch to Calibre-Web above.</p>
            </div>
          )}
        </div>

        {/* Right Collapsible Adler Study Rail */}
        {scholarly && activeBook && adler ? (
          <aside
            data-calibre-overlay={isCompact ? "true" : undefined}
            aria-label="Adler Study Rail"
            className={`w-[360px] max-w-[90vw] shrink-0 border-l border-border bg-card ${
              isCompact ? "absolute inset-y-0 right-0 z-20 shadow-2xl" : "relative"
            }`}
          >
            <AdlerStudyRail
              book={activeBook}
              adler={adler}
              notes={notes}
              highlights={highlights}
              boards={boards}
              isCalibreMode={sourceMode === "calibre"}
              prefillQuote={prefillQuote}
              prefillTerm={prefillTerm}
              onUpdateAdler={(updater) => onUpdateAdler(activeBook.id, updater)}
              onAddHighlight={(text, loc, meta) => onAddHighlight(activeBook.id, text, loc, meta)}
              onDeleteHighlight={onDeleteHighlight}
              onAddNote={(content, loc) => onAddNote(activeBook.id, content, loc)}
              onDeleteNote={onDeleteNote}
              onJumpLocation={(loc) => setJumpTarget({ location: loc, nonce: Date.now() })}
              onAskAgent={onAskAgent}
              onCloseCompact={isCompact ? () => toggleScholarly(false) : undefined}
            />
          </aside>
        ) : null}
      </div>
      {/* Docked Audiobook Bar */}
      {activeBook && adler?.audiobook ? (
        <div
          aria-label="Audiobook Player Bar"
          className="flex flex-wrap items-center gap-2 border-t border-border bg-card/90 px-3 py-2 text-xs"
        >
          {(() => {
            const bookAudio = adler.audiobook;
            const isLoaded = audiobook.activeBookId === activeBook.id;
            const tracks = isLoaded ? audiobook.tracks : bookAudio.tracks;
            const trackIdx = isLoaded ? audiobook.trackIndex : bookAudio.trackIndex;
            const rate = isLoaded ? audiobook.playbackRate : bookAudio.playbackRate;
            const isPlaying = isLoaded && audiobook.playing;

            const ensureLoaded = (autoplay: boolean, nextTrackIndex?: number) => {
              audiobook.loadAndPlay(activeBook.id, activeBook.title, bookAudio, {
                autoplay,
                trackIndex: nextTrackIndex,
              });
            };

            return (
              <>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous track"
                    disabled={trackIdx <= 0 && !isLoaded}
                    onClick={() => (isLoaded ? audiobook.prevTrack() : ensureLoaded(true, Math.max(0, trackIdx - 1)))}
                    className="rounded border border-border bg-background p-1 hover:bg-accent disabled:opacity-40"
                  >
                    <SkipBack size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Rewind 15 seconds"
                    title="-15s"
                    onClick={() => (isLoaded ? audiobook.skipBy(-15) : ensureLoaded(true))}
                    className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-1 text-[10px] hover:bg-accent"
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    15
                  </button>
                  <button
                    type="button"
                    aria-label={isPlaying ? "Pause audiobook" : "Play audiobook"}
                    onClick={() => (isLoaded ? audiobook.togglePlay() : ensureLoaded(true))}
                    className="rounded bg-primary p-1.5 text-primary-foreground hover:opacity-90"
                  >
                    {isPlaying ? (
                      <Pause size={13} aria-hidden="true" />
                    ) : (
                      <Play size={13} aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Forward 30 seconds"
                    title="+30s"
                    onClick={() => (isLoaded ? audiobook.skipBy(30) : ensureLoaded(true))}
                    className="inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-1 text-[10px] hover:bg-accent"
                  >
                    30
                    <RotateCw size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next track"
                    disabled={trackIdx >= tracks.length - 1}
                    onClick={() =>
                      isLoaded
                        ? audiobook.nextTrack()
                        : ensureLoaded(true, Math.min(tracks.length - 1, trackIdx + 1))
                    }
                    className="rounded border border-border bg-background p-1 hover:bg-accent disabled:opacity-40"
                  >
                    <SkipForward size={12} aria-hidden="true" />
                  </button>
                </div>

                {tracks.length > 1 ? (
                  <select
                    aria-label="Audiobook track"
                    value={trackIdx}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      if (Number.isInteger(idx) && idx >= 0 && idx < tracks.length) {
                        if (isLoaded) {
                          audiobook.selectTrack(idx, true);
                        } else {
                          ensureLoaded(true, idx);
                        }
                      }
                    }}
                    className="max-w-44 rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                  >
                    {tracks.map((t) => (
                      <option key={t.index} value={t.index}>
                        {t.index + 1}. {t.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="max-w-36 truncate text-[11px] font-medium text-foreground">
                    {tracks[0]?.title ?? activeBook.title}
                  </span>
                )}

                <AudiobookScrubberBar
                  isLoaded={isLoaded}
                  fallbackPos={bookAudio.positionSeconds}
                  onSeek={audiobook.seek}
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="Audiobook playback speed"
                    value={String(rate)}
                    onChange={(e) => {
                      const nextRate = Number(e.target.value);
                      if (Number.isFinite(nextRate)) {
                        if (!isLoaded) {
                          ensureLoaded(false);
                        }
                        audiobook.setPlaybackRate(nextRate);
                      }
                    }}
                    className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                  >
                    {AUDIOBOOK_SPEEDS.map((spd) => (
                      <option key={spd} value={String(spd)}>
                        {spd}x
                      </option>
                    ))}
                  </select>

                  <div className="inline-flex items-center gap-1">
                    <Moon size={11} className="text-muted-foreground" aria-hidden="true" />
                    <select
                      aria-label="Audiobook sleep timer"
                      value={audiobook.sleepTimer === null ? "" : String(audiobook.sleepTimer)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        let preset: SleepTimerPreset = null;
                        if (raw === "15") preset = 15;
                        else if (raw === "30") preset = 30;
                        else if (raw === "45") preset = 45;
                        else if (raw === "end") preset = "end";
                        audiobook.setSleepTimer(preset);
                      }}
                      className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                    >
                      <option value="">Sleep: Off</option>
                      <option value="15">15m</option>
                      <option value="30">30m</option>
                      <option value="45">45m</option>
                      <option value="end">End of track</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    title="Save timestamped audio bookmark (Alt+B)"
                    onClick={() => {
                      const trackNum = trackIdx + 1;
                      const pos = isLoaded ? audiobook.getCurrentTime() : bookAudio.positionSeconds;
                      const stamp = formatAudioTime(pos);
                      const label = `Track ${trackNum} · ${stamp}`;
                      void onAddAudioBookmark(activeBook.id, trackIdx, pos, label);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] font-medium hover:bg-accent"
                  >
                    <Headphones size={11} aria-hidden="true" />
                    Capture Audio Moment
                    <kbd className="hidden rounded bg-muted px-1 text-[9px] text-muted-foreground sm:inline">
                      Alt+B
                    </kbd>
                  </button>
                </div>

                {bookAudio.audioBookmarks && bookAudio.audioBookmarks.length > 0 ? (
                  <div className="flex w-full flex-wrap items-center gap-1 border-t border-border/60 pt-1.5">
                    <span className="text-[10px] font-medium text-muted-foreground">Bookmarks:</span>
                    {bookAudio.audioBookmarks.map((bm) => (
                      <span
                        key={bm.id}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px]"
                      >
                        <button
                          type="button"
                          title={`Jump to ${bm.label}`}
                          onClick={() => {
                            if (isLoaded && audiobook.trackIndex === bm.trackIndex) {
                              audiobook.seek(bm.positionSeconds);
                              if (!audiobook.playing) audiobook.play();
                            } else {
                              audiobook.loadAndPlay(
                                activeBook.id,
                                activeBook.title,
                                {
                                  ...bookAudio,
                                  trackIndex: bm.trackIndex,
                                  positionSeconds: bm.positionSeconds,
                                },
                                { autoplay: true, trackIndex: bm.trackIndex },
                              );
                            }
                          }}
                          className="font-mono text-primary hover:underline"
                        >
                          [{formatAudioTime(bm.positionSeconds)}]
                          {tracks.length > 1 ? ` T${bm.trackIndex + 1}` : ""}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete bookmark ${bm.label}`}
                          onClick={() => void onDeleteAudioBookmark(activeBook.id, bm)}
                          className="rounded-full p-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                        >
                          <X size={9} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
              </>
            );
          })()}
        </div>
      ) : null}
    </div>
  );
}
