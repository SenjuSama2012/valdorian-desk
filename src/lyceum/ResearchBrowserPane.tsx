import { useState, type RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  ExternalLink,
  Globe,
  Home,
  Minimize2,
  Pin,
  Quote,
  RotateCw,
  Settings,
  X,
} from "lucide-react";
import { DockedWebviewErrorBanner } from "@/components/EmbeddedWebviewDock";
import type { BrowserNavAction, ResearchBrowserMode } from "@/desk";
import {
  isResearchSearchEngineId,
  RESEARCH_SEARCH_ENGINES,
  setResearchSearchEngine,
  useRoomUiState,
} from "@/desk/roomUiState";
import { normalizeResearchInputUrl, resolveResearchInput } from "@/desk/urlGuard";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  DEFAULT_RESEARCH_HOMEPAGE,
  MAX_RESEARCH_BOOKMARKS,
  addResearchBookmark,
  removeResearchBookmark,
  type ResearchBrowserPrefs,
} from "./researchPrefs";

export type ResearchBrowserPaneProps = {
  widthPx: number;
  url: string;
  inputUrl: string;
  mode: ResearchBrowserMode | null;
  dockError?: string | null;
  prefs: ResearchBrowserPrefs;
  canClipToNote: boolean;
  clipDisabledReason?: string;
  dockRef: RefObject<HTMLDivElement | null>;
  onInputChange: (next: string) => void;
  onNavigate: (url: string, forceWindow?: boolean) => void;
  onOpenExternal?: () => void;
  onDismissError?: () => void;
  onNavAction: (action: BrowserNavAction) => void;
  onClipToNote: () => void;
  onUpdatePrefs: (next: ResearchBrowserPrefs) => void;
  onClose: () => void;
  onNotifyError: (message: string) => void;
  onNotifyInfo: (message: string) => void;
};

