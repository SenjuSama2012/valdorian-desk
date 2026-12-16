import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  MessageSquare,
  Plus,
  RotateCw,
  X,
} from "lucide-react";
import type { AgentSummary } from "../desk";
import {
  buildAgentEndpoint,
  parseProfileSlugsDetailed,
  sameGatewayOrigin,
  type HomelabHost,
} from "./homelabModel";

export type BatchSlugStatus =
  | "pending"
  | "probing"
  | "added"
  | "profile_key_unset"
  | "duplicate"
  | "error";

export type BatchSlugResult = {
  slug: string;
  status: BatchSlugStatus;
  detail?: string;
  model?: string;
  duplicateAgentId?: number;
  duplicateAgentName?: string;
};

export function isSlugAlreadyInDesk(
  host: HomelabHost,
  slug: string,
  agents: readonly AgentSummary[],
): AgentSummary | undefined {
  const targetSlug = slug.trim().toLowerCase();
  const targetEndpoint = buildAgentEndpoint(host.hostUrl, slug).toLowerCase().replace(/\/+$/, "");
  return agents.find((agent) => {
    if (!sameGatewayOrigin(agent.endpoint, host.hostUrl)) {
      return false;
    }
    const agentProfile = (agent.profile ?? "").trim().toLowerCase();
    const agentEndpoint = (agent.endpoint ?? "").trim().toLowerCase().replace(/\/+$/, "");
    return agentProfile === targetSlug || agentEndpoint === targetEndpoint;
  });
}

export type MultiSlugImporterProps = {
  host: HomelabHost;
  agents: readonly AgentSummary[];
  suggestedLocalSlugs: readonly string[];
  slugDraft: string;
  dismissedSlugs: readonly string[];
  batchRunning: boolean;
  batchResults: readonly BatchSlugResult[];
  copiedHandoffKey: string | null;
  onSlugDraftChange: (value: string) => void;
  onDismissSlug: (slug: string) => void;
  onAskAgentForSlugs: () => void;
  onRunBatch: (slugs: readonly string[]) => void;
  onRetrySlug: (slug: string) => void;
  onClearResults: () => void;
  onCopyStampHandoff: (slug: string) => void;
  onEditDuplicateAgent: (agentId: number) => void;
};

