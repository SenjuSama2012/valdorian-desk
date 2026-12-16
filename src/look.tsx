import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { coatFor, type CoatSeat } from "./coats";
import {
  FACTION_SKIN_MANIFESTS,
  getFactionManifest,
  resolveSubFaction,
} from "./faction/registry";

export const quietPaintIds = [
  "quiet",
  "neutral",
  "study",
  "midnight",
  "emerald",
  "amber",
  "nordic-frost",
  "warm-linen",
  "obsidian-dusk",
  "sage-paper",
  "indigo-studio",
  "aurora-mist",
  "rose-quartz",
] as const;
export type QuietPaintId = (typeof quietPaintIds)[number];

export const standardPaints = [
  { id: "neutral", label: "Neutral", gist: "Clean balanced studio workspace." },
  { id: "study", label: "Study Warm", gist: "Warm rag paper and calm archival stone." },
  { id: "midnight", label: "Midnight Indigo", gist: "Cool nocturnal slate with subtle indigo glow." },
  { id: "emerald", label: "Emerald Dusk", gist: "Deep forest glass with crisp teal accents." },
  { id: "amber", label: "Obsidian Amber Velvet", gist: "Smoked obsidian bronze with warm velvet-amber glow." },
  { id: "nordic-frost", label: "Nordic Frost", gist: "Glacial mist gradient with crisp fjord cobalt." },
  { id: "warm-linen", label: "Warm Linen", gist: "Sun-washed cream linen with terracotta ink." },
  { id: "obsidian-dusk", label: "Obsidian Dusk", gist: "Deep charcoal horizon with twilight orchid bloom." },
  { id: "sage-paper", label: "Sage Paper", gist: "Botanical vellum gradient with quiet eucalyptus." },
  { id: "indigo-studio", label: "Indigo Studio", gist: "Atelier cobalt-indigo wash with luminous violet rim." },
  { id: "aurora-mist", label: "Aurora Mist", gist: "Northern sky teal-to-emerald ambient veil." },
  { id: "rose-quartz", label: "Rose Quartz", gist: "Mineral blush porcelain with deep garnet ink." },
] as const;

export const factionPaints = [
  {
    id: "custodes",
    label: "Adeptus Custodes",
    gist: "Flagship — Retributor gold, parchment, obsidian, and Mephiston crimson.",
    flagship: true,
    fullSkin: true,
    swatch: "#c89b3c",
  },
  {
    id: "sisters-of-silence",
    label: "Sisters of Silence",
    gist: "Somnus Citadel burnished bronze, storm-steel obsidian, and null-veil stillness.",
    flagship: false,
    fullSkin: true,
    swatch: "#b88a4a",
  },
  {
    id: "necrons",
    label: "Necrons",
    gist: "Living metal obsidian, octagonal chamfers, and blazing gauss emerald.",
    flagship: false,
    fullSkin: true,
    swatch: "#2bd97c",
  },
  {
    id: "sororitas",
    label: "Adeptus Sororitas",
    gist: "Cathedrum obsidian, gothic lancet frames, stained rose, and Leadbelcher tracery.",
    flagship: false,
    fullSkin: true,
    swatch: "#991115",
  },
  {
    id: "dark-angels",
    label: "Dark Angels",
    gist: "The Rock Caliban pine, carved ashlar stonework, and Deathwing bone vellum.",
    flagship: false,
    fullSkin: true,
    swatch: "#00401e",
  },
  {
    id: "iron-hands",
    label: "Iron Hands",
    gist: "Forged Medusa black-iron, gunmetal slate, and bionic emerald discipline.",
    flagship: false,
    fullSkin: true,
    swatch: "#34d399",
  },
  {
    id: "aeldari",
    label: "Aeldari",
    gist: "Webway obsidian, curved Craftworld wraithbone, and spiritstone cabochons.",
    flagship: false,
    fullSkin: true,
    swatch: "#3b82f6",
  },
  {
    id: "drukhari",
    label: "Drukhari",
    gist: "Commorragh obsidian spires, Kabal amethyst, and razor venom jade.",
    flagship: false,
    fullSkin: true,
    swatch: "#10b981",
  },
  {
    id: "black-templars",
    label: "Black Templars",
    gist: "Eternal Crusade obsidian plate, iron chains, vow parchment, and Maltese seals.",
    flagship: false,
    fullSkin: true,
    swatch: "#9e1b1b",
  },
  {
    id: "world-eaters",
    label: "World Eaters",
    gist: "Hammered battle-brass, warhost crimson iron, and pre-heresy bone.",
    flagship: false,
    fullSkin: true,
    swatch: "#dc2626",
  },
  {
    id: "mechanicus",
    label: "Adeptus Mechanicus",
    gist: "Mars forge-cathedral ochre, cog-tooth brass, and sacred cogitator optics.",
    flagship: false,
    fullSkin: true,
    swatch: "#b91c1c",
  },
  {
    id: "dark-mechanicum",
    label: "Dark Mechanicum",
    gist: "Schism hell-forge iron, oxidized warp copper, and scrapcode glow.",
    flagship: false,
    fullSkin: true,
    swatch: "#d97706",
  },
  {
    id: "blood-angels",
    label: "Blood Angels",
    gist: "Arx Angelicum sanguine velvet, Baalite marble, and Sanguinary gold.",
    flagship: false,
    fullSkin: true,
    swatch: "#991115",
  },
  {
    id: "thousand-sons",
    label: "Thousand Sons",
    gist: "Prospero lapis lazuli, arcane astrolabe brass, and astral turquoise.",
    flagship: false,
    fullSkin: true,
    swatch: "#0284c7",
  },
] as const satisfies ReadonlyArray<{
  id: FactionPaintId;
  label: string;
  gist: string;
  flagship: boolean;
  fullSkin: boolean;
  swatch: string;
}>;

