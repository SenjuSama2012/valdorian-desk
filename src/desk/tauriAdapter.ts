import { listen } from "@tauri-apps/api/event";

import { composeDeskClient, type DeskHost } from "./client";
import {
  createInProcessBus,
  parseAgentStreamPayload,
  parseAuthUpdatedPayload,
  parseCrashReportPayload,
  parseDockedWebviewErrorPayload,
  parseMcpApprovalPayload,
  parseMcpListenerErrorPayload,
  parseNavigatePayload,
  parseResearchUrlPayload,
  parseStoreChangedPayload,
  parseUpdateProgressPayload,
  parseVaultChangedPayload,
  parseVoxBellPayload,
  parseWebviewCrashLoopPayload,
} from "./eventBus";
import { invoke, tauriCmd1 } from "./tauri/invoke";
import { createTauriDeskSlices } from "./tauri/slices";
import { normalizeSafeHttpUrl } from "./urlGuard";
import type {
  DeskHostEventName,
  DeskHostEvents,
  FileDialogOptions,
  SaveDialogOptions,
} from "./types";

export function createTauriDeskClient(): DeskHost {
  const bus = createInProcessBus();
  const bridgeRefs = new Map<DeskHostEventName, number>();
  const bridgeUnlistens = new Map<DeskHostEventName, () => void>();
  const bridgePending = new Map<DeskHostEventName, Promise<() => void>>();

  function attachTauriBridge(topic: DeskHostEventName): Promise<() => void> | null {
    switch (topic) {
      case "focus-changed":
        return null;
      case "auth-updated":
        return listen<unknown>("desk://auth-updated", (event) => {
          bus.emit("auth-updated", parseAuthUpdatedPayload(event.payload));
        });
      case "store-changed":
        return listen<unknown>("desk://store-changed", (event) => {
          bus.emit("store-changed", parseStoreChangedPayload(event.payload));
        });
      case "sync-updated":
        return listen<unknown>("desk://sync-updated", () => {
          bus.emit("sync-updated", undefined);
        });
      case "agent-stream":
        return listen<unknown>("desk://agent-stream", (event) => {
          const parsed = parseAgentStreamPayload(event.payload);
          if (parsed) {
            bus.emit("agent-stream", parsed);
          }
        });
      case "onboarding-updated":
        return listen<unknown>("desk://onboarding-updated", () => {
          bus.emit("onboarding-updated", undefined);
        });
      case "research-url":
        return listen<unknown>("desk://research-url", (event) => {
          const parsed = parseResearchUrlPayload(event.payload);
          if (parsed) {
            bus.emit("research-url", parsed);
          }
        });
      case "calibre-url":
        return listen<unknown>("desk://calibre-url", (event) => {
          const parsed = parseResearchUrlPayload(event.payload);
          if (parsed) {
            bus.emit("calibre-url", parsed);
          }
        });
      case "vault-changed":
        return listen<unknown>("desk://vault-changed", (event) => {
          const parsed = parseVaultChangedPayload(event.payload);
          if (parsed) {
            bus.emit("vault-changed", parsed);
          }
        });
      case "mcp-approval-requested":
        return listen<unknown>("desk://mcp-approval-requested", (event) => {
          const parsed = parseMcpApprovalPayload(event.payload);
          if (parsed) {
            bus.emit("mcp-approval-requested", parsed);
          }
        });
      case "mcp-listener-error":
        return listen<unknown>("desk://mcp-listener-error", (event) => {
          const parsed = parseMcpListenerErrorPayload(event.payload);
          if (parsed !== undefined) {
            bus.emit("mcp-listener-error", parsed);
          }
        });
      case "update-progress":
        return listen<unknown>("desk://update-progress", (event) => {
          const parsed = parseUpdateProgressPayload(event.payload);
          if (parsed) {
            bus.emit("update-progress", parsed);
          }
        });
      case "vox-bell":
        return listen<unknown>("desk://vox-bell", (event) => {
          const parsed = parseVoxBellPayload(event.payload);
          if (parsed) {
            bus.emit("vox-bell", parsed);
          }
        });
      case "webview-crash-loop":
        return listen<unknown>("desk://webview-crash-loop", (event) => {
          const parsed = parseWebviewCrashLoopPayload(event.payload);
          if (parsed) {
            bus.emit("webview-crash-loop", parsed);
          }
        });
      case "docked-webview-error":
        return listen<unknown>("desk://docked-webview-error", (event) => {
          const parsed = parseDockedWebviewErrorPayload(event.payload);
          if (parsed) {
            bus.emit("docked-webview-error", parsed);
          }
        });
      case "crash-captured":
        return listen<unknown>("desk://crash-captured", (event) => {
          const parsed = parseCrashReportPayload(event.payload);
          if (parsed) {
            bus.emit("crash-captured", parsed);
          }
        });
      case "minimized-to-tray":
        return listen<unknown>("desk://minimized-to-tray", () => {
          bus.emit("minimized-to-tray", undefined);
        });
      case "tray-restored":
        return listen<unknown>("desk://tray-restored", () => {
          bus.emit("tray-restored", undefined);
        });
      case "navigate":
        return listen<unknown>("desk://navigate", (event) => {
          const parsed = parseNavigatePayload(event.payload);
          if (parsed) {
            bus.emit("navigate", parsed);
          }
        });
    }
  }

  function releaseBridge(topic: DeskHostEventName): void {
    const next = (bridgeRefs.get(topic) ?? 1) - 1;
    if (next > 0) {
      bridgeRefs.set(topic, next);
      return;
    }
    bridgeRefs.delete(topic);
    const fn = bridgeUnlistens.get(topic);
    if (fn) {
      bridgeUnlistens.delete(topic);
      fn();
    }
  }

  async function subscribeReady<K extends DeskHostEventName>(
    topic: K,
    handler: (payload: DeskHostEvents[K]) => void,
  ): Promise<() => void> {
    const unsubBus = bus.subscribe(topic, handler);
    if (topic === "focus-changed") {
      return unsubBus;
    }

    const prevCount = bridgeRefs.get(topic) ?? 0;
    bridgeRefs.set(topic, prevCount + 1);

    if (!bridgeUnlistens.has(topic)) {
      let pending = bridgePending.get(topic);
      if (!pending) {
        const attached = attachTauriBridge(topic);
        if (attached) {
          pending = attached.then((unlisten) => {
            bridgePending.delete(topic);
            if ((bridgeRefs.get(topic) ?? 0) === 0) {
              unlisten();
            } else {
              bridgeUnlistens.set(topic, unlisten);
            }
            return unlisten;
          });
          bridgePending.set(topic, pending);
        }
      }
      if (pending) {
        try {
          await pending;
        } catch {
          bridgePending.delete(topic);
        }
      }
    }

    let disposed = false;
    return () => {
      if (disposed) {
        return;
      }
      disposed = true;
      unsubBus();
      releaseBridge(topic);
    };
  }

  function subscribe<K extends DeskHostEventName>(
    topic: K,
    handler: (payload: DeskHostEvents[K]) => void,
  ): () => void {
    if (topic === "focus-changed") {
      return bus.subscribe(topic, handler);
    }
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void subscribeReady(topic, handler)
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
      unlisten = null;
    };
  }

  const slices = createTauriDeskSlices(bus);

  return {
    isDesktop: true,
    subscribe,
    subscribeReady,

    pickFile: async (options?: FileDialogOptions) => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        multiple: false,
        directory: false,
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      });
      return typeof picked === "string" && picked.trim().length > 0 ? picked : null;
    },
    pickDirectory: async (options?: FileDialogOptions) => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        multiple: false,
        directory: true,
        title: options?.title,
        defaultPath: options?.defaultPath,
      });
      return typeof picked === "string" && picked.trim().length > 0 ? picked : null;
    },
    saveFile: async (options?: SaveDialogOptions) => {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const picked = await save({
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      });
      return typeof picked === "string" && picked.trim().length > 0 ? picked : null;
    },
    openExternalUrl: async (url: string) => {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        return false;
      }
      try {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(canonical);
        return true;
      } catch {
        return false;
      }
    },
    setWindowTheme: async (theme) => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        await getCurrentWindow().setTheme(theme);
      } catch {
        // Ignore non-Tauri or unsupported platform window theme calls.
      }
    },
    mcpApprove: tauriCmd1("mcp_approve", "proposalId"),
    mcpDeny: tauriCmd1("mcp_deny", "proposalId"),
    mcpListenerError: async () => {
      const raw = await invoke<string | null>("mcp_listener_error");
      return typeof raw === "string" && raw.trim().length > 0 ? raw : null;
    },

    ...composeDeskClient(slices),
  };
}
