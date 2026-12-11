import { useEffect, useState } from "react";
import type { DeskHost, MountedVault, VaultSearchHit } from "@/desk";
import type { CombinedVaultSearchHit, LeftTab } from "./LyceumSidebar";
import type { DocBuffer, LyceumWorkspace } from "./lyceumWorkspace";

export type UseLyceumVaultSyncOptions = {
  desk: DeskHost;
  workspace: LyceumWorkspace;
  activeVaultId: string;
  vaults: readonly MountedVault[];
  vaultFilesLoaded: boolean;
  leftTab: LeftTab;
  searchQuery: string;
  activeBuffer: DocBuffer | null;
};

export function useLyceumVaultSync({
  desk,
  workspace,
  activeVaultId,
  vaults,
  vaultFilesLoaded,
  leftTab,
  searchQuery,
  activeBuffer,
}: UseLyceumVaultSyncOptions) {
  const [vaultSearchHits, setVaultSearchHits] = useState<CombinedVaultSearchHit[]>([]);
  const [searchingVault, setSearchingVault] = useState(false);
  const [vaultBacklinkHits, setVaultBacklinkHits] = useState<VaultSearchHit[]>([]);

  // Load vault file list on switch
  useEffect(() => {
    if (activeVaultId !== "desk" && !vaultFilesLoaded) {
      void workspace.refreshVaultFiles(activeVaultId);
    }
  }, [activeVaultId, vaultFilesLoaded, workspace]);

  // Vault Watcher lifecycle (#129)
  useEffect(() => {
    if (activeVaultId === "desk") {
      void desk.vaultWatchStop().catch(() => undefined);
      return;
    }
    const startWatch = () => void desk.vaultWatchStart(activeVaultId).catch(() => undefined);
    startWatch();
    const unsubAuth = desk.subscribe("auth-updated", startWatch);
    return () => {
      unsubAuth();
      void desk.vaultWatchStop().catch(() => undefined);
    };
  }, [desk, activeVaultId]);

  useEffect(
    () => desk.subscribe("vault-changed", (payload) => void workspace.handleVaultChanged(payload)),
    [desk, workspace],
  );

  // Combined Vault Search (#128): active vault, or all mounted vaults when activeVaultId === "desk"
  useEffect(() => {
    const q = searchQuery.trim();
    const targetVaults =
      activeVaultId === "desk" ? vaults : vaults.filter((v) => v.id === activeVaultId);
    if (leftTab !== "search" || q.length < 2 || targetVaults.length === 0) {
      setVaultSearchHits([]);
      setSearchingVault(false);
      return;
    }
    let cancelled = false;
    setSearchingVault(true);
    const id = window.setTimeout(() => {
      const limit = activeVaultId === "desk" ? 20 : 40;
      void Promise.all(
        targetVaults.map((v) =>
          desk
            .vaultSearchFiles(v.id, q, limit)
            .then((hits) =>
              hits.map((h): CombinedVaultSearchHit => ({ ...h, vaultId: v.id, vaultName: v.name })),
            )
            .catch((): CombinedVaultSearchHit[] => []),
        ),
      )
        .then((groups) => {
          if (!cancelled) setVaultSearchHits(groups.flat());
        })
        .finally(() => {
          if (!cancelled) setSearchingVault(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [desk, leftTab, activeVaultId, vaults, searchQuery]);

  // Vault-wide backlink search for active vault note (by title and by relPath)
  useEffect(() => {
    if (!activeBuffer || activeBuffer.ref.kind !== "vault") {
      setVaultBacklinkHits([]);
      return;
    }
    const cleanTitle = activeBuffer.title.trim();
    const { vaultId, relPath } = activeBuffer.ref;
    if (cleanTitle.length < 2 && relPath.length === 0) {
      setVaultBacklinkHits([]);
      return;
    }
    let cancelled = false;
    const queries: Promise<VaultSearchHit[]>[] = [];
    if (cleanTitle.length >= 2) {
      queries.push(desk.vaultSearchFiles(vaultId, cleanTitle, 200).catch(() => []));
    }
    if (relPath.length > 0) {
      queries.push(desk.vaultSearchFiles(vaultId, relPath, 200).catch(() => []));
    }
    void Promise.all(queries)
      .then((batches) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const merged: VaultSearchHit[] = [];
        for (const batch of batches) {
          for (const hit of batch) {
            if (hit.rel_path === relPath) continue;
            const dedupeKey = `${hit.rel_path}:${hit.line}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            merged.push(hit);
            if (merged.length >= 200) break;
          }
          if (merged.length >= 200) break;
        }
        setVaultBacklinkHits(merged);
      })
      .catch(() => {
        if (!cancelled) setVaultBacklinkHits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [desk, activeBuffer?.key, activeBuffer?.title]);

  return { vaultSearchHits, searchingVault, vaultBacklinkHits };
}
