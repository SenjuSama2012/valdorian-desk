import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDesk, type InviteDto } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { copySecretWithAutoClear } from "@/sync/clipboardGuard";
import { computeRemainingSeconds } from "@/sync/usePairingCountdown";
import { formatEpochSeconds } from "./accountSecurityModel";

export function OwnerInviteModal() {
  const desk = useDesk();
  const [open, setOpen] = useState(false);
  const [invite, setInvite] = useState<InviteDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyExpiresAtMs, setCopyExpiresAtMs] = useState<number | null>(null);
  const [copySecondsLeft, setCopySecondsLeft] = useState(0);
  const [copyError, setCopyError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (open) {
      dialogHeadingRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (copyExpiresAtMs === null) {
      setCopySecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = computeRemainingSeconds(copyExpiresAtMs, Date.now());
      setCopySecondsLeft(rem);
      if (rem <= 0) {
        setCopyExpiresAtMs(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [copyExpiresAtMs]);

  const close = useCallback(() => {
    setOpen(false);
    setInvite(null);
    setError(null);
    setCopyError(null);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useDismissLayer("owner-invite-modal", DISMISS_PRIORITY.blockingModal, open, close, {
    occludesWebview: true,
  });

  async function handleCreateInvite() {
    setOpen(true);
    setError(null);
    setBusy(true);
    try {
      const dto = await desk.authCreateInvite(24);
      setInvite(dto);
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyInvite() {
    if (!invite) return;
    setCopyError(null);
    const res = await copySecretWithAutoClear(invite.invite_code, 60_000);
    if (!res.ok) {
      setCopyError(res.error ?? "Could not copy invite code.");
      return;
    }
    setCopyExpiresAtMs(res.expiresAtMs);
  }

  const modal = open ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Single-use Sync Invite Code"
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          ref={dialogHeadingRef}
          tabIndex={-1}
          className="shrink-0 text-base font-semibold text-foreground outline-none"
        >
          Single-Use Sync Invite
        </h3>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {busy ? (
            <p className="text-xs text-muted-foreground">Generating invite code…</p>
          ) : invite ? (
            <div className="space-y-2.5">
              <p className="text-xs text-muted-foreground">
                Share this one-time code with a household member. Expires{" "}
                {formatEpochSeconds(invite.expires_at)}.
              </p>
              <p className="break-all rounded-md border border-border bg-muted/40 p-2.5 font-mono text-sm font-semibold text-foreground">
                {invite.invite_code}
              </p>
              {copyError ? (
                <p role="alert" className="text-xs text-destructive">
                  {copyError}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopyInvite()}
                >
                  {copySecondsLeft > 0 ? (
                    <>
                      <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                      Copied — clears in {copySecondsLeft}s
                    </>
                  ) : (
                    <>
                      <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      Copy Invite (60s auto-clear)
                    </>
                  )}
                </Button>
                <Button type="button" size="sm" onClick={close}>
                  Done
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {error ? (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              ) : null}
              <Button type="button" size="sm" variant="ghost" onClick={close}>
                Close
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <Button
        ref={triggerRef}
        size="sm"
        variant="outline"
        onClick={() => void handleCreateInvite()}
        disabled={busy}
      >
        <UserPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        Create Family Invite
      </Button>

      {modal ? (typeof document !== "undefined" ? createPortal(modal, document.body) : modal) : null}
    </>
  );
}
