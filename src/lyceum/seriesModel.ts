import type { DraftRecord } from "@/desk";
import { sanitizeWordGoalKey } from "@/desk/tierCHelpers";
import { computeWritingStats, parseFrontmatter, type DocRef } from "./lyceumModel";
import type { DocBuffer } from "./lyceumWorkspace";

export type SeriesMember = {
  docKey: string;
  ref: DocRef;
  title: string;
  seriesSlug: string;
  order: number;
  words: number;
  goalWords: number | null;
  readOnly: boolean;
  body: string;
};

export type SeriesGroup = {
  slug: string;
  members: SeriesMember[];
  totalWords: number;
  totalGoalWords: number;
};

function extractSeriesSlugFromTags(tags: readonly string[]): string | null {
  for (const tag of tags) {
    const clean = tag.trim().replace(/^#/, "");
    if (clean.toLowerCase().startsWith("series/")) {
      const slug = clean.slice("series/".length).trim();
      if (slug.length > 0) return slug;
    }
  }
  return null;
}

function parseSeriesMeta(
  rawBody: string,
  extraTags: readonly string[] = [],
): { slug: string; order: number; cleanBody: string } | null {
  const { properties, body } = parseFrontmatter(rawBody);
  const propMap = new Map<string, string>();
  for (const p of properties) {
    propMap.set(p.key.trim().toLowerCase(), p.value.trim());
  }
  const yamlSeries = propMap.get("series");
  const yamlTagsRaw = propMap.get("tags") ?? "";
  const yamlTags = yamlTagsRaw
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const slug =
    (yamlSeries && yamlSeries.length > 0 ? yamlSeries : null) ??
    extractSeriesSlugFromTags(extraTags) ??
    extractSeriesSlugFromTags(yamlTags);
  if (!slug) return null;

  const rawOrder = propMap.get("series_order");
  const parsedOrder = rawOrder !== undefined ? Number.parseInt(rawOrder, 10) : Number.NaN;
  const order = Number.isFinite(parsedOrder) ? parsedOrder : 9999;
  return { slug, order, cleanBody: body };
}

/**
 * Pure zero-schema Series Manifest builder grouping Desk Drafts and open/cached Vault buffers
 * by YAML `series:` or `#series/<slug>` tags, sorted by `series_order`.
 */
export function buildSeriesGroups(
  drafts: readonly DraftRecord[],
  buffers: Readonly<Record<string, DocBuffer>>,
  wordGoals: Readonly<Record<string, number>> = {},
): SeriesGroup[] {
  const byKey = new Map<string, SeriesMember>();

  for (const draft of drafts) {
    const docKey = `draft:${draft.id}`;
    const buf = buffers[docKey];
    const sourceBody = buf ? buf.body : draft.body;
    const title = buf ? buf.title : draft.title;
    const extraTags = buf
      ? buf.tagsText.split(",").map((t) => t.trim()).filter(Boolean)
      : draft.tags;
    const meta = parseSeriesMeta(sourceBody, extraTags);
    if (!meta) continue;
    const ref: DocRef = { kind: "draft", draftId: draft.id };
    const goalKey = sanitizeWordGoalKey(ref);
    const goalWords = goalKey && wordGoals[goalKey] ? wordGoals[goalKey] : null;
    byKey.set(docKey, {
      docKey,
      ref,
      title: title || "Untitled",
      seriesSlug: meta.slug,
      order: meta.order,
      words: computeWritingStats(meta.cleanBody).words,
      goalWords,
      readOnly: false,
      body: meta.cleanBody,
    });
  }

  for (const buf of Object.values(buffers)) {
    if (buf.ref.kind !== "vault") continue;
    const combinedRaw = buf.rawFrontmatter ? `${buf.rawFrontmatter}\n${buf.body}` : buf.body;
    const meta = parseSeriesMeta(combinedRaw);
    if (!meta) continue;
    const goalKey = sanitizeWordGoalKey(buf.ref);
    const goalWords = goalKey && wordGoals[goalKey] ? wordGoals[goalKey] : null;
    byKey.set(buf.key, {
      docKey: buf.key,
      ref: buf.ref,
      title: buf.title || "Untitled",
      seriesSlug: meta.slug,
      order: meta.order,
      words: computeWritingStats(buf.body).words,
      goalWords,
      readOnly: buf.readOnly,
      body: buf.body,
    });
  }

  const groupMap = new Map<string, SeriesMember[]>();
  for (const member of byKey.values()) {
    const key = member.seriesSlug.toLowerCase();
    const list = groupMap.get(key) ?? [];
    list.push(member);
    groupMap.set(key, list);
  }

  const groups: SeriesGroup[] = [];
  for (const members of groupMap.values()) {
    members.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    const slug = members[0]?.seriesSlug ?? "series";
    groups.push({
      slug,
      members,
      totalWords: members.reduce((sum, m) => sum + m.words, 0),
      totalGoalWords: members.reduce((sum, m) => sum + (m.goalWords ?? 0), 0),
    });
  }
  groups.sort((a, b) => a.slug.localeCompare(b.slug));
  return groups;
}

/**
 * Updates or inserts a single scalar YAML frontmatter key (`series_order`) inside a YAML block.
 */
export function upsertYamlScalarInFrontmatter(
  rawFrontmatter: string,
  key: string,
  value: string,
): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const keyRe = new RegExp(`^(${escapedKey}\\s*:\\s*).*$`, "im");
  const trimmed = rawFrontmatter.trim();
  if (!trimmed) {
    return `---\n${key}: ${value}\n---`;
  }
  if (keyRe.test(trimmed)) {
    return trimmed.replace(keyRe, `$1${value}`);
  }
  const lines = trimmed.split(/\r?\n/);
  if (lines[0]?.trim() === "---" && lines[lines.length - 1]?.trim() === "---" && lines.length >= 2) {
    lines.splice(lines.length - 1, 0, `${key}: ${value}`);
    return lines.join("\n");
  }
  return `---\n${key}: ${value}\n---\n${trimmed}`;
}

export function compileSeriesManuscript(group: SeriesGroup): { title: string; body: string } {
  const body = group.members
    .map((m) => `## ${m.title}\n\n${m.body.trim()}`)
    .join("\n\n---\n\n");
  return {
    title: `${group.slug} — Compiled Manuscript`,
    body,
  };
}
