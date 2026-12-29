import { assetUrl, getPatinaEntry } from "@/lib/assetManifest";
import { useLook } from "@/look";

export type PatinaMaterial = "wood" | "bronze" | "marble" | "vellum" | "none";

export interface CoatPatinaOverlayProps {
  material: PatinaMaterial;
  patinaLevel: number;
  opacityScale?: number;
  className?: string;
  frameModeOverride?: "minimal" | "heirloom";
}

function patinaOpacity(level: number): number {
  if (level <= 1) return 0;
  if (level === 2) return 0.14;
  if (level === 3) return 0.22;
  if (level === 4) return 0.28;
  return 0.34;
}

/**
 * Shared diegetic patina wear overlay backed by seamless local `.webp` tiles.
 * Returns null in Minimal mode, Low-FX compat mode, patina <= 1, or material === "none".
 */
export function CoatPatinaOverlay({
  material,
  patinaLevel,
  opacityScale = 1,
  className = "desk-patina-overlay pointer-events-none absolute inset-0",
  frameModeOverride,
}: CoatPatinaOverlayProps) {
  const { resolvedFrameMode, perfCompat } = useLook();
  const effectiveMode = frameModeOverride ?? resolvedFrameMode;
  if (effectiveMode === "minimal" || perfCompat || material === "none" || patinaLevel <= 1) {
    return null;
  }
  const tier = patinaLevel >= 4 ? "l5" : "l3";
  const entry = getPatinaEntry(`${material}-${tier}`);
  if (!entry) {
    return null;
  }
  const url = assetUrl(entry.path);
  if (!url) {
    return null;
  }
  const opacity = Math.min(0.45, Math.max(0, patinaOpacity(patinaLevel) * opacityScale));
  if (opacity <= 0) {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      className={className}
      style={{
        backgroundImage: `url("${url}")`,
        backgroundRepeat: "repeat",
        backgroundSize: "384px 384px",
        opacity,
      }}
    />
  );
}
