import { useCallback, useEffect, useState } from "react";
import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import {
  OFFLINE_OUTBOX_CHANGED_EVENT,
  useOptionalHomelabHealth,
} from "@/conclave/homelabHealth";
import { classifyProbeError } from "@/conclave/homelabModel";
import {
  useDesk,
  errorMessage,
  type HermesGatewayProbe,
  type OfflineOutboxItem,
  type SyncStatusDto,
} from "@/desk";
import type { SharedWidgetProps } from "./HermesWidget";
import { useVisibilityPoll } from "./statusBarModel";
import { WidgetPopover } from "./WidgetPopover";

type SyncPulseState = "synced" | "syncing" | "held" | "offline" | "error";

function formatSyncTimestamp(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }
  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function gatewayHealthVisual(
  probe: HermesGatewayProbe | undefined,
  probingCluster: boolean,
): { dotClass: string; statusText: string } {
  if (!probe) {
    return {
      dotClass: probingCluster ? "bg-amber-500 animate-pulse" : "bg-muted-foreground/50",
      statusText: probingCluster ? "Checking…" : "Pending",
    };
  }
  if (probe.ok) {
    return {
      dotClass: "bg-emerald-500",
      statusText: probe.latency_ms > 0 ? `Online (${probe.latency_ms}ms)` : "Online",
    };
  }
  if (classifyProbeError(probe).kind === "auth") {
    return {
      dotClass: "bg-amber-500",
      statusText: "Auth error",
    };
  }
  return {
    dotClass: "bg-destructive",
    statusText: "Offline",
  };
}

function resolveHeldNotice(status: SyncStatusDto | null): string | null {
  if (!status || status.last_error) {
    return null;
  }
  const notice = status.held_notice;
  return typeof notice === "string" && notice.trim().length > 0 ? notice.trim() : null;
}

function resolveQuarantinedNotice(status: SyncStatusDto | null): string | null {
  if (!status || status.last_error) {
    return null;
  }
  const notice = status?.quarantined_notice;
  return typeof notice === "string" && notice.trim().length > 0 ? notice.trim() : null;
}

