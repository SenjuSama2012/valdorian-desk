import { useRef, useState } from "react";
import { Lock, Unlock } from "lucide-react";
import { lockDeskNow } from "@/App";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDesk, type AuthStatusDto } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { IDLE_TIMEOUT_OPTIONS } from "./accountSecurityModel";

export type LocalAppLockCardProps = {
  auth: AuthStatusDto | null;
  onUpdated: () => Promise<void>;
};

export function LocalAppLockCard({ auth, onUpdated }: LocalAppLockCardProps) {
  const desk = useDesk();
  const [mode, setMode] = useState<"idle" | "enable" | "change" | "disable">("idle");
  const [pass1, setPass1] = useState("");
  const [pass2, setPass2] = useState("");
  const [timeoutSecs, setTimeoutSecs] = useState<number>(auth?.local_lock_timeout_secs ?? 900);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  function openMode(next: "enable" | "change" | "disable", button: HTMLButtonElement) {
    triggerRef.current = button;
    setMode(next);
  }

  function scrubAndClose() {
    setMode("idle");
    setPass1("");
    setPass2("");
    setError(null);
    window.setTimeout(() => {
      triggerRef.current?.focus();
    }, 0);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === "enable") {
        if (pass1.length < 8) {
          setError("Use at least 8 characters for your Local App Lock passphrase.");
          return;
        }
        await desk.localLockEnable(pass1, timeoutSecs);
        setNotice("Local App Lock enabled.");
      } else if (mode === "change") {
        if (pass2.length < 8) {
          setError("New passphrase must be at least 8 characters.");
          return;
        }
        await desk.localLockChangePassphrase(pass1, pass2);
        setNotice("Local App Lock passphrase updated.");
      } else if (mode === "disable") {
        await desk.localLockDisable(pass1);
        setNotice("Local App Lock disabled.");
      }
      scrubAndClose();
      await onUpdated();
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleTimeoutChange(secs: number) {
    setTimeoutSecs(secs);
    if (!auth?.local_lock_enabled) return;
    setError(null);
    try {
      await desk.localLockUpdateTimeout(secs);
      await onUpdated();
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    }
  }

  async function handleLockNow() {
    try {
      await lockDeskNow(desk);
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    }
  }

  const enabled = auth?.local_lock_enabled === true;

  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {enabled ? (
            <Lock className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          ) : (
            <Unlock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          )}
          <div>
            <h3 className="text-sm font-semibold text-foreground">Local App Lock</h3>
            <p className="text-xs text-muted-foreground">
              Choose any memorable password (8+ characters) to lock Valdorian Desk on this machine.
              It is separate from your Sync Recovery Key.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!enabled ? (
            <Button
              size="sm"
              variant="outline"
              onClick={(e) => openMode("enable", e.currentTarget)}
            >
              Enable App Lock
            </Button>
          ) : (
            <>
              <Button size="sm" onClick={() => void handleLockNow()}>
                Lock Now
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={(e) => openMode("change", e.currentTarget)}
              >
                Change Passphrase
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={(e) => openMode("disable", e.currentTarget)}
              >
                Disable Lock
              </Button>
            </>
          )}
        </div>
      </div>

      {enabled ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="local-lock-idle-timeout" className="text-muted-foreground">
            Auto-lock after inactivity:
          </label>
          <select
            id="local-lock-idle-timeout"
            value={auth?.local_lock_timeout_secs ?? timeoutSecs}
            onChange={(e) => void handleTimeoutChange(Number(e.target.value))}
            className="rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
          >
            {IDLE_TIMEOUT_OPTIONS.map((opt) => (
              <option key={opt.secs} value={opt.secs}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {mode !== "idle" ? (
        <form onSubmit={handleSubmit} className="space-y-2.5 rounded-md border border-border bg-muted/20 p-3">
          <Input
            type="password"
            value={pass1}
            onChange={(e) => setPass1(e.target.value)}
            placeholder={
              mode === "enable"
                ? "New memorable passphrase (min 8 characters)"
                : "Current passphrase"
            }
            autoComplete="off"
            autoFocus
            required
          />
          {mode === "change" ? (
            <Input
              type="password"
              value={pass2}
              onChange={(e) => setPass2(e.target.value)}
              placeholder="New passphrase (min 8 characters)"
              autoComplete="off"
              required
            />
          ) : null}
          {mode === "enable" ? (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="enable-lock-timeout" className="text-muted-foreground">
                Idle auto-lock:
              </label>
              <select
                id="enable-lock-timeout"
                value={timeoutSecs}
                onChange={(e) => setTimeoutSecs(Number(e.target.value))}
                className="rounded border border-border bg-background px-2 py-1 text-xs text-foreground"
              >
                {IDLE_TIMEOUT_OPTIONS.map((opt) => (
                  <option key={opt.secs} value={opt.secs}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {busy
                ? "Saving…"
                : mode === "enable"
                  ? "Save & Enable Lock"
                  : mode === "change"
                    ? "Update Passphrase"
                    : "Confirm Disable"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={scrubAndClose} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {notice ? (
        <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
