import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { coatFor, type CoatSeat } from "./coats";
import { useRoomUiSelector } from "./desk/roomUiState";
import {
  FACTION_SKIN_MANIFESTS,
  getFactionManifest,
  listFactionManifests,
  resolveSubFaction,
} from "./faction/registry";

export const circadianPhaseOptions = [
  { id: "off", label: "Off", gist: "Pure coat colors with zero clock tint." },
  { id: "auto", label: "Auto (Clock)", gist: "Shifts gently across local morning, afternoon, dusk, and night." },
  { id: "morning", label: "Morning", gist: "Soft sunlit warmth." },
  { id: "afternoon", label: "Afternoon", gist: "Neutral daylight balance." },
  { id: "dusk", label: "Dusk", gist: "Warm amber evening veil." },
  { id: "nocturnal", label: "Nocturnal", gist: "Cool deep-night calm." },
] as const;

export type CircadianPhaseSetting = (typeof circadianPhaseOptions)[number]["id"];
export type ResolvedCircadianPhase = "off" | "morning" | "afternoon" | "dusk" | "nocturnal";

export const frameModeOptions = [
  { id: "auto", label: "Auto", gist: "Minimal on Modern Minimalism; Heirloom on Warhammer 40K." },
  { id: "heirloom", label: "Heirloom", gist: "9-slice tactile border plates and material patina." },
  { id: "minimal", label: "Minimal", gist: "Crisp 1px structural hairlines with zero border plates." },
] as const;

export type FrameModeSetting = (typeof frameModeOptions)[number]["id"];
export type ResolvedFrameMode = "minimal" | "heirloom";

export type PatinaSetting = "auto" | 0 | 1 | 2 | 3 | 4 | 5;

export const PHASE_STORAGE_KEY = "desk-phase";
export const FRAME_MODE_STORAGE_KEY = "desk-frame-mode";
export const PATINA_STORAGE_KEY = "desk-patina";

export function resolvePhaseFromHour(hour: number): Exclude<ResolvedCircadianPhase, "off"> {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "dusk";
  return "nocturnal";
}

export function normalizeStoredPhase(raw: string | null): CircadianPhaseSetting {
  switch (raw) {
    case "auto":
    case "morning":
    case "afternoon":
    case "dusk":
    case "nocturnal":
      return raw;
    default:
      return "off";
  }
}

export function normalizeStoredFrameMode(raw: string | null): FrameModeSetting {
  return raw === "heirloom" || raw === "minimal" ? raw : "auto";
}

export function normalizeStoredPatina(raw: string | null): PatinaSetting {
  if (raw === null || raw === "auto") return "auto";
  const parsed = Number.parseInt(raw, 10);
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 5 && String(parsed) === raw) {
    if (parsed === 0) return 0;
    if (parsed === 1) return 1;
    if (parsed === 2) return 2;
    if (parsed === 3) return 3;
    if (parsed === 4) return 4;
    return 5;
  }
  return "auto";
}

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

export const factionPaints: ReadonlyArray<{
  readonly id: FactionPaintId;
  readonly label: string;
  readonly gist: string;
  readonly flagship: boolean;
  readonly fullSkin: boolean;
  readonly swatch: string;
}> = listFactionManifests().map((manifest) => ({
  id: manifest.id,
  label: manifest.label,
  gist: manifest.gist,
  flagship: manifest.flagship,
  fullSkin: manifest.fullSkin,
  swatch: manifest.swatch,
}));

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
  | "sororitas"
  | "mechanicus"
  | "dark-angels"
  | "white-scars"
  | "space-wolves"
  | "imperial-fists"
  | "blood-angels"
  | "iron-hands"
  | "ultramarines"
  | "salamanders"
  | "raven-guard"
  | "black-templars"
  | "emperors-children"
  | "iron-warriors"
  | "night-lords"
  | "world-eaters"
  | "death-guard"
  | "thousand-sons"
  | "black-legion"
  | "word-bearers"
  | "alpha-legion"
  | "dark-mechanicum"
  | "necrons"
  | "aeldari"
  | "drukhari";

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

const QUIET_PAINT_SET: ReadonlySet<string> = new Set<string>(quietPaintIds);

export function isLivePaint(id: string): id is PaintId {
  if (QUIET_PAINT_SET.has(id)) {
    return true;
  }
  for (const manifestId of FACTION_SKIN_MANIFESTS.keys()) {
    if (manifestId === id) {
      return true;
    }
  }
  return false;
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
  phase: CircadianPhaseSetting;
  resolvedPhase: ResolvedCircadianPhase;
  frameMode: FrameModeSetting;
  resolvedFrameMode: ResolvedFrameMode;
  patina: PatinaSetting;
  resolvedPatina: number;
  perfCompat: boolean;
  setPaint: (paint: PaintId) => void;
  setSkin: (skin: SkinId) => void;
  setHost: (host: HostId) => void;
  setSubFaction: (id: string) => void;
  setShowEpigraph: (show: boolean) => void;
  setPhase: (phase: CircadianPhaseSetting) => void;
  setFrameMode: (mode: FrameModeSetting) => void;
  setPatina: (patina: PatinaSetting) => void;
  setPerfCompat: (compat: boolean) => void;
};

