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
  "We are returned to claim the work left undone.",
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
  "By the standard of Black Legion, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("flame");

export const blackLegionManifest: FactionSkinManifest = {
  id: "black-legion",
  category: "chaos",
  frameId: "obsidian-iron",
  patinaMaterial: "bronze",
  crestAssetId: "black-legion",
  ceremonySealId: "wax-seal-chaos",
  label: "Black Legion",
  gist: "Vengeful Spirit obsidian, forged sovereign brass, and crimson ember.",
  swatch: "#a87d28",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Host",
  subFactionDescription: "Choose a Spear-Tip Host to tune obsidian black, antique gold, and crimson.",
  defaultSubFaction: "justaerin",
  subFactions: [
    { id: "justaerin", label: "Justaerin", gist: "Deep obsidian, antique sovereign brass, and ember red.", swatch: "#a16207" },
    { id: "bringers-of-despair", label: "Bringers of Despair", gist: "Charred black plate, burnished gold, and oxblood.", swatch: "#991b1b" },
    { id: "sons-of-cyclops", label: "Sons of the Cyclops", gist: "Black slate, sapphire-gold glyph, and iron.", swatch: "#1e40af" },
    { id: "hounds-of-abaddon", label: "Hounds of Abaddon", gist: "Smoked iron, molten brass, and dried crimson.", swatch: "#b45309" },
  ],
  geometry: {
    radius: "0px",
    bookmarkShape: "chain-tassel",
    sealShape: "brass-fang",
    motionProfile: "crusade-snap",
  },
  sealClass: "rounded-none",
  coats: {
    "home": "Vengeful Spirit",
    "focus": "Speartip",
    "boards": "Warband",
    "writing-desk": "Manifesto",
    "library": "Eye-Archive",
    "chat": "Abaddon-Vox",
    "calendar": "Long-War"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
