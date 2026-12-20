import type { LyceumTreeSortMode } from "@/desk/roomUiState";
import { parseWikiLinkRaw } from "./wikilinkModel";

export type DocRef =
  | { kind: "draft"; draftId: number }
  | { kind: "vault"; vaultId: string; relPath: string };

export function docKey(ref: DocRef): string {
  return ref.kind === "draft" ? `draft:${ref.draftId}` : `vault:${ref.vaultId}:${ref.relPath}`;
}

export type FrontmatterProperty = {
  key: string;
  value: string;
};

export type ParsedFrontmatter = {
  hasFrontmatter: boolean;
  rawFrontmatter: string | null;
  properties: FrontmatterProperty[];
  body: string;
};

export function parseFrontmatter(raw: string): ParsedFrontmatter {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
  if (!match) {
    return {
      hasFrontmatter: false,
      rawFrontmatter: null,
      properties: [],
      body: raw,
    };
  }
  const fullHeader = match[0];
  const inner = match[1] ?? "";
  const body = raw.slice(fullHeader.length);
  const properties: FrontmatterProperty[] = [];

  const lines = inner.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      i += 1;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0 || /^\s/.test(line)) {
      i += 1;
      continue;
    }
    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();
    if (rest.length > 0) {
      properties.push({ key, value: rest });
      i += 1;
      continue;
    }
    // Collect indented multi-line list items for display
    const listItems: string[] = [];
    let j = i + 1;
    while (j < lines.length) {
      const sub = lines[j] ?? "";
      if (!/^\s+/.test(sub)) {
        break;
      }
      const itemMatch = /^\s*-\s+(.*)$/.exec(sub);
      if (itemMatch && itemMatch[1]) {
        listItems.push(itemMatch[1].trim());
      } else if (sub.trim().length > 0) {
        listItems.push(sub.trim());
      }
      j += 1;
    }
    properties.push({ key, value: listItems.join(", ") });
    i = j;
  }

  return {
    hasFrontmatter: true,
    rawFrontmatter: fullHeader,
    properties,
    body,
  };
}

export function recombineFrontmatter(rawFrontmatter: string | null, body: string): string {
  if (!rawFrontmatter) {
    return body;
  }
  return `${rawFrontmatter}${body}`;
}

export type HeadingItem = {
  level: 1 | 2 | 3 | 4;
  text: string;
  line: number;
  slug: string;
};

