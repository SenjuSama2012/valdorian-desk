import { useMemo, useState, type FormEvent } from "react";
import { Search, X } from "lucide-react";
import { ConfirmDialog } from "@/ConfirmDialog";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  errorMessage,
  type DeskHost,
  type DraftRecord,
  type MountedVault,
  type VaultFileEntry,
} from "@/desk";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import type { DocRef, DocSnapshot } from "./lyceumModel";
import { selectQuickSwitcherItems } from "./lyceumSelectors";
import type { ConflictState, DocBuffer } from "./lyceumWorkspace";
import { ProseCompareModal } from "./ProseCompareModal";

export type QuickSwitcherItem = {
  key: string;
  ref: DocRef;
  title: string;
  subtitle: string;
  readOnly: boolean;
};

export type LyceumModalsProps = {
  desk: DeskHost;
  factionSkin: boolean;
  drafts: readonly DraftRecord[];
  vaults: readonly MountedVault[];
  vaultFiles: Readonly<Record<string, VaultFileEntry[]>>;
  quickSwitcherOpen: boolean;
  onCloseQuickSwitcher: () => void;
  onSelectQuickItem: (ref: DocRef, split: boolean) => void;
  mountModalOpen: boolean;
  onCloseMountModal: () => void;
  onMountVault: (name: string, path: string, readOnly: boolean) => Promise<boolean>;
  previewSnapshot: DocSnapshot | null;
  activeBuffer: DocBuffer | null;
  onRestoreSnapshot: (snap: DocSnapshot) => void;
  onClosePreviewSnapshot: () => void;
  activeConflict: ConflictState | null;
  conflictBuffer: DocBuffer | null;
  onResolveConflict: (key: string, choice: "apply-disk" | "keep-mine") => void;
  onDismissConflict: (key: string) => void;
  confirmDeleteDraft: DraftRecord | null;
  onCancelDeleteDraft: () => void;
  onConfirmDeleteDraft: (draft: DraftRecord) => void;
  onToast: (message: string, tone: "info" | "success" | "error") => void;
};

