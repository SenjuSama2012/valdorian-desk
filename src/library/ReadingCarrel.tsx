import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  BookOpen,
  Download,
  ExternalLink,
  Globe,
  PanelRight,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { useEmbeddedWebview } from "@/components/EmbeddedWebviewDock";
import { useDeskToast } from "@/components/ui/toast";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  errorMessage,
  useDesk,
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
  onOpenExport: () => void;
  onRelocateBook: () => void;
  onAskAgent: (agentName: "Raphael" | "Luminous", prompt: string) => void;
};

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
  onOpenExport,
  onRelocateBook,
  onAskAgent,
}: ReadingCarrelProps) {
  const host = useDesk();
  const { pushToast } = useDeskToast();
  const instanceId = useId();

  const [isCompact, setIsCompact] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false,
  );
  const [scholarly, setScholarly] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );

  // Calibre-Web webview state
  const calibreDockRef = useRef<HTMLDivElement | null>(null);
  const [calibreSettingsOpen, setCalibreSettingsOpen] = useState(false);
  const [cfgPrimary, setCfgPrimary] = useState(calibreConfig.primaryUrl);
  const [cfgLan, setCfgLan] = useState(calibreConfig.lanUrl);

  // Reader -> Study Rail handoffs
  const [prefillQuote, setPrefillQuote] = useState<{ text: string; location: string; nonce: number } | null>(null);
  const [prefillTerm, setPrefillTerm] = useState<{ text: string; location: string; nonce: number } | null>(null);
  const [jumpTarget, setJumpTarget] = useState<{ location: string; nonce: number } | null>(null);

  useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth < 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const closeCalibreSettings = useCallback(() => setCalibreSettingsOpen(false), []);
  const closeCompactRail = useCallback(() => setScholarly(false), []);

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

  const { mode: calibreMode, openNow: openCalibreNow } = useEmbeddedWebview({
    slot: "calibre",
    url: activeCalibreUrl,
    active: sourceMode === "calibre" && activeCalibreUrl.length > 0,
    dockRef: calibreDockRef,
  });

  const handleCaptureQuote = useCallback((capture: ReaderSelectionCapture) => {
    setScholarly(true);
    setPrefillQuote({ ...capture, nonce: Date.now() });
  }, []);

  const handleCaptureTerm = useCallback((capture: ReaderSelectionCapture) => {
    setScholarly(true);
    setPrefillTerm({ ...capture, nonce: Date.now() });
  }, []);

  const handleAskFromSelection = useCallback(
    (agentName: "Raphael" | "Luminous", capture: ReaderSelectionCapture) => {
      const title = activeBook?.title ?? "Current Book";
      const prompt =
        agentName === "Raphael"
          ? `[Passage from "${title}" (${capture.location})]\n> ${capture.text}\n\nPress my understanding of this passage with 2-3 Socratic questions. Do not summarize ahead.`
          : `[Passage from "${title}" (${capture.location})]\n> ${capture.text}\n\nSearch my Obsidian wiki for notes, terms, or sources connected to this passage.`;
      onAskAgent(agentName, prompt);
    },
    [activeBook, onAskAgent],
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Carrel Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/75 px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onBackToHall}
            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 font-medium hover:bg-accent"
          >
            <ArrowLeft size={12} aria-hidden="true" />
            Athenaeum Hall
          </button>

          {/* Local Book <-> Calibre-Web switcher */}
          <div className="inline-flex rounded border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => onChangeSourceMode("local")}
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
                title="Reload Calibre-Web"
                aria-label="Reload Calibre-Web"
                disabled={!activeCalibreUrl}
                onClick={() => {
                  void host.calibreBrowserNav("reload").catch((err: unknown) => {
                    pushToast(errorMessage(err), "error");
                  });
                }}
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent disabled:opacity-40"
              >
                <RefreshCw size={11} aria-hidden="true" />
                Reload
              </button>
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
                  void openCalibreNow(activeCalibreUrl, calibreMode !== "window");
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
                title="Close Calibre-Web"
                aria-label="Close Calibre-Web"
                onClick={() => onChangeSourceMode("local")}
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-accent"
              >
                <X size={11} aria-hidden="true" />
                Close
              </button>
            </>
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
            onClick={() => setScholarly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
              scholarly ? "border-primary bg-accent text-foreground" : "border-border bg-background hover:bg-accent"
            }`}
          >
            <PanelRight size={12} aria-hidden="true" />
            {scholarly ? "Scholarly" : "Basic"}
          </button>
        </div>
      </div>

      {/* Calibre-Web Settings Popover (marked with data-calibre-overlay so native webview auto-hides) */}
      {calibreSettingsOpen ? (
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
          {sourceMode === "calibre" ? (
            calibreMode === "window" ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                <Globe size={24} className="opacity-50" aria-hidden="true" />
                <p className="font-medium text-foreground">
                  Calibre-Web is open in a companion Valdorian Desk window.
                </p>
                <p className="font-mono text-[11px]">{activeCalibreUrl}</p>
                <p>Use the Adler Study Rail on the right to capture quotes and notes as you read.</p>
              </div>
            ) : (
              <div ref={calibreDockRef} className="min-h-0 flex-1 bg-background/50" />
            )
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
              onCloseCompact={isCompact ? () => setScholarly(false) : undefined}
            />
          </aside>
        ) : null}
      </div>
    </div>
  );
}
