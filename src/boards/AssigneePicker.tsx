import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  Server,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useOptionalHomelabHealth } from "../conclave/homelabHealth";
import {
  deriveAgentStatus,
  groupAgentsByGateway,
  readHomelabHosts,
  type AgentHealthStatus,
  type HomelabHost,
} from "../conclave/homelabModel";
import { useDesk, type AgentSummary, type AssigneeOption } from "../desk";
import { useRoomUiState } from "../desk/roomUiState";

type AssigneePickerProps = {
  roster: readonly AssigneeOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  onCreateCustom: (displayName: string, kind: "person" | "role") => Promise<AssigneeOption | null>;
  onDeleteCustom?: (customId: number) => Promise<void>;
  compact?: boolean;
  disabled?: boolean;
};

type AgentEntry = {
  option: AssigneeOption;
  agent: AgentSummary | null;
  endpoint: string | null;
  status: AgentHealthStatus;
};

type GatewayAgentGroup = {
  key: string;
  label: string;
  entries: AgentEntry[];
};

function statusDotClass(status: AgentHealthStatus): string {
  if (status === "online") {
    return "bg-primary";
  }
  if (status === "auth" || status === "offline") {
    return "bg-destructive";
  }
  return "bg-muted-foreground/40";
}

function statusDotLabel(status: AgentHealthStatus): string {
  if (status === "online") {
    return "Gateway online";
  }
  if (status === "auth") {
    return "Gateway needs API key";
  }
  if (status === "offline") {
    return "Gateway offline";
  }
  return "Gateway status unknown";
}

