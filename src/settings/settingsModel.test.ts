import { describe, expect, test } from "bun:test";
import {
  applyTextSize,
  isSettingsSectionId,
  previewZoomFontSize,
  readSettingsSection,
  readTextSize,
  SETTINGS_NAV_GROUPS,
  SETTINGS_SECTION_KEY,
  TEXT_SIZE_CHANGED_EVENT,
  textSizeBasePx,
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

  test("maps text sizes to root pixel bases", () => {
    expect(textSizeBasePx("small")).toBe(14.5);
    expect(textSizeBasePx("default")).toBe(16);
    expect(textSizeBasePx("large")).toBe(17.5);
  });

  test("computes preview zoom fontSize relative to active text size and clears at 1x", () => {
    expect(previewZoomFontSize(1, "small")).toBe("");
    expect(previewZoomFontSize(1, "default")).toBe("");
    expect(previewZoomFontSize(1, "large")).toBe("");

    expect(previewZoomFontSize(1.1, "small")).toBe("15.95px");
    expect(previewZoomFontSize(1.1, "default")).toBe("17.60px");
    expect(previewZoomFontSize(1.1, "large")).toBe("19.25px");
    expect(previewZoomFontSize(0.9, "large")).toBe("15.75px");
  });

  test("reads stored text size and falls back to default", () => {
    expect(readTextSize(memoryStorage())).toBe("default");
    expect(readTextSize(memoryStorage({ "desk-text-size": "small" }))).toBe("small");
    expect(readTextSize(memoryStorage({ "desk-text-size": "large" }))).toBe("large");
    expect(readTextSize(memoryStorage({ "desk-text-size": "huge" }))).toBe("default");
  });

  test("applyTextSize updates data-text, storage, and dispatches change event", () => {
    const originalDocument = Reflect.get(globalThis, "document");
    const originalWindow = Reflect.get(globalThis, "window");
    const originalLocalStorage = Reflect.get(globalThis, "localStorage");

    const attrs = new Map<string, string>();
    const dispatched: Array<{ type: string; detail: unknown }> = [];
    const store = memoryStorage();

    Reflect.set(globalThis, "document", {
      documentElement: {
        setAttribute: (name: string, value: string) => {
          attrs.set(name, value);
        },
        removeAttribute: (name: string) => {
          attrs.delete(name);
        },
      },
    });
    Reflect.set(globalThis, "window", {
      dispatchEvent: (event: Event) => {
        dispatched.push({
          type: event.type,
          detail: event instanceof CustomEvent ? event.detail : undefined,
        });
        return true;
      },
    });
    Reflect.set(globalThis, "localStorage", store);

    try {
      applyTextSize("large");
      expect(attrs.get("data-text")).toBe("large");
      expect(store.getItem("desk-text-size")).toBe("large");
      expect(dispatched).toEqual([{ type: TEXT_SIZE_CHANGED_EVENT, detail: "large" }]);

      applyTextSize("small");
      expect(attrs.get("data-text")).toBe("small");
      expect(store.getItem("desk-text-size")).toBe("small");

      applyTextSize("default");
      expect(attrs.has("data-text")).toBe(false);
      expect(store.getItem("desk-text-size")).toBe("default");
      expect(dispatched).toEqual([
        { type: TEXT_SIZE_CHANGED_EVENT, detail: "large" },
        { type: TEXT_SIZE_CHANGED_EVENT, detail: "small" },
        { type: TEXT_SIZE_CHANGED_EVENT, detail: "default" },
      ]);
    } finally {
      if (originalDocument === undefined) {
        Reflect.deleteProperty(globalThis, "document");
      } else {
        Reflect.set(globalThis, "document", originalDocument);
      }
      if (originalWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Reflect.set(globalThis, "window", originalWindow);
      }
      if (originalLocalStorage === undefined) {
        Reflect.deleteProperty(globalThis, "localStorage");
      } else {
        Reflect.set(globalThis, "localStorage", originalLocalStorage);
      }
    }
  });

  test("applyTextSize is safe when document and window are unavailable", () => {
    const originalDocument = Reflect.get(globalThis, "document");
    const originalWindow = Reflect.get(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "window");
    try {
      expect(() => applyTextSize("small")).not.toThrow();
    } finally {
      if (originalDocument !== undefined) {
        Reflect.set(globalThis, "document", originalDocument);
      }
      if (originalWindow !== undefined) {
        Reflect.set(globalThis, "window", originalWindow);
      }
    }
  });
});
