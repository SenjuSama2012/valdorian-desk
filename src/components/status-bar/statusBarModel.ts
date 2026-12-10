import { useEffect, useRef } from "react";

export type StatusWidgetId =
  | "hermes"
  | "mcp"
  | "sync"
  | "focus-timer"
  | "focus-sheet"
  | "media"
  | "reminders";

export type DropEdge = "left" | "right";

export const WIDGET_ORDER_KEY = "desk-status-bar-order";

export const DEFAULT_ORDER: readonly StatusWidgetId[] = [
  "hermes",
  "mcp",
  "sync",
  "focus-timer",
  "focus-sheet",
  "media",
  "reminders",
];

export function isStatusWidgetId(value: unknown): value is StatusWidgetId {
  return (
    value === "hermes" ||
    value === "mcp" ||
    value === "sync" ||
    value === "focus-timer" ||
    value === "focus-sheet" ||
    value === "media" ||
    value === "reminders"
  );
}

export function loadWidgetOrder(storage: Pick<Storage, "getItem"> = localStorage): StatusWidgetId[] {
  try {
    const raw = storage.getItem(WIDGET_ORDER_KEY);
    if (!raw) {
      return [...DEFAULT_ORDER];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...DEFAULT_ORDER];
    }
    const seen = new Set<StatusWidgetId>();
    const valid: StatusWidgetId[] = [];
    for (const item of parsed) {
      if (isStatusWidgetId(item) && !seen.has(item)) {
        seen.add(item);
        valid.push(item);
      }
    }
    const missing = DEFAULT_ORDER.filter((id) => !seen.has(id));
    return [...valid, ...missing];
  } catch {
    return [...DEFAULT_ORDER];
  }
}

export function saveWidgetOrder(
  order: readonly StatusWidgetId[],
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  try {
    storage.setItem(WIDGET_ORDER_KEY, JSON.stringify(order));
  } catch {
    // Ignore storage errors
  }
}

export function moveWidget(
  order: readonly StatusWidgetId[],
  id: StatusWidgetId,
  delta: -1 | 1,
): StatusWidgetId[] {
  const idx = order.indexOf(id);
  const nextIdx = idx + delta;
  if (idx < 0 || nextIdx < 0 || nextIdx >= order.length) {
    return [...order];
  }
  const copy = [...order];
  const target = copy[nextIdx];
  const item = copy[idx];
  if (!target || !item) {
    return [...order];
  }
  copy[idx] = target;
  copy[nextIdx] = item;
  return copy;
}

export function reorderWidgets(
  order: readonly StatusWidgetId[],
  sourceId: StatusWidgetId,
  targetId: StatusWidgetId,
  edge: DropEdge,
): StatusWidgetId[] {
  if (sourceId === targetId) {
    return [...order];
  }
  const sourceIdx = order.indexOf(sourceId);
  const targetIdx = order.indexOf(targetId);
  if (sourceIdx < 0 || targetIdx < 0) {
    return [...order];
  }
  const withoutSource = order.filter((id) => id !== sourceId);
  const adjustedTargetIdx = withoutSource.indexOf(targetId);
  if (adjustedTargetIdx < 0) {
    return [...order];
  }
  const insertIdx = edge === "left" ? adjustedTargetIdx : adjustedTargetIdx + 1;
  withoutSource.splice(insertIdx, 0, sourceId);
  return withoutSource;
}

export function clampPopoverLeft(
  triggerCenterX: number,
  popoverWidth: number,
  viewportWidth: number,
  margin = 8,
): number {
  const ideal = triggerCenterX - popoverWidth / 2;
  const maxLeft = Math.max(margin, viewportWidth - popoverWidth - margin);
  return Math.max(margin, Math.min(ideal, maxLeft));
}

export function useVisibilityPoll(poll: () => void, intervalMs: number): void {
  const pollRef = useRef(poll);
  pollRef.current = poll;

  useEffect(() => {
    let lastPollAt = Date.now();
    let timerId: number | null = null;

    const run = () => {
      lastPollAt = Date.now();
      pollRef.current();
    };

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const startTimer = () => {
      if (typeof document !== "undefined" && document.hidden) {
        return;
      }
      if (timerId !== null) {
        return;
      }
      timerId = window.setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) {
          clearTimer();
          return;
        }
        run();
      }, intervalMs);
    };

    const onVisibility = () => {
      if (document.hidden) {
        clearTimer();
        return;
      }
      if (Date.now() - lastPollAt >= intervalMs) {
        run();
      }
      startTimer();
    };

    run();
    startTimer();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs]);
}
