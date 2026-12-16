import type { LyceumHost } from "../slices";
import type { BoardCard, DraftRecord, LaneId, MountedVault, VaultSearchHit } from "../types";
import { normalizeSafeHttpUrl } from "../urlGuard";
import type { PreviewState } from "./state";

function laneColumn(lane: LaneId): number {
  return lane === "week" ? 2 : lane === "routines" ? 3 : 1;
}

function normalizeVaultRelPath(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, "/");
  if (trimmed.length === 0 || trimmed.startsWith("/") || trimmed.includes("\0")) {
    throw new Error("Invalid vault path.");
  }
  const parts = trimmed.split("/").filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === "." || part === "..")) {
    throw new Error("Path traversal is not allowed in vault paths.");
  }
  return parts.join("/");
}

function vaultFileTitle(relPath: string): string {
  const slash = relPath.lastIndexOf("/");
  const base = slash >= 0 ? relPath.slice(slash + 1) : relPath;
  return base.replace(/\.md$/i, "");
}

function vaultFileFolder(relPath: string): string {
  const slash = relPath.lastIndexOf("/");
  return slash >= 0 ? relPath.slice(0, slash) : "";
}

export function createPreviewLyceumHost(state: PreviewState): LyceumHost {
  let drafts: DraftRecord[] = [];
  let nextDraftId = 1;
  let nextVaultId = 1;
  let vaultClockMs = 1_700_000_000_000;
  const vaults = new Map<
    string,
    {
      meta: MountedVault;
      files: Map<string, { body: string; mtimeMs: number }>;
    }
  >();

  const nextVaultMtimeMs = (): number => {
    vaultClockMs += 1;
    return vaultClockMs;
  };

  async function saveDraftMetaImpl(
    id: number | null,
    title: string,
    body: string,
    folder: string,
    tags: string[],
  ): Promise<DraftRecord> {
    const cleanTags = tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0);
    if (id !== null && drafts.some((item) => item.id === id)) {
      const updated: DraftRecord = {
        id,
        title,
        body,
        folder: folder.trim(),
        tags: cleanTags,
        updated_at: state.nowStamp(),
      };
      drafts = [updated, ...drafts.filter((item) => item.id !== id)];
      return { ...updated, tags: [...updated.tags] };
    }
    const created: DraftRecord = {
      id: nextDraftId,
      title,
      body,
      folder: folder.trim(),
      tags: cleanTags,
      updated_at: state.nowStamp(),
    };
    nextDraftId += 1;
    drafts = [created, ...drafts];
    return { ...created, tags: [...created.tags] };
  }

  return {
    async latestDraft() {
      const latest = drafts[0];
      return latest ? { ...latest, tags: [...latest.tags] } : null;
    },

    async listDrafts(query) {
      const needle = query?.trim().toLowerCase() ?? "";
      const filtered =
        needle.length === 0
          ? drafts
          : drafts.filter(
              (item) =>
                item.title.toLowerCase().includes(needle) ||
                item.body.toLowerCase().includes(needle) ||
                item.folder.toLowerCase().includes(needle) ||
                item.tags.some((tag) => tag.toLowerCase().includes(needle)),
            );
      return filtered.map((item) => ({ ...item, tags: [...item.tags] }));
    },

    async getDraft(id) {
      const found = drafts.find((item) => item.id === id);
      if (!found) {
        throw new Error(`No draft with id ${id}`);
      }
      return { ...found, tags: [...found.tags] };
    },

    async saveDraft(id, title, body) {
      const existing = id !== null ? drafts.find((item) => item.id === id) : undefined;
      const folder = existing?.folder ?? "";
      const tags = existing?.tags ?? [];
      return saveDraftMetaImpl(id, title, body, folder, tags);
    },

    saveDraftMeta: saveDraftMetaImpl,

    async deleteDraft(id) {
      const before = drafts.length;
      drafts = drafts.filter((item) => item.id !== id);
      if (drafts.length === before) {
        throw new Error(`No draft with id ${id}`);
      }
    },

    async pushDraftToBoard(id, lane) {
      const matched = drafts.find((item) => item.id === id) ?? drafts[0];
      const trimmed = matched?.title.trim() ?? "";
      const cardTitle = trimmed.length > 0 ? trimmed : "Untitled draft";
      const columnId = laneColumn(lane);
      const position = state.cards.filter((card) => card.column_id === columnId).length + 1;
      state.cards = [
        ...state.cards,
        {
          id: state.nextCardId,
          column_id: columnId,
          title: cardTitle,
          position,
          card_date: null,
          at_time: null,
          description: null,
          card_type: "simple",
          board_id: 1,
          board_name: state.boards.find((b) => b.id === 1)?.name ?? "Board",
          completed_at: null,
          archived_at: null,
          lane: state.columns.find((c) => c.id === columnId)?.name ?? "Today",
          diablo_marked_at: null,
          remind_minutes: null,
          reminded_at: null,
          cadence: null,
          assignee: null,
          assignees: [],
          priority: null,
          external_source: null,
          external_key: null,
          agent_pulse: null,
          pulse_note: null,
          pulse_updated_at: null,
        },
      ];
      state.nextCardId += 1;
    },

    async pushDraftToBoardColumn(draftId, boardId, columnId, includeBody) {
      const found = drafts.find((item) => item.id === draftId);
      if (!found) {
        throw new Error(`No draft with id ${draftId}`);
      }
      const cardTitle = found.title.trim();
      if (cardTitle.length === 0) {
        throw new Error("A card needs a title.");
      }
      const position = state.cards.filter((card) => card.column_id === columnId).length + 1;
      const excerpt = includeBody ? found.body.trim().slice(0, 500) : "";
      const created: BoardCard = {
        id: state.nextCardId,
        column_id: columnId,
        title: cardTitle,
        position,
        card_date: null,
        at_time: null,
        description: excerpt.length > 0 ? excerpt : null,
        card_type: "simple",
        board_id: boardId,
        board_name: state.boards.find((b) => b.id === boardId)?.name ?? "Board",
        completed_at: null,
        archived_at: null,
        lane: state.columns.find((c) => c.id === columnId)?.name ?? "Today",
        diablo_marked_at: null,
        remind_minutes: null,
        reminded_at: null,
        cadence: null,
        assignee: null,
        assignees: [],
        priority: null,
        external_source: null,
        external_key: null,
        agent_pulse: null,
        pulse_note: null,
        pulse_updated_at: null,
      };
      state.nextCardId += 1;
      state.cards = [...state.cards, created];
      return { ...created };
    },

    async exportDraftMarkdown() {},

    async vaultListMounted() {
      return Array.from(vaults.values()).map((entry) => ({ ...entry.meta }));
    },

    async vaultMount(name, rootPath, readOnly) {
      const cleanName = name.trim() || "Vault";
      const cleanRoot = rootPath.trim();
      if (cleanRoot.length === 0) {
        throw new Error("Vault root path is required.");
      }
      const id = `vault-${nextVaultId++}`;
      const meta: MountedVault = {
        id,
        name: cleanName,
        root_path: cleanRoot,
        read_only: readOnly,
      };
      vaults.set(id, { meta, files: new Map() });
      return { ...meta };
    },

    async vaultSetReadOnly(vaultId, readOnly) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      entry.meta = { ...entry.meta, read_only: readOnly };
      return { ...entry.meta };
    },

    async vaultUnmount(vaultId) {
      vaults.delete(vaultId);
      return Array.from(vaults.values()).map((entry) => ({ ...entry.meta }));
    },

    async vaultListFiles(vaultId) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      const encoder = new TextEncoder();
      return Array.from(entry.files.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([relPath, file]) => ({
          rel_path: relPath,
          title: vaultFileTitle(relPath),
          folder: vaultFileFolder(relPath),
          mtime_ms: file.mtimeMs,
          size_bytes: encoder.encode(file.body).byteLength,
        }));
    },

    async vaultReadNote(vaultId, relPath) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      const safePath = normalizeVaultRelPath(relPath);
      const file = entry.files.get(safePath);
      if (!file) {
        throw new Error(`Vault note not found: ${safePath}`);
      }
      return {
        rel_path: safePath,
        title: vaultFileTitle(safePath),
        body: file.body,
        mtime_ms: file.mtimeMs,
      };
    },

    async vaultWriteNote(vaultId, relPath, body, expectedMtimeMs) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safePath = normalizeVaultRelPath(relPath);
      const existing = entry.files.get(safePath);
      if (
        expectedMtimeMs !== undefined &&
        expectedMtimeMs !== null &&
        existing &&
        existing.mtimeMs !== expectedMtimeMs
      ) {
        throw new Error(
          `CONFLICT: File modified externally on disk (expected ${expectedMtimeMs}, actual ${existing.mtimeMs}).`,
        );
      }
      const nextMtime = nextVaultMtimeMs();
      entry.files.set(safePath, { body, mtimeMs: nextMtime });
      return {
        rel_path: safePath,
        title: vaultFileTitle(safePath),
        body,
        mtime_ms: nextMtime,
      };
    },

    async vaultCreateNote(vaultId, relPath, body) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safePath = normalizeVaultRelPath(relPath);
      if (entry.files.has(safePath)) {
        throw new Error(`Vault note already exists: ${safePath}`);
      }
      const nextMtime = nextVaultMtimeMs();
      entry.files.set(safePath, { body, mtimeMs: nextMtime });
      return {
        rel_path: safePath,
        title: vaultFileTitle(safePath),
        body,
        mtime_ms: nextMtime,
      };
    },

    async vaultSearchFiles(vaultId, query, limit = 50) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      const needle = query.trim().toLowerCase();
      if (needle.length === 0) {
        return [];
      }
      const hits: VaultSearchHit[] = [];
      for (const [relPath, file] of entry.files.entries()) {
        const lines = file.body.split("\n");
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i] ?? "";
          if (line.toLowerCase().includes(needle)) {
            hits.push({
              rel_path: relPath,
              title: vaultFileTitle(relPath),
              snippet: line.trim().slice(0, 140),
              line: i + 1,
            });
            if (hits.length >= limit) {
              return hits;
            }
          }
        }
      }
      return hits;
    },

    async vaultWatchStart() {},
    async vaultWatchStop() {},

    async researchBrowserOpen(url) {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        throw new Error(
          "Only http:// and https:// URLs without embedded credentials are allowed.",
        );
      }
      if (typeof window !== "undefined") {
        window.open(canonical, "_blank", "noopener,noreferrer");
      }
      return "external";
    },
    async researchBrowserNav() {},
    async researchBrowserBounds() {},
    async researchBrowserSetVisible() {},
    async researchBrowserPark() {},
    async researchBrowserClose() {},
  };
}
