import { describe, expect, test } from "bun:test";
import {
  isSettingsSectionId,
  readSettingsSection,
  SETTINGS_SECTION_KEY,
  writeSettingsSection,
} from "./settingsModel";

function memoryStorage(initial?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("settingsModel", () => {
  test("validates known section IDs and rejects unknown values", () => {
    expect(isSettingsSectionId("preferences")).toBe(true);
    expect(isSettingsSectionId("account")).toBe(true);
    expect(isSettingsSectionId("updates")).toBe(true);
    expect(isSettingsSectionId("hermes")).toBe(true);
    expect(isSettingsSectionId("mcp")).toBe(true);
    expect(isSettingsSectionId("diagnostics")).toBe(true);
    expect(isSettingsSectionId("themes")).toBe(false);
    expect(isSettingsSectionId(null)).toBe(false);
  });

  test("reads stored section, persists writes, and falls back to preferences", () => {
    const store = memoryStorage();
    expect(readSettingsSection(store)).toBe("preferences");
    writeSettingsSection("diagnostics", store);
    expect(readSettingsSection(store)).toBe("diagnostics");
    expect(readSettingsSection(memoryStorage({ [SETTINGS_SECTION_KEY]: "invalid" }))).toBe(
      "preferences",
    );
  });
});
