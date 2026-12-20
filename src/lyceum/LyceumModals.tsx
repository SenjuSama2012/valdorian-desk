import { useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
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

export type VaultActionDialogState =
  | { kind: "new-folder"; vaultId: string; parentFolder: string }
  | { kind: "new-note"; folder: string }
  | { kind: "rename-note"; vaultId: string; oldRelPath: string; currentStem: string; folder: string }
  | { kind: "rename-folder"; vaultId: string; oldRelFolder: string; currentName: string; parentFolder: string }
  | { kind: "move-note"; vaultId: string; oldRelPath: string; currentFolder: string; fileName: string }
  | { kind: "copy-to-vault"; draftId: number; draftTitle: string };

export type DeleteVaultItemTarget = {
  kind: "note" | "folder";
  vaultId: string;
  relPath: string;
};

export type LyceumModalsProps = {
  desk: DeskHost;
  factionSkin: boolean;
  drafts: readonly DraftRecord[];
  vaults: readonly MountedVault[];
  vaultFiles: Readonly<Record<string, VaultFileEntry[]>>;
  vaultFolders?: Readonly<Record<string, string[]>>;
  quickSwitcherOpen: boolean;
  onCloseQuickSwitcher: () => void;
  onSelectQuickItem: (ref: DocRef, split: boolean) => void;
  mountModalOpen: boolean;
  onCloseMountModal: () => void;
  onMountVault: (name: string, path: string, readOnly: boolean) => Promise<boolean>;
  vaultActionDialog?: VaultActionDialogState | null;
  onCloseVaultActionDialog?: () => void;
  onSubmitVaultAction?: (
    action: VaultActionDialogState,
    value: string,
  ) => Promise<boolean>;
  confirmDeleteVaultItem?: DeleteVaultItemTarget | null;
  onCancelDeleteVaultItem?: () => void;
  onConfirmDeleteVaultItem?: (target: DeleteVaultItemTarget) => void;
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

function vaultActionDialogKey(dialog: VaultActionDialogState): string {
  switch (dialog.kind) {
    case "new-folder":
      return `new-folder:${dialog.vaultId}:${dialog.parentFolder}`;
    case "new-note":
      return `new-note:${dialog.folder}`;
    case "rename-note":
      return `rename-note:${dialog.vaultId}:${dialog.oldRelPath}`;
    case "rename-folder":
      return `rename-folder:${dialog.vaultId}:${dialog.oldRelFolder}`;
    case "move-note":
      return `move-note:${dialog.vaultId}:${dialog.oldRelPath}`;
    case "copy-to-vault":
      return `copy-to-vault:${dialog.draftId}`;
  }
}

function initialVaultActionValue(
  dialog: VaultActionDialogState,
  writableVaults: readonly MountedVault[],
): string {
  if (dialog.kind === "rename-note") return dialog.currentStem;
  if (dialog.kind === "rename-folder") return dialog.currentName;
  if (dialog.kind === "move-note") return dialog.currentFolder;
  if (dialog.kind === "copy-to-vault") return writableVaults[0]?.id ?? "";
  return "";
}

function VaultActionDialogForm({
  dialog,
  factionSkin,
  vaultFolders,
  writableVaults,
  onClose,
  onSubmit,
}: {
  dialog: VaultActionDialogState;
  factionSkin: boolean;
  vaultFolders: Readonly<Record<string, string[]>>;
  writableVaults: readonly MountedVault[];
  onClose: () => void;
  onSubmit?: (action: VaultActionDialogState, value: string) => Promise<boolean>;
}) {
  const [actionValue, setActionValue] = useState(() =>
    initialVaultActionValue(dialog, writableVaults),
  );
  const [actionSubmitting, setActionSubmitting] = useState(false);

  const moveFolderOptions =
    dialog.kind === "move-note" ? ["", ...(vaultFolders[dialog.vaultId] ?? [])] : [];

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!onSubmit || actionSubmitting) return;
    if (dialog.kind !== "move-note" && !actionValue.trim()) return;
    setActionSubmitting(true);
    try {
      const ok = await onSubmit(dialog, actionValue.trim());
      if (ok) {
        // Defer unmount past Enter keypress (WebKitGTK AT-SPI safety)
        window.requestAnimationFrame(() => {
          onClose();
        });
      }
    } finally {
      setActionSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Vault action"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className={`max-h-[85vh] w-full max-w-sm space-y-3 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-card p-4 text-xs shadow-xl ${
          factionSkin ? "faction-framed" : ""
        }`}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {dialog.kind === "new-folder"
              ? dialog.parentFolder
                ? `New Subfolder in ${dialog.parentFolder}`
                : "New Vault Folder"
              : dialog.kind === "new-note"
                ? dialog.folder
                  ? `New Note in ${dialog.folder}`
                  : "New Note"
                : dialog.kind === "rename-note"
                  ? "Rename Note"
                  : dialog.kind === "rename-folder"
                    ? "Rename Folder"
                    : dialog.kind === "move-note"
                      ? "Move Note to Folder"
                      : `Copy "${dialog.draftTitle}" to Vault`}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded p-0.5 hover:bg-accent"
          >
            <X size={14} />
          </button>
        </div>

        {dialog.kind === "move-note" ? (
          <div className="space-y-1">
            <label htmlFor="vault-move-folder" className="font-medium">
              Destination Folder
            </label>
            <select
              id="vault-move-folder"
              autoFocus
              value={actionValue}
              onChange={(e) => setActionValue(e.target.value)}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs"
            >
              {moveFolderOptions.map((folderPath) => (
                <option key={folderPath || "__root__"} value={folderPath}>
                  {folderPath || "(Root)"}
                </option>
              ))}
            </select>
          </div>
        ) : dialog.kind === "copy-to-vault" ? (
          <div className="space-y-1">
            <label htmlFor="vault-copy-target" className="font-medium">
              Target Writable Vault
            </label>
            <select
              id="vault-copy-target"
              autoFocus
              value={actionValue}
              onChange={(e) => setActionValue(e.target.value)}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs"
            >
              {writableVaults.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="space-y-1">
            <label htmlFor="vault-action-input" className="font-medium">
              {dialog.kind === "new-folder" || dialog.kind === "rename-folder"
                ? "Folder Name"
                : "Note Title"}
            </label>
            <input
              id="vault-action-input"
              autoFocus
              value={actionValue}
              onChange={(e) => setActionValue(e.target.value)}
              placeholder={
                dialog.kind === "new-folder" || dialog.kind === "rename-folder"
                  ? "Research"
                  : "My Note"
              }
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-xs"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-border px-3 py-1.5 hover:bg-accent"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={actionSubmitting || (dialog.kind !== "move-note" && !actionValue.trim())}
            className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-40"
          >
            {dialog.kind === "copy-to-vault"
              ? "Copy"
              : dialog.kind === "move-note"
                ? "Move"
                : dialog.kind.startsWith("rename")
                  ? "Rename"
                  : "Create"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function LyceumModals({
  desk,
  factionSkin,
  drafts,
  vaults,
  vaultFiles,
  vaultFolders = {},
  quickSwitcherOpen,
  onCloseQuickSwitcher,
  onSelectQuickItem,
  mountModalOpen,
  onCloseMountModal,
  onMountVault,
  vaultActionDialog = null,
  onCloseVaultActionDialog,
  onSubmitVaultAction,
  confirmDeleteVaultItem = null,
  onCancelDeleteVaultItem,
  onConfirmDeleteVaultItem,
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
  const [mountReadOnly, setMountReadOnly] = useState(false);

  const writableVaults = useMemo(() => vaults.filter((v) => !v.read_only), [vaults]);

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
  useDismissLayer(
    "lyceum-vault-action",
    DISMISS_PRIORITY.blockingModal,
    vaultActionDialog !== null,
    () => onCloseVaultActionDialog?.(),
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

  const portal = (node: React.ReactNode) =>
    typeof document !== "undefined" ? createPortal(node, document.body) : node;

  return (
    <>
      {quickSwitcherOpen
        ? portal(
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
                className={`flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-xl ${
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
                        const split = e.ctrlKey || e.metaKey;
                        window.requestAnimationFrame(() => {
                          onSelectQuickItem(first.ref, split);
                          closeQuick();
                        });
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
            </div>,
          )
        : null}

      {mountModalOpen
        ? portal(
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
                className={`max-h-[85vh] w-full max-w-md space-y-3 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-card p-4 text-xs shadow-xl ${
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
                      placeholder="/path/to/Obsidian/Vault"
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
                    placeholder="My Vault"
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
                    <strong>Mount as Read-Only (lock edits)</strong> — you can toggle Read-Only
                    anytime in the sidebar.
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
            </div>,
          )
        : null}

      {vaultActionDialog
        ? portal(
            <VaultActionDialogForm
              key={vaultActionDialogKey(vaultActionDialog)}
              dialog={vaultActionDialog}
              factionSkin={factionSkin}
              vaultFolders={vaultFolders}
              writableVaults={writableVaults}
              onClose={() => onCloseVaultActionDialog?.()}
              onSubmit={onSubmitVaultAction}
            />,
          )
        : null}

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

      {confirmDeleteVaultItem ? (
        <ConfirmDialog
          title={
            confirmDeleteVaultItem.kind === "folder"
              ? `Delete empty folder “${confirmDeleteVaultItem.relPath}”?`
              : `Delete note “${confirmDeleteVaultItem.relPath}”?`
          }
          body={
            confirmDeleteVaultItem.kind === "folder"
              ? "Only empty folders can be deleted from Lyceum. Non-empty folders are safely refused."
              : "This permanently removes the Markdown file from disk in the mounted vault."
          }
          confirmLabel="Delete"
          onCancel={() => onCancelDeleteVaultItem?.()}
          onConfirm={() => onConfirmDeleteVaultItem?.(confirmDeleteVaultItem)}
        />
      ) : null}
    </>
  );
}