export function ResearchBrowserPane({
  widthPx,
  url,
  inputUrl,
  mode,
  dockError = null,
  prefs,
  canClipToNote,
  clipDisabledReason,
  dockRef,
  onInputChange,
  onNavigate,
  onOpenExternal,
  onDismissError,
  onNavAction,
  onClipToNote,
  onUpdatePrefs,
  onClose,
  onNotifyError,
  onNotifyInfo,
}: ResearchBrowserPaneProps) {
  const { state: roomUiState } = useRoomUiState();
  const searchEngine = roomUiState.researchSearchEngine;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [homeDraft, setHomeDraft] = useState(prefs.homepage);
  const [bmLabelDraft, setBmLabelDraft] = useState("");
  const [bmUrlDraft, setBmUrlDraft] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);

  useDismissLayer(
    "lyceum-research-prefs",
    DISMISS_PRIORITY.contextMenu,
    settingsOpen,
    () => setSettingsOpen(false),
    { occludesWebview: true },
  );

  const openSettings = () => {
    setHomeDraft(prefs.homepage);
    setBmLabelDraft("");
    setBmUrlDraft("");
    setInlineError(null);
    setSettingsOpen((prev) => !prev);
  };

  const handleSubmitUrl = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const safe = resolveResearchInput(inputUrl, searchEngine);
    if (!safe) {
      const msg = "Only public http:// or https:// URLs (no localhost or credentials) are allowed.";
      setInlineError(msg);
      onNotifyError(msg);
      return;
    }
    setInlineError(null);
    onNavigate(safe, mode === "window");
  };

  const handleSaveHomepage = () => {
    const safe = normalizeResearchInputUrl(homeDraft);
    if (!safe) {
      setInlineError("Homepage must be a public http:// or https:// URL.");
      return;
    }
    setInlineError(null);
    onUpdatePrefs({ ...prefs, homepage: safe });
    setHomeDraft(safe);
    onNotifyInfo("Research Browser homepage saved.");
  };

  const handleResetHomepage = () => {
    setInlineError(null);
    onUpdatePrefs({ ...prefs, homepage: DEFAULT_RESEARCH_HOMEPAGE });
    setHomeDraft(DEFAULT_RESEARCH_HOMEPAGE);
    onNotifyInfo("Homepage reset to Grokipedia.");
  };

  const handleAddBookmarkFromModal = () => {
    const res = addResearchBookmark(prefs, bmUrlDraft, bmLabelDraft);
    if (res.error) {
      setInlineError(res.error);
      return;
    }
    setInlineError(null);
    onUpdatePrefs(res.prefs);
    setBmLabelDraft("");
    setBmUrlDraft("");
  };

  const handlePinCurrent = () => {
    const res = addResearchBookmark(prefs, url);
    if (res.error) {
      onNotifyError(res.error);
      return;
    }
    onUpdatePrefs(res.prefs);
    onNotifyInfo("Pinned current page to Quick Bookmarks.");
  };

  const isPinned = prefs.bookmarks.some((b) => b.url === url);
  const atBookmarkCap = prefs.bookmarks.length >= MAX_RESEARCH_BOOKMARKS;

  return (
    <aside
      aria-label="Research Browser"
      style={{ width: `${widthPx}px` }}
      className="relative flex h-full shrink-0 flex-col border-l border-border bg-card/70 max-w-[65vw]"
    >
      {/* Row 1: Navigation, URL bar, Actions */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-card/90 px-2 py-1.5">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onNavAction("back")}
            title="Back"
            aria-label="Back"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onNavAction("forward")}
            title="Forward"
            aria-label="Forward"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ArrowRight size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onNavAction("reload")}
            title="Reload"
            aria-label="Reload"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <RotateCw size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate(prefs.homepage, mode === "window")}
            title={`Home (${prefs.homepage})`}
            aria-label="Home"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Home size={13} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmitUrl} className="flex min-w-[160px] flex-1 items-center gap-1">
          <select
            aria-label="Search engine"
            value={searchEngine}
            onChange={(e) => {
              const next = e.target.value;
              if (isResearchSearchEngineId(next)) {
                setResearchSearchEngine(next);
              }
            }}
            className="max-w-[96px] shrink-0 rounded border border-border bg-background px-1.5 py-1 text-[11px] text-foreground focus:border-primary focus:outline-none"
          >
            {RESEARCH_SEARCH_ENGINES.map((engine) => (
              <option key={engine.id} value={engine.id}>
                {engine.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={inputUrl}
            onChange={(e) => onInputChange(e.target.value)}
            aria-label="Research Browser URL"
            placeholder="Search or enter URL…"
            className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            className="rounded border border-border px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
          >
            Go
          </button>
        </form>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onClipToNote}
            disabled={!canClipToNote}
            title={canClipToNote ? "Clip URL citation into active note" : (clipDisabledReason ?? "Open an editable note to clip")}
            className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Quote size={11} aria-hidden="true" />
            Clip
          </button>
          <button
            type="button"
            onClick={openSettings}
            title="Research Browser Homepage & Bookmarks"
            aria-label="Research Browser Settings"
            aria-expanded={settingsOpen}
            className={`rounded p-1 hover:bg-muted ${
              settingsOpen ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Settings size={13} aria-hidden="true" />
          </button>
          {mode === "window" ? (
            <button
              type="button"
              onClick={() => onNavigate(url, false)}
              title="Re-dock browser inside Lyceum"
              className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Minimize2 size={11} aria-hidden="true" />
              Re-dock
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate(url, true)}
              title="Pop out to a separate window"
              aria-label="Pop Out Browser"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ExternalLink size={13} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Close Research Browser"
            aria-label="Close Research Browser"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Row 2: Quick-Bookmarks Strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-border bg-card/50 px-2 py-1">
        {prefs.bookmarks.map((bm) => {
          const active = bm.url === url;
          return (
            <div
              key={bm.id}
              className={`group inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                active
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border bg-background/70 text-muted-foreground hover:text-foreground"
              }`}
            >
              <button
                type="button"
                onClick={() => onNavigate(bm.url, mode === "window")}
                className="max-w-[140px] truncate text-left"
                title={bm.url}
              >
                {bm.label}
              </button>
              <button
                type="button"
                onClick={() => onUpdatePrefs(removeResearchBookmark(prefs, bm.id))}
                aria-label={`Remove bookmark ${bm.label}`}
                title="Remove bookmark"
                className="rounded-full p-0.5 text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100"
              >
                <X size={9} aria-hidden="true" />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={handlePinCurrent}
          disabled={isPinned || atBookmarkCap}
          title={
            atBookmarkCap
              ? `Maximum of ${MAX_RESEARCH_BOOKMARKS} bookmarks reached`
              : isPinned
                ? "Current URL is already pinned"
                : "Pin current page to Quick Bookmarks"
          }
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Pin size={9} aria-hidden="true" />
          + Pin Current
        </button>
      </div>

      {inlineError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/10 px-2.5 py-1 text-[11px] text-destructive"
        >
          <span className="truncate">{inlineError}</span>
          <button
            type="button"
            onClick={() => setInlineError(null)}
            aria-label="Dismiss error"
            className="shrink-0 rounded p-0.5 hover:bg-destructive/20"
          >
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Settings Popover (hides docked webview via occludesWebview: true) */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Research Browser Preferences"
          className="absolute inset-x-2 top-11 z-30 rounded-lg border border-border bg-card p-3 shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">
              Research Browser Preferences
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="Close preferences"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label
                htmlFor="research-browser-homepage"
                className="mb-1 block text-[11px] font-medium text-muted-foreground"
              >
                Default Homepage
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="research-browser-homepage"
                  type="text"
                  value={homeDraft}
                  onChange={(e) => setHomeDraft(e.target.value)}
                  placeholder="https://grokipedia.com"
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveHomepage}
                  className="rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={handleResetHomepage}
                  className="rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Reset
                </button>
              </div>
            </div>

            <div className="border-t border-border pt-2">
              <label
                htmlFor="research-browser-bookmark-url"
                className="mb-1 block text-[11px] font-medium text-muted-foreground"
              >
                Add Quick Bookmark ({prefs.bookmarks.length}/{MAX_RESEARCH_BOOKMARKS})
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <label htmlFor="research-browser-bookmark-label" className="sr-only">
                  Bookmark label
                </label>
                <input
                  id="research-browser-bookmark-label"
                  type="text"
                  value={bmLabelDraft}
                  onChange={(e) => setBmLabelDraft(e.target.value)}
                  placeholder="Label (optional)"
                  className="w-28 rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus:border-primary focus:outline-none"
                />
                <input
                  id="research-browser-bookmark-url"
                  type="text"
                  value={bmUrlDraft}
                  onChange={(e) => setBmUrlDraft(e.target.value)}
                  placeholder="https://example.org"
                  className="min-w-[140px] flex-1 rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddBookmarkFromModal}
                  disabled={atBookmarkCap}
                  className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-40"
                >
                  <BookmarkPlus size={11} aria-hidden="true" />
                  Add
                </button>
              </div>

              {prefs.bookmarks.length > 0 ? (
                <ul
                  aria-label="Saved quick bookmarks"
                  className="mt-2 max-h-32 space-y-1 overflow-y-auto border-t border-border/60 pt-2"
                >
                  {prefs.bookmarks.map((bm) => (
                    <li
                      key={`pref-bm-${bm.id}`}
                      className="flex items-center justify-between gap-2 rounded border border-border/70 bg-background/70 px-2 py-1 text-[11px]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-foreground">{bm.label}</div>
                        <div className="truncate text-[10px] text-muted-foreground">{bm.url}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onUpdatePrefs(removeResearchBookmark(prefs, bm.id))}
                        aria-label={`Remove saved bookmark ${bm.label}`}
                        className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Docked WebView Error Fallback Banner */}
      <DockedWebviewErrorBanner
        error={dockError}
        onOpenExternal={() => onOpenExternal?.()}
        onDismiss={() => onDismissError?.()}
      />

      {/* Docked WebView Viewport */}
      <div
        ref={dockRef}
        className="relative flex flex-1 flex-col items-center justify-center bg-background/40 p-4 text-center text-xs text-muted-foreground"
      >
        {mode === "embedded" ? (
          <span className="sr-only">Embedded Research Browser active at {url}</span>
        ) : mode === "window" ? (
          <div className="space-y-2">
            <Globe size={22} className="mx-auto text-muted-foreground/70" aria-hidden="true" />
            <p className="font-medium text-foreground">Research Browser is popped out</p>
            <p className="max-w-xs text-[11px] text-muted-foreground">
              Currently open in a separate window. Click <strong>Re-dock</strong> above to bring it
              back inside Lyceum.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <Globe size={22} className="mx-auto text-muted-foreground/70" aria-hidden="true" />
            <p className="text-[11px]">Loading docked Research Browser…</p>
          </div>
        )}
      </div>
    </aside>
  );
}
