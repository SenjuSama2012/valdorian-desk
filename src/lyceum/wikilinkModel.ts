import { isSafeNoteRelPath } from "@/desk/entityLinks";

export type ParsedWikiLink = {
  raw: string;
  target: string;
  heading: string | null;
  alias: string | null;
  displayText: string;
};

export type SanitizedWikiSpawn =
  | { ok: true; folder: string; title: string; relPath: string }
  | { ok: false; reason: string };

export type EnclosingWikiLink = {
  openFrom: number;
  closeTo: number;
  innerText: string;
  hasClosingBrackets: boolean;
};

const WINDOWS_DRIVE_RE = /^[a-zA-Z]:/;
const RAW_PERCENT_RE = /%/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/**
 * Parses the inner contents of `[[...]]` supporting:
 * - `[[Target]]`
 * - `[[Target|Alias]]`
 * - `[[Target#Heading]]`
 * - `[[Target#Heading|Alias]]`
 * - `[[#Heading]]` (intra-note anchor)
 */
export function parseWikiLinkRaw(rawInner: string): ParsedWikiLink {
  const raw = rawInner.trim();
  const pipeIdx = raw.indexOf("|");
  const beforePipe = (pipeIdx >= 0 ? raw.slice(0, pipeIdx) : raw).trim();
  const aliasRaw = pipeIdx >= 0 ? raw.slice(pipeIdx + 1).trim() : "";
  const alias = aliasRaw.length > 0 ? aliasRaw : null;

  const hashIdx = beforePipe.indexOf("#");
  const target = (hashIdx >= 0 ? beforePipe.slice(0, hashIdx) : beforePipe).trim();
  const headingRaw = hashIdx >= 0 ? beforePipe.slice(hashIdx + 1).trim() : "";
  const heading = headingRaw.length > 0 ? headingRaw : null;

  let displayText: string;
  if (alias) {
    displayText = alias;
  } else if (target && heading) {
    displayText = `${target}#${heading}`;
  } else if (heading) {
    displayText = `#${heading}`;
  } else {
    displayText = target || raw;
  }

  return { raw, target, heading, alias, displayText };
}

function isDisallowedSegment(seg: string): boolean {
  return (
    seg.length === 0 ||
    seg === "." ||
    seg === ".." ||
    seg.startsWith(".") ||
    seg.toLowerCase() === "node_modules" ||
    WINDOWS_DRIVE_RE.test(seg)
  );
}

/**
 * Validates and resolves a wikilink target into a safe vault-relative `.md` path.
 * Layers Windows-drive, hidden-segment, `node_modules`, and raw-`%` checks on top
 * of `isSafeNoteRelPath`.
 */
export function sanitizeWikiSpawnPath(
  rawInner: string,
  baseFolder: string,
): SanitizedWikiSpawn {
  const parsed = parseWikiLinkRaw(rawInner);
  const rawTarget = parsed.target.trim();
  if (rawTarget.length === 0) {
    return { ok: false, reason: "Note title cannot be empty." };
  }
  if (
    CONTROL_CHAR_RE.test(rawTarget) ||
    rawTarget.includes("\\") ||
    RAW_PERCENT_RE.test(rawTarget) ||
    rawTarget.startsWith("/") ||
    WINDOWS_DRIVE_RE.test(rawTarget)
  ) {
    return { ok: false, reason: "Cannot create note with an invalid path." };
  }

  const normalized = rawTarget.replace(/\/+/g, "/").replace(/\/+$/, "");
  const parts = normalized.split("/");
  if (parts.some((seg) => isDisallowedSegment(seg))) {
    return { ok: false, reason: "Hidden or traversal path segments are not allowed." };
  }

  const hasExplicitFolder = parts.length > 1;
  let folder = "";
  if (hasExplicitFolder) {
    folder = parts.slice(0, -1).join("/");
  } else {
    const cleanBase = baseFolder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (cleanBase.length > 0) {
      const baseParts = cleanBase.split("/").filter((s) => s.length > 0);
      if (
        !CONTROL_CHAR_RE.test(cleanBase) &&
        !RAW_PERCENT_RE.test(cleanBase) &&
        !baseParts.some((seg) => isDisallowedSegment(seg))
      ) {
        folder = baseParts.join("/");
      }
    }
  }

  const leafRaw = parts[parts.length - 1] ?? "";
  const title = leafRaw.replace(/\.md$/i, "").trim();
  if (title.length === 0 || isDisallowedSegment(title)) {
    return { ok: false, reason: "Note title cannot be empty or hidden." };
  }

  const relPath = folder.length > 0 ? `${folder}/${title}.md` : `${title}.md`;
  if (!isSafeNoteRelPath(relPath)) {
    return { ok: false, reason: "Cannot create note with an invalid path." };
  }
  return { ok: true, folder, title, relPath };
}

/**
 * Returns true if `offsetInLine` sits inside an unclosed inline backtick code span.
 */
export function isInsideInlineCodeSpan(lineText: string, offsetInLine: number): boolean {
  const limit = Math.max(0, Math.min(offsetInLine, lineText.length));
  let openTickCount = 0;
  let i = 0;
  while (i < limit) {
    if (lineText[i] === "\\") {
      i += 2;
      continue;
    }
    if (lineText[i] === "`") {
      let run = 0;
      while (i < limit && lineText[i] === "`") {
        run += 1;
        i += 1;
      }
      if (openTickCount === 0) {
        openTickCount = run;
      } else if (run === openTickCount) {
        openTickCount = 0;
      }
      continue;
    }
    i += 1;
  }
  return openTickCount > 0;
}

/**
 * Detects whether `offsetInLine` sits inside an open (`[[foo|`) or closed (`[[foo|]]`)
 * wikilink token on `lineText` (outside inline backtick code spans).
 */
export function findEnclosingWikiLink(
  lineText: string,
  offsetInLine: number,
): EnclosingWikiLink | null {
  if (isInsideInlineCodeSpan(lineText, offsetInLine)) {
    return null;
  }
  const openIdx = lineText.lastIndexOf("[[", Math.max(0, offsetInLine));
  if (openIdx < 0) {
    return null;
  }
  const before = lineText.slice(openIdx + 2, offsetInLine);
  if (before.includes("]]") || before.includes("[[") || before.includes("\n")) {
    return null;
  }
  const closeIdx = lineText.indexOf("]]", offsetInLine);
  if (closeIdx >= 0) {
    const between = lineText.slice(offsetInLine, closeIdx);
    if (between.includes("[[")) {
      return {
        openFrom: openIdx,
        closeTo: offsetInLine,
        innerText: before,
        hasClosingBrackets: false,
      };
    }
    return {
      openFrom: openIdx,
      closeTo: closeIdx + 2,
      innerText: lineText.slice(openIdx + 2, closeIdx),
      hasClosingBrackets: true,
    };
  }
  return {
    openFrom: openIdx,
    closeTo: offsetInLine,
    innerText: before,
    hasClosingBrackets: false,
  };
}
