import type { LyceumHost } from "../slices";
import type {
  BoardCard,
  DraftRecord,
  DraftSummary,
  LaneId,
  LyceumResearchItem,
  MountedVault,
  VaultReviewDateEntry,
  VaultSearchHit,
} from "../types";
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
  let researchItems: LyceumResearchItem[] = [];
  let nextResearchItemId = 1;
  let nextVaultId = 1;
  let vaultClockMs = 1_700_000_000_000;
  const vaults = new Map<
    string,
    {
      meta: MountedVault;
      files: Map<string, { body: string; mtimeMs: number }>;
      folders: Set<string>;
    }
  >();

  function recordAncestorFolders(folderSet: Set<string>, relPath: string, includeSelf: boolean) {
    const parts = relPath.split("/").filter((p) => p.length > 0);
    const limit = includeSelf ? parts.length : parts.length - 1;
    let cur = "";
    for (let i = 0; i < limit; i += 1) {
      const part = parts[i];
      if (!part) continue;
      cur = cur ? `${cur}/${part}` : part;
      folderSet.add(cur);
    }
  }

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

  function extractReviewDate(text: string): { reviewDate: string | null; bodyWithoutFm: string } {
    const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (!fmMatch) {
      return { reviewDate: null, bodyWithoutFm: text };
    }
    const fm = fmMatch[1] ?? "";
    const bodyWithoutFm = text.slice(fmMatch[0].length);
    const dateMatch = /^reviewDate:\s*["']?(\d{4}-\d{2}-\d{2})["']?(?:[ \tT]|$)/m.exec(fm);
    const candidate = dateMatch?.[1] ?? null;
    if (!candidate) {
      return { reviewDate: null, bodyWithoutFm };
    }
    const parsed = new Date(`${candidate}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== candidate) {
      return { reviewDate: null, bodyWithoutFm };
    }
    return { reviewDate: candidate, bodyWithoutFm };
  }

  function toDraftSummary(item: DraftRecord): DraftSummary {
    const { reviewDate, bodyWithoutFm } = extractReviewDate(item.body);
    const words = bodyWithoutFm.trim().length === 0 ? [] : bodyWithoutFm.trim().split(/\s+/);
    const collapsed = words.join(" ");
    return {
      id: item.id,
      title: item.title,
      folder: item.folder,
      tags: [...item.tags],
      updated_at: item.updated_at,
      word_count: words.length,
      excerpt: collapsed.length <= 240 ? collapsed : collapsed.slice(0, 240),
      review_date: reviewDate,
    };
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

    async listDraftSummaries(query, limit = 200) {
      const cap = limit > 0 ? Math.min(limit, 500) : 200;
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
      return filtered.slice(0, cap).map(toDraftSummary);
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
      vaults.set(id, { meta, files: new Map(), folders: new Set() });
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

    async vaultListFolders(vaultId) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      const combined = new Set(entry.folders);
      for (const relPath of entry.files.keys()) {
        recordAncestorFolders(combined, relPath, false);
      }
      return Array.from(combined).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    },

    async vaultCreateFolder(vaultId, relFolder) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safeFolder = normalizeVaultRelPath(relFolder);
      if (entry.folders.has(safeFolder)) {
        throw new Error("A folder with that path already exists.");
      }
      recordAncestorFolders(entry.folders, safeFolder, true);
      return safeFolder;
    },

    async vaultRenameNote(vaultId, oldRelPath, newRelPath) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safeOld = normalizeVaultRelPath(oldRelPath);
      const safeNew = normalizeVaultRelPath(newRelPath);
      const file = entry.files.get(safeOld);
      if (!file) {
        throw new Error(`Vault note not found: ${safeOld}`);
      }
      const encoder = new TextEncoder();
      if (safeOld === safeNew) {
        return {
          rel_path: safeOld,
          title: vaultFileTitle(safeOld),
          folder: vaultFileFolder(safeOld),
          mtime_ms: file.mtimeMs,
          size_bytes: encoder.encode(file.body).byteLength,
        };
      }
      if (entry.files.has(safeNew)) {
        throw new Error("A note with that path already exists.");
      }
      entry.files.delete(safeOld);
      const nextMtime = nextVaultMtimeMs();
      entry.files.set(safeNew, { body: file.body, mtimeMs: nextMtime });
      recordAncestorFolders(entry.folders, safeNew, false);
      return {
        rel_path: safeNew,
        title: vaultFileTitle(safeNew),
        folder: vaultFileFolder(safeNew),
        mtime_ms: nextMtime,
        size_bytes: encoder.encode(file.body).byteLength,
      };
    },

    async vaultRenameFolder(vaultId, oldRelFolder, newRelFolder) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safeOld = normalizeVaultRelPath(oldRelFolder);
      const safeNew = normalizeVaultRelPath(newRelFolder);
      if (safeOld === safeNew) {
        return safeOld;
      }
      const oldPrefix = `${safeOld}/`;
      const isSameParentCaseOnly =
        vaultFileFolder(safeOld) === vaultFileFolder(safeNew) &&
        safeOld.toLowerCase() === safeNew.toLowerCase();
      if (!isSameParentCaseOnly && (safeNew === safeOld || safeNew.startsWith(oldPrefix))) {
        throw new Error("Cannot move a folder into itself or a subfolder.");
      }
      if (!isSameParentCaseOnly && entry.folders.has(safeNew)) {
        throw new Error("A folder with that path already exists.");
      }
      const nextFolders = new Set<string>();
      for (const f of entry.folders) {
        if (f === safeOld) nextFolders.add(safeNew);
        else if (f.startsWith(oldPrefix)) nextFolders.add(`${safeNew}/${f.slice(oldPrefix.length)}`);
        else nextFolders.add(f);
      }
      recordAncestorFolders(nextFolders, safeNew, true);
      entry.folders = nextFolders;
      const nextFiles = new Map<string, { body: string; mtimeMs: number }>();
      for (const [p, v] of entry.files.entries()) {
        if (p.startsWith(oldPrefix)) nextFiles.set(`${safeNew}/${p.slice(oldPrefix.length)}`, v);
        else nextFiles.set(p, v);
      }
      entry.files = nextFiles;
      return safeNew;
    },

    async vaultDeleteNote(vaultId, relPath) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safePath = normalizeVaultRelPath(relPath);
      if (!entry.files.delete(safePath)) {
        throw new Error(`Vault note not found: ${safePath}`);
      }
    },

    async vaultDeleteFolder(vaultId, relFolder) {
      const entry = vaults.get(vaultId);
      if (!entry) {
        throw new Error("Vault not found.");
      }
      if (entry.meta.read_only) {
        throw new Error("Vault is mounted read-only.");
      }
      const safeFolder = normalizeVaultRelPath(relFolder);
      const prefix = `${safeFolder}/`;
      const hasFile = Array.from(entry.files.keys()).some((p) => p.startsWith(prefix));
      const hasSub = Array.from(entry.folders).some((f) => f.startsWith(prefix));
      if (hasFile || hasSub) {
        throw new Error(
          "Only empty folders can be deleted from Lyceum. Move or delete the files inside first.",
        );
      }
      if (!entry.folders.delete(safeFolder)) {
        throw new Error("Vault folder not found.");
      }
    },

    async vaultRevealInOs() {},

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
      recordAncestorFolders(entry.folders, safePath, false);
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
      recordAncestorFolders(entry.folders, safePath, false);
      return {
        rel_path: safePath,
        title: vaultFileTitle(safePath),
        body,
        mtime_ms: nextMtime,
      };
    },

    async vaultScanReviewDates(): Promise<VaultReviewDateEntry[]> {
      const matches: VaultReviewDateEntry[] = [];
      for (const entry of vaults.values()) {
        for (const [relPath, file] of entry.files.entries()) {
          const { reviewDate } = extractReviewDate(file.body);
          if (!reviewDate) continue;
          matches.push({
            vault_id: entry.meta.id,
            vault_name: entry.meta.name,
            rel_path: relPath,
            title: vaultFileTitle(relPath),
            review_date: reviewDate,
          });
        }
      }
      matches.sort(
        (a, b) =>
          a.review_date.localeCompare(b.review_date) ||
          a.title.localeCompare(b.title) ||
          a.rel_path.localeCompare(b.rel_path),
      );
      return matches.slice(0, 100);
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

    async vaultScanOkfIndex() {
      return [];
    },
    async vaultReadOkfHoldingPacket(_vaultId, relPath) {
      return {
        rel_path: relPath,
        title: vaultFileTitle(relPath),
        standing: null,
        is_principle: false,
        status: null,
        holding_body_excerpt: "",
        breaker: null,
        foundation: null,
        end_vs_instrument: null,
        cost_who_pays: null,
        impartial_spectator_note: null,
        scope_qualifier: null,
        primary_locator: null,
        revisit_trigger: null,
        tensions: [],
        raw_excerpts: [],
        truncated: false,
      };
    },
    async researchFetchUrlMetadata(url) {
      const canonical = normalizeSafeHttpUrl(url);
      if (!canonical) {
        throw new Error("Invalid URL.");
      }
      return {
        final_url: canonical,
        title: new URL(canonical).hostname,
        description: "",
        author: "",
      };
    },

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

    async getDraftBySyncId() {
      return null;
    },

    async listLyceumResearchItems(docKind, docRef) {
      return researchItems
        .filter((i) => i.doc_kind === docKind && i.doc_ref === docRef)
        .map((i) => ({ ...i }));
    },

    async addLyceumResearchItem(input) {
      const title = input.title.trim();
      if (!title) throw new Error("Title is required.");
      const stamp = state.nowStamp();
      const created: LyceumResearchItem = {
        id: nextResearchItemId,
        doc_kind: input.doc_kind,
        doc_ref: input.doc_ref,
        item_kind: input.item_kind,
        title,
        url: input.url ? input.url.trim() : null,
        excerpt: input.excerpt,
        note: input.note,
        author: input.author.trim(),
        source_meta: input.source_meta,
        created_at: stamp,
        updated_at: stamp,
      };
      nextResearchItemId += 1;
      researchItems = [created, ...researchItems];
      state.emitStoreChanged("lyceum", "research_add", [created.id]);
      return { ...created };
    },

    async updateLyceumResearchItem(id, title, excerpt, note, author, url, sourceMeta) {
      const existing = researchItems.find((i) => i.id === id);
      if (!existing) throw new Error(`No Sources Basket item with id ${id}`);
      const updated: LyceumResearchItem = {
        ...existing,
        title: title.trim(),
        excerpt,
        note,
        author: author.trim(),
        url: url ? url.trim() : null,
        source_meta: sourceMeta,
        updated_at: state.nowStamp(),
      };
      researchItems = researchItems.map((i) => (i.id === id ? updated : i));
      state.emitStoreChanged("lyceum", "research_update", [id]);
      return { ...updated };
    },

    async deleteLyceumResearchItem(id) {
      researchItems = researchItems.filter((i) => i.id !== id);
      state.emitStoreChanged("lyceum", "research_delete", [id]);
    },
  };
}