export function resolveDeferredCount(status: SyncStatusDto | null): number {
  if (!status || status.last_error) {
    return 0;
  }
  const count = status.deferred_count ?? 0;
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

export function resolveDeferredNotice(status: SyncStatusDto | null): string | null {
  if (!status || status.last_error) {
    return null;
  }
  const notice = status.deferred_notice;
  return typeof notice === "string" && notice.trim().length > 0 ? notice.trim() : null;
}

export function resolveSyncPulseState(status: SyncStatusDto | null, busy: boolean): SyncPulseState {
  if (!status || !status.enabled) {
    return "offline";
  }
  if (busy || status.syncing) {
    return "syncing";
  }
  if (status.last_error || !status.key_loaded) {
    return "error";
  }
  if (resolveHeldNotice(status) !== null || resolveDeferredCount(status) > 0) {
    return "held";
  }
  return "synced";
}

function syncPulseDotClass(pulse: SyncPulseState): string {
  switch (pulse) {
    case "synced":
      return "bg-emerald-500";
    case "syncing":
      return "bg-sky-500 animate-pulse";
    case "held":
      return "bg-amber-500";
    case "error":
      return "bg-destructive";
    case "offline":
      return "bg-muted-foreground/50";
  }
}

export function syncBadgeText(status: SyncStatusDto | null): string {
  if (!status || !status.enabled) {
    return "Sync Off";
  }
  if (status.syncing) {
    return "Syncing…";
  }
  if (!status.key_loaded) {
    return "Key Required";
  }
  if (status.last_error) {
    return "Sync Error";
  }
  if (resolveHeldNotice(status) !== null) {
    return "Sync Held";
  }
  if (status.pending_outbox_count > 0) {
    return `Pending (${status.pending_outbox_count})`;
  }
  const deferredCount = resolveDeferredCount(status);
  if (deferredCount > 0) {
    return `Synced (${deferredCount} waiting)`;
  }
  return "Synced";
}

export function SyncWidget({
  open,
  order,
  barEl,
  triggerEl,
  setTriggerRef,
  dropEdge,
  onToggle,
  onClose,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: SharedWidgetProps) {
  const desk = useDesk();
  const navigate = useNavigate();
  const homelab = useOptionalHomelabHealth();
  const [status, setStatus] = useState<SyncStatusDto | null>(null);
  const [offlineOutbox, setOfflineOutbox] = useState<OfflineOutboxItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const refreshOfflineOutbox = useCallback(() => {
    void desk
      .listOfflineOutbox()
      .then((rows) => setOfflineOutbox(rows))
      .catch(() => undefined);
  }, [desk]);

  const poll = useCallback(() => {
    void desk
      .syncGetStatus()
      .then((next) => setStatus(next))
      .catch(() => undefined);
    refreshOfflineOutbox();
  }, [desk, refreshOfflineOutbox]);

  useVisibilityPoll(poll, 30_000);

  useEffect(() => {
    const unsubStore = desk.subscribe("store-changed", () => {
      refreshOfflineOutbox();
    });
    const onOutboxChanged = () => {
      refreshOfflineOutbox();
    };
    window.addEventListener(OFFLINE_OUTBOX_CHANGED_EVENT, onOutboxChanged);
    return () => {
      unsubStore();
      window.removeEventListener(OFFLINE_OUTBOX_CHANGED_EVENT, onOutboxChanged);
    };
  }, [desk, refreshOfflineOutbox]);

  useEffect(() => {
    if (open) {
      refreshOfflineOutbox();
    }
  }, [open, refreshOfflineOutbox]);

  async function handleSyncNow() {
    setBusy(true);
    setActionError(null);
    try {
      const next = await desk.syncNow();
      setStatus(next);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const label = syncBadgeText(status);
  const isEnabled = status !== null && status.enabled;
  const pulseState = resolveSyncPulseState(status, busy);
  const heldNotice = resolveHeldNotice(status);
  const quarantinedNotice = resolveQuarantinedNotice(status);
  const deferredNotice = resolveDeferredNotice(status);
  const offlineQueuedCount = offlineOutbox.filter((item) => item.status === "queued").length;
  const offlineFailedCount = offlineOutbox.filter((item) => item.status === "failed").length;
  const syncPendingCount = status?.pending_outbox_count ?? 0;

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        title={heldNotice ?? quarantinedNotice ?? deferredNotice ?? undefined}
        data-drop-edge={dropEdge ?? undefined}
        data-sync-pulse={pulseState}
        className={`desk-status-widget${
          pulseState === "held"
            ? " border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
            : ""
        }`}
        aria-expanded={open}
        onClick={onToggle}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
      >
        <span className={`h-2 w-2 rounded-full ${syncPulseDotClass(pulseState)}`} aria-hidden="true" />
        {isEnabled ? (
          <Cloud size={12} aria-hidden="true" />
        ) : (
          <CloudOff size={12} aria-hidden="true" />
        )}
        <span>{label}</span>
        {offlineQueuedCount > 0 ? (
          <span
            className="rounded-full bg-amber-500/20 px-1.5 text-[10px] font-medium text-amber-800 dark:text-amber-200"
            title={`${offlineQueuedCount} queued in Offline Outbox`}
          >
            {offlineQueuedCount}
          </span>
        ) : null}
      </button>

      <WidgetPopover
        open={open}
        title="Sync & Mesh Health"
        widgetId="sync"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-2.5 text-xs">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Status</span>
              <span className="font-medium text-foreground">{label}</span>
            </div>
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Last synced</span>
              <span
                className="font-mono text-[11px] text-foreground"
                title={status?.last_synced_at ?? undefined}
              >
                {status?.last_synced_at ? formatSyncTimestamp(status.last_synced_at) : "Never"}
              </span>
            </div>
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Sync outbox</span>
              <span className="font-medium text-foreground">{syncPendingCount} pending</span>
            </div>
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Offline outbox</span>
              <span className="font-medium text-foreground">
                {offlineQueuedCount} queued
                {offlineFailedCount > 0 ? (
                  <span className="text-destructive"> · {offlineFailedCount} failed</span>
                ) : null}
              </span>
            </div>
          </div>

          {homelab ? (
            <div className="space-y-1.5 border-t border-border/70 pt-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                <span>Gateways</span>
                <span>{homelab.hosts.length}</span>
              </div>
              {homelab.hosts.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">No gateways configured.</p>
              ) : (
                <ul className="space-y-1">
                  {homelab.hosts.map((host) => {
                    const probe = homelab.hostProbes[host.id];
                    const visual = gatewayHealthVisual(probe, homelab.probingCluster);
                    return (
                      <li
                        key={host.id}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 text-foreground">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${visual.dotClass}`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{host.label}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {visual.statusText}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}

          {heldNotice ? (
            <p
              role="status"
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300"
            >
              {heldNotice}
            </p>
          ) : null}
          {quarantinedNotice ? (
            <p
              role="status"
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300"
            >
              {quarantinedNotice}
            </p>
          ) : null}
          {deferredNotice ? (
            <p
              role="status"
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300"
            >
              {deferredNotice}
            </p>
          ) : null}
          {status?.last_error ? (
            <p className="rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
              {status.last_error}
            </p>
          ) : null}
          {actionError ? (
            <p className="rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
              {actionError}
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
            {isEnabled && status.key_loaded ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSyncNow()}
                className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:bg-accent disabled:opacity-50"
              >
                <RefreshCw size={11} className={busy ? "animate-spin" : undefined} aria-hidden="true" />
                <span>{busy ? "Syncing…" : "Sync Now"}</span>
              </button>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                {isEnabled ? "Enter Recovery Key in Settings" : "Local-only mode"}
              </span>
            )}
            <button
              type="button"
              className="text-primary underline-offset-2 hover:underline"
              onClick={() => {
                onClose();
                void navigate("/settings?section=account");
              }}
            >
              Account & Sync →
            </button>
          </div>
        </div>
      </WidgetPopover>
    </>
  );
}
