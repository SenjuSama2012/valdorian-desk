import { describe, expect, test } from "bun:test";
import { coatFor, coats, type CoatSeat } from "@/coats";
import { FactionEmblem } from "@/emblems";
import {
  factionPaints,
  normalizeStoredHost,
  normalizeStoredShowEpigraph,
  parseStoredSubFactions,
  quietPaintIds,
  shieldHostOptions,
  type FactionPaintId,
} from "@/look";
import { getDailyFactionEpigraph, getFactionEpigraphList } from "./epigraphs";
import {
  FactionBookmark,
  FactionSeal,
  factionSealClassName,
  isCustodesSkin,
} from "./FactionSeam";
import {
  coatFor as registryCoatFor,
  FACTION_SKIN_MANIFESTS,
  getFactionManifest,
  hasFactionSkin,
  listFactionManifests,
  resolveSubFaction,
} from "./registry";

const FLAGSHIP_IDS = [
  "custodes",
  "sisters-of-silence",
  "sororitas",
  "mechanicus",
  "dark-angels",
  "white-scars",
  "space-wolves",
  "imperial-fists",
  "blood-angels",
  "iron-hands",
  "ultramarines",
  "salamanders",
  "raven-guard",
  "black-templars",
  "emperors-children",
  "iron-warriors",
  "night-lords",
  "world-eaters",
  "death-guard",
  "thousand-sons",
  "black-legion",
  "word-bearers",
  "alpha-legion",
  "dark-mechanicum",
  "necrons",
  "aeldari",
  "drukhari",
] as const satisfies readonly FactionPaintId[];

const ALL_COAT_SEATS = [
  "home",
  "focus",
  "boards",
  "writing-desk",
  "library",
  "chat",
  "calendar",
] as const satisfies readonly CoatSeat[];

