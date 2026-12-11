import { useCallback, useState } from "react";
import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { useDesk, errorMessage, type SyncStatusDto } from "@/desk";
import type { SharedWidgetProps } from "./HermesWidget";
import { useVisibilityPoll } from "./statusBarModel";
import { WidgetPopover } from "./WidgetPopover";

type SyncPulseState = "synced" | "syncing" | "held" | "offline" | "error";

function resolveHeldNotice(status: SyncStatusDto | null): string | null {
  if (!status || status.last_error) {
    return null;
  }
  const notice = status.held_notice;
  return typeof notice === "string" && notice.trim().length > 0 ? notice.trim() : null;
}

function resolveSyncPulseState(status: SyncStatusDto | null, busy: boolean): SyncPulseState {
  if (!status || !status.enabled) {
    return "offline";
  }
  if (busy || status.syncing) {
    return "syncing";
  }
  if (status.last_error || !status.key_loaded) {
    return "error";
  }
  if (resolveHeldNotice(status) !== null) {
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

function syncBadgeText(status: SyncStatusDto | null): string {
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
  const [status, setStatus] = useState<SyncStatusDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const poll = useCallback(() => {
    void desk
      .syncGetStatus()
      .then((next) => setStatus(next))
      .catch(() => undefined);
  }, []);

  useVisibilityPoll(poll, 30_000);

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

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        title={heldNotice ?? undefined}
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
      </button>

      <WidgetPopover
        open={open}
        title="Encrypted Sync"
        widgetId="sync"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between text-muted-foreground">
            <span>Status</span>
            <span className="font-medium text-foreground">{label}</span>
          </div>
          {status?.last_synced_at ? (
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Last synced</span>
              <span className="font-mono text-[11px] text-foreground">{status.last_synced_at}</span>
            </div>
          ) : null}
          {status && status.pending_outbox_count > 0 ? (
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Pending changes</span>
              <span className="font-medium text-foreground">{status.pending_outbox_count}</span>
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
          <div className="flex items-center justify-between gap-2 pt-1">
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
