import type { ScopeType } from "../desk";

export type StoreNote = {
  domain: string;
  action: string;
  ids: string[];
  at: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function readStoreNote(payload: unknown, at: number): StoreNote | null {
  if (!isRecord(payload)) {
    return null;
  }
  if (typeof payload.domain !== "string" || typeof payload.action !== "string") {
    return null;
  }
  if (!Array.isArray(payload.ids)) {
    return null;
  }
  const ids = payload.ids
    .filter((id): id is string | number => typeof id === "string" || typeof id === "number")
    .map(String);
  return { domain: payload.domain, action: payload.action, ids, at };
}

/** Fold notes that share a domain and arrive inside the window into one. */
export function coalesceNotes(notes: readonly StoreNote[], windowMs: number): StoreNote | null {
  if (notes.length === 0) {
    return null;
  }
  const first = notes[0];
  const kept = notes.filter((note) => note.domain === first.domain && note.at - first.at <= windowMs);
  const ids = [...new Set(kept.flatMap((note) => note.ids))];
  const last = kept[kept.length - 1] ?? first;
  return { domain: first.domain, action: last.action, ids, at: last.at };
}

/** Fold a burst of notes into one coalesced note per domain. */
export function coalesceNotesByDomain(notes: readonly StoreNote[], windowMs: number): StoreNote[] {
  const byDomain = new Map<string, StoreNote[]>();
  for (const note of notes) {
    const group = byDomain.get(note.domain);
    if (group) {
      group.push(note);
    } else {
      byDomain.set(note.domain, [note]);
    }
  }
  const folded: StoreNote[] = [];
  for (const group of byDomain.values()) {
    const merged = coalesceNotes(group, windowMs);
    if (merged) {
      folded.push(merged);
    }
  }
  return folded;
}

export function domainMatchesScope(domain: string, scopeType: ScopeType): boolean {
  if (scopeType === "home") {
    return true;
  }
  switch (domain) {
    case "boards":
    case "cards":
    case "columns":
      return scopeType === "board" || scopeType === "card" || scopeType === "calendar";
    case "calendar":
      return scopeType === "calendar";
    case "library":
    case "books":
      return scopeType === "book";
    case "lyceum":
    case "drafts":
      return scopeType === "draft";
    case "focus":
      return scopeType === "focus";
    default:
      return false;
  }
}

export function storeChangeEffect(
  scopeType: ScopeType,
  scopeId: string,
  dirty: boolean,
  note: StoreNote,
): "conflict" | "refresh" | "ignore" {
  if (!domainMatchesScope(note.domain, scopeType)) {
    return "ignore";
  }
  if (scopeId === "global") {
    return "refresh";
  }
  if (note.ids.includes(scopeId)) {
    return dirty ? "conflict" : "refresh";
  }
  if (scopeType === "board" && (note.domain === "boards" || note.domain === "cards" || note.domain === "columns")) {
    return "refresh";
  }
  return "ignore";
}

export function shouldRefreshForDomains(
  prevVersions: Readonly<Record<string, number>>,
  nextVersions: Readonly<Record<string, number>>,
  prevGlobalReload: number,
  nextGlobalReload: number,
  domains: readonly string[],
): boolean {
  if (nextGlobalReload !== prevGlobalReload) {
    return true;
  }
  for (const domain of domains) {
    if ((nextVersions[domain] ?? 0) !== (prevVersions[domain] ?? 0)) {
      return true;
    }
  }
  return false;
}