describe("FactionSkinManifest registry & dispatch", () => {
  test("FACTION_SKIN_MANIFESTS registers all 27 flagship factions with complete metadata and 7 room icons", () => {
    expect(FACTION_SKIN_MANIFESTS.size).toBe(27);
    for (const id of FLAGSHIP_IDS) {
      const manifest = getFactionManifest(id);
      expect(manifest).not.toBeNull();
      expect(manifest?.id).toBe(id);
      expect(hasFactionSkin(id)).toBe(true);
      expect(manifest?.label.trim().length).toBeGreaterThan(0);
      expect(manifest?.subFactionTitle.trim().length).toBeGreaterThan(0);
      expect(manifest?.subFactionDescription.trim().length).toBeGreaterThan(0);
      expect(manifest?.subFactions).toHaveLength(4);

      const subIds = manifest?.subFactions.map((sf) => sf.id) ?? [];
      expect(new Set(subIds).size).toBe(4);
      expect(subIds).toContain(manifest?.defaultSubFaction ?? "");

      for (const sf of manifest?.subFactions ?? []) {
        expect(sf.label.trim().length).toBeGreaterThan(0);
        expect(sf.gist.trim().length).toBeGreaterThan(0);
        expect(sf.swatch).toMatch(/^#[0-9a-fA-F]{6}$/);
      }

      for (const seat of ALL_COAT_SEATS) {
        expect(typeof manifest?.roomIcons[seat]).toBe("function");
        expect(manifest?.coats[seat].trim().length).toBeGreaterThan(0);
      }

      expect(manifest?.gist.trim().length).toBeGreaterThan(0);
      expect(manifest?.swatch).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(manifest?.fullSkin).toBe(true);
      expect(manifest?.flagship).toBe(id === "custodes");
      expect(manifest?.sealClass.trim().length).toBeGreaterThan(0);
      expect(manifest?.epigraphs).toHaveLength(20);
      expect(typeof manifest?.Emblem).toBe("function");
      expect(typeof manifest?.Bookmark).toBe("function");
    }
  });

  test("listFactionManifests drives factionPaints, coats/coatFor, epigraphs, emblems, seals, and bookmarks across all 27 factions", () => {
    const manifests = listFactionManifests();
    expect(manifests).toHaveLength(27);
    expect(factionPaints.map((p) => p.id)).toEqual(manifests.map((m) => m.id));

    for (const manifest of manifests) {
      const paintOption = factionPaints.find((p) => p.id === manifest.id);
      expect(paintOption).toEqual({
        id: manifest.id,
        label: manifest.label,
        gist: manifest.gist,
        flagship: manifest.flagship,
        fullSkin: manifest.fullSkin,
        swatch: manifest.swatch,
      });

      for (const seat of ALL_COAT_SEATS) {
        expect(coatFor(manifest.id, seat)).toBe(manifest.coats[seat]);
        expect(registryCoatFor(manifest.id, seat)).toBe(manifest.coats[seat]);
        expect(coats[manifest.id][seat]).toBe(manifest.coats[seat]);
      }

      const epigraphs = getFactionEpigraphList(manifest.id);
      expect(epigraphs).toBe(manifest.epigraphs);
      expect(epigraphs).toHaveLength(20);
      expect(new Set(epigraphs).size).toBe(20);

      const emblemNode = FactionEmblem({ paint: manifest.id });
      expect(emblemNode).not.toBeNull();
      expect(emblemNode?.type).toBe(manifest.Emblem);

      const bookmarkPinned = FactionBookmark({ paint: manifest.id, pinned: true });
      expect(bookmarkPinned).not.toBeNull();
      expect(FactionBookmark({ paint: manifest.id, priority: 1 })).not.toBeNull();
      expect(FactionBookmark({ paint: manifest.id, priority: 10 })).toBeNull();

      const sealNode = FactionSeal({ paint: manifest.id, label: "P1" });
      expect(sealNode.props.className).toContain(manifest.sealClass);
      expect(sealNode.props.className).toContain(`${manifest.id}-seal`);
    }

    for (const quiet of quietPaintIds) {
      expect(getFactionEpigraphList(quiet)).toEqual([]);
      expect(FactionEmblem({ paint: quiet })).toBeNull();
      expect(FactionBookmark({ paint: quiet, pinned: true })).toBeNull();
    }
  });

  test("Quiet paints return null manifest and false for hasFactionSkin; all 14 faction paints are full flagship skins", () => {
    for (const quiet of quietPaintIds) {
      expect(getFactionManifest(quiet)).toBeNull();
      expect(hasFactionSkin(quiet)).toBe(false);
    }
    for (const faction of factionPaints) {
      const expected = FLAGSHIP_IDS.some((id) => id === faction.id);
      expect(hasFactionSkin(faction.id)).toBe(expected);
      expect(faction.fullSkin).toBe(expected);
    }
  });

  test("resolveSubFaction validates saved sub-factions, falls back to default, and returns null for non-flagship paints", () => {
    expect(resolveSubFaction("custodes", "dread-host")).toBe("dread-host");
    expect(resolveSubFaction("custodes", "unknown")).toBe("shadowkeepers");
    expect(resolveSubFaction("custodes", null)).toBe("shadowkeepers");

    expect(resolveSubFaction("necrons", "novokh")).toBe("novokh");
    expect(resolveSubFaction("necrons", "invalid")).toBe("szarekhan");
    expect(resolveSubFaction("necrons")).toBe("szarekhan");

    expect(resolveSubFaction("sororitas", "sacred-rose")).toBe("sacred-rose");
    expect(resolveSubFaction("sororitas", "invalid")).toBe("martyred-lady");

    expect(resolveSubFaction("dark-angels", "deathwing")).toBe("deathwing");
    expect(resolveSubFaction("dark-angels", "")).toBe("greenwing");

    expect(resolveSubFaction("mechanicus", "ryza")).toBe("ryza");
    expect(resolveSubFaction("mechanicus", "invalid")).toBe("mars");

    expect(resolveSubFaction("black-templars", "helsreach")).toBe("helsreach");
    expect(resolveSubFaction("black-templars", null)).toBe("eternal");

    expect(resolveSubFaction("aeldari", "saim-hann")).toBe("saim-hann");
    expect(resolveSubFaction("aeldari", "unknown")).toBe("ulthwe");

    expect(resolveSubFaction("blood-angels", "death-company")).toBe("death-company");
    expect(resolveSubFaction("blood-angels", "")).toBe("baal-host");

    expect(resolveSubFaction("sisters-of-silence", "witchseekers")).toBe("witchseekers");
    expect(resolveSubFaction("sisters-of-silence", "invalid")).toBe("vigilators");

    expect(resolveSubFaction("iron-hands", "raukaan")).toBe("raukaan");
    expect(resolveSubFaction("iron-hands", "invalid")).toBe("avernii");

    expect(resolveSubFaction("drukhari", "obsidian-rose")).toBe("obsidian-rose");
    expect(resolveSubFaction("drukhari", "")).toBe("black-heart");

    expect(resolveSubFaction("world-eaters", "gladiator-cadre")).toBe("gladiator-cadre");
    expect(resolveSubFaction("world-eaters", null)).toBe("berzerkers");

    expect(resolveSubFaction("dark-mechanicum", "infernus")).toBe("infernus");
    expect(resolveSubFaction("dark-mechanicum", "bad")).toBe("xana-ii");

    expect(resolveSubFaction("thousand-sons", "duplicity")).toBe("duplicity");
    expect(resolveSubFaction("thousand-sons", "")).toBe("time");

    expect(resolveSubFaction("neutral", "shadowkeepers")).toBeNull();
    expect(resolveSubFaction("nordic-frost", "time")).toBeNull();
  });
});

describe("parseStoredSubFactions & persistence hardening", () => {
  test("parses valid per-faction sub-faction selections and ignores unknown factions or sub-factions", () => {
    const parsed = parseStoredSubFactions(
      JSON.stringify({
        custodes: "solar-watch",
        necrons: "nephrekh",
        sororitas: "bloody-rose",
        "dark-angels": "inner-circle",
        "iron-hands": "medusa",
        unknown: "foo",
      }),
    );
    expect(parsed.size).toBe(4);
    expect(parsed.get("custodes")).toBe("solar-watch");
    expect(parsed.get("necrons")).toBe("nephrekh");
    expect(parsed.get("sororitas")).toBe("bloody-rose");
    expect(parsed.get("dark-angels")).toBe("inner-circle");
  });

  test("migrates valid legacy desk-host only when desk-subfactions key is absent (null)", () => {
    const migrated = parseStoredSubFactions(null, "aquilan-shield");
    expect(migrated.size).toBe(1);
    expect(migrated.get("custodes")).toBe("aquilan-shield");

    const invalidLegacy = parseStoredSubFactions(null, "not-a-host");
    expect(invalidLegacy.size).toBe(0);

    const existingEmpty = parseStoredSubFactions("{}", "aquilan-shield");
    expect(existingEmpty.size).toBe(0);
  });

  test("resists prototype-pollution payloads and invalid entries without mutating Object.prototype", () => {
    const payload = '{"__proto__":{"polluted":"x"},"custodes":"invalid","necrons":"novokh"}';
    const parsed = parseStoredSubFactions(payload);
    expect(parsed.size).toBe(1);
    expect(parsed.get("necrons")).toBe("novokh");
    expect(parsed.get("custodes")).toBeUndefined();
    expect("polluted" in {}).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, "polluted")).toBe(false);
  });

  test("rejects arrays, primitives, non-string values, and malformed JSON", () => {
    expect(parseStoredSubFactions('["custodes","shadowkeepers"]').size).toBe(0);
    expect(parseStoredSubFactions("123").size).toBe(0);
    expect(parseStoredSubFactions('"custodes"').size).toBe(0);
    expect(parseStoredSubFactions("null").size).toBe(0);
    expect(
      parseStoredSubFactions(
        JSON.stringify({
          custodes: 42,
          necrons: null,
          sororitas: ["bloody-rose"],
          "dark-angels": { id: "greenwing" },
        }),
      ).size,
    ).toBe(0);
    expect(parseStoredSubFactions("{not valid json").size).toBe(0);
  });

  test("normalizeStoredShowEpigraph defaults to true and parses strict false", () => {
    expect(normalizeStoredShowEpigraph(null)).toBe(true);
    expect(normalizeStoredShowEpigraph("true")).toBe(true);
    expect(normalizeStoredShowEpigraph("anything")).toBe(true);
    expect(normalizeStoredShowEpigraph("false")).toBe(false);
  });
});

