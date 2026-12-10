import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { useDesk } from "../desk";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type AppLockOverlayProps = {
  onUnlocked?: () => void;
};

export function AppLockOverlay({ onUnlocked }: AppLockOverlayProps = {}) {
  const desk = useDesk();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldownSecs, setCooldownSecs] = useState(0);

  useEffect(() => {
    if (cooldownSecs <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSecs((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSecs]);

  // Scrub passphrase on unmount
  useEffect(() => {
    return () => setPassphrase("");
  }, []);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (busy || cooldownSecs > 0) return;
    setError(null);
    setBusy(true);
    try {
      const res = await desk.localLockUnlock(passphrase);
      setPassphrase("");
      if (res.unlocked) {
        onUnlocked?.();
        return;
      }
      if (res.cooldown_secs_remaining > 0) {
        setCooldownSecs(res.cooldown_secs_remaining);
        setError(`Too many attempts. Try again in ${res.cooldown_secs_remaining}s.`);
      } else {
        setError(`Incorrect passphrase (${res.attempts_remaining} attempts remaining).`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(sanitizeDiagnosticsText(msg));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background p-4 text-foreground"
    >
      <div className="w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-6 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted">
            <Lock className="h-5 w-5 text-foreground" aria-hidden="true" />
          </div>
          <div>
            <h1 id="app-lock-heading" className="text-lg font-semibold text-foreground">
              Valdorian Desk is Locked
            </h1>
            <p className="text-xs text-muted-foreground">
              Enter your Local App Lock passphrase to continue.
            </p>
          </div>
        </div>

        <form onSubmit={handleUnlock} className="space-y-3">
          <Input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Passphrase"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            disabled={busy || cooldownSecs > 0}
            required
          />

          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {cooldownSecs > 0 ? `Too many attempts. Try again in ${cooldownSecs}s.` : error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={busy || cooldownSecs > 0}>
            {busy ? "Unlocking…" : cooldownSecs > 0 ? `Locked (${cooldownSecs}s)` : "Unlock Desk"}
          </Button>
        </form>
      </div>
    </div>
  );
}
