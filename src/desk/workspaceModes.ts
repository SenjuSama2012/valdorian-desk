export type WorkspaceModePreset = {
  id: string;
  name: string;
  description: string;
  route: string;
  builtIn?: boolean;
  openResearchBrowser?: boolean;
  ambientLoop?: string | null;
  openAgentDrawer?: boolean;
  enableQuietMode?: boolean;
};

export const WORKSPACE_MODES_STORAGE_KEY = "desk-workspace-modes-v1";
export const MAX_CUSTOM_WORKSPACE_MODES = 20;

export type PendingWorkspaceModeAction = {
  action: "open-research-browser";
  modeId: string;
};

let pendingWorkspaceModeAction: PendingWorkspaceModeAction | null = null;

export function setPendingWorkspaceModeAction(next: PendingWorkspaceModeAction | null): void {
  pendingWorkspaceModeAction = next;
}

export function consumePendingWorkspaceModeAction(): PendingWorkspaceModeAction | null {
  const current = pendingWorkspaceModeAction;
  pendingWorkspaceModeAction = null;
  return current;
}
const MAX_FIELD_LEN = 120;
const SAFE_MODE_ROUTE_RE = /^\/(home|focus|boards|calendar|lyceum|library|chat|settings)(\?[a-zA-Z0-9_=&%-]{0,256})?$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const BUILT_IN_WORKSPACE_MODES: readonly WorkspaceModePreset[] = [
  {
    id: "deep-research",
    name: "Deep Research",
    description: "Opens Lyceum with Research Browser and Rain ambient.",
    route: "/lyceum",
    builtIn: true,
    openResearchBrowser: true,
    ambientLoop: "rain",
  },
  {
    id: "war-room",
    name: "War Room",
    description: "Opens Boards with the Agent Drawer ready.",
    route: "/boards",
    builtIn: true,
    openAgentDrawer: true,
  },
  {
    id: "reading-vigil",
    name: "Reading Vigil",
    description: "Opens Library and engages Vox Quiet Mode.",
    route: "/library",
    builtIn: true,
    enableQuietMode: true,
  },
];

function getStorage(storage?: Storage): Storage | null {
  if (storage) {
    return storage;
  }
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function stripControl(raw: string, maxLen: number): string {
  return raw.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, maxLen);
}

function sanitizeCustomMode(raw: unknown): WorkspaceModePreset | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!FORBIDDEN_KEYS.has(k)) {
      obj[k] = v;
    }
  }
  if (
    typeof obj.id !== "string" ||
    typeof obj.name !== "string" ||
    typeof obj.route !== "string"
  ) {
    return null;
  }
  const id = stripControl(obj.id, MAX_FIELD_LEN);
  const name = stripControl(obj.name, MAX_FIELD_LEN);
  const description =
    typeof obj.description === "string" ? stripControl(obj.description, MAX_FIELD_LEN) : "";
  const route = obj.route.trim();
  if (!id || !name || !SAFE_MODE_ROUTE_RE.test(route)) {
    return null;
  }
  if (BUILT_IN_WORKSPACE_MODES.some((m) => m.id === id)) {
    return null;
  }
  const ambientLoop =
    typeof obj.ambientLoop === "string" && obj.ambientLoop.trim().length > 0
      ? stripControl(obj.ambientLoop, MAX_FIELD_LEN)
      : null;

  return {
    id,
    name,
    description,
    route,
    builtIn: false,
    ...(obj.openResearchBrowser === true ? { openResearchBrowser: true } : {}),
    ...(ambientLoop ? { ambientLoop } : {}),
    ...(obj.openAgentDrawer === true ? { openAgentDrawer: true } : {}),
    ...(obj.enableQuietMode === true ? { enableQuietMode: true } : {}),
  };
}

export function readCustomWorkspaceModes(storage?: Storage): WorkspaceModePreset[] {
  const store = getStorage(storage);
  if (!store) {
    return [];
  }
  try {
    const raw = store.getItem(WORKSPACE_MODES_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const result: WorkspaceModePreset[] = [];
    const seenIds = new Set<string>();
    for (const entry of parsed) {
      const clean = sanitizeCustomMode(entry);
      if (clean && !seenIds.has(clean.id)) {
        seenIds.add(clean.id);
        result.push(clean);
        if (result.length >= MAX_CUSTOM_WORKSPACE_MODES) {
          break;
        }
      }
    }
    return result;
  } catch {
    return [];
  }
}

export function listWorkspaceModes(storage?: Storage): WorkspaceModePreset[] {
  return [...BUILT_IN_WORKSPACE_MODES, ...readCustomWorkspaceModes(storage)];
}

export function getWorkspaceModeById(
  id: string,
  storage?: Storage,
): WorkspaceModePreset | null {
  const normalized = id.trim().toLowerCase();
  return (
    listWorkspaceModes(storage).find(
      (mode) =>
        mode.id.toLowerCase() === normalized || mode.name.toLowerCase() === normalized,
    ) ?? null
  );
}

export function saveCustomWorkspaceMode(
  input: Omit<WorkspaceModePreset, "builtIn">,
  storage?: Storage,
): WorkspaceModePreset[] {
  const clean = sanitizeCustomMode(input);
  if (!clean) {
    throw new Error("Invalid workspace mode configuration.");
  }
  const existing = readCustomWorkspaceModes(storage);
  const filtered = existing.filter((mode) => mode.id !== clean.id);
  const next = [clean, ...filtered].slice(0, MAX_CUSTOM_WORKSPACE_MODES);
  const store = getStorage(storage);
  if (store) {
    store.setItem(WORKSPACE_MODES_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function deleteCustomWorkspaceMode(id: string, storage?: Storage): WorkspaceModePreset[] {
  const existing = readCustomWorkspaceModes(storage);
  const next = existing.filter((mode) => mode.id !== id);
  const store = getStorage(storage);
  if (store) {
    store.setItem(WORKSPACE_MODES_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}
