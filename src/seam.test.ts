import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { coatFor } from "./coats";
import {
  isQuietPaint,
  normalizeStoredHost,
  normalizeStoredPaint,
  normalizeStoredSkin,
  quietPaintIds,
  wornName,
  type FactionPaintId,
} from "./look";

const THEME_CSS_FILES = [
  "./styles/globals.css",
  "./styles/coats/modern.css",
  "./styles/coats/factions-imperium.css",
  "./styles/coats/factions-loyalist.css",
  "./styles/coats/factions-chaos.css",
  "./styles/coats/factions-xenos.css",
  "./styles/coats/faction-metamorphosis.css",
] as const;

const globalsCss = THEME_CSS_FILES.map((rel) =>
  readFileSync(new URL(rel, import.meta.url), "utf8"),
).join("\n");
const home = readFileSync(new URL("./Home.tsx", import.meta.url), "utf8");
const focus = readFileSync(new URL("./FocusRoom.tsx", import.meta.url), "utf8");

const custodesCoats = [
  "Aegis",
  "Vigil",
  "Strategium",
  "Scriptorium",
  "Athenaeum",
  "Conclave",
  "Chronarium",
] as const;

const otherPaints = [
  "iron-hands",
  "necrons",
  "sororitas",
  "dark-angels",
  "aeldari",
  "drukhari",
  "black-templars",
  "world-eaters",
  "mechanicus",
  "dark-mechanicum",
  "blood-angels",
] as const satisfies readonly FactionPaintId[];

test("All Quiet/Standard palettes keep plain glossary room names", () => {
  for (const paint of quietPaintIds) {
    expect(isQuietPaint(paint)).toBe(true);
    expect(wornName("Focus", "focus", paint)).toBe("Focus");
    expect(wornName("Boards", "boards", paint)).toBe("Boards");
    expect(wornName("Lyceum", "writing-desk", paint)).toBe("Lyceum");
    expect(wornName("Library", "library", paint)).toBe("Library");
    expect(wornName("Chat", "chat", paint)).toBe("Chat");
  }
});

test("Stored paint and skin normalize safely with Quiet and Command Studio fallbacks", () => {
  expect(normalizeStoredPaint(null)).toBe("neutral");
  expect(normalizeStoredPaint("quiet")).toBe("neutral");
  expect(normalizeStoredPaint("unknown-paint")).toBe("neutral");
  expect(normalizeStoredPaint("midnight")).toBe("midnight");
  expect(normalizeStoredSkin(null)).toBe("command-studio");
  expect(normalizeStoredSkin("unknown-skin")).toBe("command-studio");
  expect(normalizeStoredSkin("atelier")).toBe("atelier");
  expect(normalizeStoredSkin("monolith")).toBe("monolith");
  expect(normalizeStoredHost(null)).toBe("shadowkeepers");
  expect(normalizeStoredHost("unknown-host")).toBe("shadowkeepers");
  expect(normalizeStoredHost("aquilan-shield")).toBe("aquilan-shield");
  expect(normalizeStoredHost("solar-watch")).toBe("solar-watch");
  expect(normalizeStoredHost("dread-host")).toBe("dread-host");
});

test("Unified globals.css defines full-app Mode x Paint x Skin token contract", () => {
  expect(globalsCss).toContain("--desk-bg:");
  expect(globalsCss).toContain("--desk-surface:");
  expect(globalsCss).toContain("--desk-accent:");
  expect(globalsCss).toContain("--sidebar: var(--desk-surface)");
  expect(globalsCss).toContain('html[data-paint="study"]');
  expect(globalsCss).toContain('html[data-paint="midnight"]');
  expect(globalsCss).toContain('html[data-paint="emerald"]');
  expect(globalsCss).toContain('html[data-paint="amber"]');
  expect(globalsCss).toContain('html[data-skin="command-studio"]');
  expect(globalsCss).toContain('html[data-skin="atelier"]');
  expect(globalsCss).toContain('html[data-skin="monolith"]');
  expect(globalsCss).toContain("--desk-gold:");
  expect(globalsCss).toContain("--desk-cloth:");
  expect(globalsCss).toContain("--desk-cloth-ink:");
  expect(globalsCss).toContain("--desk-cloth-border:");
  expect(globalsCss).toContain('html[data-paint="custodes"][data-host="shadowkeepers"]');
  expect(globalsCss).toContain('html[data-paint="custodes"][data-host="aquilan-shield"]');
  expect(globalsCss).toContain('html[data-paint="custodes"][data-host="solar-watch"]');
  expect(globalsCss).toContain('html[data-paint="custodes"][data-host="dread-host"]');
});

test("Custodes doors, Home, and Calendar wear their coats", () => {
  expect(wornName("Home", "home", "custodes")).toBe("Aegis");
  expect(wornName("Focus", "focus", "custodes")).toBe("Vigil");
  expect(wornName("Boards", "boards", "custodes")).toBe("Strategium");
  expect(wornName("Lyceum", "writing-desk", "custodes")).toBe("Scriptorium");
  expect(wornName("Library", "library", "custodes")).toBe("Athenaeum");
  expect(wornName("Chat", "chat", "custodes")).toBe("Conclave");
  expect(wornName("Calendar", "calendar", "custodes")).toBe("Chronarium");
  expect(wornName("Themes", null, "custodes")).toBe("Themes");
});

test("another faction paint does not wear a Custodes coat", () => {
  for (const paint of otherPaints) {
    const names = [
      coatFor(paint, "home"),
      coatFor(paint, "focus"),
      coatFor(paint, "boards"),
      coatFor(paint, "writing-desk"),
      coatFor(paint, "library"),
      coatFor(paint, "chat"),
      coatFor(paint, "calendar"),
    ];
    for (const name of names) {
      expect(custodesCoats).not.toContain(name);
    }
    expect(wornName("Focus", "focus", paint)).not.toBe("Vigil");
  }
});

test("the spear and the eagle are Custodes-only in Home and Focus", () => {
  expect(home).toContain('paint === "custodes"');
  expect(focus).toContain('paint === "custodes"');
});
