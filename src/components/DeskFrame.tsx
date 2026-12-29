import { useState, type CSSProperties, type ReactNode } from "react";
import { CoatPatinaOverlay, type PatinaMaterial } from "@/components/CoatPatinaOverlay";
import { assetUrl, getFrameEntry, getSurfaceEntry } from "@/lib/assetManifest";
import { useLook } from "@/look";

export type DeskFrameVariant = "panel" | "folio" | "card" | "compact" | "minimal";

export interface DeskFrameProps {
  frameId?: string;
  surfaceId?: string;
  patinaMaterial?: PatinaMaterial;
  frameMode?: "minimal" | "heirloom";
  patinaLevel?: number;
  variant?: DeskFrameVariant;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

const BORDER_WIDTH_BY_VARIANT: Readonly<Record<DeskFrameVariant, number>> = {
  panel: 18,
  folio: 22,
  card: 12,
  compact: 10,
  minimal: 1,
};

/**
 * Manifest-driven 9-slice border plate and seamless surface wrapper.
 * Supports draft `frameMode` and `patinaLevel` overrides for ThemesRoom Live Preview Stage,
 * collapses cleanly to a 1px hairline in Minimal/Compat modes, and degrades gracefully on image error.
 */
export function DeskFrame({
  frameId = "heirloom-walnut",
  surfaceId,
  patinaMaterial = "none",
  frameMode,
  patinaLevel,
  variant = "panel",
  className = "",
  style,
  children,
}: DeskFrameProps) {
  const { resolvedFrameMode, resolvedPatina, perfCompat } = useLook();
  const [brokenFrameUrl, setBrokenFrameUrl] = useState<string | null>(null);

  const effectiveMode = frameMode ?? resolvedFrameMode;
  const effectivePatina = patinaLevel ?? resolvedPatina;
  const isMinimal = variant === "minimal" || effectiveMode === "minimal" || perfCompat;

  const frameEntry = isMinimal ? null : getFrameEntry(frameId);
  const frameUrl = frameEntry ? assetUrl(frameEntry.path) : "";
  const hasValidFrame = frameEntry !== null && frameUrl.length > 0 && brokenFrameUrl !== frameUrl;

  const surfaceEntry =
    !isMinimal && surfaceId && surfaceId !== "clean-matte" ? getSurfaceEntry(surfaceId) : null;
  const surfaceUrl = surfaceEntry ? assetUrl(surfaceEntry.path) : "";

  const borderWidth = BORDER_WIDTH_BY_VARIANT[variant];

  const containerStyle: CSSProperties = hasValidFrame
    ? {
        position: "relative",
        borderStyle: "solid",
        borderWidth: `${borderWidth}px`,
        borderColor: "transparent",
        borderImageSource: `url("${frameUrl}")`,
        borderImageSlice: frameEntry.sliceInsetPx,
        borderImageRepeat: "stretch",
        borderRadius: "2px",
        backgroundColor: "var(--desk-surface)",
        color: "var(--desk-ink)",
        boxShadow:
          "0 14px 36px oklch(0 0 0 / 0.28), inset 0 0 24px oklch(0 0 0 / 0.14)",
        ...style,
      }
    : {
        position: "relative",
        border: "1px solid var(--desk-border)",
        borderRadius: variant === "minimal" ? "var(--desk-radius)" : "var(--desk-radius-frame, var(--desk-radius))",
        backgroundColor: "var(--desk-surface)",
        color: "var(--desk-ink)",
        ...style,
      };

  return (
    <div
      className={className}
      style={containerStyle}
      data-frame-variant={variant}
      data-frame-mode={isMinimal ? "minimal" : "heirloom"}
    >
      {/* Hidden preloader detects decode/load failure for graceful CSS border fallback */}
      {frameUrl && !isMinimal && brokenFrameUrl !== frameUrl ? (
        <img
          src={frameUrl}
          alt=""
          aria-hidden="true"
          className="pointer-events-none hidden"
          onError={() => setBrokenFrameUrl(frameUrl)}
        />
      ) : null}
      {surfaceUrl ? (
        <div
          aria-hidden="true"
          className="desk-paper-surface pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `url("${surfaceUrl}")`,
            backgroundRepeat: "repeat",
            backgroundSize: "384px 384px",
            opacity: 0.24,
          }}
        />
      ) : null}
      <CoatPatinaOverlay
        material={patinaMaterial}
        patinaLevel={effectivePatina}
        frameModeOverride={isMinimal ? "minimal" : "heirloom"}
        opacityScale={variant === "folio" ? 0.5 : 0.72}
      />
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
