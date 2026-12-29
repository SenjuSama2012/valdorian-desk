import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { FACTION_SKIN_MANIFESTS } from "./faction/registry";
import { factionPaints, shieldHostOptions, standardPaints } from "./look";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function linearToSrgb(c: number): number {
  const clamped = clamp01(c);
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function oklchToHex(raw: string): string | null {
  const m = raw.match(
    /^oklch\(\s*([0-9.]+)(%?)\s+([0-9.]+)\s+([0-9.]+)(?:deg)?\s*\)$/i,
  );
  if (!m?.[1] || !m[3] || !m[4]) return null;
  const L = m[2] === "%" ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
  const C = parseFloat(m[3]);
  const hRad = (parseFloat(m[4]) * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const mm = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * mm + 1.7076147010 * s;

  const toHex = (v: number) => Math.round(clamp01(linearToSrgb(v)) * 255).toString(16).padStart(2, "0");
  return `#${toHex(rLin)}${toHex(gLin)}${toHex(bLin)}`;
}

function colorToRgb(color: string): [number, number, number] {
  if (color.startsWith("oklch(")) {
    const converted = oklchToHex(color);
    if (converted) return hexToRgb(converted);
  }
  return hexToRgb(color);
}

function relativeLuminance(color: string): number {
  const [r, g, b] = colorToRgb(color).map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function compositeLinearSrgb(fgColor: string, fgAlpha: number, bgColor: string): string {
  const fg = colorToRgb(fgColor).map(srgbToLinear);
  const bg = colorToRgb(bgColor).map(srgbToLinear);
  const mix = (i: number) =>
    Math.round(clamp01(linearToSrgb((fg[i] ?? 0) * fgAlpha + (bg[i] ?? 0) * (1 - fgAlpha))) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${mix(0)}${mix(1)}${mix(2)}`;
}

function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

type CssRuleBlock = {
  readonly selectors: readonly string[];
  readonly declarations: Readonly<Record<string, string>>;
};

function normalizeSelector(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

function parseDeclarations(body: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const part of body.split(";")) {
    const trimmed = part.trim();
    const match = trimmed.match(
      /^(--desk-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6}|oklch\([^)]+\)|var\(--desk-[a-z0-9-]+\))$/,
    );
    if (match?.[1] && match[2]) {
      tokens[match[1]] = match[2];
    }
  }
  return tokens;
}

/**
 * Parses top-level CSS rule blocks, splitting comma-separated selector lists
 * and capturing `--desk-*` hex and `var(--desk-*)` declarations in source order.
 */
function parseCssRules(css: string): CssRuleBlock[] {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRuleBlock[] = [];
  let depth = 0;
  let quote: string | null = null;
  let headerStart = 0;
  let currentHeader = "";
  let bodyStart = 0;

  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (quote !== null) {
      if (ch === "\\" && i + 1 < stripped.length) {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ";" && depth === 0) {
      headerStart = i + 1;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) {
        currentHeader = stripped.slice(headerStart, i).trim();
        bodyStart = i + 1;
      }
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        const body = stripped.slice(bodyStart, i);
        if (currentHeader.length > 0 && !currentHeader.startsWith("@")) {
          const selectors = currentHeader
            .split(",")
            .map(normalizeSelector)
            .filter((s) => s.length > 0);
          const declarations = parseDeclarations(body);
          if (selectors.length > 0 && Object.keys(declarations).length > 0) {
            rules.push({ selectors, declarations });
          }
        }
        headerStart = i + 1;
        currentHeader = "";
      }
    }
  }

  return rules;
}

function collectTokens(
  rules: readonly CssRuleBlock[],
  selector: string,
): Record<string, string> {
  const target = normalizeSelector(selector);
  const merged: Record<string, string> = {};
  for (const rule of rules) {
    if (rule.selectors.includes(target)) {
      Object.assign(merged, rule.declarations);
    }
  }
  return merged;
}

function resolveHexToken(
  tokens: Readonly<Record<string, string>>,
  key: string,
  maxDepth = 5,
): string | undefined {
  let current = tokens[key];
  let steps = 0;
  while (current !== undefined && steps < maxDepth) {
    if (/^#[0-9a-fA-F]{6}$/.test(current)) {
      return current;
    }
    if (current.startsWith("oklch(")) {
      return oklchToHex(current) ?? undefined;
    }
    const varMatch = current.match(/^var\((--desk-[a-z0-9-]+)\)$/);
    if (!varMatch?.[1]) {
      return undefined;
    }
    current = tokens[varMatch[1]];
    steps += 1;
  }
  return undefined;
}

const THEME_CSS_FILES = [
  "./styles/globals.css",
  "./styles/coats/modern.css",
  "./styles/coats/factions-imperium.css",
  "./styles/coats/factions-loyalist.css",
  "./styles/coats/factions-chaos.css",
  "./styles/coats/factions-xenos.css",
  "./styles/coats/faction-metamorphosis.css",
] as const;

const css = THEME_CSS_FILES.map((rel) =>
  readFileSync(new URL(rel, import.meta.url), "utf8"),
).join("\n");
const parsedRules = parseCssRules(css);

describe("Circadian data-phase composited contrast preserves WCAG AA >= 4.5:1", () => {
  const phases = [
    { id: "morning", tint: "oklch(0.88 0.045 85)", opacity: 0.04 },
    { id: "afternoon", tint: "oklch(0.92 0.025 90)", opacity: 0.02 },
    { id: "dusk", tint: "oklch(0.72 0.065 45)", opacity: 0.05 },
    { id: "nocturnal", tint: "oklch(0.28 0.045 265)", opacity: 0.07 },
  ] as const;

  for (const dark of [false, true]) {
    const baseTokens = collectTokens(parsedRules, dark ? "html.dark" : ":root");
    const bg = resolveHexToken(baseTokens, "--desk-bg") ?? "#000000";
    const surface = resolveHexToken(baseTokens, "--desk-surface") ?? "#000000";
    const ink = resolveHexToken(baseTokens, "--desk-ink") ?? "#000000";
    const inkSoft = resolveHexToken(baseTokens, "--desk-ink-soft") ?? "#000000";

    for (const phase of phases) {
      test(`neutral (${dark ? "dark" : "light"}) + data-phase="${phase.id}" stays >= 4.5:1`, () => {
        const tintedBg = compositeLinearSrgb(phase.tint, phase.opacity, bg);
        const tintedSurface = compositeLinearSrgb(phase.tint, phase.opacity, surface);
        expect(contrastRatio(ink, tintedBg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(ink, tintedSurface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(inkSoft, tintedSurface)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe("WCAG AA contrast across all 27 flagship factions x 4 sub-factions x Light & Dark (216 combos)", () => {
  for (const manifest of FACTION_SKIN_MANIFESTS.values()) {
    for (const subFaction of manifest.subFactions) {
      for (const dark of [false, true]) {
        const mode = dark ? "dark" : "light";
        const baseSelector = dark
          ? `html.dark[data-paint="${manifest.id}"]`
          : `html[data-paint="${manifest.id}"]`;
        const subSelector = dark
          ? `html.dark[data-paint="${manifest.id}"][data-subfaction="${subFaction.id}"]`
          : `html[data-paint="${manifest.id}"][data-subfaction="${subFaction.id}"]`;

        test(`${manifest.id} / ${subFaction.id} (${mode}) passes WCAG AA >= 4.5:1 across all 8 contrast pairs`, () => {
          const baseTokens = collectTokens(parsedRules, baseSelector);
          const subTokens = collectTokens(parsedRules, subSelector);
          expect(Object.keys(baseTokens).length).toBeGreaterThan(0);
          expect(Object.keys(subTokens).length).toBeGreaterThan(0);

          const merged: Record<string, string> = { ...baseTokens, ...subTokens };

          const bg = resolveHexToken(merged, "--desk-bg");
          const surface = resolveHexToken(merged, "--desk-surface");
          const surface2 = resolveHexToken(merged, "--desk-surface-2");
          const ink = resolveHexToken(merged, "--desk-ink");
          const inkSoft = resolveHexToken(merged, "--desk-ink-soft");
          const accent = resolveHexToken(merged, "--desk-accent");
          const accentInk = resolveHexToken(merged, "--desk-accent-ink");
          const cloth = resolveHexToken(merged, "--desk-cloth");
          const clothInk = resolveHexToken(merged, "--desk-cloth-ink");
          const ornament = resolveHexToken(merged, "--desk-ornament");
          const gold = resolveHexToken(merged, "--desk-gold");

          expect(bg).toBeDefined();
          expect(surface).toBeDefined();
          expect(surface2).toBeDefined();
          expect(ink).toBeDefined();
          expect(inkSoft).toBeDefined();
          expect(accent).toBeDefined();
          expect(accentInk).toBeDefined();
          expect(cloth).toBeDefined();
          expect(clothInk).toBeDefined();
          expect(ornament).toBeDefined();
          expect(gold).toBe(ornament);

          // 8 required WCAG AA pairs per combo (112 combos x 8 = 896 pairs)
          expect(contrastRatio(ink ?? "", bg ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(ink ?? "", surface ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(inkSoft ?? "", surface ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(inkSoft ?? "", surface2 ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(accentInk ?? "", accent ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(clothInk ?? "", cloth ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(ornament ?? "", surface ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(ornament ?? "", bg ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(gold ?? "", surface ?? "")).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(gold ?? "", bg ?? "")).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }
});

describe("WCAG AA contrast across Custodes legacy [data-host] selector parity", () => {
  for (const host of shieldHostOptions) {
    for (const dark of [false, true]) {
      const mode = dark ? "dark" : "light";
      const baseSelector = dark ? 'html.dark[data-paint="custodes"]' : 'html[data-paint="custodes"]';
      const hostSelector = dark
        ? `html.dark[data-paint="custodes"][data-host="${host.id}"]`
        : `html[data-paint="custodes"][data-host="${host.id}"]`;

      test(`custodes [data-host="${host.id}"] (${mode}) merges identically and passes WCAG AA`, () => {
        const merged = {
          ...collectTokens(parsedRules, baseSelector),
          ...collectTokens(parsedRules, hostSelector),
        };
        const cloth = resolveHexToken(merged, "--desk-cloth");
        const clothInk = resolveHexToken(merged, "--desk-cloth-ink");
        const ornament = resolveHexToken(merged, "--desk-ornament");
        const surface = resolveHexToken(merged, "--desk-surface");
        expect(cloth).toBeDefined();
        expect(clothInk).toBeDefined();
        expect(ornament).toBeDefined();
        expect(surface).toBeDefined();
        expect(contrastRatio(clothInk ?? "", cloth ?? "")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(ornament ?? "", surface ?? "")).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe("WCAG AA contrast across all 39 paints (Light & Dark)", () => {
  const allPaints = [
    ...standardPaints.map((p) => p.id),
    ...factionPaints.map((p) => p.id),
  ];

  test("registers all 39 paints (12 Modern Minimalism + 27 Warhammer 40K)", () => {
    expect(standardPaints).toHaveLength(12);
    expect(factionPaints).toHaveLength(27);
    expect(allPaints).toHaveLength(39);
    expect(factionPaints[0]?.id).toBe("custodes");
    expect(factionPaints[1]?.id).toBe("sisters-of-silence");
  });

  for (const paintId of allPaints) {
    for (const dark of [false, true]) {
      const selector =
        paintId === "neutral"
          ? dark
            ? "html.dark"
            : ":root"
          : dark
            ? `html.dark[data-paint="${paintId}"]`
            : `html[data-paint="${paintId}"]`;

      test(`${paintId} (${dark ? "dark" : "light"}) passes WCAG AA >= 4.5:1`, () => {
        const tokens = collectTokens(parsedRules, selector);
        const bg = resolveHexToken(tokens, "--desk-bg");
        const surface = resolveHexToken(tokens, "--desk-surface");
        const ink = resolveHexToken(tokens, "--desk-ink");
        const inkSoft = resolveHexToken(tokens, "--desk-ink-soft");
        const accent = resolveHexToken(tokens, "--desk-accent");
        const accentInk = resolveHexToken(tokens, "--desk-accent-ink");

        expect(bg).toBeDefined();
        expect(surface).toBeDefined();
        expect(ink).toBeDefined();
        expect(inkSoft).toBeDefined();
        expect(accent).toBeDefined();
        expect(accentInk).toBeDefined();

        expect(contrastRatio(ink ?? "", bg ?? "")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(ink ?? "", surface ?? "")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(inkSoft ?? "", surface ?? "")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(accentInk ?? "", accent ?? "")).toBeGreaterThanOrEqual(4.5);
        const warn = resolveHexToken(tokens, "--desk-warn");
        if (warn) {
          expect(contrastRatio(warn, surface ?? "")).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});
