import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Cpu, Loader2, RefreshCw } from "lucide-react";
import { useDeskToast } from "@/components/ui/toast";
import { errorMessage, useDesk, type AgentSummary } from "@/desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";

export type ModelSwitcherProps = {
  agent: AgentSummary;
  busy: boolean;
  compact?: boolean;
  onModelUpdated: (updated: AgentSummary) => void;
};

export function ModelSwitcher({
  agent,
  busy,
  compact = false,
  onModelUpdated,
}: ModelSwitcherProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const instanceId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [probeError, setProbeError] = useState<string | null>(null);

  const endpoint = agent.endpoint?.trim() ?? "";
  const disabled = endpoint.length === 0 || busy;
  const isOpen = open && !disabled;

  const closeAndReturnFocus = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useDismissLayer(
    `${instanceId}-model-switcher`,
    DISMISS_PRIORITY.contextMenu,
    isOpen,
    closeAndReturnFocus,
    { occludesWebview: true },
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  const fetchModels = useCallback(async () => {
    if (endpoint.length === 0) {
      return;
    }
    setLoading(true);
    setProbeError(null);
    try {
      const res = await desk.probeHermesGateway(endpoint, agent.env_path ?? undefined);
      if (!res.ok) {
        setModels([]);
        setProbeError(
          sanitizeDiagnosticsText(res.error ?? "Unable to reach Hermes gateway."),
        );
        return;
      }
      const unique = Array.from(
        new Set(res.models.map((item) => item.trim()).filter((item) => item.length > 0)),
      );
      setModels(unique);
      if (unique.length === 0) {
        setProbeError("No models reported by this gateway.");
      }
    } catch (err: unknown) {
      setModels([]);
      setProbeError(sanitizeDiagnosticsText(errorMessage(err)) || "Failed to load models.");
    } finally {
      setLoading(false);
    }
  }, [desk, endpoint, agent.env_path]);

  const handleToggle = useCallback(() => {
    if (disabled) {
      return;
    }
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        void fetchModels();
      }
      return next;
    });
  }, [disabled, fetchModels]);

  const selectModel = useCallback(
    async (nextModel: string) => {
      if (disabled || saving !== null) {
        return;
      }
      if (agent.model === nextModel) {
        closeAndReturnFocus();
        return;
      }
      setSaving(nextModel);
      try {
        const updated = await desk.updateAgent(
          agent.id,
          agent.name,
          agent.role,
          endpoint,
          nextModel,
          agent.profile ?? "",
          agent.env_path ?? undefined,
          undefined,
        );
        onModelUpdated(updated);
        closeAndReturnFocus();
        pushToast(`Switched ${agent.name} to ${nextModel}.`, "success");
      } catch (err: unknown) {
        const msg = sanitizeDiagnosticsText(errorMessage(err)) || "Could not switch model.";
        setProbeError(msg);
        pushToast(msg, "error");
      } finally {
        setSaving(null);
      }
    },
    [disabled, saving, agent, endpoint, desk, onModelUpdated, pushToast, closeAndReturnFocus],
  );

  const currentModel = agent.model?.trim() ?? "";
  const allOptions =
    currentModel.length > 0 && !models.includes(currentModel)
      ? [currentModel, ...models]
      : models;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label="Switch model"
        title={
          endpoint.length === 0
            ? "Configure an endpoint to switch models"
            : busy
              ? "Wait for the active turn to finish before switching models"
              : `Model: ${currentModel || "Default"} (click to switch)`
        }
        onClick={handleToggle}
        className={
          compact
            ? "inline-flex h-7 max-w-[140px] items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
            : "inline-flex h-7 max-w-[190px] items-center gap-1.5 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
        }
      >
        <Cpu size={compact ? 11 : 12} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate font-mono">{currentModel || "Model"}</span>
        <ChevronDown size={10} className="shrink-0 opacity-70" aria-hidden="true" />
      </button>

      {isOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Switch Hermes model"
          className="absolute right-0 top-full z-40 mt-1.5 w-64 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-2.5 py-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Hermes Models
            </span>
            <button
              type="button"
              disabled={loading}
              aria-label="Refresh models"
              onClick={() => void fetchModels()}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <RefreshCw
                size={11}
                className={loading ? "animate-spin" : undefined}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {loading && allOptions.length === 0 ? (
              <div className="flex items-center justify-center gap-1.5 py-4 text-[11px] text-muted-foreground">
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                <span>Probing gateway…</span>
              </div>
            ) : null}

            {probeError ? (
              <div className="space-y-1.5 px-2 py-2 text-[11px] text-destructive">
                <p className="break-words">{probeError}</p>
              </div>
            ) : null}

            {allOptions.length > 0 ? (
              <ul className="space-y-0.5" role="listbox" aria-label="Available models">
                {allOptions.map((modelId) => {
                  const selected = modelId === currentModel;
                  const isSavingThis = saving === modelId;
                  return (
                    <li key={modelId}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={saving !== null}
                        onClick={() => void selectModel(modelId)}
                        className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-mono text-[11px] transition-colors disabled:opacity-50 ${
                          selected
                            ? "bg-accent font-medium text-accent-foreground"
                            : "text-popover-foreground hover:bg-accent/60"
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate">{modelId}</span>
                        {isSavingThis ? (
                          <Loader2 size={11} className="shrink-0 animate-spin" aria-hidden="true" />
                        ) : selected ? (
                          <Check size={11} className="shrink-0 text-primary" aria-hidden="true" />
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
