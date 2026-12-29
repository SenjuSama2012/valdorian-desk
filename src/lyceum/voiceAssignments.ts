import { safeParseStorageRecord } from "@/desk/roomUiState";
import type { DocRef } from "./lyceumModel";

export const VOICE_ASSIGNMENTS_KEY = "valdorian.lyceum.voiceAssignments.v1";
const MAX_VOICE_ASSIGNMENTS = 200;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function voiceNoteKey(ref: DocRef): string {
  return ref.kind === "draft"
    ? `draft:${ref.draftId}`
    : `vault:${ref.vaultId}:${ref.relPath}`;
}

export function voiceParentFolderKey(ref: DocRef, folder: string): string | null {
  const clean = folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!clean) return null;
  return ref.kind === "draft"
    ? `folder:__drafts__:${clean}`
    : `folder:${ref.vaultId}:${clean}`;
}

export function readVoiceAssignments(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): Record<string, number> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(VOICE_ASSIGNMENTS_KEY);
    if (!raw) return {};
    const parsed = safeParseStorageRecord(
      raw,
      (v): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0,
    );
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && Number.isSafeInteger(v) && v > 0 && k.length <= 512) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeVoiceAssignments(
  next: Readonly<Record<string, number>>,
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): Record<string, number> {
  const entries = Object.entries(next).filter(
    ([k, v]) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && k.length <= 512,
  );
  const capped = entries.slice(-MAX_VOICE_ASSIGNMENTS);
  const out: Record<string, number> = Object.fromEntries(capped);
  if (storage) {
    try {
      storage.setItem(VOICE_ASSIGNMENTS_KEY, JSON.stringify(out));
    } catch {
      // Ignore quota errors gracefully
    }
  }
  return out;
}

export function setVoiceAssignment(
  assignments: Readonly<Record<string, number>>,
  key: string,
  profileId: number | null,
): Record<string, number> {
  const next: Record<string, number> = { ...assignments };
  if (profileId === null || !Number.isSafeInteger(profileId) || profileId <= 0) {
    delete next[key];
  } else {
    delete next[key]; // move to end for LRU recency
    next[key] = profileId;
  }
  return next;
}

export function resolveAssignedVoiceProfileId(
  assignments: Readonly<Record<string, number>>,
  noteKey: string | null,
  parentFolderKey: string | null,
): number | null {
  if (noteKey && Object.prototype.hasOwnProperty.call(assignments, noteKey)) {
    return assignments[noteKey] ?? null;
  }
  if (parentFolderKey && Object.prototype.hasOwnProperty.call(assignments, parentFolderKey)) {
    return assignments[parentFolderKey] ?? null;
  }
  return null;
}

export function remapVoiceAssignmentKeys(
  assignments: Readonly<Record<string, number>>,
  remaps: ReadonlyArray<{ fromKey: string; toKey: string }>,
): Record<string, number> {
  if (remaps.length === 0) return { ...assignments };
  const next: Record<string, number> = { ...assignments };
  for (const { fromKey, toKey } of remaps) {
    if (Object.prototype.hasOwnProperty.call(next, fromKey)) {
      const val = next[fromKey];
      delete next[fromKey];
      if (val !== undefined) {
        next[toKey] = val;
      }
    }
  }
  return next;
}
