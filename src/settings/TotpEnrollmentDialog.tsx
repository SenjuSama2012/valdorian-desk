import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDesk, type TotpSetupDto } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { copySecretWithAutoClear } from "@/sync/clipboardGuard";
import { computeRemainingSeconds } from "@/sync/usePairingCountdown";

export type TotpEnrollmentDialogProps = {
  totpEnabled: boolean;
  onChanged: () => Promise<void>;
};

export function TotpEnrollmentDialog({ totpEnabled, onChanged }: TotpEnrollmentDialogProps) {
  const desk = useDesk();
  const [mode, setMode] = useState<"idle" | "enroll-password" | "enroll-verify" | "backup-codes" | "disable">("idle");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<TotpSetupDto | null>(null);
  const [code, setCode] = useState("");
  const [disableMethod, setDisableMethod] = useState<"code" | "owner-reset">("code");
  const [typedConfirm, setTypedConfirm] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [escWarning, setEscWarning] = useState(false);
  const [copyExpiresAtMs, setCopyExpiresAtMs] = useState<number | null>(null);
  const [copySecondsLeft, setCopySecondsLeft] = useState(0);
  const [copyError, setCopyError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const backupDoneBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (mode === "backup-codes") {
      backupDoneBtnRef.current?.focus();
    }
  }, [mode]);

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

  const closeCleanly = useCallback(() => {
    setMode("idle");
    setPassword("");
    setSetup(null);
    setCode("");
    setDisableMethod("code");
    setTypedConfirm("");
    setBackupCodes([]);
    setError(null);
    setEscWarning(false);
    setCopyError(null);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const handleEsc = useCallback(() => {
    if (mode === "backup-codes") {
      // Keep blockingModal active=true and consume Escape so one-time backup codes cannot be lost accidentally.
      setEscWarning(true);
      return;
    }
    closeCleanly();
  }, [mode, closeCleanly]);

  useDismissLayer(
    "totp-enrollment-modal",
    DISMISS_PRIORITY.blockingModal,
    mode !== "idle",
    handleEsc,
  );

  async function handleBeginEnroll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const dto = await desk.authTotpBegin(password);
      setPassword("");
      setSetup(dto);
      setMode("enroll-verify");
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmEnroll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await desk.authTotpConfirm(code.trim());
      setCode("");
      setSetup(null);
      setBackupCodes(res.backup_codes);
      setMode("backup-codes");
      await onChanged();
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableTotp(e: React.FormEvent) {
    e.preventDefault();
    if (disableMethod === "owner-reset" && typedConfirm.trim() !== "DISABLE 2FA") {
      setError("Type DISABLE 2FA to confirm password-only 2FA reset.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await desk.authTotpDisable(
        password,
        disableMethod === "code" ? code.trim() : "",
        disableMethod === "owner-reset" ? typedConfirm.trim() : undefined,
      );
      await onChanged();
      closeCleanly();
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyBackupCodes() {
    setCopyError(null);
    const res = await copySecretWithAutoClear(backupCodes.join("\n"), 60_000);
    if (!res.ok) {
      setCopyError(res.error ?? "Could not copy backup codes.");
      return;
    }
    setCopyExpiresAtMs(res.expiresAtMs);
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {totpEnabled ? (
            <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          ) : (
            <ShieldOff className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          )}
          <div>
            <h4 className="text-sm font-medium text-foreground">Two-Factor Authentication (TOTP)</h4>
            <p className="text-xs text-muted-foreground">
              {totpEnabled
                ? "Authenticator app 2FA is active on your Sync Account."
                : "Add a 6-digit authenticator code for sign-in protection."}
            </p>
          </div>
        </div>
        {totpEnabled ? (
          <Button ref={triggerRef} size="sm" variant="outline" onClick={() => setMode("disable")}>
            Disable 2FA
          </Button>
        ) : (
          <Button
            ref={triggerRef}
            size="sm"
            variant="outline"
            onClick={() => setMode("enroll-password")}
          >
            Enable 2FA
          </Button>
        )}
      </div>

      {mode !== "idle"
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
              onClick={handleEsc}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Two-Factor Authentication"
                className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                {mode === "enroll-password" ? (
                  <form onSubmit={handleBeginEnroll} className="space-y-3">
                    <h3 className="text-base font-semibold text-foreground">Enable 2FA</h3>
                    <p className="text-xs text-muted-foreground">
                      Confirm your Sync Account password to generate a TOTP enrollment QR code.
                    </p>
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Current Sync Account password"
                      autoComplete="current-password"
                      autoFocus
                      required
                    />
                    {error ? (
                      <p role="alert" className="text-xs text-destructive">
                        {error}
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={closeCleanly}>
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={busy || !password}>
                        {busy ? "Starting…" : "Continue"}
                      </Button>
                    </div>
                  </form>
                ) : mode === "enroll-verify" && setup ? (
                  <form onSubmit={handleConfirmEnroll} className="space-y-3">
                    <h3 className="text-base font-semibold text-foreground">
                      Authenticator App QR (6-digit codes — not your VALD Sync Recovery Key)
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Scan this QR code with your authenticator app now. It will not be shown again
                      after verification.
                    </p>
                    <div className="flex justify-center">
                      <div className="rounded-lg border border-border bg-white p-3">
                        <img
                          src={`data:image/png;base64,${setup.qr_png_base64}`}
                          alt="Authenticator App QR (6-digit codes — not your VALD Sync Recovery Key)"
                          className="h-40 w-40"
                        />
                      </div>
                    </div>
                    <p className="break-all rounded border border-border bg-muted/40 p-2 font-mono text-[11px] text-foreground">
                      {setup.secret_base32}
                    </p>
                    <Input
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="6-digit authenticator code"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      autoFocus
                      required
                    />
                    {error ? (
                      <p role="alert" className="text-xs text-destructive">
                        {error}
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={closeCleanly}>
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={busy || code.trim().length < 6}>
                        {busy ? "Verifying…" : "Verify & Enable 2FA"}
                      </Button>
                    </div>
                  </form>
                ) : mode === "backup-codes" ? (
                  <div className="space-y-3">
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                      <ShieldAlert
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
                        aria-hidden="true"
                      />
                      <div className="space-y-1">
                        <p className="font-semibold text-foreground">
                          Save your one-time backup codes now
                        </p>
                        <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                          <li>
                            These backup codes are your{" "}
                            <strong className="text-foreground">only copy</strong> — save them now.
                          </li>
                          <li>
                            They are <strong className="text-foreground">not</strong> your{" "}
                            <code className="font-mono text-foreground">VALD-...</code> Sync
                            Recovery Key.
                          </li>
                          <li>
                            The{" "}
                            <strong className="text-foreground">
                              authenticator QR code will not be shown again
                            </strong>
                            .
                          </li>
                        </ul>
                      </div>
                    </div>
                    {escWarning ? (
                      <p
                        role="alert"
                        className="rounded border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-foreground"
                      >
                        Click &ldquo;I Saved My Backup Codes&rdquo; below to dismiss this dialog.
                      </p>
                    ) : null}
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs">
                      {backupCodes.map((c) => (
                        <span key={c} className="text-foreground">
                          {c}
                        </span>
                      ))}
                    </div>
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
                        onClick={() => void handleCopyBackupCodes()}
                      >
                        {copySecondsLeft > 0 ? (
                          <>
                            <Check
                              className="mr-1.5 h-3.5 w-3.5 text-emerald-500"
                              aria-hidden="true"
                            />
                            Copied — clears in {copySecondsLeft}s
                          </>
                        ) : (
                          <>
                            <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            Copy Codes (60s auto-clear)
                          </>
                        )}
                      </Button>
                      <Button ref={backupDoneBtnRef} type="button" size="sm" onClick={closeCleanly}>
                        I Saved My Backup Codes
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleDisableTotp} className="space-y-3">
                    <h3 className="text-base font-semibold text-foreground">Disable 2FA</h3>
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/30 p-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={disableMethod === "code" ? "default" : "ghost"}
                        onClick={() => {
                          setDisableMethod("code");
                          setError(null);
                        }}
                      >
                        Authenticator / backup code
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={disableMethod === "owner-reset" ? "default" : "ghost"}
                        onClick={() => {
                          setDisableMethod("owner-reset");
                          setError(null);
                        }}
                      >
                        Lost authenticator (owner reset)
                      </Button>
                    </div>
                    {disableMethod === "code" ? (
                      <p className="text-xs text-muted-foreground">
                        Enter your Sync Account password and a current 6-digit authenticator or
                        backup code.
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Signed-in owner reset: enter your Sync Account password and type{" "}
                        <code className="font-mono text-foreground">DISABLE 2FA</code> to disable
                        two-factor authentication without an authenticator code.
                      </p>
                    )}
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Current Sync Account password"
                      autoComplete="current-password"
                      autoFocus
                      required
                    />
                    {disableMethod === "code" ? (
                      <Input
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder="6-digit TOTP or backup code"
                        autoComplete="one-time-code"
                        required
                      />
                    ) : (
                      <Input
                        value={typedConfirm}
                        onChange={(e) => setTypedConfirm(e.target.value)}
                        placeholder="Type DISABLE 2FA to confirm"
                        autoComplete="off"
                        spellCheck={false}
                        required
                      />
                    )}
                    {error ? (
                      <p role="alert" className="text-xs text-destructive">
                        {error}
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={closeCleanly}>
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        variant="destructive"
                        disabled={
                          busy ||
                          !password ||
                          (disableMethod === "code"
                            ? code.trim().length === 0
                            : typedConfirm.trim() !== "DISABLE 2FA")
                        }
                      >
                        {busy ? "Disabling…" : "Disable 2FA"}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
