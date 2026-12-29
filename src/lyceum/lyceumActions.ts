import { isoDate } from "@/calendar/calendarModel";
import { errorMessage, type DeskHost, type DraftRecord, type MountedVault } from "@/desk";
import type { CodeMirrorEditorHandle } from "./CodeMirrorEditor";
import {
  NOTE_TEMPLATES,
  renderTemplate,
  type BacklinkHit,
  type IndexDoc,
} from "./lyceumModel";
import { findVaultDailyNote } from "./lyceumSelectors";
import type { DocBuffer, LyceumWorkspace, PaneState } from "./lyceumWorkspace";

type ToastFn = (message: string, tone: "info" | "success" | "error") => void;

export async function openOrCreateDailyNote(params: {
  workspace: LyceumWorkspace;
  activeVaultId: string;
  activeVault: MountedVault | null;
  drafts: readonly DraftRecord[];
  onToast: ToastFn;
}): Promise<void> {
  const { workspace, activeVaultId, activeVault, drafts, onToast } = params;
  const today = isoDate(new Date());
  const tpl = NOTE_TEMPLATES[0]
    ? renderTemplate(NOTE_TEMPLATES[0], {
        title: today,
        date: today,
        time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
      })
    : { title: today, body: `# ${today}\n\n` };

  if (activeVaultId !== "desk") {
    if (!activeVault) {
      onToast("Vault is no longer mounted.", "error");
      return;
    }
    if (!workspace.getState().vaultFiles[activeVaultId]) {
      await workspace.refreshVaultFiles(activeVaultId);
    }
    const files = workspace.getState().vaultFiles[activeVaultId] ?? [];
    const { existing, dailyFolder } = findVaultDailyNote(files, today);
    if (existing) {
      await workspace.openDocument({
        kind: "vault",
        vaultId: activeVaultId,
        relPath: existing.rel_path,
      });
      return;
    }
    if (activeVault.read_only) {
      onToast("Vault is mounted Read-Only. Enable Write mode to create Daily Note.", "info");
      return;
    }
    await workspace.createNewNote({ title: today, body: tpl.body, folder: dailyFolder });
    return;
  }

  const existingDraft = drafts.find((d) => d.title.trim() === today);
  if (existingDraft) {
    await workspace.openDocument({ kind: "draft", draftId: existingDraft.id });
    return;
  }
  await workspace.createNewNote({ title: tpl.title, body: tpl.body });
}

export async function runSelectionAction(params: {
  desk: DeskHost;
  workspace: LyceumWorkspace;
  panes: readonly PaneState[];
  buffers: Readonly<Record<string, DocBuffer>>;
  editorRefs: ReadonlyMap<string, CodeMirrorEditorHandle | null>;
  paneId: string;
  buf: DocBuffer;
  action: "explain" | "tighten" | "expand" | "quote" | "focus";
  selectionText: string;
  surrounding: string;
  playbookMode?: boolean;
  openAgentDrawer: (seed?: string, options?: { playbookMode?: boolean }) => void;
  onToast: ToastFn;
}): Promise<void> {
  const {
    desk,
    workspace,
    panes,
    buffers,
    editorRefs,
    paneId,
    buf,
    action,
    selectionText,
    surrounding,
    playbookMode,
    openAgentDrawer,
    onToast,
  } = params;
  if (!selectionText) return;
  if (action === "focus") {
    try {
      await desk.addFocusLine(selectionText.slice(0, 180));
      onToast("Added selection to Focus.", "success");
    } catch (err: unknown) {
      onToast(errorMessage(err), "error");
    }
    return;
  }
  if (action === "quote") {
    const quoteBlock = `\n> ${selectionText.replace(/\n/g, "\n> ")}\n> — [[${buf.title}]]\n`;
    const otherWritable = panes.find(
      (p) => p.id !== paneId && p.activeKey && !buffers[p.activeKey]?.readOnly,
    );
    if (otherWritable?.activeKey) {
      const handle = editorRefs.get(otherWritable.id);
      if (handle) handle.insertAtCursor(quoteBlock);
      else {
        const targetBuf = buffers[otherWritable.activeKey];
        if (targetBuf) workspace.editBuffer(targetBuf.key, { body: `${targetBuf.body}${quoteBlock}` });
      }
      onToast("Quoted into writing pane.", "success");
    } else {
      await workspace.createNewNote({ title: `Notes on ${buf.title}`, body: quoteBlock.trimStart() });
    }
    return;
  }
  const verb =
    action === "explain"
      ? "Explain this passage clearly and connect it to my knowledge base:"
      : action === "tighten"
        ? "Tighten and sharpen this passage while preserving my voice:"
        : "Expand this passage with deeper reasoning and examples:";
  openAgentDrawer(
    `From "${buf.title}":\n\n> ${selectionText}\n\nSurrounding context:\n${surrounding}\n\n${verb}`,
    playbookMode ? { playbookMode: true } : undefined,
  );
}

export function linkUnlinkedMentionInDoc(params: {
  desk: DeskHost;
  workspace: LyceumWorkspace;
  activeBuffer: DocBuffer;
  hit: BacklinkHit;
  allIndexDocs: readonly IndexDoc[];
  buffers: Readonly<Record<string, DocBuffer>>;
  drafts: readonly DraftRecord[];
  onToast: ToastFn;
}): void {
  const { desk, workspace, activeBuffer, hit, allIndexDocs, buffers, drafts, onToast } = params;
  const targetDoc = allIndexDocs.find((d) => d.key === hit.docKey);
  if (!targetDoc) return;
  const re = new RegExp(`\\b(${activeBuffer.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i");
  const nextBody = targetDoc.body.replace(re, "[[$1]]");
  if (buffers[hit.docKey]) {
    workspace.editBuffer(hit.docKey, { body: nextBody });
  } else if (hit.ref.kind === "draft") {
    const draftId = hit.ref.draftId;
    const orig = drafts.find((d) => d.id === draftId);
    if (orig) {
      void desk
        .saveDraftMeta(orig.id, orig.title, nextBody, orig.folder, orig.tags)
        .then(() => workspace.handleMcpDraftChanged([orig.id]));
    }
  }
  onToast(`Linked "${activeBuffer.title}" in ${hit.title}.`, "success");
}
