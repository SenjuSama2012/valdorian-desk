import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDesk } from "../desk";
import type { DeskContextPayload } from "./deskContext";
import { scopeForPath, type DeskScope } from "./scope";
import {
  coalesceNotesByDomain,
  domainMatchesScope,
  shouldRefreshForDomains,
  storeChangeEffect,
  type StoreNote,
} from "./storeChanged";

export { shouldRefreshForDomains };

export type PublishedScope = DeskScope & { dirty: boolean };

export type ActiveLyceumDocTarget = {
  docKind: "draft" | "vault";
  docRef: string;
  title: string;
};

export type OpenAgentDrawerOptions = {
  preferredAgentName?: string;
  playbookMode?: boolean;
};

type DeskScopeValue = {
  published: PublishedScope | null;
  setPublished: (scope: PublishedScope | null) => void;
  refreshKey: number;
  globalReloadVersion: number;
  domainVersions: Readonly<Record<string, number>>;
  conflict: string | null;
  keepConflict: () => void;
  reloadConflict: () => void;
  openAgentDrawer: (initialPrompt?: string, options?: OpenAgentDrawerOptions) => void;
  setDraftConflictHandler: (handler: ((draftIds: number[]) => void) | null) => void;
  setContextProvider: (provider: (() => DeskContextPayload) | null) => void;
  getContextPayload: () => DeskContextPayload;
  activeLyceumDoc: ActiveLyceumDocTarget | null;
  setActiveLyceumDoc: (doc: ActiveLyceumDocTarget | null) => void;
};

const EMPTY_DOMAIN_VERSIONS: Readonly<Record<string, number>> = {};

const DeskScopeContext = createContext<DeskScopeValue | null>(null);

export function contextLine(scope: DeskScope): string {
  return `Read-only desk context: ${scope.scopeType} ${scope.scopeId}. ${scope.label}`;
}

export function DeskScopeProvider({
  pathname,
  onOpenAgentDrawer,
  children,
}: {
  pathname: string;
  onOpenAgentDrawer?: (initialPrompt?: string, options?: OpenAgentDrawerOptions) => void;
  children: ReactNode;
}) {
  const desk = useDesk();
  const [published, setPublished] = useState<PublishedScope | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [globalReloadVersion, setGlobalReloadVersion] = useState(0);
  const [domainVersions, setDomainVersions] = useState<Readonly<Record<string, number>>>(
    EMPTY_DOMAIN_VERSIONS,
  );
  const [conflict, setConflict] = useState<string | null>(null);
  const [activeLyceumDoc, setActiveLyceumDoc] = useState<ActiveLyceumDocTarget | null>(null);
  const draftConflictHandlerRef = useRef<((draftIds: number[]) => void) | null>(null);
  const contextProviderRef = useRef<(() => DeskContextPayload) | null>(null);
  const fallback = scopeForPath(pathname);
  const active: PublishedScope = published ?? { ...fallback, dirty: false };
  const activeRef = useRef<PublishedScope>(active);
  activeRef.current = active;

  useEffect(() => {
    const pending: StoreNote[] = [];
    let timer: number | undefined;
    const flush = () => {
      timer = undefined;
      const folded = coalesceNotesByDomain(pending.splice(0), 150);
      if (folded.length === 0) {
        return;
      }

      // Increment domain versions for every coalesced note independently of current room scope
      // so global shell widgets (DeskStatusBar, AgentDrawer) stay updated across all rooms.
      const touchedDomains = new Set<string>();
      for (const note of folded) {
        touchedDomains.add(note.domain);
      }
      if (touchedDomains.size > 0) {
        setDomainVersions((prev) => {
          const next: Record<string, number> = { ...prev };
          for (const domain of touchedDomains) {
            next[domain] = (next[domain] ?? 0) + 1;
          }
          return next;
        });
      }

      const currentActive = activeRef.current;
      let shouldRefresh = false;
      let hasConflict = false;
      for (const note of folded) {
        if (draftConflictHandlerRef.current && domainMatchesScope(note.domain, "draft")) {
          const ids = note.ids
            .map((raw) => Number(raw))
            .filter((n) => Number.isInteger(n) && n > 0);
          draftConflictHandlerRef.current(ids);
          shouldRefresh = true;
          continue;
        }
        const effect = storeChangeEffect(
          currentActive.scopeType,
          currentActive.scopeId,
          currentActive.dirty,
          note,
        );
        if (effect === "conflict") {
          hasConflict = true;
          break;
        }
        if (effect === "refresh") {
          shouldRefresh = true;
        }
      }
      if (hasConflict) {
        setConflict("Updated by agent — Reload or Keep my edits");
        return;
      }
      if (shouldRefresh) {
        setRefreshKey((current) => current + 1);
      }
    };

    const unsubscribe = desk.subscribe("store-changed", (note) => {
      if (!note) {
        // Unit () / null emit (e.g. background E2EE sync pull) triggers a global reload.
        setGlobalReloadVersion((current) => current + 1);
        setRefreshKey((current) => current + 1);
        return;
      }
      pending.push(note);
      if (timer === undefined) {
        timer = window.setTimeout(flush, 150);
      }
    });

    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
      unsubscribe();
    };
  }, [desk]);

  const value = useMemo<DeskScopeValue>(
    () => ({
      published,
      setPublished,
      refreshKey,
      globalReloadVersion,
      domainVersions,
      conflict,
      keepConflict: () => setConflict(null),
      reloadConflict: () => {
        setConflict(null);
        setGlobalReloadVersion((current) => current + 1);
        setRefreshKey((current) => current + 1);
      },
      openAgentDrawer: (initialPrompt?: string, options?: OpenAgentDrawerOptions) => {
        onOpenAgentDrawer?.(initialPrompt, options);
      },
      setDraftConflictHandler: (handler: ((draftIds: number[]) => void) | null) => {
        draftConflictHandlerRef.current = handler;
      },
      setContextProvider: (provider: (() => DeskContextPayload) | null) => {
        contextProviderRef.current = provider;
      },
      getContextPayload: (): DeskContextPayload => {
        return contextProviderRef.current ? contextProviderRef.current() : {};
      },
      activeLyceumDoc,
      setActiveLyceumDoc,
    }),
    [published, refreshKey, globalReloadVersion, domainVersions, conflict, onOpenAgentDrawer, activeLyceumDoc],
  );

  return (
    <DeskScopeContext.Provider value={value}>
      {conflict ? (
        <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-3 py-2 text-xs" role="status">
          <span>{conflict}</span>
          <span className="flex gap-2">
            <button type="button" className="underline" onClick={value.reloadConflict}>
              Reload
            </button>
            <button type="button" className="underline" onClick={value.keepConflict}>
              Keep my edits
            </button>
          </span>
        </div>
      ) : null}
      {children}
    </DeskScopeContext.Provider>
  );
}

