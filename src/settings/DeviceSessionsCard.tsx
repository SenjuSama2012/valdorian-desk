import { useState } from "react";
import { Laptop, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/ConfirmDialog";
import { useDesk, type DeviceSessionDto } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { formatEpochSeconds } from "./accountSecurityModel";

export type DeviceSessionsCardProps = {
  devices: readonly DeviceSessionDto[];
  onRevoked: () => Promise<void>;
};

export function DeviceSessionsCard({ devices, onRevoked }: DeviceSessionsCardProps) {
  const desk = useDesk();
  const [confirmDevice, setConfirmDevice] = useState<DeviceSessionDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirmRevoke() {
    if (!confirmDevice) return;
    const target = confirmDevice;
    setConfirmDevice(null);
    setBusyId(target.id);
    setError(null);
    try {
      await desk.authRevokeDevice(target.id);
      await onRevoked();
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <Laptop className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <div>
          <h4 className="text-sm font-medium text-foreground">Signed-In Devices</h4>
          <p className="text-xs text-muted-foreground">
            Revoking a device immediately invalidates its refresh session on the Sync Server.
          </p>
        </div>
      </div>

      {devices.length === 0 ? (
        <p className="text-xs text-muted-foreground">No active device sessions loaded.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {devices.map((dev) => (
            <li
              key={dev.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  {dev.device_name}{" "}
                  {dev.is_current ? (
                    <span className="ml-1 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      This Device
                    </span>
                  ) : null}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {dev.platform} · Last seen {formatEpochSeconds(dev.last_seen_at)}
                </p>
              </div>
              {!dev.is_current ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={busyId === dev.id}
                  onClick={() => setConfirmDevice(dev)}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  {busyId === dev.id ? "Revoking…" : "Revoke"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      {confirmDevice ? (
        <ConfirmDialog
          title="Revoke device session?"
          body={`Sign out "${confirmDevice.device_name}" immediately? It will need to sign in again to sync.`}
          confirmLabel="Revoke Device"
          onConfirm={() => void handleConfirmRevoke()}
          onCancel={() => setConfirmDevice(null)}
        />
      ) : null}
    </section>
  );
}