export function LyceumModals({
  desk,
  factionSkin,
  drafts,
  vaults,
  vaultFiles,
  quickSwitcherOpen,
  onCloseQuickSwitcher,
  onSelectQuickItem,
  mountModalOpen,
  onCloseMountModal,
  onMountVault,
  previewSnapshot,
  activeBuffer,
  onRestoreSnapshot,
  onClosePreviewSnapshot,
  activeConflict,
  conflictBuffer,
  onResolveConflict,
  onDismissConflict,
  confirmDeleteDraft,
  onCancelDeleteDraft,
  onConfirmDeleteDraft,
  onToast,
}: LyceumModalsProps) {
  const [quickQuery, setQuickQuery] = useState("");
  const [mountName, setMountName] = useState("");
  const [mountPath, setMountPath] = useState("");
  const [mountReadOnly, setMountReadOnly] = useState(true);

  const closeQuick = () => {
    setQuickQuery("");
    onCloseQuickSwitcher();
  };

  useDismissLayer(
    "lyceum-quick-switcher",
    DISMISS_PRIORITY.blockingModal,
    quickSwitcherOpen,
    closeQuick,
    { occludesWebview: true },
  );
  useDismissLayer(
    "lyceum-mount-vault",
    DISMISS_PRIORITY.blockingModal,
    mountModalOpen,
    onCloseMountModal,
    { occludesWebview: true },
  );

  const quickItems = useMemo(
    () => (quickSwitcherOpen ? selectQuickSwitcherItems(drafts, vaults, vaultFiles, quickQuery) : []),
    [quickSwitcherOpen, drafts, vaults, vaultFiles, quickQuery],
  );

  async function pickVaultFolder() {
    if (!desk.isDesktop) {
      onToast("Folder picker requires the desktop app.", "info");
      return;
    }
    try {
      const chosen = await desk.pickDirectory({ title: "Select Obsidian Vault Folder" });
      if (chosen) {
        setMountPath(chosen);
        if (!mountName.trim()) {
          setMountName(chosen.split(/[\\/]/).filter(Boolean).pop() ?? "Vault");
        }
      }
    } catch (err: unknown) {
      onToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    }
  }

  async function handleSubmitMount(event: FormEvent) {
    event.preventDefault();
    if (!mountPath.trim()) return;
    const mounted = await onMountVault(mountName.trim(), mountPath.trim(), mountReadOnly);
    if (mounted) {
      setMountName("");
      setMountPath("");
      onCloseMountModal();
    }
  }

  return (
    <>
      {quickSwitcherOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-20"
          role="dialog"
          aria-modal="true"
          aria-label="Quick Switcher"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeQuick();
          }}
        >
          <div
            className={`w-full max-w-lg overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-xl ${
              factionSkin ? "faction-framed" : ""
            }`}
          >
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <Search size={14} className="text-muted-foreground" aria-hidden="true" />
              <input
                autoFocus
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  const first = quickItems[0];
                  if (e.key === "Enter" && first) {
                    e.preventDefault();
                    onSelectQuickItem(first.ref, e.ctrlKey || e.metaKey);
                    closeQuick();
                  }
                }}
                placeholder="Jump to any draft or vault note… (Ctrl+Enter to split)"
                aria-label="Quick switcher filter"
                className="flex-1 bg-transparent text-sm outline-none"
              />
              <button
                type="button"
                aria-label="Close quick switcher"
                onClick={closeQuick}
                className="rounded p-0.5 hover:bg-accent"
              >
                <X size={14} />
              </button>
            </div>
            <ul className="max-h-72 overflow-y-auto p-1.5 text-xs">
              {quickItems.length === 0 ? (
                <li className="p-3 text-center text-muted-foreground">No matching notes.</li>
              ) : (
                quickItems.map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={(event) => {
                        onSelectQuickItem(item.ref, event.ctrlKey || event.metaKey);
                        closeQuick();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left hover:bg-accent"
                    >
                      <span className="truncate font-medium">{item.title}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {item.subtitle}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      ) : null}

      {mountModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Mount local Obsidian vault"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMountModal();
          }}
        >
          <form
            onSubmit={(event) => void handleSubmitMount(event)}
            className={`w-full max-w-md space-y-3 rounded-[var(--desk-radius)] border border-border bg-card p-4 text-xs shadow-xl ${
              factionSkin ? "faction-framed" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className={`text-sm font-semibold ${factionSkin ? "faction-masthead" : ""}`}>
                Mount Local Obsidian Vault
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={onCloseMountModal}
                className="rounded p-0.5 hover:bg-accent"
              >
                <X size={14} />
              </button>
            </div>
            <div className="space-y-1">
              <label htmlFor="vault-path" className="font-medium">
                Folder Path
              </label>
              <div className="flex gap-1.5">
                <input
                  id="vault-path"
                  value={mountPath}
                  onChange={(e) => setMountPath(e.target.value)}
                  placeholder="/home/user/Obsidian/KarpathyWiki"
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void pickVaultFolder()}
                  className="rounded border border-border bg-background px-2.5 py-1.5 hover:bg-accent"
                >
                  Browse…
                </button>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="vault-name" className="font-medium">
                Display Name
              </label>
              <input
                id="vault-name"
                value={mountName}
                onChange={(e) => setMountName(e.target.value)}
                placeholder="Karpathy Wiki"
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 rounded border border-border bg-background/60 p-2">
              <input
                type="checkbox"
                checked={mountReadOnly}
                onChange={(e) => setMountReadOnly(e.currentTarget.checked)}
              />
              <span>
                <strong>Lock Read-Only</strong> (recommended for agent-managed wikis; enforced by
                Rust backend)
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onCloseMountModal}
                className="rounded border border-border px-3 py-1.5 hover:bg-accent"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!mountPath.trim()}
                className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-40"
              >
                Mount Vault
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {previewSnapshot && activeBuffer ? (
        <ProseCompareModal
          heading="Version Checkpoint Preview"
          subtitle={`${previewSnapshot.label} · ${new Date(previewSnapshot.createdAt).toLocaleString()}`}
          currentTitle={activeBuffer.title}
          currentBody={activeBuffer.body}
          incomingLabel="Saved Checkpoint"
          incomingTitle={previewSnapshot.title}
          incomingBody={previewSnapshot.body}
          applyLabel="Restore Checkpoint (Saves Current First)"
          keepLabel="Close"
          onApply={() => onRestoreSnapshot(previewSnapshot)}
          onKeep={onClosePreviewSnapshot}
        />
      ) : null}

      {activeConflict && conflictBuffer ? (
        <ProseCompareModal
          heading={activeConflict.heading}
          subtitle={activeConflict.subtitle}
          currentTitle={conflictBuffer.title}
          currentBody={conflictBuffer.body}
          incomingLabel={activeConflict.incomingLabel}
          incomingTitle={activeConflict.incomingTitle}
          incomingBody={activeConflict.incomingBody}
          onApply={() => onResolveConflict(activeConflict.key, "apply-disk")}
          onKeep={() => onResolveConflict(activeConflict.key, "keep-mine")}
          onDismiss={() => onDismissConflict(activeConflict.key)}
        />
      ) : null}

      {confirmDeleteDraft ? (
        <ConfirmDialog
          title={`Delete “${confirmDeleteDraft.title || "Untitled Draft"}”?`}
          body="This removes the draft from Lyceum."
          confirmLabel="Delete"
          onCancel={onCancelDeleteDraft}
          onConfirm={() => onConfirmDeleteDraft(confirmDeleteDraft)}
        />
      ) : null}
    </>
  );
}