describe("getDailyFactionEpigraph", () => {
  test("is deterministic for a given YYYY-MM-DD and rotates across 20 consecutive days", () => {
    for (const id of FLAGSHIP_IDS) {
      const first = getDailyFactionEpigraph(id, "2026-12-12");
      const second = getDailyFactionEpigraph(id, "2026-12-12");
      expect(first).not.toBeNull();
      expect(first).toBe(second);

      const seen = new Set<string>();
      for (let day = 1; day <= 20; day += 1) {
        const key = `2026-05-${String(day).padStart(2, "0")}`;
        const line = getDailyFactionEpigraph(id, key);
        expect(typeof line).toBe("string");
        if (line !== null) {
          seen.add(line);
        }
      }
      expect(seen.size).toBe(20);
    }
  });

  test("falls back to index 0 on empty or invalid dateKey", () => {
    for (const id of FLAGSHIP_IDS) {
      const indexZero = getDailyFactionEpigraph(id, "1970-01-01");
      expect(indexZero).not.toBeNull();
      expect(getDailyFactionEpigraph(id, "")).toBe(indexZero);
      expect(getDailyFactionEpigraph(id, "not-a-date")).toBe(indexZero);
      expect(getDailyFactionEpigraph(id, "2026-02-30")).toBe(indexZero);
      expect(getDailyFactionEpigraph(id, "2026-13-01")).toBe(indexZero);
    }
  });

  test("returns null for Quiet paints", () => {
    for (const quiet of quietPaintIds) {
      expect(getDailyFactionEpigraph(quiet, "2026-12-12")).toBeNull();
    }
  });
});