export function MultiSlugImporter({
  host,
  agents,
  suggestedLocalSlugs,
  slugDraft,
  dismissedSlugs,
  batchRunning,
  batchResults,
  copiedHandoffKey,
  onSlugDraftChange,
  onDismissSlug,
  onAskAgentForSlugs,
  onRunBatch,
  onRetrySlug,
  onClearResults,
  onCopyStampHandoff,
  onEditDuplicateAgent,
}: MultiSlugImporterProps) {
  const parsedSlugs = parseProfileSlugsDetailed(slugDraft, 24);
  const dismissedSet = new Set(dismissedSlugs.map((s) => s.toLowerCase()));
  const activeChips = parsedSlugs.slugs.filter((slug) => !dismissedSet.has(slug.toLowerCase()));
  const readySlugs = activeChips.filter((slug) => !isSlugAlreadyInDesk(host, slug, agents));

  return (
    <div className="space-y-2 rounded-[var(--desk-radius)] border border-border/80 bg-card/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-foreground">
          Add Named Profiles (Verify &amp; Add All)
        </span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-primary hover:text-foreground"
          onClick={onAskAgentForSlugs}
        >
          <MessageSquare size={10} aria-hidden="true" />
          Ask Agent for Slugs
        </button>
      </div>

      <div className="space-y-1.5">
        <textarea
          rows={2}
          value={slugDraft}
          placeholder="Paste one or more slugs, markdown list, fenced code block, JSON array, or /p/<slug>/v1 URLs…"
          aria-label={`Profile slugs for ${host.label}`}
          disabled={batchRunning}
          onChange={(event) => onSlugDraftChange(event.currentTarget.value)}
          className="w-full resize-y rounded border border-border bg-background px-2 py-1.5 font-mono text-[11px] outline-none focus:border-primary disabled:opacity-50"
        />

        {/* Suggested Local Profiles (Unverified until clicked) */}
        {suggestedLocalSlugs.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-muted-foreground">Local profiles detected:</span>
            {suggestedLocalSlugs.map((slug) => (
              <button
                key={slug}
                type="button"
                disabled={batchRunning}
                className="rounded border border-dashed border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground hover:border-primary disabled:opacity-50"
                onClick={() => onRunBatch([slug])}
              >
                + {slug}
              </button>
            ))}
          </div>
        ) : null}

        {/* Live Removable Chip Queue */}
        {activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeChips.map((slug) => {
              const already = isSlugAlreadyInDesk(host, slug, agents);
              return (
                <span
                  key={slug}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                    already
                      ? "border-border bg-muted text-muted-foreground"
                      : "border-primary/40 bg-primary/10 text-foreground"
                  }`}
                >
                  <span>{slug}</span>
                  <span className="font-sans text-[9px] opacity-80">
                    · {already ? "Already in Desk" : "Ready"}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${slug}`}
                    onClick={() => onDismissSlug(slug)}
                    className="rounded-full p-0.5 hover:bg-accent"
                  >
                    <X size={9} aria-hidden="true" />
                  </button>
                </span>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] text-muted-foreground">
            {parsedSlugs.ignoredCount > 0
              ? `Ignored ${parsedSlugs.ignoredCount} non-slug token${
                  parsedSlugs.ignoredCount === 1 ? "" : "s"
                }.`
              : "Supports up to 24 slugs in one batch."}
          </span>
          <button
            type="button"
            disabled={batchRunning || readySlugs.length === 0}
            onClick={() => onRunBatch(readySlugs)}
            className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
          >
            {batchRunning ? (
              <Loader2 size={11} className="animate-spin" aria-hidden="true" />
            ) : (
              <Plus size={11} aria-hidden="true" />
            )}
            {batchRunning
              ? "Verifying…"
              : `Verify & Add All${readySlugs.length > 0 ? ` (${readySlugs.length})` : ""}`}
          </button>
        </div>
      </div>

      {/* Inline Batch Result List (zero popups) */}
      {batchResults.length > 0 ? (
        <div className="space-y-1.5 border-t border-border/60 pt-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium text-muted-foreground">
              Batch Verification Results
            </span>
            {!batchRunning ? (
              <button
                type="button"
                onClick={onClearResults}
                className="text-[10px] text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            ) : null}
          </div>

          <ul className="space-y-1">
            {batchResults.map((row) => {
              const handoffKey = `${host.id}:${row.slug.toLowerCase()}`;
              return (
                <li
                  key={row.slug}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1.5 text-[11px] ${
                    row.status === "profile_key_unset"
                      ? "border-amber-500/40 bg-amber-500/10"
                      : row.status === "error"
                        ? "border-destructive/40 bg-destructive/10"
                        : row.status === "added"
                          ? "border-emerald-500/30 bg-emerald-500/10"
                          : "border-border bg-background"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <code className="font-mono font-semibold text-foreground">{row.slug}</code>
                      {row.status === "pending" ? (
                        <span className="text-[10px] text-muted-foreground">Queued…</span>
                      ) : row.status === "probing" ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                          <Loader2 size={10} className="animate-spin" aria-hidden="true" />
                          Verifying…
                        </span>
                      ) : row.status === "added" ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 size={10} aria-hidden="true" />
                          Added{row.model ? ` · ${row.model}` : ""}
                        </span>
                      ) : row.status === "profile_key_unset" ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--desk-warn)]">
                          <AlertTriangle size={10} aria-hidden="true" />
                          Profile has no API key yet
                        </span>
                      ) : row.status === "duplicate" ? (
                        <span className="text-[10px] font-medium text-muted-foreground">
                          Already in Desk
                          {row.duplicateAgentName ? ` (${row.duplicateAgentName})` : ""}
                        </span>
                      ) : (
                        <span className="text-[10px] text-destructive">
                          {row.detail ?? "Could not verify profile."}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {row.status === "profile_key_unset" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onCopyStampHandoff(row.slug)}
                          className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary"
                        >
                          {copiedHandoffKey === handoffKey ? (
                            <Check
                              size={10}
                              className="text-emerald-500"
                              aria-hidden="true"
                            />
                          ) : (
                            <Copy size={10} aria-hidden="true" />
                          )}
                          {copiedHandoffKey === handoffKey
                            ? "Copied Handoff"
                            : "Copy Stamp Handoff"}
                        </button>
                        <button
                          type="button"
                          disabled={batchRunning}
                          onClick={() => onRetrySlug(row.slug)}
                          className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary disabled:opacity-50"
                        >
                          <RotateCw size={10} aria-hidden="true" />
                          Retry
                        </button>
                      </>
                    ) : row.status === "duplicate" && row.duplicateAgentId !== undefined ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (row.duplicateAgentId !== undefined) {
                            onEditDuplicateAgent(row.duplicateAgentId);
                          }
                        }}
                        className="rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary"
                      >
                        Edit existing
                      </button>
                    ) : row.status === "error" ? (
                      <button
                        type="button"
                        disabled={batchRunning}
                        onClick={() => onRetrySlug(row.slug)}
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary disabled:opacity-50"
                      >
                        <RotateCw size={10} aria-hidden="true" />
                        Retry
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