export function useDeskScope(): PublishedScope | null {
  return useContext(DeskScopeContext)?.published ?? null;
}

export function usePublishScope(scope: PublishedScope | null) {
  const context = useContext(DeskScopeContext);
  const setPublished = context?.setPublished;
  const scopeType = scope?.scopeType;
  const scopeId = scope?.scopeId;
  const label = scope?.label;
  const dirty = scope?.dirty;
  useEffect(() => {
    if (!setPublished) {
      return;
    }
    if (scopeType === undefined || scopeId === undefined || label === undefined || dirty === undefined) {
      setPublished(null);
    } else {
      setPublished({ scopeType, scopeId, label, dirty });
    }
    return () => setPublished(null);
  }, [setPublished, scopeType, scopeId, label, dirty]);
}

export function useOpenAgentDrawer(): (
  initialPrompt?: string,
  options?: OpenAgentDrawerOptions,
) => void {
  const context = useContext(DeskScopeContext);
  return context?.openAgentDrawer ?? (() => undefined);
}

export function useStoreRefresh(onRefresh: () => void, domains?: readonly string[]) {
  const context = useContext(DeskScopeContext);
  const key = context?.refreshKey ?? 0;
  const globalReloadVersion = context?.globalReloadVersion ?? 0;
  const domainVersions = context?.domainVersions ?? EMPTY_DOMAIN_VERSIONS;
  const latest = useRef(onRefresh);
  latest.current = onRefresh;

  const hasDomainFilter = domains !== undefined;
  const domainKey = hasDomainFilter ? domains.join("\0") : "";
  const normalizedDomains = useMemo(
    () => (hasDomainFilter && domainKey.length > 0 ? domainKey.split("\0") : []),
    [hasDomainFilter, domainKey],
  );

  const prevVersionsRef = useRef<Readonly<Record<string, number>>>(domainVersions);
  const prevGlobalReloadRef = useRef<number>(globalReloadVersion);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (hasDomainFilter) {
      return;
    }
    if (key === 0) {
      return;
    }
    latest.current();
  }, [hasDomainFilter, key]);

  useEffect(() => {
    if (!hasDomainFilter) {
      prevVersionsRef.current = domainVersions;
      prevGlobalReloadRef.current = globalReloadVersion;
      return;
    }
    if (!mountedRef.current) {
      mountedRef.current = true;
      prevVersionsRef.current = domainVersions;
      prevGlobalReloadRef.current = globalReloadVersion;
      return;
    }
    const shouldFire = shouldRefreshForDomains(
      prevVersionsRef.current,
      domainVersions,
      prevGlobalReloadRef.current,
      globalReloadVersion,
      normalizedDomains,
    );
    prevVersionsRef.current = domainVersions;
    prevGlobalReloadRef.current = globalReloadVersion;
    if (shouldFire) {
      latest.current();
    }
  }, [hasDomainFilter, domainVersions, globalReloadVersion, normalizedDomains]);
}

export function useDraftConflictHandler(onDraftChanged: (draftIds: number[]) => void) {
  const context = useContext(DeskScopeContext);
  const setter = context?.setDraftConflictHandler;
  const latest = useRef(onDraftChanged);
  latest.current = onDraftChanged;
  useEffect(() => {
    if (!setter) {
      return;
    }
    const forward = (ids: number[]) => latest.current(ids);
    setter(forward);
    return () => setter(null);
  }, [setter]);
}

export function usePublishDeskContext(provider: () => DeskContextPayload) {
  const context = useContext(DeskScopeContext);
  const setter = context?.setContextProvider;
  const latest = useRef(provider);
  latest.current = provider;
  useEffect(() => {
    if (!setter) {
      return;
    }
    setter(() => latest.current());
    return () => setter(null);
  }, [setter]);
}

export function useDeskContextGetter(): () => DeskContextPayload {
  const context = useContext(DeskScopeContext);
  return context?.getContextPayload ?? (() => ({}));
}

export function usePublishActiveLyceumDoc(doc: ActiveLyceumDocTarget | null) {
  const context = useContext(DeskScopeContext);
  const setter = context?.setActiveLyceumDoc;
  const docKind = doc?.docKind;
  const docRef = doc?.docRef;
  const title = doc?.title;
  useEffect(() => {
    if (!setter) {
      return;
    }
    if (!docKind || !docRef) {
      setter(null);
    } else {
      setter({ docKind, docRef, title: title ?? "Untitled" });
    }
    return () => setter(null);
  }, [setter, docKind, docRef, title]);
}

export function useActiveLyceumDoc(): ActiveLyceumDocTarget | null {
  return useContext(DeskScopeContext)?.activeLyceumDoc ?? null;
}
