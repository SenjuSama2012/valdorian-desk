import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Cpu, Loader2, Pin, RefreshCw, X } from "lucide-react";
import { useDeskToast } from "@/components/ui/toast";
import { errorMessage, useDesk, type AgentSummary, type HermesGatewayProbe } from "@/desk";
import {
  pinCustomModel,
  sanitizeModelId,
  unpinCustomModel,
  useRoomUiState,
} from "@/desk/roomUiState";
import type { ReasoningEffort } from "@/desk/types";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useOptionalHomelabHealth } from "./homelabHealth";
import { isValidProfileSlug, sameGatewayOrigin, type HomelabHost } from "./homelabModel";

export type EffortOption = {
  value: ReasoningEffort | null;
  label: string;
};

export type ModelSwitcherPlacement = "down" | "up";

export type HermesModelPresetGroup = {
  provider: string;
  models: readonly string[];
};

export const HERMES_MODEL_PRESETS: readonly HermesModelPresetGroup[] = [
  {
    provider: "Anthropic",
    models: [
      "anthropic/claude-sonnet-4",
      "anthropic/claude-opus-4",
      "anthropic/claude-3.7-sonnet",
      "anthropic/claude-3.5-haiku",
    ],
  },
  {
    provider: "Google",
    models: ["google/gemini-2.5-pro", "google/gemini-2.5-flash"],
  },
  {
    provider: "OpenAI",
    models: ["openai/gpt-5", "openai/gpt-4.1", "openai/o3", "openai/o4-mini"],
  },
  {
    provider: "xAI",
    models: ["x-ai/grok-4", "x-ai/grok-3"],
  },
  {
    provider: "DeepSeek / OpenRouter",
    models: [
      "deepseek/deepseek-r1",
      "deepseek/deepseek-chat-v3-0324",
      "openrouter/auto",
    ],
  },
];

export type AnchoredPopoverPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  resolvedPlacement: ModelSwitcherPlacement;
};

export function computeAnchoredPopoverPosition(
  triggerRect: { top: number; bottom: number; left: number; right: number; width: number },
  viewport: { width: number; height: number },
  placement: ModelSwitcherPlacement,
  options?: { preferredWidth?: number; preferredMaxHeight?: number; align?: "right" | "left" },
): AnchoredPopoverPosition {
  const margin = 8;
  const gap = 6;
  const preferredWidth = options?.preferredWidth ?? 320;
  const preferredMaxHeight = options?.preferredMaxHeight ?? 460;
  const align = options?.align ?? "right";

  const width = Math.max(0, Math.min(preferredWidth, viewport.width - margin * 2));
  const rawLeft = align === "right" ? triggerRect.right - width : triggerRect.left;
  const left = Math.min(Math.max(margin, rawLeft), Math.max(margin, viewport.width - width - margin));

  const heightCap = Math.min(preferredMaxHeight, Math.max(0, Math.floor(viewport.height * 0.72)));
  const spaceAbove = Math.max(0, triggerRect.top - margin - gap);
  const spaceBelow = Math.max(0, viewport.height - triggerRect.bottom - margin - gap);

  let resolvedPlacement: ModelSwitcherPlacement = placement;
  if (placement === "up" && spaceAbove < 220 && spaceBelow > spaceAbove) {
    resolvedPlacement = "down";
  } else if (placement === "down" && spaceBelow < 220 && spaceAbove > spaceBelow) {
    resolvedPlacement = "up";
  }

  const available = resolvedPlacement === "up" ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(0, Math.min(heightCap, available));
  const rawTop =
    resolvedPlacement === "up" ? triggerRect.top - gap - maxHeight : triggerRect.bottom + gap;
  const top = Math.min(Math.max(margin, rawTop), Math.max(margin, viewport.height - maxHeight - margin));

  return { top, left, width, maxHeight, resolvedPlacement };
}

export function filterPresetGroups(
  groups: readonly HermesModelPresetGroup[],
  query: string,
): HermesModelPresetGroup[] {
  const normalizedQuery = query.trim().toLowerCase();
  const out: HermesModelPresetGroup[] = [];
  for (const group of groups) {
    const providerMatches =
      normalizedQuery.length === 0 ||
      group.provider.toLowerCase().includes(normalizedQuery);
    const models = providerMatches
      ? filterModelList(group.models, "")
      : filterModelList(group.models, query);
    if (models.length > 0) {
      out.push({ provider: group.provider, models });
    }
  }
  return out;
}

