import { useCallback, useEffect, useState } from "react";
import { BookOpen, FolderOpen, Mic, Minus, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDeskToast } from "@/components/ui/toast";
import {
  dateStyleOptions,
  readDateStyle,
  readMilitaryTime,
  writeDateStyle,
  writeMilitaryTime,
  type DateStyle,
} from "../dates";
import { useDesk, errorMessage, type DictationStatusDto } from "../desk";
import type { TraySettings } from "../desk/types";
import {
  APP_ZOOM_DEFAULT,
  APP_ZOOM_MAX,
  APP_ZOOM_MIN,
  APP_ZOOM_STEP,
  setAppZoomState,
  setUltrawideStudio,
  stepAppZoom,
  useRoomUiState,
} from "../desk/roomUiState";
import {
  applyProseMeasure,
  PROSE_MEASURES,
  readProseMeasure,
  type ProseMeasure,
} from "../desk/proseMeasure";
import { STATUS_BAR_COMPACT_KEY } from "../components/DeskStatusBar";
import { sanitizeDiagnosticsText } from "../diagnostics";
import { applyTextSize, readTextSize, textSizes, type TextSize } from "./settingsModel";

function readCompactStatusBar(): boolean {
  if (typeof localStorage === "undefined") {
    return false;
  }
  const raw = localStorage.getItem(STATUS_BAR_COMPACT_KEY);
  return raw === "1" || raw === "true" || raw === "on";
}

function writeCompactStatusBar(compact: boolean): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  localStorage.setItem(STATUS_BAR_COMPACT_KEY, compact ? "1" : "0");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("valdorian:status-bar-compact", { detail: compact }));
  }
}

