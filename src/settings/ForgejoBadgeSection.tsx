import { useEffect, useState } from "react";
import { CheckCircle2, GitBranch, Trash2 } from "lucide-react";
import { errorMessage, useDesk, type ForgejoBadgeConfigView } from "../desk";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";

export function ForgejoBadgeSection() {
  const desk = useDesk();
  const [config, setConfig] = useState<ForgejoBadgeConfigView | null>(null);
  const [loading, setLoading] = useState(true);
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [allowLocalHttp, setAllowLocalHttp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void desk
      .getForgejoBadgeConfig()
      .then((res) => {
        if (cancelled) {
          return;
        }
        setConfig(res);
        setBaseUrl(res.base_url ?? "");
        setAllowLocalHttp(res.allow_local_http);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk]);

  async function handleSave() {
    const trimmedUrl = baseUrl.trim();
    const trimmedToken = token.trim();
    if (!trimmedUrl) {
      setError("Enter a Forgejo base URL.");
      return;
    }
    if (!trimmedToken) {
      setError("Paste a Forgejo personal access token.");
      return;
    }

    setBusy(true);
    setError(null);
    setNote(null);
    setConfirmClear(false);
    try {
      const saved = await desk.setForgejoBadgeConfig(trimmedUrl, trimmedToken, allowLocalHttp);
      setConfig(saved);
      setBaseUrl(saved.base_url ?? trimmedUrl);
      setAllowLocalHttp(saved.allow_local_http);
      setToken("");
      setNote("Forgejo badge configuration saved. The token is stored locally and hidden.");
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    setBusy(true);
    setError(null);
    setNote(null);
    setConfirmClear(false);
    try {
      await desk.clearForgejoBadgeConfig();
      setConfig({ configured: false, base_url: null, allow_local_http: false });
      setBaseUrl("");
      setToken("");
      setAllowLocalHttp(false);
      setNote("Forgejo badge configuration cleared.");
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  const isConfigured = config?.configured === true;

  return (
    <div className="space-y-3 rounded border border-border/80 bg-background/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <GitBranch size={13} className="text-primary" aria-hidden="true" />
            Forgejo Card Badges
          </div>
          <p className="text-[11px] text-muted-foreground">
            Connect a Forgejo instance to display live issue and pull request status badges on
            linked board cards. Tokens are saved locally with owner-only permissions and never shown
            again.
          </p>
        </div>
        {isConfigured ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 size={11} aria-hidden="true" />
              <span className="truncate">
                Configured{config?.base_url ? ` · ${config.base_url}` : ""}
              </span>
            </span>
            {confirmClear ? (
              <span className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleClear()}
                  className="inline-flex items-center gap-1 rounded border border-destructive bg-destructive px-2 py-0.5 text-[10px] font-medium text-destructive-foreground hover:opacity-90 disabled:opacity-50"
                >
                  Confirm?
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmClear(false)}
                  className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive hover:bg-destructive/20 disabled:opacity-50"
              >
                <Trash2 size={10} aria-hidden="true" />
                Clear
              </button>
            )}
          </div>
        ) : null}
      </div>

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-foreground">Forgejo Base URL</span>
            <input
              type="text"
              inputMode="url"
              value={baseUrl}
              disabled={busy || loading}
              placeholder="https://forgejo.example.com"
              onChange={(event) => setBaseUrl(event.currentTarget.value)}
              className="w-full rounded border border-border bg-card px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus:border-primary disabled:opacity-50"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-foreground">API Token</span>
            <input
              type="password"
              autoComplete="off"
              value={token}
              disabled={busy || loading}
              placeholder="Paste Forgejo personal access token"
              onChange={(event) => setToken(event.currentTarget.value)}
              className="w-full rounded border border-border bg-card px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus:border-primary disabled:opacity-50"
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-[11px] text-foreground">
          <input
            type="checkbox"
            checked={allowLocalHttp}
            disabled={busy || loading}
            onChange={(event) => setAllowLocalHttp(event.currentTarget.checked)}
            className="h-3.5 w-3.5 rounded border-border accent-primary"
          />
          <span>
            Allow local/mesh HTTP (<code className="font-mono text-[10px]">allow_local_http</code>)
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={busy || loading || !baseUrl.trim() || !token.trim()}
            className="rounded border border-primary bg-primary/15 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-primary/25 disabled:opacity-50"
          >
            {busy ? "Saving..." : "Save Configuration"}
          </button>
          {isConfigured && !token.trim() ? (
            <span className="text-[10px] text-muted-foreground">
              Enter a token to update or rotate saved credentials.
            </span>
          ) : null}
        </div>
      </form>

      {note ? (
        <p
          role="status"
          className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300"
        >
          {note}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