export const EFFORT_OPTIONS: readonly EffortOption[] = [
  { value: null, label: "Auto" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "XHigh" },
];

export function formatEffortLabel(effort: ReasoningEffort | null | undefined): string {
  switch (effort) {
    case "low":
      return "Low";
    case "medium":
      return "Medium";
    case "high":
      return "High";
    case "xhigh":
      return "XHigh";
    default:
      return "Auto";
  }
}

export function normalizeEffortSelection(value: unknown): ReasoningEffort | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (
    normalized === "low" ||
    normalized === "medium" ||
    normalized === "high" ||
    normalized === "xhigh"
  ) {
    return normalized;
  }
  return null;
}

export function filterModelList(models: readonly string[], query: string): string[] {
  const normalizedQuery = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of models) {
    const clean = raw.trim();
    if (clean.length === 0 || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    if (normalizedQuery.length === 0 || clean.toLowerCase().includes(normalizedQuery)) {
      out.push(clean);
    }
  }
  return out;
}

const PROFILE_PATH_RE = /\/p\/([^/]+)\/v1\/?$/i;

export function extractAgentProfileSlug(
  agent: Pick<AgentSummary, "endpoint" | "profile">,
): string | null {
  const endpoint = agent.endpoint?.trim() ?? "";
  if (endpoint.length > 0) {
    try {
      const parsed = new URL(endpoint);
      const match = PROFILE_PATH_RE.exec(parsed.pathname);
      const pathSlug = match?.[1]?.trim() ?? "";
      if (
        pathSlug.length > 0 &&
        pathSlug.toLowerCase() !== "default" &&
        isValidProfileSlug(pathSlug)
      ) {
        return pathSlug;
      }
    } catch {
      // Ignore invalid endpoint URLs and fall back to explicit profile.
    }
  }
  const explicit = agent.profile?.trim() ?? "";
  if (
    explicit.length > 0 &&
    explicit.toLowerCase() !== "default" &&
    isValidProfileSlug(explicit)
  ) {
    return explicit;
  }
  return null;
}

export function extractCachedGatewayModels(
  agent: Pick<AgentSummary, "endpoint" | "profile">,
  hosts: readonly HomelabHost[],
  hostProbes: Readonly<Record<string, HermesGatewayProbe>>,
): string[] {
  const host = hosts.find((candidate) => sameGatewayOrigin(agent.endpoint, candidate.hostUrl));
  if (!host) {
    return [];
  }
  const probe = hostProbes[host.id];
  if (!probe || !probe.ok) {
    return [];
  }
  const slug = extractAgentProfileSlug(agent);
  const candidates: string[] = [];
  if (slug !== null) {
    const slugLower = slug.toLowerCase();
    const matchedProfile = probe.verified_profiles.find(
      (vp) => vp.slug.trim().toLowerCase() === slugLower,
    );
    if (matchedProfile && matchedProfile.model.trim().length > 0) {
      candidates.push(matchedProfile.model.trim());
    }
  }
  for (const model of probe.models) {
    if (model.trim().length > 0) {
      candidates.push(model.trim());
    }
  }
  return filterModelList(candidates, "");
}

function parseGatewayOrigin(endpoint: string): string {
  try {
    return new URL(endpoint).origin;
  } catch {
    return endpoint;
  }
}

export type ModelSwitcherProps = {
  agent: AgentSummary;
  busy: boolean;
  compact?: boolean;
  placement?: ModelSwitcherPlacement;
  onModelUpdated: (updated: AgentSummary) => void;
};

