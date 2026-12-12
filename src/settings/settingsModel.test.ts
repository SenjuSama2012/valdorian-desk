import { describe, expect, test } from "bun:test";
import {
  isSettingsSectionId,
  readSettingsSection,
  SETTINGS_NAV_GROUPS,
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

  test("orders nav groups with Account & Security first and Updates & Rollback under System", () => {
    expect(
      SETTINGS_NAV_GROUPS.map((group) => ({
        label: group.label,
        ids: group.items.map((item) => item.id),
      })),
    ).toEqual([
      { label: "General", ids: ["account", "preferences"] },
      { label: "Integrations", ids: ["hermes", "mcp"] },
      { label: "System", ids: ["updates", "diagnostics"] },
    ]);
  });

  test("reads stored section, persists writes, and falls back to account", () => {
    const store = memoryStorage();
    expect(readSettingsSection(store)).toBe("account");
    writeSettingsSection("diagnostics", store);
    expect(readSettingsSection(store)).toBe("diagnostics");
    expect(readSettingsSection(memoryStorage({ [SETTINGS_SECTION_KEY]: "invalid" }))).toBe(
      "account",
    );
  });
});
