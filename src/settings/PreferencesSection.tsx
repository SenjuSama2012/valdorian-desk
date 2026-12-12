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
import { sanitizeDiagnosticsText } from "../diagnostics";
import { applyTextSize, readTextSize, textSizes, type TextSize } from "./settingsModel";

const STATUS_BAR_COMPACT_KEY = "valdorian.statusBar.compact.v1";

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

  return (
    <div className="space-y-6">
      <section className="settings-block">
        <h2>Interface Zoom</h2>
        <p className="mb-2 text-xs text-muted-foreground">
          Scale the entire Desk between 80% and 150% for high-DPI or ultrawide monitors. Shortcuts:{" "}
          <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+=</kbd>,{" "}
          <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+-</kbd>,{" "}
          <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+0</kbd>.
        </p>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Interface Zoom">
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
            className="min-w-[3.75rem] rounded-[var(--desk-radius)] border border-border bg-card px-2.5 py-1 text-center font-mono text-xs font-medium tabular-nums"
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
      </section>
      <section className="settings-block">
        <h2>Workspace Width</h2>
        <p className="mb-2 text-xs text-muted-foreground">
          Ultrawide Studio expands room layouts up to 2200px on wide screens (1536px+) and defaults
          Library PDFs to two-page spreads, while staying clean on smaller or zoomed viewports.
        </p>
        <div className="shell-settings-choices" role="radiogroup" aria-label="Workspace Width">
          <button
            type="button"
            role="radio"
            aria-checked={!ultrawideStudio}
            aria-pressed={!ultrawideStudio}
            onClick={() => setUltrawideStudio(false)}
          >
            Standard
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={ultrawideStudio}
            aria-pressed={ultrawideStudio}
            onClick={() => setUltrawideStudio(true)}
          >
            Ultrawide Studio
          </button>
        </div>
      </section>
      <section className="settings-block">
        <h2>Text size</h2>
        <div className="shell-settings-choices" role="radiogroup" aria-label="Text size">
          {textSizes.map((choice) => (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={size === choice}
              aria-pressed={size === choice}
              onClick={() => choose(choice)}
            >
              {choice === "small" ? "Small" : choice === "large" ? "Large" : "Default"}
            </button>
          ))}
        </div>
      </section>
      <section className="settings-block">
        <h2>Reading measure</h2>
        <p className="mb-2 text-xs text-muted-foreground">
          Shared line length for Lyceum notes and Library reading panes.
        </p>
        <div className="shell-settings-choices" role="radiogroup" aria-label="Reading measure">
          {PROSE_MEASURES.map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={proseMeasure === option.id}
              aria-pressed={proseMeasure === option.id}
              title={option.description}
              onClick={() => chooseProseMeasure(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>
      <section className="settings-block">
        <h2>Date format</h2>
        <select
          className="settings-select"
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
      </section>
      <section className="settings-block">
        <h2>Military time</h2>
        <div className="shell-settings-choices" role="radiogroup" aria-label="Military time">
          <button
            type="button"
            role="radio"
            aria-checked={!military}
            aria-pressed={!military}
            onClick={() => chooseClock(false)}
          >
            Off
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={military}
            aria-pressed={military}
            onClick={() => chooseClock(true)}
          >
            On
          </button>
        </div>
      </section>
      <section className="settings-block">
        <h2>Compact Status Bar</h2>
        <p className="mb-2 text-xs text-muted-foreground">
          Use a denser top status bar layout for smaller screens.
        </p>
        <div className="shell-settings-choices" role="radiogroup" aria-label="Compact Status Bar">
          <button
            type="button"
            role="radio"
            aria-checked={!compactStatusBar}
            aria-pressed={!compactStatusBar}
            onClick={() => chooseCompactStatusBar(false)}
          >
            Off
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={compactStatusBar}
            aria-pressed={compactStatusBar}
            onClick={() => chooseCompactStatusBar(true)}
          >
            On
          </button>
        </div>
      </section>
      <section className="settings-block">
        <h2>Ambient Audio Loops</h2>
        <p className="mb-2 text-xs text-muted-foreground">
          Drop local <code>.mp3</code>, <code>.ogg</code>, <code>.opus</code>, <code>.flac</code>,{" "}
          <code>.wav</code>, or <code>.m4b</code> loops into your Desk ambient folder to mix them
          in the Focus Audio Deck.
        </p>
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
      </section>
      <section className="settings-block">
        <h2>Dictation &amp; Voice</h2>
        <div className="max-w-xl space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 text-xs">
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
      </section>
    </div>
  );
}