const LookContext = createContext<Look | null>(null);

export function LookProvider({ children }: { children: ReactNode }) {
  const factionMotion = useRoomUiSelector((s) => s.factionMotion);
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
  const [phase, setPhaseState] = useState<CircadianPhaseSetting>(() => {
    try {
      return normalizeStoredPhase(localStorage.getItem(PHASE_STORAGE_KEY));
    } catch {
      return "off";
    }
  });
  const [clockPhase, setClockPhase] = useState<Exclude<ResolvedCircadianPhase, "off">>(() =>
    resolvePhaseFromHour(new Date().getHours()),
  );
  const [frameMode, setFrameModeState] = useState<FrameModeSetting>(() => {
    try {
      return normalizeStoredFrameMode(localStorage.getItem(FRAME_MODE_STORAGE_KEY));
    } catch {
      return "auto";
    }
  });
  const [patina, setPatinaState] = useState<PatinaSetting>(() => {
    try {
      return normalizeStoredPatina(localStorage.getItem(PATINA_STORAGE_KEY));
    } catch {
      return "auto";
    }
  });
  const [perfCompat, setPerfCompatState] = useState<boolean>(() => {
    if (typeof document === "undefined") {
      return false;
    }
    return document.documentElement.dataset.perf === "compat";
  });

  // 60s circadian clock + immediate wakeup on tab visibility/focus (StrictMode-safe).
  useEffect(() => {
    if (phase !== "auto") {
      return;
    }
    const syncClock = () => {
      const next = resolvePhaseFromHour(new Date().getHours());
      setClockPhase((prev) => (prev === next ? prev : next));
    };
    syncClock();
    const timer = window.setInterval(syncClock, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncClock();
      }
    };
    window.addEventListener("focus", syncClock);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", syncClock);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [phase]);

  const activePaint: PaintId = paint === "quiet" ? "neutral" : paint;
  const activeManifest = getFactionManifest(activePaint);
  const subFaction = activeManifest
    ? resolveSubFaction(activePaint, subFactions.get(activeManifest.id))
    : null;
  const resolvedPhase: ResolvedCircadianPhase = phase === "auto" ? clockPhase : phase;
  const resolvedFrameMode: ResolvedFrameMode =
    frameMode === "auto" ? (activeManifest ? "heirloom" : "minimal") : frameMode;
  const resolvedPatina: number =
    resolvedFrameMode === "minimal" || perfCompat
      ? 0
      : patina === "auto"
        ? 2
        : patina;

  const savedCustodes = subFactions.get("custodes");
  const host: HostId =
    savedCustodes && isHostId(savedCustodes) ? savedCustodes : "shadowkeepers";

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-paint", activePaint);
    root.setAttribute("data-skin", skin);
    root.setAttribute("data-frame-mode", resolvedFrameMode);
    root.setAttribute("data-patina", String(resolvedPatina));
    if (resolvedPhase === "off") {
      delete root.dataset.phase;
    } else {
      root.setAttribute("data-phase", resolvedPhase);
    }
    if (factionMotion) {
      delete root.dataset.factionMotion;
    } else {
      root.dataset.factionMotion = "off";
    }
    if (perfCompat) {
      root.dataset.perf = "compat";
    } else {
      delete root.dataset.perf;
    }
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
  }, [activePaint, activeManifest, skin, subFaction, resolvedFrameMode, resolvedPatina, resolvedPhase, factionMotion, perfCompat]);

  const setPerfCompat = useCallback((compat: boolean) => {
    setPerfCompatState(Boolean(compat));
  }, []);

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

  function setPhase(next: CircadianPhaseSetting) {
    const normalized = normalizeStoredPhase(next);
    setPhaseState(normalized);
    try {
      localStorage.setItem(PHASE_STORAGE_KEY, normalized);
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  function setFrameMode(next: FrameModeSetting) {
    const normalized = normalizeStoredFrameMode(next);
    setFrameModeState(normalized);
    try {
      localStorage.setItem(FRAME_MODE_STORAGE_KEY, normalized);
    } catch {
      // ignore storage failures in restricted contexts
    }
  }

  function setPatina(next: PatinaSetting) {
    const normalized = next === "auto" ? "auto" : normalizeStoredPatina(String(next));
    setPatinaState(normalized);
    try {
      localStorage.setItem(PATINA_STORAGE_KEY, String(normalized));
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
        phase,
        resolvedPhase,
        frameMode,
        resolvedFrameMode,
        patina,
        resolvedPatina,
        perfCompat,
        setPaint,
        setSkin,
        setHost,
        setSubFaction,
        setShowEpigraph,
        setPhase,
        setFrameMode,
        setPatina,
        setPerfCompat,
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
