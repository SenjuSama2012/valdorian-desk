import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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

function extractBlock(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = [...css.matchAll(new RegExp(`^${escaped}\\s*\\{([\\s\\S]*?)\\}`, "gm"))];
  const block = matches.find((m) => m[1]?.includes("--desk-bg"))?.[1];
  if (!block) {
    throw new Error(`Missing CSS block with --desk-bg for ${selector}`);
  }
  const tokens: Record<string, string> = {};
  for (const line of block.split("\n")) {
    const kv = line.match(/(--desk-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/);
    if (kv?.[1] && kv[2]) {
      tokens[kv[1]] = kv[2];
    }
  }
  return tokens;
}

function extractHostBlock(css: string, hostId: string): Record<string, string> {
  const selector = `html[data-paint="custodes"][data-host="${hostId}"]`;
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`^${escaped}\\s*\\{([\\s\\S]*?)\\}`, "m"));
  if (!match?.[1]) {
    throw new Error(`Missing CSS host block for ${selector}`);
  }
  const tokens: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const kv = line.match(/(--desk-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/);
    if (kv?.[1] && kv[2]) {
      tokens[kv[1]] = kv[2];
    }
  }
  return tokens;
}

describe("WCAG AA contrast across Custodes Shield Host cloth tokens", () => {
  const css = readFileSync(new URL("./styles/globals.css", import.meta.url), "utf8");
  for (const host of shieldHostOptions) {
    test(`custodes host ${host.id} passes WCAG AA >= 4.5:1 for cloth-ink on cloth`, () => {
      const tokens = extractHostBlock(css, host.id);
      const cloth = tokens["--desk-cloth"];
      const clothInk = tokens["--desk-cloth-ink"];
      expect(cloth).toBeDefined();
      expect(clothInk).toBeDefined();
      expect(contrastRatio(clothInk ?? "", cloth ?? "")).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("WCAG AA contrast across all 14 paints (Light & Dark)", () => {
  const css = readFileSync(new URL("./styles/globals.css", import.meta.url), "utf8");
  const allPaints = [
    ...standardPaints.map((p) => p.id),
    ...factionPaints.map((p) => p.id),
  ];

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
        const tokens = extractBlock(css, selector);
        const bg = tokens["--desk-bg"];
        const surface = tokens["--desk-surface"];
        const ink = tokens["--desk-ink"];
        const inkSoft = tokens["--desk-ink-soft"];
        const accent = tokens["--desk-accent"];
        const accentInk = tokens["--desk-accent-ink"];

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
        if (tokens["--desk-warn"]) {
          expect(contrastRatio(tokens["--desk-warn"], surface ?? "")).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});
