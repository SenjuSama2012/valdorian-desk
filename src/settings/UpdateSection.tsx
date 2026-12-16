import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { ConfirmDialog } from "../ConfirmDialog";
import { ChatMessageBody } from "../conclave/ChatMessageBody";
import {
  useDesk,
  type UpdateChannel,
  type UpdateOffer,
  type UpdateProgressPayload,
  type UpdateStatusInfo,
} from "../desk";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";
import {
  RELEASE_HIGHLIGHTS,
  findPreviousCatalogHighlight,
  findReleaseHighlight,
  formatReleaseHighlightMarkdown,
  normalizeVersionTag,
  trackInstalledVersion,
} from "./releaseHighlights";

const DEFAULT_UPDATE_URL =
  "https://github.com/SenjuSama2012/valdorian-desk/releases/latest/download/latest.json";
const UPDATE_URL_KEY = "desk-update-url";

function isStalePlaceholderUpdateUrl(value: string): boolean {
  if (value === "http://localhost:3000/updates/latest.json") {
    return true;
  }
  try {
    const parsed = new URL(value);
    const segments = parsed.pathname.split("/").filter((part) => part.length > 0);
    return (
      parsed.hostname.toLowerCase() === "github.com" &&
      segments[0] === "valdorian-desk" &&
      segments[1] === "valdorian-desk"
    );
  } catch {
    return false;
  }
}

