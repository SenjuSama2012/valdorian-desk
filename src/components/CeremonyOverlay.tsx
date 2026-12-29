import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getFactionManifest } from "@/faction/registry";
import { getDailyFactionEpigraph } from "@/faction/epigraphs";
import { assetUrl, getCrestEntry, getPropEntry } from "@/lib/assetManifest";
import { useLook } from "@/look";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";

export type CeremonyKind = "boot" | "lock" | "unlock" | "close";

export interface CeremonyOverlayProps {
  kind: CeremonyKind;
  onComplete: () => void;
  onCancel?: () => void;
}

const DURATION_MS: Readonly<Record<CeremonyKind, number>> = {
  boot: 820,
  lock: 520,
  unlock: 520,
  close: 240,
};

/**
 * Full-viewport portaled compositor-only transition ceremony (Boot, Lock/Unlock, User-Initiated Quit).
 * Zero workspace titles/cards/notes rendered inside the overlay at any time.
 * Outer node holds `position: fixed; inset: 0; z-[70]` separately from inner surface styling.
 */
export function CeremonyOverlay({ kind, onComplete, onCancel }: CeremonyOverlayProps) {
  const { paint } = useLook();
  const [imgFailed, setImgFailed] = useState(false);
  const onCompleteRef = useRef(onComplete);
  const onCancelRef = useRef(onCancel);
  onCompleteRef.current = onComplete;
  onCancelRef.current = onCancel;

  const activePaint = paint === "quiet" ? "neutral" : paint;
  const manifest = getFactionManifest(activePaint);

  const crestUrl = (() => {
    if (manifest) {
      const c = getCrestEntry(manifest.crestAssetId);
      return c ? assetUrl(c.path) : "";
    }
    const prop = getPropEntry("editorial-monogram");
    return prop ? assetUrl(prop.path) : "";
  })();

  // Register with lifted DismissStackProvider (`occludesWebview: true`, priority 700).
  const handleDismiss = useCallback(() => {
    if (kind === "close") {
      onCancelRef.current?.();
    } else {
      onCompleteRef.current();
    }
  }, [kind]);
  useDismissLayer(`ceremony-${kind}`, DISMISS_PRIORITY.ceremony, true, handleDismiss, {
    occludesWebview: true,
  });

  // Failsafe completion timer
  useEffect(() => {
    const ms = DURATION_MS[kind];
    const timer = window.setTimeout(() => {
      onCompleteRef.current();
    }, ms);
    return () => {
      window.clearTimeout(timer);
    };
  }, [kind]);

  // Capture-phase Escape handler during `close` veil so Radix bubble listeners never swallow quit-cancel.
  useEffect(() => {
    if (kind !== "close") {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancelRef.current?.();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [kind]);

  const veilClass =
    kind === "boot"
      ? "desk-ceremony-veil-boot"
      : kind === "close"
        ? "desk-ceremony-veil-close"
        : "desk-ceremony-veil-lock";

  const epigraph = manifest && kind === "boot" ? getDailyFactionEpigraph(activePaint) : null;

  const monogram = manifest
    ? manifest.label
        .split(/\s+/)
        .map((w) => w[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "VD";

  const overlay = (
    <div
      role="presentation"
      data-ceremony-kind={kind}
      onClick={handleDismiss}
      className={`desk-ceremony-overlay fixed inset-0 z-[70] flex items-center justify-center bg-background/95 text-foreground ${veilClass}`}
    >
      <div className="pointer-events-none flex max-w-md flex-col items-center gap-4 px-6 text-center">
        {crestUrl && !imgFailed ? (
          <img
            src={crestUrl}
            alt=""
            aria-hidden="true"
            onError={() => setImgFailed(true)}
            className="desk-ceremony-crest-anim h-20 w-20 rounded-full object-contain shadow-lg"
          />
        ) : (
          <span
            aria-hidden="true"
            className="desk-ceremony-crest-anim inline-flex h-20 w-20 items-center justify-center rounded-full border-2 border-[var(--desk-ornament,var(--desk-accent))] bg-card font-mono text-xl font-bold tracking-wider text-[var(--desk-ornament,var(--desk-accent))]"
          >
            {monogram}
          </span>
        )}
        <div
          aria-hidden="true"
          className="desk-ceremony-rule-anim h-[1px] w-40 bg-[var(--desk-ornament,var(--desk-accent))]"
        />
        {manifest ? (
          <div className="desk-ceremony-crest-anim space-y-1">
            <div className="faction-masthead text-sm font-semibold tracking-[0.18em] uppercase text-[var(--desk-ornament,var(--desk-accent))]">
              {manifest.label}
            </div>
            {epigraph ? (
              <p className="text-xs italic text-muted-foreground">{epigraph}</p>
            ) : null}
          </div>
        ) : (
          <div className="desk-ceremony-crest-anim text-xs font-medium tracking-[0.22em] uppercase text-muted-foreground">
            Valdorian Desk
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") {
    return overlay;
  }
  return createPortal(overlay, document.body);
}