const FENCE_MARKER_RE = /^\s*(`{3,}|~{3,})/;

function updateFenceMarker(openMarker: string | null, line: string): { nextMarker: string | null; isFenceLine: boolean } {
  const match = FENCE_MARKER_RE.exec(line);
  if (!match) {
    return { nextMarker: openMarker, isFenceLine: openMarker !== null };
  }
  const marker = match[1] ?? "";
  if (openMarker === null) {
    return { nextMarker: marker, isFenceLine: true };
  }
  if (marker[0] === openMarker[0] && marker.length >= openMarker.length) {
    return { nextMarker: null, isFenceLine: true };
  }
  return { nextMarker: openMarker, isFenceLine: true };
}

export function extractHeadings(body: string): HeadingItem[] {
  const headings: HeadingItem[] = [];
  const lines = body.split(/\r?\n/);
  let openFence: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const fence = updateFenceMarker(openFence, line);
    openFence = fence.nextMarker;
    if (fence.isFenceLine) {
      continue;
    }
    const match = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (!match) {
      continue;
    }
    const hashes = match[1] ?? "#";
    const text = (match[2] ?? "").trim();
    if (!text) {
      continue;
    }
    const len = hashes.length;
    const level: 1 | 2 | 3 | 4 = len === 1 ? 1 : len === 2 ? 2 : len === 3 ? 3 : 4;
    const slug = text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    headings.push({ level, text, line: i + 1, slug: slug || `h-${i + 1}` });
  }
  return headings;
}

/**
 * Finds the next heading index after `index` that is not nested under `headings[index]`
 * (i.e., first subsequent heading with `level <= headings[index].level`), or `-1` if none exists.
 */
export function findNextNonDescendantHeadingIndex(
  headings: readonly Pick<HeadingItem, "level">[],
  index: number,
): number {
  if (!Number.isInteger(index) || index < 0 || index >= headings.length) {
    return -1;
  }
  const current = headings[index];
  if (!current) {
    return -1;
  }
  for (let i = index + 1; i < headings.length; i += 1) {
    const candidate = headings[i];
    if (candidate && candidate.level <= current.level) {
      return i;
    }
  }
  return -1;
}

/**
 * Reorders a Markdown heading section (including its nested subheadings) from
 * `fromIndex` to `toIndex` in linear time relative to the document lines.
 * Skips both ``` and ~~~ fenced code blocks. Returns `markdown` unchanged on
 * invalid indices, no-op moves, or attempts to move a heading inside its own subtree.
 */
export function reorderMarkdownHeadingSection(
  markdown: string,
  fromIndex: number,
  toIndex: number,
): string {
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex === toIndex
  ) {
    return markdown;
  }

  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const hadTrailingNewline = markdown.endsWith(lineEnding);
  const bodyWithoutTrailing = hadTrailingNewline
    ? markdown.slice(0, markdown.length - lineEnding.length)
    : markdown;
  const lines = bodyWithoutTrailing.length === 0 ? [] : bodyWithoutTrailing.split(/\r?\n/);

  const headings: Array<{ lineIdx: number; level: number }> = [];
  let openFence: string | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const fence = updateFenceMarker(openFence, line);
    openFence = fence.nextMarker;
    if (fence.isFenceLine) {
      continue;
    }
    const match = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (!match) {
      continue;
    }
    const text = (match[2] ?? "").trim();
    if (!text) {
      continue;
    }
    headings.push({ lineIdx: i, level: (match[1] ?? "#").length });
  }

  if (fromIndex >= headings.length || toIndex >= headings.length) {
    return markdown;
  }

  const fromH = headings[fromIndex];
  const toH = headings[toIndex];
  if (!fromH || !toH) {
    return markdown;
  }

  const sectionEnd = (idx: number): number => {
    const startHeading = headings[idx];
    if (!startHeading) return lines.length;
    for (let k = idx + 1; k < headings.length; k += 1) {
      const candidate = headings[k];
      if (candidate && candidate.level <= startHeading.level) {
        return candidate.lineIdx;
      }
    }
    return lines.length;
  };

  const fromStart = fromH.lineIdx;
  const fromEnd = sectionEnd(fromIndex);

  // Moving a parent heading into its own nested child is a no-op
  if (toH.lineIdx >= fromStart && toH.lineIdx < fromEnd) {
    return markdown;
  }

  const toStart = toH.lineIdx;
  const toEnd = sectionEnd(toIndex);

  let nextLines: string[];

  if (toIndex < fromIndex) {
    // Moving section UP before `toStart`
    let moving = lines.slice(fromStart, fromEnd);
    let prefixEnd = fromStart;
    if (
      fromEnd === lines.length &&
      fromStart > toStart &&
      lines[fromStart - 1] === "" &&
      moving[moving.length - 1] !== ""
    ) {
      prefixEnd = fromStart - 1;
      moving = [...moving, ""];
    }
    nextLines = [
      ...lines.slice(0, toStart),
      ...moving,
      ...lines.slice(toStart, prefixEnd),
      ...lines.slice(fromEnd),
    ];
  } else {
    // Moving section DOWN after `toEnd`
    let moving = lines.slice(fromStart, fromEnd);
    if (
      toEnd === lines.length &&
      moving.length > 0 &&
      moving[moving.length - 1] === "" &&
      lines[toEnd - 1] !== ""
    ) {
      moving = ["", ...moving.slice(0, moving.length - 1)];
    }
    nextLines = [
      ...lines.slice(0, fromStart),
      ...lines.slice(fromEnd, toEnd),
      ...moving,
      ...lines.slice(toEnd),
    ];
  }

  const joined = nextLines.join(lineEnding);
  return hadTrailingNewline ? `${joined}${lineEnding}` : joined;
}

