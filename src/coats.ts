import type { FactionPaintId } from "./look";

export const coatSeats = [
  "home",
  "focus",
  "boards",
  "writing-desk",
  "library",
  "chat",
  "calendar",
] as const;

export type CoatSeat = (typeof coatSeats)[number];

type Painted = FactionPaintId;

const coats = {
  custodes: {
    home: "Aegis",
    focus: "Vigil",
    boards: "Strategium",
    "writing-desk": "Scriptorium",
    library: "Athenaeum",
    chat: "Conclave",
    calendar: "Chronarium",
  },
  "sisters-of-silence": {
    home: "Somnus",
    focus: "Vow",
    boards: "Cadre",
    "writing-desk": "Lex",
    library: "Archive",
    chat: "Null",
    calendar: "Vigil",
  },
  "iron-hands": {
    home: "Medusa",
    focus: "Gorgon",
    boards: "Clan",
    "writing-desk": "Father",
    library: "Vault",
    chat: "Signal",
    calendar: "Council",
  },
  necrons: {
    home: "Tomb",
    focus: "Stasis",
    boards: "Dynasty",
    "writing-desk": "Cryptek",
    library: "Crypt",
    chat: "Canoptek",
    calendar: "Aeon",
  },
  aeldari: {
    home: "Craftworld",
    focus: "Path",
    boards: "Seer",
    "writing-desk": "Bonesinger",
    library: "Circuit",
    chat: "Webway",
    calendar: "Strand",
  },
  drukhari: {
    home: "Kabal",
    focus: "Raid",
    boards: "Arena",
    "writing-desk": "Haemonculus",
    library: "Ossuary",
    chat: "Splinter",
    calendar: "Midnight",
  },
  "black-templars": {
    home: "Crusade",
    focus: "Vow",
    boards: "Marshal",
    "writing-desk": "Oath",
    library: "Reliquary",
    chat: "Chapter",
    calendar: "Campaign",
  },
  "world-eaters": {
    home: "Pit",
    focus: "Nails",
    boards: "Warhost",
    "writing-desk": "Brand",
    library: "Skulls",
    chat: "Howl",
    calendar: "Rampage",
  },
  mechanicus: {
    home: "Forge",
    focus: "Rite",
    boards: "Synod",
    "writing-desk": "Schema",
    library: "Noosphere",
    chat: "Cant",
    calendar: "Litany",
  },
  "dark-mechanicum": {
    home: "Schism",
    focus: "Warp",
    boards: "Coven",
    "writing-desk": "Heretek",
    library: "Blight",
    chat: "Scrapcode",
    calendar: "Unmaking",
  },
  sororitas: {
    home: "Sanctum",
    focus: "Oratory",
    boards: "Preceptory",
    "writing-desk": "Missal",
    library: "Canonry",
    chat: "Chantry",
    calendar: "Matins",
  },
  "dark-angels": {
    home: "The Rock",
    focus: "Watch",
    boards: "Hexagram",
    "writing-desk": "Chronicle",
    library: "Librarius",
    chat: "Cloister",
    calendar: "Reckoning",
  },
  "blood-angels": {
    home: "Arx",
    focus: "Chalice",
    boards: "Host",
    "writing-desk": "Canto",
    library: "Scrolls",
    chat: "Chorus",
    calendar: "Vesper",
  },
  "thousand-sons": {
    home: "Prospero",
    focus: "Enumerations",
    boards: "Cult",
    "writing-desk": "Grimoire",
    library: "Athenaeum-Tizca",
    chat: "Corvidae",
    calendar: "Astrolabe",
  },
} as const satisfies Record<Painted, Record<CoatSeat, string>>;

export function coatFor(paint: Painted, seat: CoatSeat): string {
  return coats[paint][seat];
}