export function ModelSwitcher({
  agent,
  busy,
  compact = false,
  placement = "down",
  onModelUpdated,
}: ModelSwitcherProps) {
  const desk = useDesk();
  const { pushToast } = useDeskToast();
  const homelabHealth = useOptionalHomelabHealth();
  const { state: roomUiState } = useRoomUiState();
  const instanceId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const effortRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const probeSeqRef = useRef(0);

  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<AnchoredPopoverPosition | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingModel, setSavingModel] = useState<string | null>(null);
  const [savingEffort, setSavingEffort] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [hasLiveProbe, setHasLiveProbe] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  const endpoint = agent.endpoint?.trim() ?? "";
  const disabled = endpoint.length === 0 || busy;
  const isOpen = open && !disabled;
  const currentModel = agent.model?.trim() ?? "";
  const currentEffort = normalizeEffortSelection(agent.reasoning_effort);
  const effortLabel = formatEffortLabel(currentEffort);
  const profileSlug = useMemo(
    () => extractAgentProfileSlug(agent),
    [agent.endpoint, agent.profile],
  );

  const cachedModels = useMemo(
    () =>
      homelabHealth
        ? extractCachedGatewayModels(agent, homelabHealth.hosts, homelabHealth.hostProbes)
        : [],
    [homelabHealth, agent.endpoint, agent.profile],
  );

  const closeAndReturnFocus = useCallback(() => {
    requestAnimationFrame(() => {
      setOpen(false);
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    });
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
      if (!(target instanceof Node)) {
        return;
      }
      if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) {
        return;
      }
      setPopoverPos(
        computeAnchoredPopoverPosition(
          trigger.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight },
          placement,
          { preferredWidth: 320, preferredMaxHeight: 460, align: "right" },
        ),
      );
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, placement]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [isOpen]);

  const fetchModels = useCallback(async () => {
    if (endpoint.length === 0) {
      return;
    }
    const seq = ++probeSeqRef.current;
    setLoading(true);
    setProbeError(null);
    try {
      const envArg = agent.env_path ?? undefined;
      const origin = parseGatewayOrigin(endpoint);
      const [gatewayRes, profileRes] = await Promise.all([
        desk.probeHermesGateway(endpoint, envArg),
        profileSlug !== null
          ? desk.probeHermesProfile(origin, profileSlug, envArg).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (probeSeqRef.current !== seq) {
        return;
      }

      const collected: string[] = [];
      if (profileRes && profileRes.ok && profileRes.model && profileRes.model.trim().length > 0) {
        collected.push(profileRes.model.trim());
      }
      if (gatewayRes.ok) {
        for (const item of gatewayRes.models) {
          if (item.trim().length > 0) {
            collected.push(item.trim());
          }
        }
      }
      const unique = filterModelList(collected, "");
      setDiscoveredModels(unique);
      setHasLiveProbe(true);

      if (!gatewayRes.ok && unique.length === 0) {
        const rawErr =
          profileRes && !profileRes.ok && profileRes.error
            ? profileRes.error
            : (gatewayRes.error ?? "Unable to reach Hermes gateway.");
        setProbeError(sanitizeDiagnosticsText(rawErr));
      }
    } catch (err: unknown) {
      if (probeSeqRef.current !== seq) {
        return;
      }
      setDiscoveredModels([]);
      setHasLiveProbe(true);
      setProbeError(sanitizeDiagnosticsText(errorMessage(err)) || "Failed to load models.");
    } finally {
      if (probeSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [desk, endpoint, agent.env_path, profileSlug]);

  const handleToggle = useCallback(() => {
    if (disabled) {
      return;
    }
    const next = !open;
    setOpen(next);
    if (next && !hasLiveProbe && cachedModels.length === 0) {
      void fetchModels();
    }
  }, [disabled, open, hasLiveProbe, cachedModels.length, fetchModels]);

  const persistModel = useCallback(
    async (
      nextModel: string,
      options: { pin: boolean; closeAfter: boolean },
    ) => {
      if (disabled || savingModel !== null || savingEffort) {
        return;
      }
      const clean = sanitizeModelId(nextModel);
      if (!clean) {
        setInputError("Model ID must be 1–128 characters with no control characters.");
        return;
      }
      setInputError(null);
      if (options.pin) {
        pinCustomModel(clean);
      }
      if (currentModel === clean) {
        if (options.pin) {
          setFilterText("");
        }
        if (options.closeAfter) {
          closeAndReturnFocus();
        }
        return;
      }
      setSavingModel(clean);
      try {
        const updated = await desk.setAgentModelAndEffort(agent.id, clean, currentEffort);
        onModelUpdated(updated);
        if (options.pin) {
          setFilterText("");
        }
        pushToast(`Switched ${agent.name} to ${clean}.`, "success");
        if (options.closeAfter) {
          closeAndReturnFocus();
        }
      } catch (err: unknown) {
        const msg = sanitizeDiagnosticsText(errorMessage(err)) || "Could not switch model.";
        setProbeError(msg);
        pushToast(msg, "error");
      } finally {
        setSavingModel(null);
      }
    },
    [
      disabled,
      savingModel,
      savingEffort,
      currentModel,
      currentEffort,
      desk,
      agent.id,
      agent.name,
      onModelUpdated,
      pushToast,
      closeAndReturnFocus,
    ],
  );

  const applyCustomModel = useCallback(() => {
    const clean = sanitizeModelId(filterText);
    if (!clean) {
      setInputError("Model ID must be 1–128 characters.");
      return;
    }
    void persistModel(clean, { pin: true, closeAfter: true });
  }, [filterText, persistModel]);

  const handleInputKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applyCustomModel();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeAndReturnFocus();
      }
    },
    [applyCustomModel, closeAndReturnFocus],
  );

  const selectEffort = useCallback(
    async (nextEffort: ReasoningEffort | null) => {
      if (disabled || savingEffort || savingModel !== null) {
        return;
      }
      if (nextEffort === currentEffort) {
        return;
      }
      setSavingEffort(true);
      try {
        const modelArg = currentModel.length > 0 ? currentModel : null;
        const updated = await desk.setAgentModelAndEffort(agent.id, modelArg, nextEffort);
        onModelUpdated(updated);
        pushToast(
          `Reasoning effort set to ${formatEffortLabel(nextEffort)} for ${agent.name}.`,
          "success",
        );
      } catch (err: unknown) {
        const msg =
          sanitizeDiagnosticsText(errorMessage(err)) || "Could not update reasoning effort.";
        setProbeError(msg);
        pushToast(msg, "error");
      } finally {
        setSavingEffort(false);
      }
    },
    [
      disabled,
      savingEffort,
      savingModel,
      currentEffort,
      currentModel,
      desk,
      agent.id,
      agent.name,
      onModelUpdated,
      pushToast,
    ],
  );

  const handleEffortKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
      let nextIndex: number | null = null;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        nextIndex = (index + 1) % EFFORT_OPTIONS.length;
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        nextIndex = (index - 1 + EFFORT_OPTIONS.length) % EFFORT_OPTIONS.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = EFFORT_OPTIONS.length - 1;
      }
      if (nextIndex === null) {
        return;
      }
      event.preventDefault();
      effortRefs.current[nextIndex]?.focus();
      const option = EFFORT_OPTIONS[nextIndex];
      if (option) {
        void selectEffort(option.value);
      }
    },
    [selectEffort],
  );

  const effectiveGatewayModels = hasLiveProbe ? discoveredModels : cachedModels;
  const filteredGatewayModels = useMemo(
    () => filterModelList(effectiveGatewayModels, filterText),
    [effectiveGatewayModels, filterText],
  );
  const filteredPinnedModels = useMemo(
    () => filterModelList(roomUiState.pinnedModels, filterText),
    [roomUiState.pinnedModels, filterText],
  );
  const filteredPresetGroups = useMemo(
    () => filterPresetGroups(HERMES_MODEL_PRESETS, filterText),
    [filterText],
  );

  const isMutating = savingModel !== null || savingEffort;
  const trimmedFilter = filterText.trim();
  const canUseAndPin = trimmedFilter.length > 0 && sanitizeModelId(trimmedFilter) !== null;

  const triggerTitle =
    endpoint.length === 0
      ? "Configure an endpoint to switch models"
      : busy
        ? "Wait for the active turn to finish before switching models"
        : `Model: ${currentModel || "Default"} · Effort: ${effortLabel} (click to configure)`;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label="Model and reasoning effort"
        title={triggerTitle}
        onClick={handleToggle}
        className={
          compact
            ? "inline-flex h-7 min-w-0 max-w-[140px] shrink items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40 sm:max-w-[180px]"
            : "inline-flex h-7 min-w-0 max-w-[240px] shrink items-center gap-1.5 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
        }
      >
        <Cpu size={compact ? 11 : 12} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 truncate font-mono">{currentModel || "Model"}</span>
        {currentEffort !== null ? (
          <>
            <span aria-hidden="true" className="shrink-0 opacity-50">
              ·
            </span>
            <span className="shrink-0 font-sans text-[10px] font-medium text-primary">
              {effortLabel}
            </span>
          </>
        ) : null}
        <ChevronDown size={10} className="shrink-0 opacity-70" aria-hidden="true" />
      </button>

      {isOpen && popoverPos && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-modal="false"
              aria-label="Model and reasoning effort"
              style={{
                top: popoverPos.top,
                left: popoverPos.left,
                width: popoverPos.width,
                maxHeight: popoverPos.maxHeight,
              }}
              className="fixed z-[45] overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-popover text-popover-foreground shadow-lg"
            >
          {/* Filter / Custom Model Input */}
          <div className="border-b border-border p-2.5">
            <div className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                value={filterText}
                onChange={(e) => {
                  setFilterText(e.target.value);
                  if (inputError !== null) {
                    setInputError(null);
                  }
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="Filter or enter custom model ID…"
                aria-label="Filter or enter custom model ID"
                disabled={isMutating}
                className="min-w-0 flex-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
              />
              <button
                type="button"
                disabled={!canUseAndPin || isMutating}
                onClick={applyCustomModel}
                className="inline-flex shrink-0 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-muted px-2 py-1 text-[10px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
              >
                <Pin size={10} aria-hidden="true" />
                <span>Use &amp; Pin</span>
              </button>
            </div>
            {inputError ? (
              <p role="alert" className="mt-1 text-[10px] text-destructive">
                {inputError}
              </p>
            ) : null}
          </div>

          {/* Scrollable Model Groups */}
          <div className="max-h-64 overflow-y-auto divide-y divide-border">
            {/* Group 1: Gateway / Profile */}
            <section className="p-2" aria-label="Gateway and profile models">
              <div className="mb-1 flex items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {profileSlug ? `Gateway / ${profileSlug}` : "Gateway / Profile"}
                </span>
                <button
                  type="button"
                  disabled={loading}
                  aria-label="Refresh gateway models"
                  title="Refresh models from gateway"
                  onClick={() => void fetchModels()}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
                >
                  <RefreshCw
                    size={10}
                    className={loading ? "animate-spin" : undefined}
                    aria-hidden="true"
                  />
                  <span>Refresh</span>
                </button>
              </div>

              {loading && filteredGatewayModels.length === 0 ? (
                <div className="flex items-center justify-center gap-1.5 py-3 text-[11px] text-muted-foreground">
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                  <span>Probing gateway…</span>
                </div>
              ) : null}

              {probeError ? (
                <div
                  role="alert"
                  className="mb-1 rounded-[var(--desk-radius)] border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
                >
                  <p className="break-words">{probeError}</p>
                </div>
              ) : null}

              {!loading && !probeError && filteredGatewayModels.length === 0 ? (
                <p className="px-1.5 py-2 text-[11px] text-muted-foreground">
                  {trimmedFilter.length > 0
                    ? "No matching gateway models."
                    : "No models reported by this gateway."}
                </p>
              ) : null}

              {filteredGatewayModels.length > 0 ? (
                <ul className="space-y-0.5" role="listbox" aria-label="Gateway models">
                  {filteredGatewayModels.map((modelId) => {
                    const selected = modelId === currentModel;
                    const isSavingThis = savingModel === modelId;
                    return (
                      <li key={modelId} role="presentation">
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          disabled={isMutating}
                          onClick={() =>
                            void persistModel(modelId, { pin: false, closeAfter: true })
                          }
                          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-mono text-[11px] transition-colors disabled:opacity-50 ${
                            selected
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-popover-foreground hover:bg-accent/60"
                          }`}
                        >
                          <span className="min-w-0 flex-1 truncate" title={modelId}>
                            {modelId}
                          </span>
                          {isSavingThis ? (
                            <Loader2
                              size={11}
                              className="shrink-0 animate-spin"
                              aria-hidden="true"
                            />
                          ) : selected ? (
                            <Check size={11} className="shrink-0 text-primary" aria-hidden="true" />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>

            {/* Group 2: Pinned / Recent */}
            <section className="p-2" aria-label="Pinned and recent models">
              <div className="mb-1 flex items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Pinned / Recent
                </span>
              </div>

              {filteredPinnedModels.length === 0 ? (
                <p className="px-1.5 py-1.5 text-[11px] text-muted-foreground">
                  {roomUiState.pinnedModels.length === 0
                    ? "Enter a model ID above and press Enter to pin it."
                    : "No matching pinned models."}
                </p>
              ) : (
                <ul className="space-y-0.5" role="listbox" aria-label="Pinned models">
                  {filteredPinnedModels.map((modelId) => {
                    const selected = modelId === currentModel;
                    const isSavingThis = savingModel === modelId;
                    return (
                      <li key={modelId} role="presentation" className="flex items-center gap-1">
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          disabled={isMutating}
                          onClick={() =>
                            void persistModel(modelId, { pin: false, closeAfter: true })
                          }
                          className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-mono text-[11px] transition-colors disabled:opacity-50 ${
                            selected
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-popover-foreground hover:bg-accent/60"
                          }`}
                        >
                          <span className="min-w-0 flex-1 truncate" title={modelId}>
                            {modelId}
                          </span>
                          {isSavingThis ? (
                            <Loader2
                              size={11}
                              className="shrink-0 animate-spin"
                              aria-hidden="true"
                            />
                          ) : selected ? (
                            <Check size={11} className="shrink-0 text-primary" aria-hidden="true" />
                          ) : null}
                        </button>
                        <button
                          type="button"
                          aria-label={`Unpin ${modelId}`}
                          title="Unpin model"
                          disabled={isMutating}
                          onClick={() => {
                            unpinCustomModel(modelId);
                          }}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
                        >
                          <X size={11} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Group 3: Curated Hermes Provider Presets */}
            <section className="p-2" aria-label="Hermes provider presets">
              <div className="mb-1 flex items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Hermes Presets
                </span>
              </div>

              {filteredPresetGroups.length === 0 ? (
                <p className="px-1.5 py-1.5 text-[11px] text-muted-foreground">
                  No matching presets.
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredPresetGroups.map((group) => (
                    <div key={group.provider} className="space-y-0.5">
                      <div className="px-1.5 pt-0.5 text-[10px] font-medium text-muted-foreground">
                        {group.provider}
                      </div>
                      <ul
                        className="space-y-0.5"
                        role="listbox"
                        aria-label={`${group.provider} preset models`}
                      >
                        {group.models.map((modelId) => {
                          const selected = modelId === currentModel;
                          const isSavingThis = savingModel === modelId;
                          return (
                            <li key={modelId} role="presentation">
                              <button
                                type="button"
                                role="option"
                                aria-selected={selected}
                                disabled={isMutating}
                                onClick={() =>
                                  void persistModel(modelId, { pin: false, closeAfter: true })
                                }
                                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-mono text-[11px] transition-colors disabled:opacity-50 ${
                                  selected
                                    ? "bg-accent font-medium text-accent-foreground"
                                    : "text-popover-foreground hover:bg-accent/60"
                                }`}
                              >
                                <span className="min-w-0 flex-1 truncate" title={modelId}>
                                  {modelId}
                                </span>
                                {isSavingThis ? (
                                  <Loader2
                                    size={11}
                                    className="shrink-0 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : selected ? (
                                  <Check
                                    size={11}
                                    className="shrink-0 text-primary"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Reasoning Effort Segmented Control */}
          <div className="border-t border-border bg-muted/30 p-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Reasoning Effort
              </span>
              {savingEffort ? (
                <Loader2
                  size={11}
                  className="animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
              ) : null}
            </div>
            <div
              role="radiogroup"
              aria-label="Reasoning effort"
              className="grid grid-cols-5 gap-1 rounded-[var(--desk-radius)] border border-border bg-background p-0.5"
            >
              {EFFORT_OPTIONS.map((option, index) => {
                const checked = currentEffort === option.value;
                return (
                  <button
                    key={option.label}
                    ref={(el) => {
                      effortRefs.current[index] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    disabled={isMutating}
                    onClick={() => void selectEffort(option.value)}
                    onKeyDown={(e) => handleEffortKeyDown(e, index)}
                    className={`rounded-[calc(var(--desk-radius)-2px)] px-1.5 py-1 text-center text-[10px] font-medium transition-colors focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50 ${
                      checked
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[10px] leading-snug text-muted-foreground">
              Auto defers to the gateway default; explicit levels send{" "}
              <code className="font-mono text-foreground">reasoning_effort</code> on every turn.
            </p>
          </div>
        </div>,
            document.body,
          )
        : null}
    </div>
  );
}
