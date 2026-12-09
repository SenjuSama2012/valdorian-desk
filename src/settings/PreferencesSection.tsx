import { useState } from "react";
import {
  dateStyleOptions,
  readDateStyle,
  readMilitaryTime,
  writeDateStyle,
  writeMilitaryTime,
  type DateStyle,
} from "../dates";
import { applyTextSize, readTextSize, textSizes, type TextSize } from "./settingsModel";

export function PreferencesSection() {
  const [size, setSize] = useState<TextSize>(() => readTextSize());
  const [military, setMilitary] = useState(() => readMilitaryTime());
  const [dateStyle, setDateStyle] = useState<DateStyle>(() => readDateStyle());

  function choose(next: TextSize) {
    setSize(next);
    applyTextSize(next);
  }

  function chooseClock(on: boolean) {
    setMilitary(on);
    writeMilitaryTime(on);
  }

  function chooseDate(next: DateStyle) {
    setDateStyle(next);
    writeDateStyle(next);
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
    </div>
  );
}
