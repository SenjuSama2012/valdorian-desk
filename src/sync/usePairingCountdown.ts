import { useCallback, useEffect, useRef, useState } from "react";

export function computeRemainingSeconds(expiresAtMs: number | null, nowMs: number): number {
  if (expiresAtMs === null || !Number.isFinite(expiresAtMs)) {
    return 0;
  }
  const diff = expiresAtMs - nowMs;
  if (diff <= 0) {
    return 0;
  }
  return Math.ceil(diff / 1000);
}

/**
 * Shared wall-clock countdown (`expiresAtMs - Date.now()`) that auto-clears to 0 on expiry.
 */
export function usePairingCountdown(onExpired?: () => void) {
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const onExpiredRef = useRef(onExpired);
  onExpiredRef.current = onExpired;

  const start = useCallback((durationSeconds: number) => {
    const safeSecs = Math.max(0, Math.floor(durationSeconds));
    if (safeSecs <= 0) {
      setExpiresAtMs(null);
      setSecondsLeft(0);
      return;
    }
    const target = Date.now() + safeSecs * 1000;
    setExpiresAtMs(target);
    setSecondsLeft(safeSecs);
  }, []);

  const clear = useCallback(() => {
    setExpiresAtMs(null);
    setSecondsLeft(0);
  }, []);

  useEffect(() => {
    if (expiresAtMs === null) {
      return;
    }
    const tick = () => {
      const rem = computeRemainingSeconds(expiresAtMs, Date.now());
      setSecondsLeft(rem);
      if (rem <= 0) {
        setExpiresAtMs(null);
        onExpiredRef.current?.();
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [expiresAtMs]);

  return { secondsLeft, expiresAtMs, start, clear };
}
