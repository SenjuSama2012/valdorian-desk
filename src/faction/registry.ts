import type { ComponentType } from "react";
import type { CoatSeat } from "@/coats";
import type { FactionPaintId, PaintId } from "@/look";
import { custodesManifest } from "./packs/custodes";
import { necronsManifest } from "./packs/necrons";
import { sororitasManifest } from "./packs/sororitas";
import { darkAngelsManifest } from "./packs/darkAngels";

export type FactionSubFaction = {
  readonly id: string;
  readonly label: string;
  readonly gist: string;
  readonly swatch: string;
};

export type FactionGeometryProfile = {
  readonly radius: string;
  readonly bookmarkShape: "forked-pennant" | "gauss-conduit" | "lancet-ribbon" | "hooded-tabard";
  readonly sealShape: "wax-medallion" | "hex-engram" | "reliquary-shield" | "octagonal-oath";
  readonly motionProfile: "ceremonial" | "phase-snap" | "liturgical" | "vigilant";
};

export type FactionSkinManifest = {
  readonly id: FactionPaintId;
  readonly label: string;
  readonly subFactionTitle: string;
  readonly subFactionDescription: string;
  readonly defaultSubFaction: string;
  readonly subFactions: readonly [
    FactionSubFaction,
    FactionSubFaction,
    FactionSubFaction,
    FactionSubFaction,
  ];
  readonly geometry: FactionGeometryProfile;
  readonly Crest: ComponentType<{ className?: string }>;
  readonly MastheadOrnament: ComponentType<{ side: "left" | "right"; className?: string }>;
  readonly Divider: ComponentType<{ className?: string }>;
  readonly Corners: ComponentType;
  readonly Watermark: ComponentType<{ roomId?: string; className?: string }>;
  readonly roomIcons: Record<CoatSeat, ComponentType<{ className?: string }>>;
};

export const FACTION_SKIN_MANIFESTS: ReadonlyMap<FactionPaintId, FactionSkinManifest> = new Map<
  FactionPaintId,
  FactionSkinManifest
>([
  ["custodes", custodesManifest],
  ["necrons", necronsManifest],
  ["sororitas", sororitasManifest],
  ["dark-angels", darkAngelsManifest],
]);

export function getFactionManifest(paint: PaintId): FactionSkinManifest | null {
  switch (paint) {
    case "custodes":
    case "necrons":
    case "sororitas":
    case "dark-angels":
      return FACTION_SKIN_MANIFESTS.get(paint) ?? null;
    default:
      return null;
  }
}

export function hasFactionSkin(paint: PaintId): boolean {
  return getFactionManifest(paint) !== null;
}

export function resolveSubFaction(paint: PaintId, saved?: string | null): string | null {
  const manifest = getFactionManifest(paint);
  if (!manifest) {
    return null;
  }
  if (typeof saved === "string" && manifest.subFactions.some((sf) => sf.id === saved)) {
    return saved;
  }
  return manifest.defaultSubFaction;
}
