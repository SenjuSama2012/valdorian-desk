import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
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
import { useDesk, errorMessage } from "../desk";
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

  const [size, setSize] = useState<TextSize>(() => readTextSize());
  const [proseMeasure, setProseMeasure] = useState<ProseMeasure>(() => readProseMeasure());
  const [military, setMilitary] = useState(() => readMilitaryTime());
  const [dateStyle, setDateStyle] = useState<DateStyle>(() => readDateStyle());
  const [compactStatusBar, setCompactStatusBar] = useState(() => readCompactStatusBar());
  const [openingAmbient, setOpeningAmbient] = useState(false);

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

  return (
    <div className="space-y-6">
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
    </div>
  );
}