export function PreferencesSection() {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const { state: roomUiState } = useRoomUiState();
  const appZoom = roomUiState.appZoom;
  const ultrawideStudio = roomUiState.ultrawideStudio;
  const zoomPercent = Math.round(appZoom * 100);

  const [size, setSize] = useState<TextSize>(() => readTextSize());
  const [proseMeasure, setProseMeasure] = useState<ProseMeasure>(() => readProseMeasure());
  const [military, setMilitary] = useState(() => readMilitaryTime());
  const [dateStyle, setDateStyle] = useState<DateStyle>(() => readDateStyle());
  const [compactStatusBar, setCompactStatusBar] = useState(() => readCompactStatusBar());
  const [openingAmbient, setOpeningAmbient] = useState(false);
  const [dictationLoading, setDictationLoading] = useState(true);
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [dictationStatus, setDictationStatus] = useState<DictationStatusDto | null>(null);
  const [traySettings, setTraySettings] = useState<TraySettings | null>(null);
  const [trayLoading, setTrayLoading] = useState(true);
  const [traySaving, setTraySaving] = useState(false);
  const [trayError, setTrayError] = useState<string | null>(null);

  const refreshDictation = useCallback(async () => {
    setDictationLoading(true);
    setDictationError(null);
    try {
      const next = await desk.detectDictationCompanion();
      setDictationStatus(next);
    } catch (err: unknown) {
      setDictationError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setDictationLoading(false);
    }
  }, [desk]);

  useEffect(() => {
    let active = true;
    setDictationLoading(true);
    setDictationError(null);
    void desk
      .detectDictationCompanion()
      .then((next) => {
        if (active) {
          setDictationStatus(next);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setDictationError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      })
      .finally(() => {
        if (active) {
          setDictationLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [desk]);

  useEffect(() => {
    let active = true;
    setTrayLoading(true);
    setTrayError(null);
    void desk
      .getTraySettings()
      .then((next) => {
        if (active) {
          setTraySettings(next);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setTrayError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      })
      .finally(() => {
        if (active) {
          setTrayLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [desk]);

  async function chooseCloseToTray(next: boolean) {
    if (!traySettings?.tray_available || traySaving || traySettings.close_to_tray === next) {
      return;
    }
    setTraySaving(true);
    setTrayError(null);
    try {
      const updated = await desk.setTraySettings(next);
      setTraySettings(updated);
    } catch (err: unknown) {
      const msg = sanitizeDiagnosticsText(errorMessage(err));
      setTrayError(msg);
      pushToast(msg, "error");
    } finally {
      setTraySaving(false);
    }
  }

  useEffect(() => {
    function onSyncCompact() {
      setCompactStatusBar(readCompactStatusBar());
    }
    window.addEventListener("valdorian:status-bar-compact", onSyncCompact);
    window.addEventListener("storage", onSyncCompact);
    return () => {
      window.removeEventListener("valdorian:status-bar-compact", onSyncCompact);
      window.removeEventListener("storage", onSyncCompact);
    };
  }, []);

  function choose(next: TextSize) {
    setSize(next);
    applyTextSize(next);
  }

  function chooseProseMeasure(next: ProseMeasure) {
    setProseMeasure(next);
    applyProseMeasure(next);
  }

  function chooseClock(on: boolean) {
    setMilitary(on);
    writeMilitaryTime(on);
  }

  function chooseDate(next: DateStyle) {
    setDateStyle(next);
    writeDateStyle(next);
  }

  function chooseCompactStatusBar(next: boolean) {
    setCompactStatusBar(next);
    writeCompactStatusBar(next);
  }

  async function handleOpenAmbientFolder() {
    if (!desk.isDesktop) {
      pushToast("Ambient loops folder requires the desktop app.", "info");
      return;
    }
    setOpeningAmbient(true);
    try {
      await desk.openAmbientLoopsFolder();
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setOpeningAmbient(false);
    }
  }

  function openDictationGuide() {
    window.dispatchEvent(
      new CustomEvent("valdorian:open-field-manual", {
        detail: { section: "dictation" },
      }),
    );
  }

  function pillClassName(selected: boolean): string {
    return `rounded-[var(--desk-radius)] border px-2.5 py-1 text-xs transition-colors ${
      selected
        ? "border-primary bg-accent text-accent-foreground font-medium"
        : "border-border bg-background text-muted-foreground hover:bg-accent/50"
    }`;
  }

  return (
    <div className="space-y-4">
      <section className="rounded-[var(--desk-radius)] border border-border bg-card p-4 space-y-4">
        <div className="border-b border-border/60 pb-2">
          <h2 className="text-sm font-semibold text-foreground">Display &amp; Layout</h2>
          <p className="text-xs text-muted-foreground">
            Tune viewport scale, room width, typography, and status bar density.
          </p>
        </div>

        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">Interface Zoom</h3>
          <p className="text-xs text-muted-foreground">
            Scale the entire Desk between 80% and 150% for high-DPI or ultrawide monitors. Shortcuts:{" "}
            <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+=</kbd>,{" "}
            <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+-</kbd>,{" "}
            <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+0</kbd>.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5" role="group" aria-label="Interface Zoom">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Zoom out"
              disabled={appZoom <= APP_ZOOM_MIN}
              onClick={() => stepAppZoom(-APP_ZOOM_STEP)}
            >
              <Minus size={13} aria-hidden="true" />
            </Button>
            <span
              className="min-w-[3.75rem] rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1 text-center font-mono text-xs font-medium tabular-nums"
              aria-live="polite"
            >
              {zoomPercent}%
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Zoom in"
              disabled={appZoom >= APP_ZOOM_MAX}
              onClick={() => stepAppZoom(APP_ZOOM_STEP)}
            >
              <Plus size={13} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={appZoom === APP_ZOOM_DEFAULT}
              onClick={() => setAppZoomState(APP_ZOOM_DEFAULT)}
            >
              <RotateCcw size={13} className="mr-1.5" aria-hidden="true" />
              Reset
            </Button>
          </div>
        </div>

        <div className="space-y-1.5 border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold text-foreground">Workspace Width</h3>
          <p className="text-xs text-muted-foreground">
            Ultrawide Studio expands room layouts up to 2200px on wide screens (1536px+) and defaults
            Library PDFs to two-page spreads, while staying clean on smaller or zoomed viewports.
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" role="radiogroup" aria-label="Workspace Width">
            <button
              type="button"
              role="radio"
              aria-checked={!ultrawideStudio}
              onClick={() => setUltrawideStudio(false)}
              className={pillClassName(!ultrawideStudio)}
            >
              Standard
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={ultrawideStudio}
              onClick={() => setUltrawideStudio(true)}
              className={pillClassName(ultrawideStudio)}
            >
              Ultrawide Studio
            </button>
          </div>
        </div>

        <div className="space-y-1.5 border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold text-foreground">Text Size</h3>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" role="radiogroup" aria-label="Text size">
            {textSizes.map((choice) => (
              <button
                key={choice}
                type="button"
                role="radio"
                aria-checked={size === choice}
                onClick={() => choose(choice)}
                className={pillClassName(size === choice)}
              >
                {choice === "small" ? "Small" : choice === "large" ? "Large" : "Default"}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold text-foreground">Reading Measure</h3>
          <p className="text-xs text-muted-foreground">
            Shared line length for Lyceum notes and Library reading panes.
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" role="radiogroup" aria-label="Reading measure">
            {PROSE_MEASURES.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={proseMeasure === option.id}
                title={option.description}
                onClick={() => chooseProseMeasure(option.id)}
                className={pillClassName(proseMeasure === option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold text-foreground">Compact Status Bar</h3>
          <p className="text-xs text-muted-foreground">
            Use a denser top status bar layout for smaller screens.
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" role="radiogroup" aria-label="Compact Status Bar">
            <button
              type="button"
              role="radio"
              aria-checked={!compactStatusBar}
              onClick={() => chooseCompactStatusBar(false)}
              className={pillClassName(!compactStatusBar)}
            >
              Off
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={compactStatusBar}
              onClick={() => chooseCompactStatusBar(true)}
              className={pillClassName(compactStatusBar)}
            >
              On
            </button>
          </div>
        </div>

        <div className="space-y-1.5 border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold text-foreground">
            Keep running in system tray when window is closed
          </h3>
          <p className="text-xs text-muted-foreground">
            Hides the window to your system tray instead of exiting so Desk MCP stays available in
            the background. Use Tray → Quit or{" "}
            <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+Q</kbd> to exit completely.
          </p>
          {trayLoading ? (
            <p className="text-xs text-muted-foreground">Checking system tray availability…</p>
          ) : (
            <>
              <div
                className="flex flex-wrap items-center gap-1.5 pt-0.5"
                role="radiogroup"
                aria-label="Keep running in system tray when window is closed"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={traySettings?.close_to_tray === false}
                  disabled={!traySettings?.tray_available || traySaving}
                  onClick={() => void chooseCloseToTray(false)}
                  className={`${pillClassName(traySettings?.close_to_tray === false)} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  Off
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={traySettings?.close_to_tray === true}
                  disabled={!traySettings?.tray_available || traySaving}
                  onClick={() => void chooseCloseToTray(true)}
                  className={`${pillClassName(traySettings?.close_to_tray === true)} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  On
                </button>
              </div>
              {traySettings && !traySettings.tray_available ? (
                <p className="text-xs text-muted-foreground">
                  No system tray daemon was detected on this desktop, so closing the window exits
                  normally.
                </p>
              ) : null}
              {trayError ? (
                <div
                  role="alert"
                  className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
                >
                  {trayError}
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section className="rounded-[var(--desk-radius)] border border-border bg-card p-4 space-y-4">
        <div className="border-b border-border/60 pb-2">
          <h2 className="text-sm font-semibold text-foreground">Time &amp; Date</h2>
          <p className="text-xs text-muted-foreground">
            Control how dates and timestamps appear across boards, calendar, and logs.
          </p>
        </div>

        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">Date Format</h3>
          <select
            className="rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            aria-label="Date format"
            value={dateStyle}
            onChange={(event) => {
              const next = event.currentTarget.value;
              const match = dateStyleOptions.find((option) => option.id === next);
              if (match) {
                chooseDate(match.id);
              }
            }}
          >
            {dateStyleOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5 border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold text-foreground">Military Time</h3>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" role="radiogroup" aria-label="Military time">
            <button
              type="button"
              role="radio"
              aria-checked={!military}
              onClick={() => chooseClock(false)}
              className={pillClassName(!military)}
            >
              Off
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={military}
              onClick={() => chooseClock(true)}
              className={pillClassName(military)}
            >
              On
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-[var(--desk-radius)] border border-border bg-card p-4 space-y-4">
        <div className="border-b border-border/60 pb-2">
          <h2 className="text-sm font-semibold text-foreground">Audio &amp; Voice</h2>
          <p className="text-xs text-muted-foreground">
            Manage Focus ambient sound loops and local voice dictation companions.
          </p>
        </div>

        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">Ambient Audio Loops</h3>
          <p className="text-xs text-muted-foreground">
            Drop local <code>.mp3</code>, <code>.ogg</code>, <code>.opus</code>, <code>.flac</code>,{" "}
            <code>.wav</code>, or <code>.m4b</code> loops into your Desk ambient folder to mix them
            in the Focus Audio Deck.
          </p>
          <div className="pt-0.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={openingAmbient}
              onClick={() => void handleOpenAmbientFolder()}
            >
              <FolderOpen size={13} className="mr-1.5" aria-hidden="true" />
              {openingAmbient ? "Opening…" : "Open Ambient Loops Folder"}
            </Button>
          </div>
        </div>

        <div className="space-y-2 border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold text-foreground">Dictation &amp; Voice</h3>
          <div className="max-w-xl space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-background/60 p-3.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mic size={14} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="font-medium text-foreground">Local Voice Dictation Companion</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px]"
                disabled={dictationLoading}
                onClick={() => void refreshDictation()}
              >
                <RefreshCw
                  size={11}
                  className={`mr-1 ${dictationLoading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                Re-check
              </Button>
            </div>
            {dictationLoading ? (
              <p className="text-muted-foreground">Checking PATH for dictation companions…</p>
            ) : dictationError ? (
              <div
                role="alert"
                className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-destructive"
              >
                {dictationError}
              </div>
            ) : dictationStatus?.detected_tool ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                  Detected: {dictationStatus.detected_tool}
                </span>
                <span className="text-muted-foreground">
                  Ready for system-wide voice dictation into any Desk text field.
                </span>
              </div>
            ) : (
              <p className="text-muted-foreground">
                No local dictation tool found on <code>PATH</code> (checked:{" "}
                {dictationStatus?.candidates_checked.join(", ") || "superwhisper, voxtype"}). Desk
                works automatically with system-wide push-to-talk dictation once installed.
              </p>
            )}
            <div className="pt-0.5">
              <Button type="button" variant="outline" size="sm" onClick={openDictationGuide}>
                <BookOpen size={13} className="mr-1.5" aria-hidden="true" />
                Open Dictation Setup Guide
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
