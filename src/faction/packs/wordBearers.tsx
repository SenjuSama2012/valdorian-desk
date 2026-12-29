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
  "Write the principle clearly; conviction follows clarity.",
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
  "By the standard of Word Bearers, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("flame");

export const wordBearersManifest: FactionSkinManifest = {
  id: "word-bearers",
  category: "chaos",
  frameId: "obsidian-iron",
  patinaMaterial: "vellum",
  crestAssetId: "word-bearers",
  ceremonySealId: "wax-seal-chaos",
  label: "Word Bearers",
  gist: "Colchis dark crimson, scriptorium slate, and engraved silver liturgy.",
  swatch: "#8a222c",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Chapter",
  subFactionDescription: "Choose a Chapter of Colchis to tune dried crimson, charcoal, and parchment.",
  defaultSubFaction: "gal-vorbak",
  subFactions: [
    { id: "gal-vorbak", label: "Gal Vorbak", gist: "Dark Colchian crimson, gunmetal slate, and parchment.", swatch: "#991b1b" },
    { id: "ashen-circle", label: "Ashen Circle", gist: "Charred ash, dark bronze, and ember red.", swatch: "#7f1d1d" },
    { id: "serrated-sun", label: "Serrated Sun", gist: "Deep oxblood, tarnished silver, and warm vellum.", swatch: "#881337" },
    { id: "unspeakable-king", label: "Unspeakable King", gist: "Obsidian stone, muted copper, and iron text.", swatch: "#57534e" },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "crimson-stole",
    sealShape: "reliquary-shield",
    motionProfile: "liturgical",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Colchis",
    "focus": "Canticles",
    "boards": "Host",
    "writing-desk": "Lectitio",
    "library": "Basilica",
    "chat": "Sermon",
    "calendar": "Pilgrimage"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
