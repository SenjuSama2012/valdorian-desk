import rawManifest from "@/assets/manifest.json";

export interface VisualAssetEntry {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly license: string;
}

export interface FrameAssetEntry extends VisualAssetEntry {
  readonly sliceInsetPx: number;
}

export interface BackdropAssetEntry {
  readonly path: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
}

export interface AssetManifest {
  readonly schemaVersion: 1;
  readonly maxTotalAssetBytes: 12582912;
  readonly frames: Readonly<Record<string, FrameAssetEntry>>;
  readonly surfaces: Readonly<Record<string, VisualAssetEntry>>;
  readonly patina: Readonly<Record<string, VisualAssetEntry>>;
  readonly crests: Readonly<Record<string, VisualAssetEntry>>;
  readonly props: Readonly<Record<string, VisualAssetEntry>>;
  readonly backdrops: Readonly<Record<string, BackdropAssetEntry>>;
}

export const ASSET_MANIFEST = rawManifest;

function lookupEntry<T>(record: Readonly<Record<string, T>>, key: string): T | null {
  if (!key || !Object.prototype.hasOwnProperty.call(record, key)) {
    return null;
  }
  return record[key] ?? null;
}

/**
 * Resolves a manifest-relative asset path under `public/assets/` with fail-closed
 * traversal/percent-encoding guards. Works in Vite dev, Vite prod, Tauri, and Bun tests.
 */
export function assetUrl(relPath: string): string {
  if (
    !relPath ||
    relPath.includes("..") ||
    relPath.includes("\\") ||
    relPath.includes(":") ||
    relPath.includes("%") ||
    relPath.includes("\0")
  ) {
    return "";
  }
  const cleanRel = relPath.replace(/^\/+/, "");
  if (!cleanRel) {
    return "";
  }
  const envBase =
    typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : "/";
  const cleanBase = envBase.endsWith("/") ? envBase : `${envBase}/`;
  return `${cleanBase}assets/${cleanRel}`;
}

export function getFrameEntry(frameId: string): FrameAssetEntry | null {
  const frames: Readonly<Record<string, FrameAssetEntry>> = ASSET_MANIFEST.frames;
  return lookupEntry(frames, frameId);
}

export function getSurfaceEntry(surfaceId: string): VisualAssetEntry | null {
  const surfaces: Readonly<Record<string, VisualAssetEntry>> = ASSET_MANIFEST.surfaces;
  return lookupEntry(surfaces, surfaceId);
}

export function getPatinaEntry(patinaId: string): VisualAssetEntry | null {
  const patina: Readonly<Record<string, VisualAssetEntry>> = ASSET_MANIFEST.patina;
  return lookupEntry(patina, patinaId);
}

export function getCrestEntry(crestId: string): VisualAssetEntry | null {
  const crests: Readonly<Record<string, VisualAssetEntry>> = ASSET_MANIFEST.crests;
  return lookupEntry(crests, crestId);
}

export function getPropEntry(propId: string): VisualAssetEntry | null {
  const props: Readonly<Record<string, VisualAssetEntry>> = ASSET_MANIFEST.props;
  return lookupEntry(props, propId);
}

export function getBackdropEntry(backdropId: string): BackdropAssetEntry | null {
  const backdrops: Readonly<Record<string, BackdropAssetEntry>> = ASSET_MANIFEST.backdrops;
  return lookupEntry(backdrops, backdropId);
}

export function listSurfaceEntries(): readonly { id: string; entry: VisualAssetEntry }[] {
  const surfaces: Readonly<Record<string, VisualAssetEntry>> = ASSET_MANIFEST.surfaces;
  const out: { id: string; entry: VisualAssetEntry }[] = [];
  for (const id of Object.keys(surfaces)) {
    const entry = lookupEntry(surfaces, id);
    if (entry !== null) {
      out.push({ id, entry });
    }
  }
  return out;
}