export const skinOptions = [
  {
    id: "command-studio",
    label: "Command Studio",
    gist: "Rounded translucent surfaces, ambient glow, tight sans density.",
  },
  {
    id: "atelier",
    label: "Atelier",
    gist: "Editorial serif display headings, 1px hairlines, crisp 3px corners.",
  },
  {
    id: "monolith",
    label: "Monolith",
    gist: "Zero-radius architectural cells, monospace labels, high-contrast hover.",
  },
] as const;

export type SkinId = (typeof skinOptions)[number]["id"];

export type ShieldHostOption = {
  id: HostId;
  label: string;
  gist: string;
  swatch: string;
};

export type HostId = "shadowkeepers" | "aquilan-shield" | "solar-watch" | "dread-host";

export const shieldHostOptions = [
  {
    id: "shadowkeepers",
    label: "Shadowkeepers",
    gist: "Forged obsidian, Retributor gold, and Mephiston crimson seals.",
    swatch: "#991115",
  },
  {
    id: "aquilan-shield",
    label: "Aquilan Shield",
    gist: "Xereus violet-obsidian, champagne auramite, and royal violet seals.",
    swatch: "#6d4c9e",
  },
  {
    id: "solar-watch",
    label: "Solar Watch",
    gist: "Imperial marble-ivory, bright Auric sun-gold, and gilded cloth.",
    swatch: "#efeae0",
  },
  {
    id: "dread-host",
    label: "Dread Host",
    gist: "Volcanic obsidian, blazing molten brass-gold, and scorched ember-crimson seals.",
    swatch: "#4a1719",
  },
] as const satisfies ReadonlyArray<ShieldHostOption>;

export type FactionPaintId =
  | "custodes"
  | "sisters-of-silence"
  | "iron-hands"
  | "necrons"
  | "aeldari"
  | "drukhari"
  | "black-templars"
  | "world-eaters"
  | "mechanicus"
  | "dark-mechanicum"
  | "sororitas"
  | "dark-angels"
  | "blood-angels"
  | "thousand-sons";

export type PaintId = QuietPaintId | FactionPaintId;

export type PaletteId =
  | "retributor"
  | "dusk"
  | "black-gold"
  | "sisters-of-silence"
  | "iron-hands"
  | "necrons"
  | "aeldari"
  | "drukhari"
  | "black-templars"
  | "world-eaters"
  | "mechanicus"
  | "dark-mechanicum"
  | "sororitas"
  | "dark-angels"
  | "blood-angels"
  | "thousand-sons";

export const PAINT_STORAGE_KEY = "desk-paint";
export const SKIN_STORAGE_KEY = "desk-skin";
export const HOST_STORAGE_KEY = "desk-host";
export const SUBFACTION_STORAGE_KEY = "desk-subfactions";
export const EPIGRAPH_STORAGE_KEY = "desk-faction-epigraph";

