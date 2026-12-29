import { useState } from "react";
import { FilePlus2, Sparkles } from "lucide-react";
import { errorMessage, useDesk, type MountedVault } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { formatOkfHoldingDraft, type OkfDraftFormat } from "./okfDraftTemplates";

export type OkfHoldingDraftBarProps = {
  vaultId: string;
  relPath: string;
  writableVaults: readonly MountedVault[];
  onDraftCreated: (target: { kind: "draft"; draftId: number } | { kind: "vault"; vaultId: string; relPath: string }) => void;
  onNotify: (message: string, tone: "success" | "error" | "info") => void;
};

function makeSafeFileSlug(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return cleaned || "okf-draft";
}

export function OkfHoldingDraftBar({
  vaultId,
  relPath,
  writableVaults,
  onDraftCreated,
  onNotify,
}: OkfHoldingDraftBarProps) {
  const desk = useDesk();
  const [targetId, setTargetId] = useState<string>("desk");
  const [busyFormat, setBusyFormat] = useState<OkfDraftFormat | null>(null);

  async function handleDraft(format: OkfDraftFormat) {
    setBusyFormat(format);
    try {
      const packet = await desk.vaultReadOkfHoldingPacket(vaultId, relPath);
      const output = formatOkfHoldingDraft(format, vaultId, packet);
      if (targetId === "desk") {
        const created = await desk.saveDraft(null, output.title, output.body);
        onNotify(`Created "${created.title}" in Desk Drafts.`, "success");
        onDraftCreated({ kind: "draft", draftId: created.id });
      } else {
        const targetVault = writableVaults.find((v) => v.id === targetId && !v.read_only);
        if (!targetVault) {
          onNotify("Selected target vault is no longer writable.", "error");
          return;
        }
        const suffix = Date.now().toString(36).slice(-4);
        const notePath = `${makeSafeFileSlug(output.title)}-${suffix}.md`;
        const created = await desk.vaultCreateNote(
          targetVault.id,
          notePath,
          `# ${output.title}\n\n${output.body}\n`,
        );
        onNotify(`Created "${created.title}" in ${targetVault.name}.`, "success");
        onDraftCreated({ kind: "vault", vaultId: targetVault.id, relPath: created.rel_path });
      }
    } catch (err: unknown) {
      onNotify(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setBusyFormat(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-primary/5 px-3 py-1.5 text-[11px]">
      <span className="inline-flex items-center gap-1 font-medium text-foreground">
        <Sparkles size={11} className="text-primary" aria-hidden="true" />
        OKF v0.3 Holding
      </span>
      <select
        aria-label="Draft destination"
        value={targetId}
        onChange={(e) => setTargetId(e.target.value)}
        className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px]"
      >
        <option value="desk">→ Desk Drafts</option>
        {writableVaults.map((v) => (
          <option key={v.id} value={v.id}>
            → {v.name}
          </option>
        ))}
      </select>
      {(
        [
          { id: "essay", label: "Draft Essay" },
          { id: "substack_note", label: "Substack Note" },
          { id: "x_thread", label: "X Thread" },
        ] as const
      ).map((btn) => (
        <button
          key={btn.id}
          type="button"
          disabled={busyFormat !== null}
          onClick={() => void handleDraft(btn.id)}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-medium text-foreground hover:bg-accent disabled:opacity-40"
        >
          <FilePlus2 size={10} aria-hidden="true" />
          {busyFormat === btn.id ? "Drafting…" : btn.label}
        </button>
      ))}
    </div>
  );
}
