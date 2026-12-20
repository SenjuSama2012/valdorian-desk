import { errorMessage, type DeskHost, type DraftRecord, type MountedVault, type VaultFileEntry } from "@/desk";
import { parseEntityLinkTarget } from "@/desk/entityLinks";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { docKey, type DocRef, type IndexDoc, type TreeItem } from "./lyceumModel";
import { slugFilename, type DocBuffer } from "./lyceumWorkspace";
import type { DeskSearchHit } from "./LyceumSidebar";
import type { QuickSwitcherItem } from "./LyceumModals";
import { parseWikiLinkRaw } from "./wikilinkModel";

export function selectDeskSearchHits(
  drafts: readonly DraftRecord[],
  buffers: Readonly<Record<string, DocBuffer>>,
  rawQuery: string,
): DeskSearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return [];
  const results: DeskSearchHit[] = [];
  for (const d of drafts) {
    const live = buffers[docKey({ kind: "draft", draftId: d.id })];
    const title = live?.title ?? d.title;
    const body = live?.body ?? d.body;
    const folder = live?.folder ?? d.folder;
    const tags = live?.tagsText ?? d.tags.join(" ");
    if (`${title} ${body} ${folder} ${tags}`.toLowerCase().includes(q)) {
      results.push({
        draftId: d.id,
        title,
        snippet: body.slice(0, 120),
        folder,
        dirty: live?.dirty ?? false,
      });
    }
  }
  return results;
}

