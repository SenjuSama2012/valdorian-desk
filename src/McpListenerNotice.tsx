import { useEffect, useRef } from "react";
import { useDeskToast } from "@/components/ui/toast";
import { useDesk } from "./desk";
import { sanitizeDiagnosticsText } from "./diagnosticsFormat";
import { listenerErrorMessage } from "./mcpListenerError";

export function McpListenerNotice() {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const replayed = useRef(false);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const unlisten = await desk.subscribeReady("mcp-listener-error", (payload) => {
          const message = listenerErrorMessage(payload);
          if (message !== null) {
            pushToast(sanitizeDiagnosticsText(message), "error");
          }
        });
        if (cancelled) {
          unlisten();
          return;
        }
        stop = unlisten;
        if (replayed.current) {
          return;
        }
        const pending = listenerErrorMessage(await desk.mcpListenerError());
        if (cancelled || pending === null) {
          return;
        }
        replayed.current = true;
        pushToast(sanitizeDiagnosticsText(pending), "error");
      } catch {
        // Ignore unavailable listener errors in preview mode.
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [desk, pushToast]);

  return null;
}
