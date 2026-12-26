import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";
import {
  useDesk,
  type VoxBellCategory,
  type VoxBellEventPayload,
  type VoxBellSeverity,
} from "./index";

export const VOX_BELL_STORAGE_KEY = "desk-vox-bell-v1";
export const VOX_BELL_MAX_ITEMS = 100;
export const SAFE_VOX_ROUTE_RE =
  /^\/(?:focus|boards|calendar|lyceum|library|chat|settings|themes)?(\?[a-zA-Z0-9_.=&%-]{0,256})?$/;

const MAX_QUERY_DECODE_PASSES = 5;
const ASCII_CONTROL_RE = /[\x00-\x1f\x7f]/;

function decodeQueryComponentSafely(raw: string): string | null {
  let current = raw;
  for (let i = 0; i < MAX_QUERY_DECODE_PASSES; i += 1) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      return null;
    }
    if (next === current) {
      return current;
    }
    current = next;
  }
  return null;
}

function hasUnsafeDecodedSegment(decoded: string): boolean {
  return (
    decoded.includes("..") ||
    decoded.includes("//") ||
    decoded.includes("\\") ||
    ASCII_CONTROL_RE.test(decoded)
  );
}

export type VoxBellItem = VoxBellEventPayload & {
  read: boolean;
};

export type PushVoxBellInput = {
  id?: string;
  category: VoxBellCategory;
  severity: VoxBellSeverity;
  title: string;
  detail: string;
  jumpRoute?: string;
  createdAt?: string;
};

export function isSafeVoxRoute(route: unknown): route is string {
  if (typeof route !== "string" || !SAFE_VOX_ROUTE_RE.test(route)) {
    return false;
  }
  const qIndex = route.indexOf("?");
  if (qIndex < 0) {
    return true;
  }
  const query = route.slice(qIndex + 1);
  if (query.length === 0) {
    return true;
  }
  for (const part of query.split("&")) {
    const eqIndex = part.indexOf("=");
    const rawKey = eqIndex >= 0 ? part.slice(0, eqIndex) : part;
    const rawValue = eqIndex >= 0 ? part.slice(eqIndex + 1) : "";
    const decodedKey = decodeQueryComponentSafely(rawKey);
    if (decodedKey === null || hasUnsafeDecodedSegment(decodedKey)) {
      return false;
    }
    if (rawValue.length > 0) {
      const decodedValue = decodeQueryComponentSafely(rawValue);
      if (decodedValue === null || hasUnsafeDecodedSegment(decodedValue)) {
        return false;
      }
    }
  }
  return true;
}

