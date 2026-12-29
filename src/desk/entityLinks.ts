export type EntityLinkTarget =
  | { kind: "card"; id: number }
  | { kind: "book"; id: number }
  | { kind: "draft"; id: number }
  | { kind: "note"; relPath: string; vaultId?: string }
  | { kind: "fp"; vaultId: string; relPath: string };

const CARD_TARGET_RE = /^card:#([1-9][0-9]*)$/;
const BOOK_TARGET_RE = /^book:([1-9][0-9]*)$/;
const DRAFT_TARGET_RE = /^draft:([1-9][0-9]*)$/;
const VAULT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const ENCODED_TRAVERSAL_RE = /%2e%2e|%2f|%5c/i;

export function isSafeNoteRelPath(relPath: string): boolean {
  if (relPath.length === 0 || relPath.length > 512) {
    return false;
  }
  if (relPath.startsWith("/") || relPath.includes("\\")) {
    return false;
  }
  if (CONTROL_CHAR_RE.test(relPath) || ENCODED_TRAVERSAL_RE.test(relPath)) {
    return false;
  }
  const segments = relPath.split("/");
  for (const segment of segments) {
    if (segment.length === 0 || segment === "." || segment === ".." || segment.startsWith(".")) {
      return false;
    }
  }
  return true;
}

export function parseEntityLinkTarget(rawTarget: string): EntityLinkTarget | null {
  const trimmed = rawTarget.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const cardMatch = CARD_TARGET_RE.exec(trimmed);
  if (cardMatch?.[1]) {
    const id = Number(cardMatch[1]);
    if (Number.isSafeInteger(id) && id > 0) {
      return { kind: "card", id };
    }
    return null;
  }

  const bookMatch = BOOK_TARGET_RE.exec(trimmed);
  if (bookMatch?.[1]) {
    const id = Number(bookMatch[1]);
    if (Number.isSafeInteger(id) && id > 0) {
      return { kind: "book", id };
    }
    return null;
  }

  const draftMatch = DRAFT_TARGET_RE.exec(trimmed);
  if (draftMatch?.[1]) {
    const id = Number(draftMatch[1]);
    if (Number.isSafeInteger(id) && id > 0) {
      return { kind: "draft", id };
    }
    return null;
  }

  if (trimmed.startsWith("fp:")) {
    const rest = trimmed.slice(3);
    const colonIdx = rest.indexOf(":");
    if (colonIdx <= 0) {
      return null;
    }
    const vaultId = rest.slice(0, colonIdx);
    const relPath = rest.slice(colonIdx + 1);
    if (!VAULT_ID_RE.test(vaultId) || !isSafeNoteRelPath(relPath)) {
      return null;
    }
    return { kind: "fp", vaultId, relPath };
  }

  if (trimmed.startsWith("note:")) {
    const rest = trimmed.slice(5);
    if (rest.length === 0) {
      return null;
    }
    const colonIdx = rest.indexOf(":");
    if (colonIdx > 0) {
      const vaultId = rest.slice(0, colonIdx);
      const relPath = rest.slice(colonIdx + 1);
      if (!VAULT_ID_RE.test(vaultId) || !isSafeNoteRelPath(relPath)) {
        return null;
      }
      return { kind: "note", vaultId, relPath };
    }
    if (!isSafeNoteRelPath(rest)) {
      return null;
    }
    return { kind: "note", relPath: rest };
  }

  return null;
}

export function buildEntityLinkRoute(target: EntityLinkTarget): string {
  switch (target.kind) {
    case "card":
      return `/boards?card=${target.id}`;
    case "book":
      return `/library?book=${target.id}`;
    case "draft":
      return `/lyceum?draft=${target.id}`;
    case "note": {
      const noteParam = encodeURIComponent(target.relPath);
      if (target.vaultId) {
        return `/lyceum?note=${noteParam}&vault=${encodeURIComponent(target.vaultId)}`;
      }
      return `/lyceum?note=${noteParam}`;
    }
    case "fp":
      return `/lyceum?note=${encodeURIComponent(target.relPath)}&vault=${encodeURIComponent(target.vaultId)}`;
  }
}

export function resolveEntityLinkRoute(rawTarget: string): string | null {
  const parsed = parseEntityLinkTarget(rawTarget);
  return parsed ? buildEntityLinkRoute(parsed) : null;
}

export function formatEntityLink(target: EntityLinkTarget): string {
  switch (target.kind) {
    case "card":
      return `[[card:#${target.id}]]`;
    case "book":
      return `[[book:${target.id}]]`;
    case "draft":
      return `[[draft:${target.id}]]`;
    case "note":
      return target.vaultId
        ? `[[note:${target.vaultId}:${target.relPath}]]`
        : `[[note:${target.relPath}]]`;
    case "fp":
      return `[[fp:${target.vaultId}:${target.relPath}]]`;
  }
}