function readSavedUpdateUrl(): string | null {
  try {
    const stored = localStorage.getItem(UPDATE_URL_KEY);
    const trimmed = stored?.trim() ?? "";
    if (trimmed.length > 0 && !isStalePlaceholderUpdateUrl(trimmed)) {
      return trimmed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function updateFailure(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const lower = text.toLowerCase();
  if (
    text.trim().length === 0 ||
    lower.includes("invoke") ||
    lower.includes("plugin") ||
    lower.includes("connection") ||
    lower.includes("refused") ||
    lower.includes("network") ||
    lower.includes("fetch") ||
    lower.includes("os error") ||
    lower.includes("timed out")
  ) {
    return "Could not reach the update server.";
  }
  return sanitizeDiagnosticsText(text);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type UpdateStatus =
  | { kind: "up-to-date"; message: string }
  | { kind: "error"; message: string };

type UpdateSectionProps = {
  onUpdateInfoChange?: (info: UpdateStatusInfo) => void;
};

export function UpdateSection({ onUpdateInfoChange }: UpdateSectionProps = {}) {
  const desk = useDesk();
  const [savedUrl, setSavedUrl] = useState<string | null>(readSavedUpdateUrl);
  const [info, setInfo] = useState<UpdateStatusInfo | null>(null);
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [offer, setOffer] = useState<UpdateOffer | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UpdateProgressPayload | null>(null);
  const [confirmRollback, setConfirmRollback] = useState(false);
  const [busy, setBusy] = useState<"check" | "install" | "rollback" | "channel" | null>(null);
  const [previousVersion, setPreviousVersion] = useState<string | null>(null);
  const [showEarlier, setShowEarlier] = useState(false);
  const effectiveDefault = info?.default_url.trim() || DEFAULT_UPDATE_URL;
  const url = savedUrl ?? effectiveDefault;
  const activeChannel: UpdateChannel = info?.channel ?? "stable";
  const showNightlyBadge = info !== null && (info.channel === "nightly" || info.is_prerelease);
  const hasCustomUrlOverride = savedUrl !== null && savedUrl !== effectiveDefault;
  const hasEnvUrlOverride = info?.env_url_override === true;

  const dismissOffer = useCallback(() => {
    if (busy !== "install") {
      setOffer(null);
    }
  }, [busy]);

  useDismissLayer(
    "update-offer-dialog",
    DISMISS_PRIORITY.blockingModal,
    offer !== null,
    dismissOffer,
  );

  useEffect(() => {
    let cancelled = false;
    void desk
      .updateStatus()
      .then((next) => {
        if (!cancelled) {
          setInfo(next);
          setPreviousVersion(trackInstalledVersion(next.version));
          onUpdateInfoChange?.(next);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [desk, onUpdateInfoChange]);

  useEffect(() => {
    if (!offer) {
      return;
    }
    return desk.subscribe("update-progress", (payload) => {
      setProgress(payload);
    });
  }, [desk, offer]);

  function storeUrl(next: string) {
    setSavedUrl(next);
    try {
      localStorage.setItem(UPDATE_URL_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }

  function resetUrl() {
    setSavedUrl(null);
    try {
      localStorage.removeItem(UPDATE_URL_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  async function switchChannel(nextChannel: UpdateChannel) {
    if (nextChannel === activeChannel && info !== null) {
      return;
    }
    setBusy("channel");
    setStatus(null);
    setOffer(null);
    setInstallError(null);
    setProgress(null);
    try {
      const updated = await desk.setUpdateChannel(nextChannel);
      setInfo(updated);
      onUpdateInfoChange?.(updated);
    } catch (err: unknown) {
      setStatus({ kind: "error", message: updateFailure(err) });
    } finally {
      setBusy(null);
    }
  }

  async function look() {
    if (url.trim().length === 0) {
      setOffer(null);
      setInstallError(null);
      setProgress(null);
      setStatus({ kind: "error", message: "No update source set." });
      return;
    }
    setBusy("check");
    setStatus(null);
    setOffer(null);
    setInstallError(null);
    setProgress(null);
    try {
      const found = await desk.checkForUpdate(url);
      if (found === null) {
        setStatus({ kind: "up-to-date", message: "You're on the latest version." });
      } else {
        setOffer(found);
      }
    } catch (err: unknown) {
      setStatus({ kind: "error", message: updateFailure(err) });
    } finally {
      setBusy(null);
    }
  }

  async function install() {
    setBusy("install");
    setStatus(null);
    setInstallError(null);
    setProgress({ stage: "checking", downloaded: 0, total: null });
    try {
      await desk.installUpdate(url);
    } catch (err: unknown) {
      const msg = updateFailure(err);
      setInstallError(msg);
      setStatus({ kind: "error", message: msg });
      setProgress(null);
      setBusy(null);
    }
  }

  async function runRollback() {
    setConfirmRollback(false);
    setBusy("rollback");
    setStatus(null);
    try {
      await desk.rollbackUpdate();
    } catch (err: unknown) {
      setStatus({ kind: "error", message: updateFailure(err) });
      setBusy(null);
    }
  }

  const rawOfferNotes = offer?.notes?.trim() ?? "";
  const notes =
    rawOfferNotes.length > 0
      ? rawOfferNotes
      : formatReleaseHighlightMarkdown(findReleaseHighlight(offer?.version));
  const currentHighlight = findReleaseHighlight(info?.version);
  const previousHighlight = findPreviousCatalogHighlight(info?.version, previousVersion);
  const earlierHighlights = RELEASE_HIGHLIGHTS.filter((entry) => {
    const v = normalizeVersionTag(entry.version);
    return (
      v !== normalizeVersionTag(currentHighlight?.version) &&
      v !== normalizeVersionTag(previousHighlight?.version)
    );
  });

  return (
    <section className="settings-block space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2>Updates &amp; Rollback</h2>
        {info ? (
          <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
            v{info.version}
          </span>
        ) : null}
        {showNightlyBadge ? (
          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Nightly
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Signed releases automatically back up your current AppImage to{" "}
        <code className="font-mono">.AppImage.prev</code> before installing.
      </p>
      <div className="max-w-2xl space-y-3 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 text-xs">
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-muted-foreground">
            Release channel
          </span>
          <div
            role="radiogroup"
            aria-label="Release channel"
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={activeChannel === "stable"}
              disabled={busy !== null}
              onClick={() => void switchChannel("stable")}
              className={`rounded-[var(--desk-radius)] border px-3 py-2 text-left transition-colors ${
                activeChannel === "stable"
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              }`}
            >
              <div className="font-medium text-foreground">Stable (Recommended)</div>
              <div className="text-[11px] text-muted-foreground">
                Verified milestone releases.
              </div>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={activeChannel === "nightly"}
              disabled={busy !== null}
              onClick={() => void switchChannel("nightly")}
              className={`rounded-[var(--desk-radius)] border px-3 py-2 text-left transition-colors ${
                activeChannel === "nightly"
                  ? "border-amber-500/60 bg-amber-500/10 text-foreground"
                  : "border-border bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              }`}
            >
              <div className="font-medium text-foreground">Nightly (Early Access)</div>
              <div className="text-[11px] text-muted-foreground">
                Daily builds from main with early features.
              </div>
            </button>
          </div>
        </div>
        <label className="block space-y-1">
          <span className="block text-[11px] text-muted-foreground">Release manifest URL</span>
          <input
            value={url}
            aria-label="Update address"
            placeholder="No update source set"
            onChange={(event) => storeUrl(event.currentTarget.value)}
            className="w-full rounded border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus:border-primary"
          />
        </label>
        {hasCustomUrlOverride || hasEnvUrlOverride ? (
          <p
            role="status"
            className="rounded-[var(--desk-radius)] border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200"
          >
            {hasCustomUrlOverride
              ? "A custom saved URL is overriding the selected channel's default manifest. Click Reset to use the channel default."
              : "VALDORIAN_UPDATE_URL is set in your environment and overrides the selected channel's default manifest."}
          </p>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            A saved address or <code className="font-mono">VALDORIAN_UPDATE_URL</code> overrides the channel default.
          </p>
        )}
        {url.trim().length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            No update source set. Enter a release manifest URL to check for updates.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void look()}
            disabled={busy !== null}
          >
            {busy === "check" ? "Checking…" : "Check for Updates"}
          </Button>
          {info?.rollback_available ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmRollback(true)}
              disabled={busy !== null}
            >
              {busy === "rollback" ? "Rolling back…" : "Roll back to previous version"}
            </Button>
          ) : null}
          {url !== effectiveDefault ? (
            <Button type="button" variant="ghost" size="sm" onClick={resetUrl}>
              Reset
            </Button>
          ) : null}
        </div>
        {info?.appimage_path ? (
          <p className="text-[11px] text-muted-foreground">
            Installed AppImage: <code className="font-mono">{info.appimage_path}</code>
          </p>
        ) : null}
        {status?.kind === "up-to-date" ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-[var(--desk-radius)] border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-300"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{status.message}</span>
          </div>
        ) : status?.kind === "error" ? (
          <p
            role="alert"
            className="rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {status.message}
          </p>
        ) : null}
      </div>

      {currentHighlight || previousHighlight ? (
        <div className="max-w-4xl space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-card p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              What&apos;s in This Version
            </h3>
            {earlierHighlights.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowEarlier((open) => !open)}
              >
                {showEarlier ? "Hide earlier releases" : `Earlier releases (${earlierHighlights.length})`}
              </Button>
            ) : null}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {currentHighlight ? (
              <div className="space-y-1.5 rounded-[var(--desk-radius)] border border-primary/30 bg-primary/5 p-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[11px] font-medium text-primary">
                    Current · v{currentHighlight.version}
                  </span>
                </div>
                <p className="font-medium text-foreground">{currentHighlight.headline}</p>
                <p className="text-muted-foreground">{currentHighlight.summary}</p>
                <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-foreground/90">
                  {currentHighlight.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {previousHighlight ? (
              <div className="space-y-1.5 rounded-[var(--desk-radius)] border border-border/70 bg-background/60 p-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                    Previous · v{previousHighlight.version}
                  </span>
                </div>
                <p className="font-medium text-foreground">{previousHighlight.headline}</p>
                <p className="text-muted-foreground">{previousHighlight.summary}</p>
                <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-muted-foreground">
                  {previousHighlight.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
          {showEarlier && earlierHighlights.length > 0 ? (
            <div className="space-y-2 border-t border-border/60 pt-2.5">
              {earlierHighlights.map((entry) => (
                <div
                  key={entry.version}
                  className="space-y-1 rounded-[var(--desk-radius)] border border-border/50 bg-background/40 p-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-medium text-muted-foreground">
                      v{entry.version}
                    </span>
                    <span className="font-medium text-foreground">{entry.headline}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{entry.summary}</p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {offer && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
              onClick={() => busy !== "install" && setOffer(null)}
            >
              <div
                className="flex max-h-[85vh] w-full max-w-lg flex-col gap-4 rounded-[var(--desk-radius)] border border-border bg-card p-5 text-foreground shadow-2xl"
                role="dialog"
                aria-modal="true"
                aria-labelledby="update-dialog-title"
                onClick={(event) => event.stopPropagation()}
              >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {offer.is_downgrade ? (
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      {offer.channel === "stable"
                        ? "Switch to Stable (Downgrade)"
                        : "Switch to Nightly (Older Build)"}
                    </span>
                  ) : (
                    <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                      {offer.channel === "nightly" ? "Nightly update available" : "Update available"}
                    </span>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">
                    v{info?.version ?? "current"} → v{offer.version}
                  </span>
                </div>
                <h3 id="update-dialog-title" className="text-base font-semibold tracking-tight">
                  Valdorian Desk v{offer.version}
                </h3>
                {offer.is_downgrade ? (
                  <p className="rounded-[var(--desk-radius)] border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                    Switching to an older version will back up your current AppImage to{" "}
                    <code className="font-mono">.AppImage.prev</code> before installing so you can
                    roll back anytime.
                  </p>
                ) : null}
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setOffer(null)}
                disabled={busy === "install"}
                aria-label="Close update dialog"
              >
                ✕
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto rounded-[var(--desk-radius)] border border-border/70 bg-background/60 p-4 text-sm leading-relaxed text-foreground">
              {notes.length > 0 ? (
                <ChatMessageBody content={notes} />
              ) : (
                <p className="text-xs text-muted-foreground">No release notes provided.</p>
              )}
            </div>

            {busy === "install" && progress ? (
              <div className="space-y-1.5 rounded-[var(--desk-radius)] border border-border bg-muted/40 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    {progress.stage === "backup"
                      ? "Backing up current AppImage…"
                      : progress.stage === "downloading"
                        ? "Downloading signed AppImage…"
                        : progress.stage === "installing"
                          ? "Verifying signature & restarting…"
                          : "Preparing update…"}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {progress.stage === "downloading" && progress.total && progress.total > 0
                      ? `${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)} (${Math.min(100, Math.round((progress.downloaded / progress.total) * 100))}%)`
                      : progress.stage === "downloading" && progress.downloaded > 0
                        ? formatBytes(progress.downloaded)
                        : ""}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-150"
                    style={{
                      transform: `scaleX(${
                        progress.stage === "installing"
                          ? 1
                          : progress.stage === "downloading" && progress.total && progress.total > 0
                            ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100)) / 100
                            : 0.2
                      })`,
                    }}
                  />
                </div>
              </div>
            ) : null}

            {installError ? (
              <div
                role="alert"
                className="rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {installError}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
              <p className="text-[11px] text-muted-foreground">
                Automatically backs up your current AppImage to{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                  .AppImage.prev
                </code>
                .
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setOffer(null)}
                  disabled={busy === "install"}
                >
                  Not now
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void install()}
                  disabled={busy === "install"}
                >
                  {busy === "install" ? "Installing…" : "Backup & Install"}
                </Button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )
        : null}

      {confirmRollback ? (
        <ConfirmDialog
          title="Roll back to previous version?"
          body="This restores your saved .AppImage.prev backup and restarts Valdorian Desk."
          confirmLabel="Roll back & restart"
          onCancel={() => setConfirmRollback(false)}
          onConfirm={() => void runRollback()}
        />
      ) : null}
    </section>
  );
}
