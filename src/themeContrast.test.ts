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

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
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
      /^(--desk-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6}|var\(--desk-[a-z0-9-]+\))$/,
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
    const varMatch = current.match(/^var\((--desk-[a-z0-9-]+)\)$/);
    if (!varMatch?.[1]) {
      return undefined;
    }
    current = tokens[varMatch[1]];
    steps += 1;
  }
  return undefined;
}

const css = readFileSync(new URL("./styles/globals.css", import.meta.url), "utf8");
const parsedRules = parseCssRules(css);

describe("WCAG AA contrast across all 14 flagship factions x 4 sub-factions x Light & Dark (112 combos / 896 pairs)", () => {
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

describe("WCAG AA contrast across all 26 paints (Light & Dark)", () => {
  const allPaints = [
    ...standardPaints.map((p) => p.id),
    ...factionPaints.map((p) => p.id),
  ];

  test("registers all 26 paints (12 Modern Minimalism + 14 Warhammer 40K)", () => {
    expect(standardPaints).toHaveLength(12);
    expect(factionPaints).toHaveLength(14);
    expect(allPaints).toHaveLength(26);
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