export function AssigneeRosterPanel({
  roster,
  selected,
  onToggle,
}: {
  roster: readonly AssigneeOption[];
  selected: readonly string[];
  onToggle: (slug: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const normalizedSelected = useMemo(
    () => selected.map((s) => s.toLowerCase()),
    [selected],
  );
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (normalizedQuery.length === 0) {
      return roster;
    }
    return roster.filter(
      (opt) =>
        opt.display_name.toLowerCase().includes(normalizedQuery) ||
        opt.slug.toLowerCase().includes(normalizedQuery) ||
        opt.kind.toLowerCase().includes(normalizedQuery),
    );
  }, [normalizedQuery, roster]);

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search agents, people, roles…"
          aria-label="Search assignees"
          className="w-full rounded-[var(--desk-radius)] border border-border bg-background py-1 pl-7 pr-6 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
        {searchQuery.length > 0 ? (
          <button
            type="button"
            aria-label="Clear assignee search"
            onClick={() => setSearchQuery("")}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="grid max-h-48 grid-cols-2 gap-1 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <p className="col-span-2 py-2 text-center text-[11px] text-muted-foreground">
            No matching assignees.
          </p>
        ) : (
          filtered.map((opt) => {
            const active = normalizedSelected.includes(opt.slug.toLowerCase());
            return (
              <button
                key={opt.slug}
                type="button"
                onClick={() => onToggle(opt.slug)}
                className={`flex min-w-0 items-center justify-between gap-1 rounded-[var(--desk-radius)] border px-2 py-1 text-left text-xs transition-colors ${
                  active
                    ? "border-primary/50 bg-accent text-foreground"
                    : "border-border/60 bg-background/60 text-foreground hover:bg-accent/60"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5 truncate">
                  {opt.kind === "agent" ? (
                    <Bot className="size-3 shrink-0 text-primary" aria-hidden="true" />
                  ) : (
                    <User className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className="truncate">{opt.display_name}</span>
                </span>
                {active ? (
                  <Check className="size-3 shrink-0 text-primary" aria-hidden="true" />
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function AssigneePicker({
  roster,
  selected,
  onChange,
  onCreateCustom,
  onDeleteCustom,
  compact = false,
  disabled = false,
}: AssigneePickerProps) {
  const desk = useDesk();
  const homelabHealth = useOptionalHomelabHealth();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<"person" | "role">("person");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [registeredAgents, setRegisteredAgents] = useState<AgentSummary[]>([]);
  const [savedHosts, setSavedHosts] = useState<HomelabHost[]>(() => readHomelabHosts(localStorage));
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const { state: roomUi, toggleAssigneeGroup } = useRoomUiState();
  const customCollapsed = roomUi.collapsedAssigneeGroups["custom"] === true;

  useDismissLayer(
    `assignee-picker-${popoverId}`,
    DISMISS_PRIORITY.contextMenu,
    open,
    () => setOpen(false),
    { occludesWebview: true },
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    setSavedHosts(readHomelabHosts(localStorage));
    let cancelled = false;
    void desk
      .listAgents()
      .then((list) => {
        if (!cancelled) {
          setRegisteredAgents(list);
        }
      })
      .catch(() => {
        // Fall back gracefully to ungrouped roster agents
      });
    return () => {
      cancelled = true;
    };
  }, [desk, open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const effectiveHosts = useMemo<readonly HomelabHost[]>(
    () => (homelabHealth && homelabHealth.hosts.length > 0 ? homelabHealth.hosts : savedHosts),
    [homelabHealth, savedHosts],
  );
  const hostProbes = homelabHealth?.hostProbes ?? {};

  const agents = useMemo(() => roster.filter((opt) => opt.kind === "agent"), [roster]);
  const customs = useMemo(() => roster.filter((opt) => opt.kind !== "agent"), [roster]);
  const rosterBySlug = useMemo(
    () => new Map(roster.map((opt) => [opt.slug.toLowerCase(), opt])),
    [roster],
  );
  const normalizedSelected = useMemo(() => selected.map((s) => s.toLowerCase()), [selected]);
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const gatewayGroups = useMemo<GatewayAgentGroup[]>(() => {
    const byId = new Map<number, AgentSummary>();
    for (const ag of registeredAgents) {
      byId.set(ag.id, ag);
    }

    const allEntries: AgentEntry[] = agents.map((opt) => {
      const matchedAgent = opt.agent_id !== null ? (byId.get(opt.agent_id) ?? null) : null;
      const status: AgentHealthStatus = matchedAgent
        ? deriveAgentStatus(matchedAgent, effectiveHosts, hostProbes)
        : "unknown";
      return {
        option: opt,
        agent: matchedAgent,
        endpoint: matchedAgent?.endpoint ?? null,
        status,
      };
    });

    const grouped = groupAgentsByGateway(allEntries, effectiveHosts);
    const groups: GatewayAgentGroup[] = [];
    for (const group of grouped) {
      const matchingEntries =
        normalizedQuery.length === 0
          ? group.agents
          : group.agents.filter(({ option: opt, agent: matchedAgent }) => {
              const haystack = [
                opt.display_name,
                opt.slug,
                matchedAgent?.profile ?? "",
                matchedAgent?.role ?? "",
                group.label,
              ]
                .join(" ")
                .toLowerCase();
              return haystack.includes(normalizedQuery);
            });
      if (matchingEntries.length > 0) {
        groups.push({
          key: group.host ? `gw:${group.host.id}` : "gw:other",
          label: group.label,
          entries: matchingEntries,
        });
      }
    }
    return groups;
  }, [agents, effectiveHosts, hostProbes, normalizedQuery, registeredAgents]);

  const filteredCustoms = useMemo(() => {
    if (normalizedQuery.length === 0) {
      return customs;
    }
    return customs.filter(
      (opt) =>
        opt.display_name.toLowerCase().includes(normalizedQuery) ||
        opt.slug.toLowerCase().includes(normalizedQuery) ||
        opt.kind.toLowerCase().includes(normalizedQuery),
    );
  }, [customs, normalizedQuery]);

  function toggleSlug(slug: string) {
    const key = slug.toLowerCase();
    if (normalizedSelected.includes(key)) {
      onChange(selected.filter((s) => s.toLowerCase() !== key));
      return;
    }
    if (selected.length >= 5) {
      setErr("At most 5 assignees per card.");
      return;
    }
    setErr(null);
    onChange([...selected, slug]);
  }

  async function handleCreate() {
    const trimmed = newName.trim();
    if (!trimmed || busy) {
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const created = await onCreateCustom(trimmed, newKind);
      if (created) {
        setNewName("");
        if (!normalizedSelected.includes(created.slug.toLowerCase()) && selected.length < 5) {
          onChange([...selected, created.slug]);
        }
      }
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 rounded-[var(--desk-radius)] border border-border bg-card text-foreground transition-colors hover:bg-accent disabled:opacity-50 ${
          compact ? "px-2 py-1 text-xs" : "px-2.5 py-1.5 text-xs"
        }`}
      >
        <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
        {selected.length === 0 ? (
          <span className="text-muted-foreground">Assign</span>
        ) : (
          <span className="flex items-center gap-1">
            {selected.slice(0, 2).map((slug) => {
              const opt = rosterBySlug.get(slug.toLowerCase());
              return (
                <span
                  key={slug}
                  className="inline-flex items-center gap-0.5 rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-foreground"
                >
                  {opt?.kind === "agent" ? (
                    <Bot className="size-2.5 text-primary" aria-hidden="true" />
                  ) : null}
                  {opt?.display_name ?? slug}
                </span>
              );
            })}
            {selected.length > 2 ? (
              <span className="text-[11px] text-muted-foreground">+{selected.length - 2}</span>
            ) : null}
          </span>
        )}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Choose assignees"
          className="absolute left-0 top-full z-40 mt-1.5 w-80 rounded-[var(--desk-radius)] border border-border bg-card p-2.5 shadow-lg sm:w-96"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-foreground">
              Assignees ({selected.length}/5)
            </span>
            <div className="flex items-center gap-2">
              {selected.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                >
                  Clear
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Close assignee picker"
                onClick={() => setOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="relative mb-2">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search agents, gateways, people…"
              aria-label="Search assignees"
              className="w-full rounded-[var(--desk-radius)] border border-border bg-background py-1 pl-7 pr-6 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            />
            {searchQuery.length > 0 ? (
              <button
                type="button"
                aria-label="Clear assignee search"
                onClick={() => setSearchQuery("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="max-h-64 space-y-2.5 overflow-y-auto pr-0.5">
            {gatewayGroups.map((group) => {
              const collapsed =
                normalizedQuery.length === 0 && roomUi.collapsedAssigneeGroups[group.key] === true;
              return (
                <div key={group.key}>
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() => toggleAssigneeGroup(group.key)}
                    className="mb-1 flex w-full items-center justify-between rounded px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1 truncate">
                      {collapsed ? (
                        <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                      )}
                      <Server className="size-2.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{group.label}</span>
                    </span>
                    <span className="rounded bg-muted px-1 py-0.25 text-[9px] font-medium tabular-nums">
                      {group.entries.length}
                    </span>
                  </button>
                  {!collapsed ? (
                    <div className="grid grid-cols-2 gap-1">
                      {group.entries.map(({ option: opt, agent, status }) => {
                        const active = normalizedSelected.includes(opt.slug.toLowerCase());
                        const statusLabel = statusDotLabel(status);
                        return (
                          <button
                            key={opt.slug}
                            type="button"
                            onClick={() => toggleSlug(opt.slug)}
                            title={
                              agent?.profile
                                ? `${opt.display_name} (/p/${agent.profile})`
                                : opt.display_name
                            }
                            className={`flex min-w-0 items-center justify-between gap-1 rounded-[var(--desk-radius)] border px-2 py-1 text-left text-xs transition-colors ${
                              active
                                ? "border-primary/50 bg-accent text-foreground"
                                : "border-border/60 bg-background/60 text-foreground hover:bg-accent/60"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(status)}`}
                                title={statusLabel}
                                aria-hidden="true"
                              />
                              <span className="sr-only">{statusLabel}</span>
                              <span className="truncate font-medium">{opt.display_name}</span>
                            </span>
                            {active ? (
                              <Check className="size-3 shrink-0 text-primary" aria-hidden="true" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}

            {normalizedQuery.length > 0 &&
            gatewayGroups.length === 0 &&
            filteredCustoms.length === 0 ? (
              <p className="px-2 py-2 text-center text-[11px] text-muted-foreground">
                No assignees match &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
            ) : null}

            <div>
              <button
                type="button"
                aria-expanded={normalizedQuery.length > 0 || !customCollapsed}
                onClick={() => toggleAssigneeGroup("custom")}
                className="mb-1 flex w-full items-center justify-between rounded px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              >
                <span className="inline-flex items-center gap-1">
                  {normalizedQuery.length === 0 && customCollapsed ? (
                    <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                  )}
                  People &amp; Roles
                </span>
                <span className="rounded bg-muted px-1 py-0.25 text-[9px] font-medium tabular-nums">
                  {filteredCustoms.length}
                </span>
              </button>
              {normalizedQuery.length > 0 || !customCollapsed ? (
                filteredCustoms.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-muted-foreground">
                    {customs.length === 0
                      ? "No custom people or roles yet."
                      : "No matching people or roles."}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-1">
                    {filteredCustoms.map((opt) => {
                      const active = normalizedSelected.includes(opt.slug.toLowerCase());
                      return (
                        <div
                          key={opt.slug}
                          className={`flex min-w-0 items-center justify-between gap-1 rounded-[var(--desk-radius)] border px-2 py-1 text-xs ${
                            active
                              ? "border-primary/50 bg-accent text-foreground"
                              : "border-border/60 bg-background/60 text-foreground hover:bg-accent/60"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSlug(opt.slug)}
                            className="flex min-w-0 flex-1 items-center gap-1 truncate text-left"
                          >
                            <User
                              className="size-3 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span className="truncate">{opt.display_name}</span>
                            {opt.kind === "role" ? (
                              <span className="shrink-0 rounded bg-muted px-1 text-[9px] text-muted-foreground">
                                role
                              </span>
                            ) : null}
                          </button>
                          <div className="flex shrink-0 items-center gap-0.5">
                            {active ? (
                              <Check className="size-3 shrink-0 text-primary" aria-hidden="true" />
                            ) : null}
                            {onDeleteCustom && opt.custom_id !== null ? (
                              <button
                                type="button"
                                aria-label={`Delete ${opt.display_name}`}
                                onClick={() => {
                                  if (opt.custom_id !== null) {
                                    void onDeleteCustom(opt.custom_id);
                                  }
                                }}
                                className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="size-3" aria-hidden="true" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : null}
            </div>
          </div>

          <div className="mt-2 border-t border-border pt-2">
            <div className="mb-1 flex items-center gap-1 text-[10px] text-muted-foreground">
              <span>Add</span>
              <button
                type="button"
                onClick={() => setNewKind("person")}
                className={`rounded px-1.5 py-0.5 ${
                  newKind === "person" ? "bg-accent text-foreground" : "hover:text-foreground"
                }`}
              >
                Person
              </button>
              <button
                type="button"
                onClick={() => setNewKind("role")}
                className={`rounded px-1.5 py-0.5 ${
                  newKind === "role" ? "bg-accent text-foreground" : "hover:text-foreground"
                }`}
              >
                Role
              </button>
            </div>
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleCreate();
                  }
                }}
                placeholder={
                  newKind === "person" ? "Add person (e.g. Me)..." : "Add role (e.g. QA Lead)..."
                }
                className="min-w-0 flex-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                type="button"
                disabled={busy || newName.trim().length === 0}
                aria-label="Create custom assignee"
                onClick={() => void handleCreate()}
                className="inline-flex items-center justify-center rounded-[var(--desk-radius)] bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            {err ? <p className="mt-1 text-[11px] text-destructive">{err}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
