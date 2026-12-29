import type { FactionSkinManifest } from "../registry";
import {
  createLegionEmblem,
  DEFAULT_LEGION_ROOM_ICONS,
  LegionBookmark,
  LegionCorners,
  LegionDivider,
  LegionMastheadOrnament,
} from "./legionChrome";

const EPIGRAPHS = [
  "Every worthy deed earns a line in the Saga.",
  "Discipline turns intention into finished work.",
  "Name the objective plainly, then begin without hesitation.",
  "Small daily victories forge enduring mastery.",
  "Cut distraction before it cuts into your craft.",
  "Every clean page begins with one honest sentence.",
  "Guard your focus as a strategist guards the high ground.",
  "Finish what is open before opening another front.",
  "Precision outlives speed when the standard is high.",
  "Record what you learn so tomorrow starts further ahead.",
  "A clear desk invites clear thinking.",
  "Review the ledger; discard what no longer serves the mission.",
  "Consistency beats brilliance every single week.",
  "Build systems that hold firm under pressure.",
  "Respect the craft enough to refine the second draft.",
  "Measure progress by shipped artifacts, not hours spent.",
  "Let calm structure replace anxious urgency.",
  "Test assumptions early and adjust without pride.",
  "Protect the deep-work hour at all costs.",
  "By the standard of Space Wolves, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("shield");

export const spaceWolvesManifest: FactionSkinManifest = {
  id: "space-wolves",
  category: "loyalist-astartes",
  frameId: "obsidian-iron",
  patinaMaterial: "wood",
  crestAssetId: "space-wolves",
  ceremonySealId: "wax-seal-imperial",
  label: "Space Wolves",
  gist: "Fenrisian storm-blue steel, frost-iron runes, and amber hearth-gold.",
  swatch: "#50789e",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Great Company",
  subFactionDescription: "Choose a Great Company of the Fang to tune Fenrisian steel and rune-gold accents.",
  defaultSubFaction: "blackmanes",
  subFactions: [
    { id: "blackmanes", label: "Blackmanes", gist: "Storm-blue armor, sun-gold trim, and dark wolf-iron.", swatch: "#b45309" },
    { id: "champions-of-fenris", label: "Champions of Fenris", gist: "Glacial steel, carved bronze runes, and hearthstone ink.", swatch: "#3b658c" },
    { id: "deathwolves", label: "Deathwolves", gist: "Deep fjord slate, muted ochre, and frost-silver trim.", swatch: "#475569" },
    { id: "firehowlers", label: "Firehowlers", gist: "Charred iron, hearth-ember amber, and storm blue.", swatch: "#c2410c" },
  ],
  geometry: {
    radius: "3px",
    bookmarkShape: "forked-pennant",
    sealShape: "wax-medallion",
    motionProfile: "ceremonial",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Fenris",
    "focus": "Fang",
    "boards": "Great Company",
    "writing-desk": "Saga",
    "library": "Skald-Hall",
    "chat": "Howl",
    "calendar": "Wyrd"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
