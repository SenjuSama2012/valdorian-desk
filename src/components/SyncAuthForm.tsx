import { useState } from "react";
import { Check } from "lucide-react";
import { useDesk } from "../desk";
import type { AuthStatusDto } from "../desk/types";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";
import { isLocalHttpCandidate } from "../settings/accountSecurityModel";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type SyncAuthFormProps = {
  initialServerUrl?: string;
  initialUsername?: string;
  onAuthenticated: (auth: AuthStatusDto) => void;
};

export function SyncAuthForm({
  initialServerUrl = "",
  initialUsername = "",
  onAuthenticated,
}: SyncAuthFormProps) {
  const desk = useDesk();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [allowLocalHttp, setAllowLocalHttp] = useState(false);
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState("");
  const [deviceName, setDeviceName] = useState("My Desk");
  const [tokenKind, setTokenKind] = useState<"invite" | "bootstrap">("invite");
  const [regToken, setRegToken] = useState("");

  const [mfaChallengeId, setMfaChallengeId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showHttpConfirm = isLocalHttpCandidate(serverUrl);
  const showJoinSteps = mode === "signin" || mfaChallengeId !== null;
  const activeJoinStep: 1 | 2 = mfaChallengeId !== null ? 2 : 1;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mfaChallengeId) {
        const auth = await desk.authVerifyTotp(mfaChallengeId, mfaCode.trim());
        setPassword("");
        setMfaCode("");
        setMfaChallengeId(null);
        onAuthenticated(auth);
        return;
      }

      if (mode === "register") {
        const auth = await desk.authRegister(
          serverUrl.trim(),
          allowLocalHttp,
          username.trim(),
          password,
          deviceName.trim() || "My Desk",
          tokenKind === "bootstrap" ? regToken.trim() || null : null,
          tokenKind === "invite" ? regToken.trim() || null : null,
        );
        setPassword("");
        setRegToken("");
        onAuthenticated(auth);
      } else {
        const outcome = await desk.authLogin(
          serverUrl.trim(),
          allowLocalHttp,
          username.trim(),
          password,
          deviceName.trim() || "My Desk",
        );
        if (outcome.status === "mfa_required") {
          setMfaChallengeId(outcome.challenge_id);
          setPassword("");
        } else {
          setPassword("");
          onAuthenticated(outcome.auth);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(sanitizeDiagnosticsText(msg));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {showJoinSteps ? (
        <ol
          aria-label="Sign-in steps"
          className="grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-muted/25 p-2.5 text-xs sm:grid-cols-3"
        >
          {(
            [
              { step: 1, label: "Step 1: Account Password" },
              { step: 2, label: "Step 2: Authenticator or Backup Code" },
              { step: 3, label: "Step 3: Sync Recovery Key (VALD-...)" },
            ] as const
          ).map(({ step, label }) => {
            const isCompleted = step < activeJoinStep;
            const isActive = step === activeJoinStep;
            return (
              <li
                key={step}
                aria-current={isActive ? "step" : undefined}
                className={
                  isActive
                    ? "flex items-center gap-1.5 rounded-md border border-primary/50 bg-primary/10 px-2 py-1.5 font-semibold text-foreground"
                    : isCompleted
                      ? "flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 font-medium text-foreground"
                      : "flex items-center gap-1.5 rounded-md border border-border/60 bg-background/50 px-2 py-1.5 text-muted-foreground"
                }
              >
                {isCompleted ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
                ) : null}
                <span>{label}</span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {!mfaChallengeId ? (
        <>
          <div className="flex justify-center gap-2">
            <Button
              type="button"
              variant={mode === "signin" ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setMode("signin");
                setError(null);
              }}
            >
              Sign In
            </Button>
            <Button
              type="button"
              variant={mode === "register" ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
            >
              Create Sync Account
            </Button>
          </div>

          {mode === "register" && (
            <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <label className="flex items-center gap-1.5 font-medium text-foreground">
                  <input
                    type="radio"
                    name="reg-token-kind"
                    checked={tokenKind === "invite"}
                    onChange={() => setTokenKind("invite")}
                  />
                  Invite Code
                </label>
                <label className="flex items-center gap-1.5 font-medium text-foreground">
                  <input
                    type="radio"
                    name="reg-token-kind"
                    checked={tokenKind === "bootstrap"}
                    onChange={() => setTokenKind("bootstrap")}
                  />
                  First-Owner Bootstrap Token
                </label>
              </div>
              <Input
                type="password"
                value={regToken}
                onChange={(e) => setRegToken(e.target.value)}
                placeholder={
                  tokenKind === "bootstrap"
                    ? "One-time bootstrap token from your Sync Server"
                    : "Invite code (leave blank if open signup)"
                }
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="sync-server-url">
              Sync Server URL
            </label>
            <Input
              id="sync-server-url"
              type="url"
              placeholder="https://sync.example.invalid"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              required
            />
          </div>

          {showHttpConfirm && (
            <label className="flex items-start gap-2 rounded-md border border-border bg-muted/40 p-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={allowLocalHttp}
                onChange={(e) => setAllowLocalHttp(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Allow plain <code>http://</code> for this local, LAN, or Tailscale/NetBird mesh host
              </span>
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="sync-username">
                Username
              </label>
              <Input
                id="sync-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="alice"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="sync-device">
                Device Name
              </label>
              <Input
                id="sync-device"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Main Rig"
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="sync-password">
              Password {mode === "register" ? "(min 12 characters)" : ""}
            </label>
            <Input
              id="sync-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              required
            />
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-foreground">
            Enter your 6-digit authenticator code or a single-use backup code. Do not paste your{" "}
            <code className="font-mono text-xs">VALD-...</code> Sync Recovery Key here — that comes
            in Step 3.
          </p>
          <Input
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
            placeholder="123456 or XXXXX-XXXXX"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            required
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setMfaChallengeId(null);
              setMfaCode("");
              setError(null);
            }}
          >
            Back to Sign In
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      <div className="flex justify-center pt-1">
        <Button type="submit" disabled={busy}>
          {busy
            ? "Working…"
            : mfaChallengeId
              ? "Verify 2FA Code"
              : mode === "register"
                ? "Create Sync Account"
                : "Sign In"}
        </Button>
      </div>
    </form>
  );
}
