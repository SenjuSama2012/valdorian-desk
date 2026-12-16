import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core";
import { readVerboseTimingEnabled } from "../../diagnostics";
import { sanitizeDiagnosticsText } from "../../diagnosticsFormat";
import type { AgentStreamPayload } from "../types";

const UNLOGGED_DIAGNOSTICS_COMMANDS: ReadonlySet<string> = new Set([
  "log_frontend_error",
  "read_desk_logs",
  "clear_desk_logs",
  "desk_log_path",
  "get_pending_crash_report",
  "dismiss_crash_report",
]);
const IPC_ERROR_WINDOW_MS = 30_000;
const IPC_ERROR_MAP_CAP = 64;
const recentIpcErrors = new Map<string, number>();

function shouldLogIpcError(command: string, now: number): boolean {
  if (UNLOGGED_DIAGNOSTICS_COMMANDS.has(command)) {
    return false;
  }
  const prev = recentIpcErrors.get(command);
  if (prev !== undefined && now - prev < IPC_ERROR_WINDOW_MS) {
    return false;
  }
  if (recentIpcErrors.size >= IPC_ERROR_MAP_CAP) {
    for (const [key, ts] of recentIpcErrors) {
      if (now - ts >= IPC_ERROR_WINDOW_MS) {
        recentIpcErrors.delete(key);
      }
    }
    while (recentIpcErrors.size >= IPC_ERROR_MAP_CAP) {
      const oldestKey = recentIpcErrors.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      recentIpcErrors.delete(oldestKey);
    }
  }
  recentIpcErrors.set(command, now);
  return true;
}

export function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const verbose = !UNLOGGED_DIAGNOSTICS_COMMANDS.has(command) && readVerboseTimingEnabled();
  const startedAt = verbose ? performance.now() : 0;
  return tauriInvoke<T>(command, args).then(
    (result) => {
      if (verbose) {
        const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
        void tauriInvoke<void>("log_frontend_error", {
          level: "INFO",
          source: "ipc:timing",
          message: `op=${command} duration_ms=${durationMs} status=ok`,
          stack: null,
        }).catch(() => undefined);
      }
      return result;
    },
    (err: unknown) => {
      const now = Date.now();
      if (verbose) {
        const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
        void tauriInvoke<void>("log_frontend_error", {
          level: "INFO",
          source: "ipc:timing",
          message: `op=${command} duration_ms=${durationMs} status=error`,
          stack: null,
        }).catch(() => undefined);
      }
      if (shouldLogIpcError(command, now)) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        const message = sanitizeDiagnosticsText(`${command}: ${rawMsg}`);
        void tauriInvoke<void>("log_frontend_error", {
          level: "ERROR",
          source: "ipc",
          message,
          stack: null,
        }).catch(() => undefined);
      }
      throw err;
    },
  );
}

export function withEvents<T>(
  command: string,
  args: Record<string, unknown>,
  onEvent: (event: AgentStreamPayload) => void,
): Promise<T> {
  const channel = new Channel<AgentStreamPayload>(onEvent);
  return invoke<T>(command, { ...args, onEvent: channel });
}

export function tauriCmd<R>(command: string): () => Promise<R> {
  return () => invoke<R>(command);
}

export function tauriCmd1<A, R>(command: string, key: string): (a: A) => Promise<R> {
  return (a) => invoke<R>(command, { [key]: a });
}

export function tauriCmd2<A, B, R>(
  command: string,
  keyA: string,
  keyB: string,
): (a: A, b: B) => Promise<R> {
  return (a, b) => invoke<R>(command, { [keyA]: a, [keyB]: b });
}

export function tauriCmd3<A, B, C, R>(
  command: string,
  keyA: string,
  keyB: string,
  keyC: string,
): (a: A, b: B, c: C) => Promise<R> {
  return (a, b, c) => invoke<R>(command, { [keyA]: a, [keyB]: b, [keyC]: c });
}

export function tauriCmd4<A, B, C, D, R>(
  command: string,
  keyA: string,
  keyB: string,
  keyC: string,
  keyD: string,
): (a: A, b: B, c: C, d: D) => Promise<R> {
  return (a, b, c, d) => invoke<R>(command, { [keyA]: a, [keyB]: b, [keyC]: c, [keyD]: d });
}
