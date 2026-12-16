import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, KeyRound, Printer, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDesk, type RecoveryKeyDto, type SyncStatusDto } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  matchesSpotCheckGroup,
  pickSpotCheckGroupIndex,
} from "@/onboarding/onboardingModel";
import { looksLikeRecoveryKey } from "@/settings/accountSecurityModel";
import { copySecretWithAutoClear } from "./clipboardGuard";
import { computeRemainingSeconds } from "./usePairingCountdown";

/**
 * Splits a formatted Sync Recovery Key (`VALD-XXXXX-...-XXX`) into all 11 Crockford groups
 * (10 five-character groups + 1 three-character checksum tail = 53 chars) without truncation.
 */
export function splitRecoveryKeyGroups(formattedKey: string): string[] {
  return formattedKey
    .trim()
    .toUpperCase()
    .replace(/^VALD-/, "")
    .split("-")
    .filter((part) => part.length > 0);
}

export type SyncRecoveryFlowProps = {
  mode: "generate" | "import";
  presentation: "inline" | "modal";
  initialKey?: RecoveryKeyDto | null;
  onComplete: (status: SyncStatusDto | null) => void;
  onCancel?: () => void;
};

export function SyncRecoveryFlow({
  mode,
  presentation,
  initialKey = null,
  onComplete,
  onCancel,
}: SyncRecoveryFlowProps) {
  const desk = useDesk();
  const [generatedKey, setGeneratedKey] = useState<RecoveryKeyDto | null>(initialKey);
  const [spotGroupIndex, setSpotGroupIndex] = useState<number>(() => pickSpotCheckGroupIndex());
  const [spotInput, setSpotInput] = useState("");
  const [importInput, setImportInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [escWarning, setEscWarning] = useState(false);
  const [copyExpiresAtMs, setCopyExpiresAtMs] = useState<number | null>(null);
  const [copySecondsLeft, setCopySecondsLeft] = useState(0);
  const [copyError, setCopyError] = useState<string | null>(null);
  const modalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (presentation !== "modal") {
      return;
    }
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modalHeadingRef.current?.focus();
    return () => {
      returnFocusRef.current?.focus();
    };
  }, [presentation]);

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

  const unacknowledgedGeneratedKey = mode === "generate" && generatedKey !== null;

  const handleModalDismiss = useCallback(() => {
    if (unacknowledgedGeneratedKey) {
      // Keep blockingModal active=true and consume Escape so shortcuts/Esc cannot destroy a one-time key!
      setEscWarning(true);
      return;
    }
    onCancel?.();
  }, [unacknowledgedGeneratedKey, onCancel]);

  useDismissLayer(
    "sync-recovery-flow-modal",
    DISMISS_PRIORITY.blockingModal,
    presentation === "modal",
    handleModalDismiss,
  );

  async function handleGenerateKey() {
    setError(null);
    setBusy(true);
    try {
      const dto = await desk.syncGenerateRecoveryKey();
      setGeneratedKey(dto);
      setSpotGroupIndex(pickSpotCheckGroupIndex());
      setSpotInput("");
      setEscWarning(false);
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyKey() {
    if (!generatedKey) return;
    setCopyError(null);
    const res = await copySecretWithAutoClear(generatedKey.formatted_key, 60_000);
    if (!res.ok) {
      setCopyError(res.error ?? "Could not copy recovery key.");
      return;
    }
    setCopyExpiresAtMs(res.expiresAtMs);
  }

  async function handleConfirmGeneratedKey() {
    if (!generatedKey) return;
    if (!matchesSpotCheckGroup(generatedKey.formatted_key, spotGroupIndex, spotInput)) {
      setError(`Group #${spotGroupIndex} does not match. Check your saved copy and try again.`);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const nextStatus = await desk.syncNow().catch(() => desk.syncGetStatus().catch(() => null));
      onComplete(nextStatus);
    } finally {
      setBusy(false);
    }
  }

  async function handleImportKey(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = importInput.trim();
    if (!looksLikeRecoveryKey(trimmed)) {
      setError(
        "That does not look like a 53-character Valdorian Sync Recovery Key (VALD-XXXXX-...-XXX).",
      );
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const nextStatus = await desk.syncImportRecoveryKey(trimmed);
      setImportInput("");
      onComplete(nextStatus);
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  const groups = generatedKey ? splitRecoveryKeyGroups(generatedKey.formatted_key) : [];
  const spotMatches = generatedKey
    ? matchesSpotCheckGroup(generatedKey.formatted_key, spotGroupIndex, spotInput)
    : false;

  const content = (
    <div className="space-y-4">
      {mode === "generate" ? (
        !generatedKey ? (
          <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex items-start gap-2.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="space-y-1 text-xs">
                <p className="font-medium text-foreground">Create your Sync Recovery Key</p>
                <p className="text-muted-foreground">
                  Your notes, boards, and calendar are encrypted end-to-end on this device before
                  syncing. The Sync Server never sees your key — if you lose it, encrypted sync
                  data cannot be recovered.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void handleGenerateKey()} disabled={busy}>
                {busy ? "Generating…" : "Generate Recovery Key"}
              </Button>
              {onCancel ? (
                <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Save this Recovery Key now — shown once</p>
                  <p className="mt-0.5 text-muted-foreground">
                    Store all 11 groups in a password manager or print the recovery card. You will
                    need it to connect another device.
                  </p>
                </div>
              </div>
            </div>

            {escWarning ? (
              <p
                role="alert"
                className="rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-foreground"
              >
                Complete the spot-check below so you do not permanently lose your one-time Recovery
                Key.
              </p>
            ) : null}

            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <div className="flex w-full max-w-[13rem] shrink-0 flex-col items-center gap-2">
                <div className="rounded-lg border border-border bg-white p-3">
                  <img
                    src={`data:image/png;base64,${generatedKey.qr_png_base64}`}
                    alt="Sync Recovery Key QR code (not an authenticator QR)"
                    className="h-36 w-36"
                  />
                </div>
                <div className="w-full rounded-md border border-amber-500/50 bg-amber-500/15 p-2 text-[11px] leading-snug text-foreground">
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
                    <ShieldAlert className="h-3 w-3 shrink-0 text-amber-500" aria-hidden="true" />
                    Not an authenticator QR
                  </span>
                  <p className="mt-1 text-muted-foreground">
                    Not an authenticator QR — do not scan this into an authenticator app (Proton
                    Authenticator, Authy, Google Authenticator). This QR stores your{" "}
                    <code className="font-mono text-foreground">VALD-...</code> encryption key only
                    and does not generate 6-digit codes.
                  </p>
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {groups.map((group, idx) => (
                    <div
                      key={`${idx}-${group}`}
                      className="flex items-center justify-between rounded border border-border bg-muted/40 px-2 py-1 font-mono text-xs"
                    >
                      <span className="text-[10px] text-muted-foreground">{idx + 1}.</span>
                      <span className="font-semibold tracking-wider text-foreground">{group}</span>
                    </div>
                  ))}
                </div>
                <p className="break-all rounded border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                  {generatedKey.formatted_key}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleCopyKey()}
                  >
                    {copySecondsLeft > 0 ? (
                      <>
                        <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                        Copied — clears in {copySecondsLeft}s
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Copy Key (60s auto-clear)
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => window.print()}
                  >
                    <Printer className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Print Card
                  </Button>
                </div>
                {copyError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {copyError}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <label
                htmlFor="recovery-spot-check"
                className="block text-xs font-medium text-foreground"
              >
                Spot-check: Enter group #{spotGroupIndex} to confirm you saved your key
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="recovery-spot-check"
                  value={spotInput}
                  onChange={(e) => {
                    setSpotInput(e.target.value);
                    setError(null);
                  }}
                  placeholder={`5-character group #${spotGroupIndex}`}
                  autoComplete="off"
                  spellCheck={false}
                  className="max-w-xs font-mono uppercase"
                />
                <Button
                  size="sm"
                  onClick={() => void handleConfirmGeneratedKey()}
                  disabled={busy || !spotMatches}
                >
                  {busy ? "Activating Sync…" : "I Saved My Key — Continue"}
                </Button>
              </div>
            </div>
          </div>
        )
      ) : (
        <form onSubmit={handleImportKey} className="space-y-3">
          <ol
            aria-label="Sign-in steps"
            className="grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-muted/25 p-2.5 text-xs sm:grid-cols-3"
          >
            <li className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 font-medium text-foreground">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
              <span>Step 1: Account Password</span>
            </li>
            <li className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 font-medium text-foreground">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
              <span>Step 2: Authenticator or Backup Code</span>
            </li>
            <li
              aria-current="step"
              className="flex items-center gap-1.5 rounded-md border border-primary/50 bg-primary/10 px-2 py-1.5 font-semibold text-foreground"
            >
              <span>Step 3: Sync Recovery Key (VALD-...)</span>
            </li>
          </ol>

          <div className="space-y-1 text-xs">
            <label htmlFor="recovery-import-input" className="font-medium text-foreground">
              Enter your existing Sync Recovery Key
            </label>
            <p className="text-muted-foreground">
              Paste your 53-character <code className="font-mono text-foreground">VALD-...</code>{" "}
              Sync Recovery Key (11 groups). Do not enter a 6-digit authenticator code here.
            </p>
          </div>
          <Input
            id="recovery-import-input"
            value={importInput}
            onChange={(e) => {
              setImportInput(e.target.value);
              setError(null);
            }}
            placeholder="VALD-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXX"
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-xs uppercase"
            required
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy || importInput.trim().length === 0}>
              {busy ? "Verifying…" : "Import & Unlock Sync"}
            </Button>
            {onCancel ? (
              <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      )}

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );

  if (presentation === "modal") {
    return createPortal(
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        onClick={handleModalDismiss}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sync Recovery Key"
          className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <h3
            ref={modalHeadingRef}
            tabIndex={-1}
            className="mb-3 text-base font-semibold text-foreground outline-none"
          >
            {mode === "generate" ? "Sync Recovery Key" : "Import Sync Recovery Key"}
          </h3>
          {content}
        </div>
      </div>,
      document.body,
    );
  }

  return content;
}