export function selectAllDraftTags(drafts: readonly DraftRecord[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const d of drafts) {
    for (const tag of d.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function selectTreeItems(
  activeVaultId: string,
  activeVault: MountedVault | null,
  drafts: readonly DraftRecord[],
  selectedTag: string | null,
  vaultFiles: Readonly<Record<string, VaultFileEntry[]>>,
): TreeItem[] {
  if (activeVaultId === "desk") {
    const filtered = selectedTag ? drafts.filter((d) => d.tags.includes(selectedTag)) : drafts;
    return filtered.map((d) => ({
      key: docKey({ kind: "draft", draftId: d.id }),
      ref: { kind: "draft", draftId: d.id },
      title: d.title.trim() || "Untitled Draft",
      folder: d.folder,
      readOnly: false,
      mtimeMs: Date.parse(d.updated_at) || 0,
    }));
  }
  const ro = activeVault?.read_only ?? true;
  return (vaultFiles[activeVaultId] ?? []).map((f) => ({
    key: docKey({ kind: "vault", vaultId: activeVaultId, relPath: f.rel_path }),
    ref: { kind: "vault", vaultId: activeVaultId, relPath: f.rel_path },
    title: f.title,
    folder: f.folder,
    readOnly: ro,
    mtimeMs: f.mtime_ms,
  }));
}

export function selectWikiCandidates(
  drafts: readonly DraftRecord[],
  vaultFiles: Readonly<Record<string, VaultFileEntry[]>>,
): string[] {
  const names = new Set<string>();
  for (const d of drafts) {
    if (d.title.trim()) names.add(d.title.trim());
  }
  for (const files of Object.values(vaultFiles)) {
    for (const f of files) {
      if (f.title.trim()) names.add(f.title.trim());
    }
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

export function selectAllIndexDocs(
  drafts: readonly DraftRecord[],
  buffers: Readonly<Record<string, DocBuffer>>,
): IndexDoc[] {
  const map = new Map<string, IndexDoc>();
  for (const d of drafts) {
    const k = docKey({ kind: "draft", draftId: d.id });
    const live = buffers[k];
    map.set(k, {
      key: k,
      ref: { kind: "draft", draftId: d.id },
      title: live?.title ?? d.title,
      body: live?.body ?? d.body,
      readOnly: false,
    });
  }
  for (const buf of Object.values(buffers)) {
    if (buf.ref.kind === "vault") {
      map.set(buf.key, {
        key: buf.key,
        ref: buf.ref,
        title: buf.title,
        body: buf.body,
        readOnly: buf.readOnly,
      });
    }
  }
  return Array.from(map.values());
}

export function selectQuickSwitcherItems(
  drafts: readonly DraftRecord[],
  vaults: readonly MountedVault[],
  vaultFiles: Readonly<Record<string, VaultFileEntry[]>>,
  rawQuery: string,
): QuickSwitcherItem[] {
  const q = rawQuery.trim().toLowerCase();
  const combined: QuickSwitcherItem[] = drafts.map((d) => ({
    key: docKey({ kind: "draft", draftId: d.id }),
    ref: { kind: "draft", draftId: d.id },
    title: d.title.trim() || "Untitled Draft",
    subtitle: d.folder ? `Desk · ${d.folder}` : "Desk Drafts",
    readOnly: false,
  }));
  for (const v of vaults) {
    for (const f of vaultFiles[v.id] ?? []) {
      combined.push({
        key: docKey({ kind: "vault", vaultId: v.id, relPath: f.rel_path }),
        ref: { kind: "vault", vaultId: v.id, relPath: f.rel_path },
        title: f.title,
        subtitle: `${v.name}${v.read_only ? " (RO)" : ""}${f.folder ? ` · ${f.folder}` : ""}`,
        readOnly: v.read_only,
      });
    }
  }
  if (!q) return combined.slice(0, 25);
  return combined
    .filter((item) => `${item.title} ${item.subtitle}`.toLowerCase().includes(q))
    .slice(0, 25);
}

export function findVaultDailyNote(
  files: readonly VaultFileEntry[],
  todayIso: string,
): { existing: VaultFileEntry | null; dailyFolder: string } {
  const lowerDaily = `daily/${todayIso.toLowerCase()}.md`;
  const lowerRoot = `${todayIso.toLowerCase()}.md`;
  const existing =
    files.find((f) => f.rel_path.toLowerCase() === lowerDaily) ??
    files.find((f) => f.rel_path.toLowerCase() === lowerRoot) ??
    null;
  const dailyFolder =
    files
      .map((f) => f.folder.split("/")[0] ?? "")
      .find((seg) => seg.toLowerCase() === "daily") ?? "";
  return { existing, dailyFolder };
}

function matchVaultFileTarget(
  files: readonly VaultFileEntry[],
  cleanLower: string,
): VaultFileEntry | null {
  const noExt = cleanLower.endsWith(".md") ? cleanLower.slice(0, -3) : cleanLower;
  // 1. Exact rel_path match (with or without .md)
  const byPath = files.find((f) => {
    const p = f.rel_path.toLowerCase();
    return p === cleanLower || p.replace(/\.md$/i, "") === noExt;
  });
  if (byPath) return byPath;
  // 2. Exact title match
  const byTitle = files.find((f) => f.title.toLowerCase() === noExt);
  if (byTitle) return byTitle;
  // 3. Suffix path match (e.g. Subfolder/Note)
  if (noExt.includes("/")) {
    const suffix = `/${noExt}.md`;
    const bySuffix = files.find((f) => f.rel_path.toLowerCase().endsWith(suffix));
    if (bySuffix) return bySuffix;
  }
  return null;
}

export function resolveWikiLinkTarget(
  rawInner: string,
  drafts: readonly DraftRecord[],
  vaults: readonly MountedVault[],
  vaultFiles: Readonly<Record<string, VaultFileEntry[]>>,
  activeVaultId = "desk",
): DocRef | null {
  const parsed = parseWikiLinkRaw(rawInner);
  const cleanLower = parsed.target.trim().toLowerCase();
  if (!cleanLower) {
    return null;
  }

  const checkDrafts = (): DocRef | null => {
    const matchedDraft = drafts.find((d) => d.title.trim().toLowerCase() === cleanLower);
    return matchedDraft ? { kind: "draft", draftId: matchedDraft.id } : null;
  };
  const checkVault = (vaultId: string): DocRef | null => {
    const hit = matchVaultFileTarget(vaultFiles[vaultId] ?? [], cleanLower);
    return hit ? { kind: "vault", vaultId, relPath: hit.rel_path } : null;
  };

  if (activeVaultId === "desk") {
    const dHit = checkDrafts();
    if (dHit) return dHit;
  } else {
    const vHit = checkVault(activeVaultId);
    if (vHit) return vHit;
    const dHit = checkDrafts();
    if (dHit) return dHit;
  }

  for (const v of vaults) {
    if (v.id === activeVaultId) continue;
    const hit = checkVault(v.id);
    if (hit) return hit;
  }
  return null;
}

export function isWikiLinkResolved(
  rawInner: string,
  drafts: readonly DraftRecord[],
  vaults: readonly MountedVault[],
  vaultFiles: Readonly<Record<string, VaultFileEntry[]>>,
  activeVaultId = "desk",
): boolean {
  const parsed = parseWikiLinkRaw(rawInner);
  if (parsed.target === "" && parsed.heading) {
    return true;
  }
  if (parseEntityLinkTarget(parsed.target)) {
    return true;
  }
  return resolveWikiLinkTarget(rawInner, drafts, vaults, vaultFiles, activeVaultId) !== null;
}

export async function exportBufferAsMarkdown(
  desk: DeskHost,
  buf: DocBuffer,
  onToast: (message: string, tone: "info" | "success" | "error") => void,
): Promise<void> {
  try {
    const content =
      buf.title.trim().length > 0 ? `# ${buf.title.trim()}\n\n${buf.body}` : buf.body;
    const filename = slugFilename(buf.title);
    if (desk.isDesktop) {
      const target = await desk.saveFile({
        defaultPath: filename,
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (target) {
        await desk.exportDraftMarkdown(target, content);
        onToast(`Exported ${filename}.`, "success");
      }
    } else {
      const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      onToast(`Downloaded ${filename}.`, "success");
    }
  } catch (err: unknown) {
    onToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
  }
}
