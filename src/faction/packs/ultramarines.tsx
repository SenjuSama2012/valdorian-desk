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
  "Clarity in logistics, courage in execution, honour in the record.",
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
  "By the standard of Ultramarines, complete the task in front of you."
] as const;

const Emblem = createLegionEmblem("shield");

export const ultramarinesManifest: FactionSkinManifest = {
  id: "ultramarines",
  category: "loyalist-astartes",
  frameId: "auramite-filigree",
  patinaMaterial: "marble",
  crestAssetId: "ultramarines",
  ceremonySealId: "wax-seal-imperial",
  label: "Ultramarines",
  gist: "Macragge cobalt, civic marble, and disciplined senatorial gold.",
  swatch: "#2658a6",
  flagship: false,
  fullSkin: true,
  subFactionTitle: "Company",
  subFactionDescription: "Choose an Ultramar Company to tune cobalt plate, marble, and laureled gold.",
  defaultSubFaction: "victrix",
  subFactions: [
    { id: "victrix", label: "Victrix Guard", gist: "Macragge cobalt, laureled gold, and crisp white marble.", swatch: "#1d4ed8" },
    { id: "tyrannic-war", label: "Tyrannic War Veterans", gist: "Deep oceanic blue, bronze trim, and clean stone.", swatch: "#1e40af" },
    { id: "first-company", label: "First Company", gist: "Cerulean plate, bright ivory, and imperial gold.", swatch: "#2563eb" },
    { id: "tetrarchs", label: "Tetrarchs of Ultramar", gist: "Royal sapphire, warm limestone, and brass.", swatch: "#1e3a8a" },
  ],
  geometry: {
    radius: "2px",
    bookmarkShape: "forked-pennant",
    sealShape: "wax-medallion",
    motionProfile: "ceremonial",
  },
  sealClass: "rounded-sm",
  coats: {
    "home": "Macragge",
    "focus": "Codex",
    "boards": "Tetrarchy",
    "writing-desk": "Treatise",
    "library": "Praetorium",
    "chat": "Relay",
    "calendar": "Civic"
},
  epigraphs: EPIGRAPHS,
  Emblem,
  Bookmark: LegionBookmark,
  MastheadOrnament: LegionMastheadOrnament,
  Divider: LegionDivider,
  Corners: LegionCorners,
  roomIcons: DEFAULT_LEGION_ROOM_ICONS,
};