export function isQuietPaint(paint: PaintId): paint is QuietPaintId {
  switch (paint) {
    case "quiet":
    case "neutral":
    case "study":
    case "midnight":
    case "emerald":
    case "amber":
    case "nordic-frost":
    case "warm-linen":
    case "obsidian-dusk":
    case "sage-paper":
    case "indigo-studio":
    case "aurora-mist":
    case "rose-quartz":
      return true;
    default:
      return false;
  }
}

export function isLivePaint(id: string): id is PaintId {
  switch (id) {
    case "quiet":
    case "neutral":
    case "study":
    case "midnight":
    case "emerald":
    case "amber":
    case "nordic-frost":
    case "warm-linen":
    case "obsidian-dusk":
    case "sage-paper":
    case "indigo-studio":
    case "aurora-mist":
    case "rose-quartz":
    case "custodes":
    case "sisters-of-silence":
    case "iron-hands":
    case "necrons":
    case "aeldari":
    case "drukhari":
    case "black-templars":
    case "world-eaters":
    case "mechanicus":
    case "dark-mechanicum":
    case "sororitas":
    case "dark-angels":
    case "blood-angels":
    case "thousand-sons":
      return true;
    default:
      return false;
  }
}

export function isSkinId(id: string): id is SkinId {
  return id === "command-studio" || id === "atelier" || id === "monolith";
}

export function isHostId(id: string): id is HostId {
  return (
    id === "shadowkeepers" ||
    id === "aquilan-shield" ||
    id === "solar-watch" ||
    id === "dread-host"
  );
}

export function normalizeStoredPaint(raw: string | null): PaintId {
  if (!raw || raw === "quiet") {
    return "neutral";
  }
  return isLivePaint(raw) ? raw : "neutral";
}

export function normalizeStoredSkin(raw: string | null): SkinId {
  return raw && isSkinId(raw) ? raw : "command-studio";
}

export function normalizeStoredHost(raw: string | null): HostId {
  return raw && isHostId(raw) ? raw : "shadowkeepers";
}

export function normalizeStoredShowEpigraph(raw: string | null): boolean {
  return raw === "false" ? false : true;
}

/**
 * Prototype-safe deserialization of `desk-subfactions` from localStorage.
 * Rejects arrays and non-plain objects, iterates own enumerable entries, requires string values,
 * and copies only allowlisted (factionId, subFactionId) entries matching FACTION_SKIN_MANIFESTS.
 * When `raw` is null (key absent), migrates valid legacy `desk-host` into `"custodes"`.
 */
export function parseStoredSubFactions(
  raw: string | null,
  legacyHostRaw?: string | null,
): Map<FactionPaintId, string> {
  const result = new Map<FactionPaintId, string>();
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        for (const [key, val] of Object.entries(parsed)) {
          if (typeof val !== "string") {
            continue;
          }
          for (const [manifestId, manifest] of FACTION_SKIN_MANIFESTS) {
            if (manifestId === key && manifest.subFactions.some((sf) => sf.id === val)) {
              result.set(manifestId, val);
              break;
            }
          }
        }
      }
    } catch {
      // ignore malformed JSON
    }
    return result;
  }
  if (typeof legacyHostRaw === "string" && isHostId(legacyHostRaw)) {
    result.set("custodes", legacyHostRaw);
  }
  return result;
}

function serializeSubFactions(map: ReadonlyMap<FactionPaintId, string>): string {
  const out: Record<string, string> = {};
  for (const [factionId, subId] of map) {
    const manifest = FACTION_SKIN_MANIFESTS.get(factionId);
    if (manifest && manifest.subFactions.some((sf) => sf.id === subId)) {
      out[factionId] = subId;
    }
  }
  return JSON.stringify(out);
}

type Look = {
  paint: PaintId;
  skin: SkinId;
  host: HostId;
  subFaction: string | null;
  showEpigraph: boolean;
  setPaint: (paint: PaintId) => void;
  setSkin: (skin: SkinId) => void;
  setHost: (host: HostId) => void;
  setSubFaction: (id: string) => void;
  setShowEpigraph: (show: boolean) => void;
};

const LookContext = createContext<Look | null>(null);

