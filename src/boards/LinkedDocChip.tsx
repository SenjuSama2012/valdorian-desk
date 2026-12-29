import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { AlertCircle, BookOpen, FilePlus2, Unlink } from "lucide-react";
import { errorMessage, useDesk, type BoardCard, type MountedVault } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";

export type LinkedDocChipProps = {
  card: BoardCard;
  onCardUpdated: (updated: BoardCard) => void;
  onNotify?: (message: string, tone: "success" | "error" | "info") => void;
};

export function LinkedDocChip({ card, onCardUpdated, onNotify }: LinkedDocChipProps) {
  const desk = useDesk();
  const navigate = useNavigate();
  const [vaults, setVaults] = useState<MountedVault[] | null>(null);
  const [busy, setBusy] = useState(false);

  const kind = card.linked_doc_kind ?? null;
  const ref = card.linked_doc_ref ?? null;

  useEffect(() => {
    if (kind !== "vault") return;
    let cancelled = false;
    void desk
      .vaultListMounted()
      .then((list) => {
        if (!cancelled) setVaults(list);
      })
      .catch(() => {
        if (!cancelled) setVaults([]);
      });
    return () => {
      cancelled = true;
    };
  }, [desk, kind, ref]);

  async function handleUnlink() {
    setBusy(true);
    try {
      const updated = await desk.setBoardCardLinkedDoc(card.id, null, null);
      onCardUpdated(updated);
      onNotify?.("Unlinked document from card.", "info");
    } catch (err: unknown) {
      onNotify?.(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleSpawnDraft() {
    setBusy(true);
    try {
      const body = card.description?.trim()
        ? `# ${card.title}\n\n${card.description.trim()}\n`
        : `# ${card.title}\n\n`;
      const draft = await desk.saveDraft(null, card.title, body);
      const updated = await desk.setBoardCardLinkedDoc(card.id, "draft", String(draft.id));
      onCardUpdated(updated);
      onNotify?.(`Spawned draft "${draft.title}".`, "success");
      navigate(`/lyceum?draft=${draft.id}`);
    } catch (err: unknown) {
      onNotify?.(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setBusy(false);
    }
  }

  if (!kind || !ref) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSpawnDraft()}
        className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
      >
        <FilePlus2 size={11} aria-hidden="true" />
        Spawn Linked Draft
      </button>
    );
  }

  if (kind === "draft") {
    const draftId = card.linked_draft_id ?? null;
    if (!draftId) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
          <AlertCircle size={11} aria-hidden="true" />
          Linked note unavailable
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleUnlink()}
            className="inline-flex items-center gap-0.5 rounded border border-destructive/40 bg-background/80 px-1 py-0 text-[10px] font-medium hover:bg-background"
          >
            <Unlink size={9} aria-hidden="true" />
            Unlink
          </button>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-foreground">
        <button
          type="button"
          onClick={() => navigate(`/lyceum?draft=${draftId}`)}
          className="inline-flex items-center gap-1 hover:underline"
        >
          <BookOpen size={11} className="text-primary" aria-hidden="true" />
          Open in Lyceum
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label="Unlink draft"
          title="Unlink draft"
          onClick={() => void handleUnlink()}
          className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-destructive"
        >
          <Unlink size={10} aria-hidden="true" />
        </button>
      </span>
    );
  }

  // kind === "vault"
  const colonIdx = ref.indexOf(":");
  const vaultId = colonIdx > 0 ? ref.slice(0, colonIdx) : "";
  const relPath = colonIdx > 0 ? ref.slice(colonIdx + 1) : "";
  const vaultMounted = vaults === null ? true : vaults.some((v) => v.id === vaultId);
  if (!vaultId || !relPath || !vaultMounted) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
        <AlertCircle size={11} aria-hidden="true" />
        Linked note unavailable
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleUnlink()}
          className="inline-flex items-center gap-0.5 rounded border border-destructive/40 bg-background/80 px-1 py-0 text-[10px] font-medium hover:bg-background"
        >
          <Unlink size={9} aria-hidden="true" />
          Unlink
        </button>
      </span>
    );
  }

  const label = relPath.split("/").pop()?.replace(/\.md$/i, "") ?? relPath;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-foreground">
      <button
        type="button"
        onClick={() =>
          navigate(`/lyceum?note=${encodeURIComponent(relPath)}&vault=${encodeURIComponent(vaultId)}`)
        }
        className="inline-flex max-w-[180px] items-center gap-1 truncate hover:underline"
        title={`${vaultId}:${relPath}`}
      >
        <BookOpen size={11} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label="Unlink vault note"
        title="Unlink vault note"
        onClick={() => void handleUnlink()}
        className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-destructive"
      >
        <Unlink size={10} aria-hidden="true" />
      </button>
    </span>
  );
}
