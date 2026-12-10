import { useCallback, useEffect, useRef, useState } from "react";

const BOTTOM_THRESHOLD_PX = 48;

export function isNearBottom(
  scrollHeight: number,
  scrollTop: number,
  clientHeight: number,
  thresholdPx = BOTTOM_THRESHOLD_PX,
): boolean {
  return scrollHeight - scrollTop - clientHeight <= thresholdPx;
}

/**
 * Smart auto-scroll hook: sticks to bottom when within 48px; detaches when the user
 * scrolls upward and exposes `detached` + `scrollToBottom` for a floating "New output ↓" pill.
 */
export function useSmartAutoScroll(deps: readonly unknown[]) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const detachedRef = useRef(false);
  const [detached, setDetached] = useState(false);

  const onScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const near = isNearBottom(el.scrollHeight, el.scrollTop, el.clientHeight);
    const nextDetached = !near;
    if (detachedRef.current !== nextDetached) {
      detachedRef.current = nextDetached;
      setDetached(nextDetached);
    }
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    el.scrollTop = el.scrollHeight;
    detachedRef.current = false;
    setDetached(false);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || detachedRef.current) {
      return;
    }
    el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { containerRef, detached, onScroll, scrollToBottom };
}
