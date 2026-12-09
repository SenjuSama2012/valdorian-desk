import { useEffect, useRef } from "react";
import { useDeskToast } from "@/components/ui/toast";
import { readPendingListenerError, watchMcpListenerErrors } from "./mcpListenerError";

export function McpListenerNotice() {
  const { pushToast } = useDeskToast();
  const replayed = useRef(false);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const unlisten = await watchMcpListenerErrors((message) => {
          pushToast(message, "error");
        });
        if (cancelled) {
          unlisten();
          return;
        }
        stop = unlisten;
        if (replayed.current) {
          return;
        }
        const pending = await readPendingListenerError();
        if (cancelled || pending === null) {
          return;
        }
        replayed.current = true;
        pushToast(pending, "error");
      } catch {
        // Browser preview has no Tauri event bus.
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [pushToast]);

  return null;
}
