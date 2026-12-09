import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { coatFor, type CoatSeat } from "./coats";

export const quietPaintIds = ["quiet", "neutral", "study", "midnight", "emerald", "amber"] as const;
export type QuietPaintId = (typeof quietPaintIds)[number];

export const standardPaints = [
  { id: "neutral", label: "Neutral", gist: "Clean balanced workspace." },
  { id: "study", label: "Study Warm", gist: "Warm paper and calm stone." },
  { id: "midnight", label: "Midnight Indigo", gist: "Cool slate with subtle indigo glow." },
  { id: "emerald", label: "Emerald Dusk", gist: "Deep forest tint with teal accent." },
  { id: "amber", label: "Obsidian Amber", gist: "Warm bronze ink and amber accent." },
] as const;

export const factionPaints = [
  {
    id: "custodes",
    label: "Adeptus Custodes",
    gist: "Flagship — Retributor gold, parchment, obsidian, and Mephiston crimson.",
    flagship: true,
    swatch: "#c89b3c",
  },
  {
    id: "iron-hands",
    label: "Iron Hands",
    gist: "Forged Medusa steel, gunmetal slate, and cold iron discipline.",
    flagship: false,
    swatch: "#64748b",
  },
  {
    id: "necrons",
    label: "Necrons",
    gist: "Living metal obsidian accented with gauss emerald.",
    flagship: false,
    swatch: "#2bd97c",
  },
  {
    id: "aeldari",
    label: "Aeldari",
    gist: "Wraithbone ivory paired with Craftworld sapphire.",
    flagship: false,
    swatch: "#3b82f6",
  },
  {
    id: "drukhari",
    label: "Drukhari",
    gist: "Commorragh obsidian, Kabal amethyst, and venom highlights.",
    flagship: false,
    swatch: "#a855f7",
  },
  {
    id: "black-templars",
    label: "Black Templars",
    gist: "Crusade iron black, vow parchment, and heraldic red.",
    flagship: false,
    swatch: "#9e1b1b",
  },
  {
    id: "world-eaters",
    label: "World Eaters",
    gist: "Brass, warhost crimson, and pre-heresy ivory.",
    flagship: false,
    swatch: "#dc2626",
  },
  {
    id: "mechanicus",
    label: "Adeptus Mechanicus",
    gist: "Mars ochre parchment, forge crimson, and sacred cogs.",
    flagship: false,
    swatch: "#b91c1c",
  },
  {
    id: "dark-mechanicum",
    label: "Dark Mechanicum",
    gist: "Schism void, warp magenta, and scrapcode copper.",
    flagship: false,
    swatch: "#c026d3",
  },
] as const satisfies ReadonlyArray<{
  id: FactionPaintId;
  label: string;
  gist: string;
  flagship: boolean;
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
  | "iron-hands"
  | "necrons"
  | "aeldari"
  | "drukhari"
  | "black-templars"
  | "world-eaters"
  | "mechanicus"
  | "dark-mechanicum";

export type PaintId = QuietPaintId | FactionPaintId;

export type PaletteId =
  | "retributor"
  | "dusk"
  | "black-gold"
  | "iron-hands"
  | "necrons"
  | "aeldari"
  | "drukhari"
  | "black-templars"
  | "world-eaters"
  | "mechanicus"
  | "dark-mechanicum";

export const PAINT_STORAGE_KEY = "desk-paint";
export const SKIN_STORAGE_KEY = "desk-skin";
export const HOST_STORAGE_KEY = "desk-host";

export function isQuietPaint(paint: PaintId): paint is QuietPaintId {
  return (
    paint === "quiet" ||
    paint === "neutral" ||
    paint === "study" ||
    paint === "midnight" ||
    paint === "emerald" ||
    paint === "amber"
  );
}

export function isLivePaint(id: string): id is PaintId {
  switch (id) {
    case "quiet":
    case "neutral":
    case "study":
    case "midnight":
    case "emerald":
    case "amber":
    case "custodes":
    case "iron-hands":
    case "necrons":
    case "aeldari":
    case "drukhari":
    case "black-templars":
    case "world-eaters":
    case "mechanicus":
    case "dark-mechanicum":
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

type Look = {
  paint: PaintId;
  skin: SkinId;
  host: HostId;
  setPaint: (paint: PaintId) => void;
  setSkin: (skin: SkinId) => void;
  setHost: (host: HostId) => void;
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
  const [host, setHostState] = useState<HostId>(() => {
    try {
      return normalizeStoredHost(localStorage.getItem(HOST_STORAGE_KEY));
    } catch {
      return "shadowkeepers";
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    const activePaint = paint === "quiet" ? "neutral" : paint;
    root.setAttribute("data-paint", activePaint);
    root.setAttribute("data-skin", skin);
    if (activePaint === "custodes") {
      root.setAttribute("data-host", host);
    } else {
      root.removeAttribute("data-host");
    }
  }, [paint, skin, host]);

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

  function setHost(next: HostId) {
    setHostState(next);
    try {
      localStorage.setItem(HOST_STORAGE_KEY, next);
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  return (
    <LookContext.Provider value={{ paint, skin, host, setPaint, setSkin, setHost }}>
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