export function extractWikiLinks(body: string): string[] {
  const found: string[] = [];
  const lines = body.split(/\r?\n/);
  let inFence = false;
  const wikiPattern = /\[\[([^[\]]+)\]\]/g;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }
    const strippedInlineCode = line.replace(/`[^`]*`/g, "");
    let match: RegExpExecArray | null;
    wikiPattern.lastIndex = 0;
    while ((match = wikiPattern.exec(strippedInlineCode)) !== null) {
      const parsed = parseWikiLinkRaw(match[1] ?? "");
      const target = parsed.target.trim();
      if (target.length > 0 && !found.some((x) => x.toLowerCase() === target.toLowerCase())) {
        found.push(target);
      }
    }
  }
  return found;
}

export type IndexDoc = {
  key: string;
  ref: DocRef;
  title: string;
  body: string;
  readOnly: boolean;
};

export type BacklinkHit = {
  docKey: string;
  ref: DocRef;
  title: string;
  snippet: string;
  line: number;
  readOnly: boolean;
};

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function computeBacklinks(
  targetTitle: string,
  allDocs: readonly IndexDoc[],
  excludeKey: string,
  targetRelPath?: string | null,
): { linked: BacklinkHit[]; unlinked: BacklinkHit[] } {
  const cleanTitle = targetTitle.trim();
  const cleanRelPath = (targetRelPath ?? "").trim();
  if (cleanTitle.length < 2 && cleanRelPath.length === 0) {
    return { linked: [], unlinked: [] };
  }
  const lowerTarget = cleanTitle.toLowerCase();
  const lowerRelPath = cleanRelPath.toLowerCase();
  const wordRegex =
    cleanTitle.length >= 2 ? new RegExp(`\\b${escapeRegExp(cleanTitle)}\\b`, "i") : null;

  const linked: BacklinkHit[] = [];
  const unlinked: BacklinkHit[] = [];

  for (const doc of allDocs) {
    if (doc.key === excludeKey) {
      continue;
    }
    const links = extractWikiLinks(doc.body);
    const hasWikiLink = links.some((link) => {
      const lower = link.toLowerCase();
      if (cleanTitle.length >= 2 && lower === lowerTarget) {
        return true;
      }
      if (lowerRelPath.length > 0) {
        if (lower === `note:${lowerRelPath}`) {
          return true;
        }
        if (lower.startsWith("note:") && lower.endsWith(`:${lowerRelPath}`)) {
          return true;
        }
      }
      return false;
    });

    const lines = doc.body.split(/\r?\n/);
    if (hasWikiLink) {
      const idx = lines.findIndex((line) => {
        const lowerLine = line.toLowerCase();
        if (cleanTitle.length >= 2 && lowerLine.includes(`[[${lowerTarget}`)) {
          return true;
        }
        if (
          lowerRelPath.length > 0 &&
          lowerLine.includes("[[note:") &&
          lowerLine.includes(lowerRelPath)
        ) {
          return true;
        }
        return false;
      });
      const lineNum = idx >= 0 ? idx + 1 : 1;
      const snippet = (idx >= 0 ? lines[idx] ?? "" : "").trim().slice(0, 140);
      linked.push({
        docKey: doc.key,
        ref: doc.ref,
        title: doc.title,
        snippet,
        line: lineNum,
        readOnly: doc.readOnly,
      });
      continue;
    }

    if (!wordRegex) {
      continue;
    }

    let inFence = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) {
        continue;
      }
      if (wordRegex.test(line)) {
        unlinked.push({
          docKey: doc.key,
          ref: doc.ref,
          title: doc.title,
          snippet: line.trim().slice(0, 140),
          line: i + 1,
          readOnly: doc.readOnly,
        });
        break;
      }
    }
  }

  return { linked, unlinked };
}

export type TreeItem = {
  key: string;
  ref: DocRef;
  title: string;
  folder: string;
  readOnly: boolean;
  mtimeMs?: number;
};

export type FolderNode = {
  name: string;
  path: string;
  children: FolderNode[];
  items: TreeItem[];
};

function ensureFolderPath(root: FolderNode, cleanFolder: string): FolderNode {
  const parts = cleanFolder.split("/").filter((p) => p.length > 0);
  let node = root;
  let currentPath = "";
  for (const part of parts) {
    currentPath = currentPath ? `${currentPath}/${part}` : part;
    let next = node.children.find((child) => child.name.toLowerCase() === part.toLowerCase());
    if (!next) {
      next = { name: part, path: currentPath, children: [], items: [] };
      node.children.push(next);
    }
    node = next;
  }
  return node;
}

export function buildFolderTree(
  items: readonly TreeItem[],
  emptyFolders: readonly string[] = [],
  sortMode: LyceumTreeSortMode = "alpha_asc",
  filterQuery = "",
): FolderNode {
  const root: FolderNode = { name: "", path: "", children: [], items: [] };
  const q = filterQuery.trim().toLowerCase();

  for (const rawFolder of emptyFolders) {
    const cleanFolder = rawFolder
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "")
      .trim();
    if (!cleanFolder) continue;
    if (q.length > 0 && !cleanFolder.toLowerCase().includes(q)) continue;
    ensureFolderPath(root, cleanFolder);
  }

  for (const item of items) {
    const cleanFolder = item.folder
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "")
      .trim();
    if (q.length > 0) {
      const titleHit = item.title.toLowerCase().includes(q);
      const folderHit = cleanFolder.toLowerCase().includes(q);
      if (!titleHit && !folderHit) continue;
    }
    if (!cleanFolder) {
      root.items.push(item);
      continue;
    }
    const node = ensureFolderPath(root, cleanFolder);
    node.items.push(item);
  }

  const sortNode = (node: FolderNode) => {
    node.children.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    node.items.sort((a, b) => {
      if (sortMode === "mtime_desc") {
        const diff = (b.mtimeMs ?? 0) - (a.mtimeMs ?? 0);
        if (diff !== 0) return diff;
      }
      return a.title.toLowerCase().localeCompare(b.title.toLowerCase());
    });
    for (const child of node.children) {
      sortNode(child);
    }
  };
  sortNode(root);
  return root;
}

export type WritingStats = {
  words: number;
  chars: number;
  readingMinutes: number;
};

export function computeWritingStats(body: string): WritingStats {
  const trimmed = body.trim();
  const words = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
  const chars = body.length;
  const readingMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 225));
  return { words, chars, readingMinutes };
}

export type NoteTemplate = {
  readonly id: string;
  readonly label: string;
  readonly defaultTitle: string;
  readonly body: string;
};

export const NOTE_TEMPLATES: readonly NoteTemplate[] = [
  {
    id: "daily",
    label: "Daily Note",
    defaultTitle: "{{date}}",
    body: "# {{date}}\n\n## Intent\n- [ ] \n\n## Notes & Synthesis\n\n## End-of-Day Reflection\n",
  },
  {
    id: "research",
    label: "Research Synthesis",
    defaultTitle: "Research — {{title}}",
    body: "# {{title}}\n\n> [!NOTE] Question\n> What core question is this note answering?\n\n## Key Findings\n- \n\n## Sources & Links\n- \n\n## Open Threads\n- [ ] \n",
  },
  {
    id: "essay",
    label: "Essay Outline",
    defaultTitle: "{{title}}",
    body: "# {{title}}\n\n## Thesis\n\n## I. Opening\n\n## II. Core Argument\n\n## III. Counterarguments\n\n## IV. Conclusion\n",
  },
  {
    id: "meeting",
    label: "Meeting Log",
    defaultTitle: "Meeting — {{date}}",
    body: "# Meeting — {{date}} ({{time}})\n\n## Attendees\n- \n\n## Decisions\n- \n\n## Action Items\n- [ ] \n",
  },
  {
    id: "book",
    label: "Book / Article Summary",
    defaultTitle: "Notes — {{title}}",
    body: "# {{title}}\n\n## Core Claims\n1. \n\n## Memorable Quotes\n> \n\n## Connections\n- [[]] \n",
  },
  {
    id: "axiom-canvas",
    label: "Axiom Canvas",
    defaultTitle: "Axiom Canvas — {{title}}",
    body: "---\ntype: axiom-canvas\ndate: {{date}}\n---\n\n# {{title}}\n\n## 1. Surface Belief / Convention\nWhat assumption, industry norm, or inherited rule am I taking for granted?\n\n## 2. Constraint Audit\nWhich constraints are physical/mathematical laws vs. social conventions or habits?\n- **Hard constraints (physics / math / hard limits):** \n- **Soft conventions (habits / defaults):** \n\n## 3. Irreducible Axioms\nWhat remains true even when every convention is stripped away?\n1. \n2. \n\n## 4. Rebuild From Scratch\nStarting only from the axioms above, what is the cleanest design or path forward?\n",
  },
  {
    id: "decision-journal",
    label: "Decision Entry",
    defaultTitle: "Decision — {{title}}",
    body: "---\ntype: decision-journal\ndate: {{date}}\nconfidence: 70\nreviewDate: {{reviewDate}}\n---\n\n# Decision — {{title}}\n\n## Thesis\nWhat decision am I making and why now?\n\n## Key Assumptions\n1. \n2. \n\n## Expected Outcome\nWhat concrete result do I expect by {{reviewDate}} (and what would falsify this thesis)?\n\n## Calibration Review\n*(Fill in on {{reviewDate}} — what actually happened vs. what I predicted?)*\n",
  },
] as const;

export function addDaysIsoDate(baseDate: Date, days: number): string {
  const copy = new Date(baseDate.getTime());
  copy.setDate(copy.getDate() + days);
  const y = copy.getFullYear();
  const m = String(copy.getMonth() + 1).padStart(2, "0");
  const d = String(copy.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function renderTemplate(
  template: NoteTemplate,
  vars: { title: string; date: string; time: string; reviewDate?: string },
): { title: string; body: string } {
  const reviewDate = vars.reviewDate ?? addDaysIsoDate(new Date(), 30);
  const replace = (raw: string) =>
    raw
      .replace(/\{\{title\}\}/g, vars.title)
      .replace(/\{\{date\}\}/g, vars.date)
      .replace(/\{\{time\}\}/g, vars.time)
      .replace(/\{\{reviewDate\}\}/g, reviewDate);
  return {
    title: replace(template.defaultTitle),
    body: replace(template.body),
  };
}

export function stripForCleanMarkdown(raw: string): string {
  const { body } = parseFrontmatter(raw);
  return body.replace(/\[\[([^[\]]+)\]\]/g, (_m, inner: string) => parseWikiLinkRaw(inner).displayText);
}

// Version Snapshots (bounded localStorage store: max 10/doc, 200KB/entry, 1.5 MiB global LRU)
export const LYCEUM_SNAPSHOTS_KEY = "desk-lyceum-snapshots";
export const LYCEUM_PINS_KEY = "desk-lyceum-pins";
export const LYCEUM_DEFAULT_AGENT_KEY = "desk-lyceum-default-agent";
export const LYCEUM_EDITOR_ACTION_EVENT = "desk:lyceum-editor-action";

const MAX_SNAPSHOTS_PER_DOC = 10;
const MAX_SNAPSHOT_CHARS = 200_000;
const MAX_TOTAL_SNAPSHOT_CHARS = 1_500_000;

export type DocSnapshot = {
  id: string;
  docKey: string;
  label: string;
  createdAt: string;
  title: string;
  body: string;
};

type SnapshotStore = Record<string, DocSnapshot[]>;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function readSnapshotStore(storage: Pick<Storage, "getItem"> | null | undefined): SnapshotStore {
  if (!storage) {
    return {};
  }
  try {
    const raw = storage.getItem(LYCEUM_SNAPSHOTS_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const out: SnapshotStore = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!Array.isArray(v)) {
        continue;
      }
      const clean: DocSnapshot[] = [];
      for (const item of v) {
        if (typeof item !== "object" || item === null) {
          continue;
        }
        const id = Reflect.get(item, "id");
        const dk = Reflect.get(item, "docKey");
        const label = Reflect.get(item, "label");
        const createdAt = Reflect.get(item, "createdAt");
        const title = Reflect.get(item, "title");
        const body = Reflect.get(item, "body");
        if (
          typeof id === "string" &&
          typeof dk === "string" &&
          typeof label === "string" &&
          typeof createdAt === "string" &&
          typeof title === "string" &&
          typeof body === "string"
        ) {
          clean.push({ id, docKey: dk, label, createdAt, title, body });
        }
      }
      if (clean.length > 0) {
        out[k] = clean.slice(0, MAX_SNAPSHOTS_PER_DOC);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function readDocSnapshots(
  key: string,
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): DocSnapshot[] {
  const store = readSnapshotStore(storage);
  return store[key] ?? [];
}

export function saveDocSnapshot(
  key: string,
  label: string,
  title: string,
  body: string,
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultStorage(),
): DocSnapshot[] {
  if (!storage || body.length > MAX_SNAPSHOT_CHARS) {
    return readDocSnapshots(key, storage);
  }
  const store = readSnapshotStore(storage);
  const current = store[key] ?? [];
  if (current[0] && current[0].body === body && current[0].title === title) {
    return current;
  }
  const snap: DocSnapshot = {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    docKey: key,
    label,
    createdAt: new Date().toISOString(),
    title,
    body,
  };
  store[key] = [snap, ...current].slice(0, MAX_SNAPSHOTS_PER_DOC);

  // Enforce global 1.5 MiB LRU budget across documents
  let serialized = JSON.stringify(store);
  while (serialized.length > MAX_TOTAL_SNAPSHOT_CHARS) {
    const keys = Object.keys(store).filter((k) => k !== key);
    if (keys.length === 0) {
      const list = store[key];
      if (!list || list.length <= 1) {
        break;
      }
      list.pop();
    } else {
      // Evict oldest-updated doc key
      keys.sort((a, b) => {
        const aTime = store[a]?.[0]?.createdAt ?? "";
        const bTime = store[b]?.[0]?.createdAt ?? "";
        return aTime.localeCompare(bTime);
      });
      const victim = keys[0];
      if (victim) {
        delete store[victim];
      }
    }
    serialized = JSON.stringify(store);
  }

  try {
    storage.setItem(LYCEUM_SNAPSHOTS_KEY, serialized);
  } catch {
    // Graceful no-op on QuotaExceededError
  }
  return store[key] ?? [];
}

export function renameDocSnapshots(
  pairs: readonly (readonly [string, string])[],
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultStorage(),
): void {
  if (!storage || pairs.length === 0) {
    return;
  }
  const store = readSnapshotStore(storage);
  let changed = false;
  for (const [oldKey, newKey] of pairs) {
    if (oldKey === newKey) continue;
    const existing = store[oldKey];
    if (existing && existing.length > 0) {
      store[newKey] = existing;
      delete store[oldKey];
      changed = true;
    }
  }
  if (!changed) return;
  try {
    storage.setItem(LYCEUM_SNAPSHOTS_KEY, JSON.stringify(store));
  } catch {
    // Graceful no-op on storage errors
  }
}

export function readPinnedDocKeys(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): string[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(LYCEUM_PINS_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

export function writePinnedDocKeys(
  keys: readonly string[],
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(LYCEUM_PINS_KEY, JSON.stringify(Array.from(new Set(keys))));
  } catch {
    // Ignore storage errors
  }
}

export type WorkspacePreset = "solo" | "research-draft" | "wiki-coauthor";

export type LyceumEditorAction =
  | { kind: "insert" | "replace"; text: string }
  | { kind: "open-tab"; title: string; text: string }
  | { kind: "open-research"; url: string; external?: boolean };

export function emitLyceumEditorAction(action: LyceumEditorAction): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new CustomEvent<LyceumEditorAction>(LYCEUM_EDITOR_ACTION_EVENT, { detail: action }));
}

export function parseLyceumEditorAction(detail: unknown): LyceumEditorAction | null {
  if (typeof detail !== "object" || detail === null) {
    return null;
  }
  const kind = "kind" in detail ? detail.kind : undefined;
  if (kind === "insert" || kind === "replace") {
    const text = "text" in detail && typeof detail.text === "string" ? detail.text : null;
    return text !== null ? { kind, text } : null;
  }
  if (kind === "open-tab") {
    const title = "title" in detail && typeof detail.title === "string" ? detail.title : "";
    const text = "text" in detail && typeof detail.text === "string" ? detail.text : null;
    return text !== null ? { kind, title, text } : null;
  }
  if (kind === "open-research") {
    const url = "url" in detail && typeof detail.url === "string" ? detail.url : null;
    const external = "external" in detail && typeof detail.external === "boolean" ? detail.external : undefined;
    return url !== null ? { kind, url, external } : null;
  }
  return null;
}
