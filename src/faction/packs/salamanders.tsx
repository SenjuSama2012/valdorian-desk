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
  "Into the fires of craft, unto the anvil of patience.",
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
  "By the standard of Salamanders, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("flame");

export const salamandersManifest: FactionSkinManifest = {
  id: "salamanders",
  category: "loyalist-astartes",
  frameId: "auramite-filigree",
  patinaMaterial: "bronze",
  crestAssetId: "salamanders",
  ceremonySealId: "wax-seal-imperial",
  label: "Salamanders",
  gist: "Nocturne forge-emerald, volcanic obsidian, and warm Promethean ember.",
  swatch: "#267442",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Company",
  subFactionDescription: "Choose a Nocturnean Company to tune forge emerald, ember copper, and obsidian.",
  defaultSubFaction: "firedrakes",
  subFactions: [
    { id: "firedrakes", label: "Firedrakes", gist: "Deep emerald plate, hammered gold, and hearth ember.", swatch: "#15803d" },
    { id: "pyroclasts", label: "Pyroclasts", gist: "Charred obsidian, molten copper, and viridian green.", swatch: "#c2410c" },
    { id: "promethean-cult", label: "Promethean Cult", gist: "Warm volcanic stone, burnished bronze, and moss.", swatch: "#166534" },
    { id: "artificers", label: "Master Artificers", gist: "Anvil slate, bright forge-brass, and pine green.", swatch: "#b45309" },
  ],
  geometry: {
    radius: "3px",
    bookmarkShape: "forked-pennant",
    sealShape: "wax-medallion",
    motionProfile: "ceremonial",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Nocturne",
    "focus": "Anvil",
    "boards": "Forge-Host",
    "writing-desk": "Crucible",
    "library": "Promethean",
    "chat": "Hearth",
    "calendar": "Ember"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
