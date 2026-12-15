export type TextSize = "small" | "default" | "large";

export const textSizes: readonly TextSize[] = ["small", "default", "large"];

export const TEXT_SIZE_CHANGED_EVENT = "valdorian:text-size-changed";

export function textSizeBasePx(size: TextSize): number {
  switch (size) {
    case "small":
      return 14.5;
    case "large":
      return 17.5;
    case "default":
      return 16;
  }
}

export function previewZoomFontSize(appZoom: number, size: TextSize): string {
  if (appZoom === 1) {
    return "";
  }
  return `${(textSizeBasePx(size) * appZoom).toFixed(2)}px`;
}

export function readTextSize(storage: Pick<Storage, "getItem"> = localStorage): TextSize {
  try {
    const stored = storage.getItem("desk-text-size");
    if (stored === "small" || stored === "default" || stored === "large") {
      return stored;
    }
  } catch {
    // Ignore storage errors
  }
  return "default";
}

export function applyTextSize(size: TextSize): void {
  if (typeof document !== "undefined") {
    if (size === "default") {
      document.documentElement.removeAttribute("data-text");
    } else {
      document.documentElement.setAttribute("data-text", size);
    }
  }
  try {
    localStorage.setItem("desk-text-size", size);
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(TEXT_SIZE_CHANGED_EVENT, { detail: size }));
  }
}

export type SettingsSectionId =
  | "preferences"
  | "account"
  | "updates"
  | "hermes"
  | "mcp"
  | "diagnostics";

export type SettingsNavItem = {
  readonly id: SettingsSectionId;
  readonly label: string;
};

export type SettingsNavGroup = {
  readonly label: string;
  readonly items: readonly SettingsNavItem[];
};

export const SETTINGS_SECTION_KEY = "desk-settings-section";

export const SETTINGS_NAV_GROUPS: readonly SettingsNavGroup[] = [
  {
    label: "General",
    items: [
      { id: "account", label: "Account & Security" },
      { id: "preferences", label: "Preferences" },
    ],
  },
  {
    label: "Integrations",
    items: [
      { id: "hermes", label: "Hermes Homelab" },
      { id: "mcp", label: "Desk MCP" },
    ],
  },
  {
    label: "System",
    items: [
      { id: "updates", label: "Updates & Rollback" },
      { id: "diagnostics", label: "Diagnostics & Issues" },
    ],
  },
];

export function isSettingsSectionId(value: unknown): value is SettingsSectionId {
  return (
    value === "preferences" ||
    value === "account" ||
    value === "updates" ||
    value === "hermes" ||
    value === "mcp" ||
    value === "diagnostics"
  );
}

export function readSettingsSection(
  storage: Pick<Storage, "getItem"> = localStorage,
): SettingsSectionId {
  try {
    const stored = storage.getItem(SETTINGS_SECTION_KEY);
    if (isSettingsSectionId(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage errors
  }
  return "account";
}

export function writeSettingsSection(
  id: SettingsSectionId,
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  try {
    storage.setItem(SETTINGS_SECTION_KEY, id);
  } catch {
    // Ignore storage errors
  }
}
