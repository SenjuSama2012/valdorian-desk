import { deskBridge } from "./desk";

export function listenerErrorMessage(payload: unknown): string | null {
  if (typeof payload !== "string") {
    return null;
  }
  const text = payload.trim();
  if (text.length === 0) {
    return null;
  }
  return text;
}

export async function readPendingListenerError(): Promise<string | null> {
  if (!deskBridge()) {
    return null;
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const pending = await invoke<unknown>("mcp_listener_error");
    return listenerErrorMessage(pending);
  } catch {
    return null;
  }
}

export async function watchMcpListenerErrors(
  onMessage: (message: string) => void,
): Promise<() => void> {
  if (!deskBridge()) {
    return () => {};
  }
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<unknown>("desk://mcp-listener-error", (event) => {
      const message = listenerErrorMessage(event.payload);
      if (message !== null) {
        onMessage(message);
      }
    });
  } catch {
    return () => {};
  }
}