function scrubField(raw: string, maxLen: number): string {
  return sanitizeDiagnosticsText(raw)
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeVoxBellItem(
  raw: VoxBellEventPayload,
  read = false,
): VoxBellItem {
  const title = scrubField(raw.title, 240) || "Desk notice";
  const detail = scrubField(raw.detail, 400);
  const jumpRoute = isSafeVoxRoute(raw.jumpRoute) ? raw.jumpRoute : undefined;
  return {
    id: raw.id.trim().slice(0, 80) || `vb-${Date.now()}`,
    category: raw.category,
    severity: raw.severity,
    title,
    detail,
    ...(jumpRoute ? { jumpRoute } : {}),
    createdAt: raw.createdAt || new Date().toISOString(),
    read,
  };
}

export function appendVoxBellItem(
  current: readonly VoxBellItem[],
  incoming: VoxBellItem,
): VoxBellItem[] {
  const deduped = current.filter((item) => item.id !== incoming.id);
  return [incoming, ...deduped].slice(0, VOX_BELL_MAX_ITEMS);
}

function getSessionStore(storage?: Storage): Storage | null {
  if (storage) {
    return storage;
  }
  if (typeof window !== "undefined" && window.sessionStorage) {
    return window.sessionStorage;
  }
  return null;
}

export function purgeVoxBellFromSessionStorage(storage?: Storage): void {
  const store = getSessionStore(storage);
  if (!store) {
    return;
  }
  try {
    store.removeItem(VOX_BELL_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isValidCategory(value: unknown): value is VoxBellCategory {
  return (
    value === "agent" ||
    value === "mcp" ||
    value === "focus" ||
    value === "sync" ||
    value === "system"
  );
}

function isValidSeverity(value: unknown): value is VoxBellSeverity {
  return value === "info" || value === "warn" || value === "error";
}

export function readVoxBellFromSessionStorage(storage?: Storage): VoxBellItem[] {
  const store = getSessionStore(storage);
  if (!store) {
    return [];
  }
  try {
    const raw = store.getItem(VOX_BELL_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const out: VoxBellItem[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "object" || entry === null) {
        continue;
      }
      const id = Reflect.get(entry, "id");
      const category = Reflect.get(entry, "category");
      const severity = Reflect.get(entry, "severity");
      const title = Reflect.get(entry, "title");
      const detail = Reflect.get(entry, "detail");
      const jumpRoute = Reflect.get(entry, "jumpRoute");
      const createdAt = Reflect.get(entry, "createdAt");
      const read = Reflect.get(entry, "read");
      if (
        typeof id !== "string" ||
        !isValidCategory(category) ||
        !isValidSeverity(severity) ||
        typeof title !== "string" ||
        typeof detail !== "string" ||
        typeof createdAt !== "string"
      ) {
        continue;
      }
      out.push(
        sanitizeVoxBellItem(
          {
            id,
            category,
            severity,
            title,
            detail,
            ...(typeof jumpRoute === "string" ? { jumpRoute } : {}),
            createdAt,
          },
          read === true,
        ),
      );
      if (out.length >= VOX_BELL_MAX_ITEMS) {
        break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function writeVoxBellToSessionStorage(
  items: readonly VoxBellItem[],
  storage?: Storage,
): void {
  const store = getSessionStore(storage);
  if (!store) {
    return;
  }
  try {
    store.setItem(
      VOX_BELL_STORAGE_KEY,
      JSON.stringify(items.slice(0, VOX_BELL_MAX_ITEMS)),
    );
  } catch {
    // Ignore storage errors
  }
}

export type VoxBellContextValue = {
  items: readonly VoxBellItem[];
  unreadCount: number;
  quietMode: boolean;
  setQuietMode: (enabled: boolean) => void;
  toggleQuietMode: () => void;
  pushBellEvent: (input: PushVoxBellInput) => void;
  markAllRead: () => void;
  clearAll: () => void;
};

const VoxBellContext = createContext<VoxBellContextValue | null>(null);

export function VoxBellProvider({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const [items, setItems] = useState<VoxBellItem[]>(() => readVoxBellFromSessionStorage());
  const [quietMode, setQuietMode] = useState(false);

  const pushBellEvent = useCallback((input: PushVoxBellInput) => {
    const id =
      input.id ??
      (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `vb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const nextItem = sanitizeVoxBellItem(
      {
        id,
        category: input.category,
        severity: input.severity,
        title: input.title,
        detail: input.detail,
        ...(input.jumpRoute ? { jumpRoute: input.jumpRoute } : {}),
        createdAt: input.createdAt ?? new Date().toISOString(),
      },
      false,
    );
    setItems((current) => {
      const next = appendVoxBellItem(current, nextItem);
      writeVoxBellToSessionStorage(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const unsub = desk.subscribe("vox-bell", (payload) => {
      const nextItem = sanitizeVoxBellItem(payload, false);
      setItems((current) => {
        const next = appendVoxBellItem(current, nextItem);
        writeVoxBellToSessionStorage(next);
        return next;
      });
    });
    return () => {
      unsub();
    };
  }, [desk]);

  const markAllRead = useCallback(() => {
    setItems((current) => {
      if (current.every((item) => item.read)) {
        return current;
      }
      const next = current.map((item) => (item.read ? item : { ...item, read: true }));
      writeVoxBellToSessionStorage(next);
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setItems([]);
    purgeVoxBellFromSessionStorage();
  }, []);

  const toggleQuietMode = useCallback(() => {
    setQuietMode((prev) => !prev);
  }, []);

  const unreadCount = useMemo(
    () => items.reduce((sum, item) => sum + (item.read ? 0 : 1), 0),
    [items],
  );

  const value = useMemo<VoxBellContextValue>(
    () => ({
      items,
      unreadCount,
      quietMode,
      setQuietMode,
      toggleQuietMode,
      pushBellEvent,
      markAllRead,
      clearAll,
    }),
    [items, unreadCount, quietMode, toggleQuietMode, pushBellEvent, markAllRead, clearAll],
  );

  return <VoxBellContext.Provider value={value}>{children}</VoxBellContext.Provider>;
}

export function useVoxBell(): VoxBellContextValue {
  const ctx = useContext(VoxBellContext);
  if (!ctx) {
    throw new Error("VoxBellProvider is missing");
  }
  return ctx;
}

export function useOptionalVoxBell(): VoxBellContextValue | null {
  return useContext(VoxBellContext);
}