export function LookProvider({ children }: { children: ReactNode }) {
  const [paint, setPaintState] = useState<PaintId>(() => {
    try {
      return normalizeStoredPaint(localStorage.getItem(PAINT_STORAGE_KEY));
    } catch {
      return "neutral";
    }
  });
  const [skin, setSkinState] = useState<SkinId>(() => {
    try {
      return normalizeStoredSkin(localStorage.getItem(SKIN_STORAGE_KEY));
    } catch {
      return "command-studio";
    }
  });
  const [subFactions, setSubFactionsState] = useState<Map<FactionPaintId, string>>(() => {
    try {
      return parseStoredSubFactions(
        localStorage.getItem(SUBFACTION_STORAGE_KEY),
        localStorage.getItem(HOST_STORAGE_KEY),
      );
    } catch {
      return new Map<FactionPaintId, string>();
    }
  });
  const [showEpigraph, setShowEpigraphState] = useState<boolean>(() => {
    try {
      return normalizeStoredShowEpigraph(localStorage.getItem(EPIGRAPH_STORAGE_KEY));
    } catch {
      return true;
    }
  });

  const activePaint: PaintId = paint === "quiet" ? "neutral" : paint;
  const activeManifest = getFactionManifest(activePaint);
  const subFaction = activeManifest
    ? resolveSubFaction(activePaint, subFactions.get(activeManifest.id))
    : null;

  const savedCustodes = subFactions.get("custodes");
  const host: HostId =
    savedCustodes && isHostId(savedCustodes) ? savedCustodes : "shadowkeepers";

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-paint", activePaint);
    root.setAttribute("data-skin", skin);
    if (activeManifest && subFaction) {
      root.dataset.factionSkin = "true";
      root.dataset.subfaction = subFaction;
      if (activePaint === "custodes") {
        root.dataset.host = subFaction;
      } else {
        delete root.dataset.host;
      }
    } else {
      delete root.dataset.factionSkin;
      delete root.dataset.subfaction;
      delete root.dataset.host;
    }
  }, [activePaint, activeManifest, skin, subFaction]);

  function setPaint(next: PaintId) {
    const normalized = next === "quiet" ? "neutral" : next;
    setPaintState(normalized);
    try {
      localStorage.setItem(PAINT_STORAGE_KEY, normalized);
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  function setSkin(next: SkinId) {
    setSkinState(next);
    try {
      localStorage.setItem(SKIN_STORAGE_KEY, next);
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  function setSubFaction(id: string) {
    if (!activeManifest) {
      return;
    }
    if (!activeManifest.subFactions.some((sf) => sf.id === id)) {
      return;
    }
    const nextMap = new Map(subFactions);
    nextMap.set(activeManifest.id, id);
    setSubFactionsState(nextMap);
    try {
      localStorage.setItem(SUBFACTION_STORAGE_KEY, serializeSubFactions(nextMap));
      if (activeManifest.id === "custodes") {
        localStorage.setItem(HOST_STORAGE_KEY, id);
      }
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  function setHost(next: HostId) {
    if (!isHostId(next)) {
      return;
    }
    const nextMap = new Map(subFactions);
    nextMap.set("custodes", next);
    setSubFactionsState(nextMap);
    try {
      localStorage.setItem(SUBFACTION_STORAGE_KEY, serializeSubFactions(nextMap));
      localStorage.setItem(HOST_STORAGE_KEY, next);
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  function setShowEpigraph(next: boolean) {
    setShowEpigraphState(next);
    try {
      localStorage.setItem(EPIGRAPH_STORAGE_KEY, next ? "true" : "false");
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  return (
    <LookContext.Provider
      value={{
        paint,
        skin,
        host,
        subFaction,
        showEpigraph,
        setPaint,
        setSkin,
        setHost,
        setSubFaction,
        setShowEpigraph,
      }}
    >
      {children}
    </LookContext.Provider>
  );
}

export function useLook(): Look {
  const look = useContext(LookContext);
  if (!look) {
    throw new Error("Look is missing");
  }
  return look;
}

const quietWords = {
  memorandum: "A short memorandum",
  carrel: "A private carrel",
  scholium: "A brief scholium",
  titulus: "A short titulus",
  excerpt: "No excerpt yet",
  incipit: "No incipit yet",
} as const;

export type QuietSeat = keyof typeof quietWords;

export function quietLine(seat: QuietSeat, paint: PaintId, fallback: string): string {
  if (!isQuietPaint(paint)) {
    return fallback;
  }
  return quietWords[seat];
}

export function wornName(plain: string, seat: CoatSeat | null, paint: PaintId): string {
  if (isQuietPaint(paint) || seat === null) {
    return plain;
  }
  return coatFor(paint, seat);
}