describe("FactionSeam compatibility & seal classes", () => {
  test("isCustodesSkin returns true only for custodes and false for all quiet & other faction paints", () => {
    expect(isCustodesSkin("custodes")).toBe(true);
    for (const quiet of quietPaintIds) {
      expect(isCustodesSkin(quiet)).toBe(false);
    }
    for (const faction of factionPaints) {
      if (faction.id !== "custodes") {
        expect(isCustodesSkin(faction.id)).toBe(false);
      }
    }
  });

  test("factionSealClassName returns faction-seal + custodes-seal for custodes, faction-seal for other flagships, and empty string for quiet/palette-only paints", () => {
    const custodesSeal = factionSealClassName("custodes");
    expect(custodesSeal).toContain("faction-seal");
    expect(custodesSeal).toContain("custodes-seal");
    expect(custodesSeal).toContain("var(--desk-cloth)");

    for (const id of [
      "sisters-of-silence",
      "necrons",
      "sororitas",
      "dark-angels",
      "iron-hands",
      "mechanicus",
      "black-templars",
      "aeldari",
      "drukhari",
      "world-eaters",
      "dark-mechanicum",
      "blood-angels",
      "thousand-sons",
    ] as const) {
      const seal = factionSealClassName(id);
      expect(seal.length).toBeGreaterThan(0);
      expect(seal).toContain("faction-seal");
      expect(seal).toContain(`${id}-seal`);
      expect(seal).toContain("var(--desk-cloth)");
    }

    for (const quiet of quietPaintIds) {
      expect(factionSealClassName(quiet)).toBe("");
    }
  });

  test("shieldHostOptions exposes all 4 Custodes hosts with complete metadata", () => {
    expect(shieldHostOptions.map((h) => h.id)).toEqual([
      "shadowkeepers",
      "aquilan-shield",
      "solar-watch",
      "dread-host",
    ]);
    for (const host of shieldHostOptions) {
      expect(host.label.trim().length).toBeGreaterThan(0);
      expect(host.gist.trim().length).toBeGreaterThan(0);
      expect(host.swatch).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  test("normalizeStoredHost falls back safely to shadowkeepers", () => {
    expect(normalizeStoredHost(null)).toBe("shadowkeepers");
    expect(normalizeStoredHost("")).toBe("shadowkeepers");
    expect(normalizeStoredHost("invalid-host")).toBe("shadowkeepers");
    expect(normalizeStoredHost("aquilan-shield")).toBe("aquilan-shield");
    expect(normalizeStoredHost("solar-watch")).toBe("solar-watch");
    expect(normalizeStoredHost("dread-host")).toBe("dread-host");
    expect(normalizeStoredHost("shadowkeepers")).toBe("shadowkeepers");
  });
});
