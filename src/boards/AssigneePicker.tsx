import { useEffect, useId, useRef, useState } from "react";
import { Bot, Check, ChevronDown, ChevronRight, Plus, Trash2, User, Users, X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import type { AssigneeOption } from "../desk";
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

export function AssigneePicker({
  roster,
  selected,
  onChange,
  onCreateCustom,
  onDeleteCustom,
  compact = false,
  disabled = false,
}: AssigneePickerProps) {
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<"person" | "role">("person");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const { state: roomUi, toggleAssigneeGroup } = useRoomUiState();
  const agentsCollapsed = roomUi.collapsedAssigneeGroups["agents"] === true;
  const customCollapsed = roomUi.collapsedAssigneeGroups["custom"] === true;

  useDismissLayer(
    `assignee-picker-${popoverId}`,
    DISMISS_PRIORITY.contextMenu,
    open,
    () => setOpen(false),
  );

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

  const agents = roster.filter((opt) => opt.kind === "agent");
  const customs = roster.filter((opt) => opt.kind !== "agent");
  const rosterBySlug = new Map(roster.map((opt) => [opt.slug.toLowerCase(), opt]));
  const normalizedSelected = selected.map((s) => s.toLowerCase());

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
          className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-[var(--desk-radius)] border border-border bg-card p-2.5 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-foreground">
              Assignees ({selected.length}/5)
            </span>
            {selected.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[11px] text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            ) : (
              <button
                type="button"
                aria-label="Close assignee picker"
                onClick={() => setOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="max-h-52 space-y-2 overflow-y-auto pr-0.5">
            {agents.length > 0 ? (
              <div>
                <button
                  type="button"
                  aria-expanded={!agentsCollapsed}
                  onClick={() => toggleAssigneeGroup("agents")}
                  className="mb-1 flex w-full items-center justify-between rounded px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                >
                  <span className="inline-flex items-center gap-1">
                    {agentsCollapsed ? (
                      <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                    )}
                    Agents
                  </span>
                  <span className="rounded bg-muted px-1 py-0.25 text-[9px] font-medium tabular-nums">
                    {agents.length}
                  </span>
                </button>
                {!agentsCollapsed ? (
                  <div className="space-y-0.5">
                    {agents.map((opt) => {
                      const active = normalizedSelected.includes(opt.slug.toLowerCase());
                      return (
                        <button
                          key={opt.slug}
                          type="button"
                          onClick={() => toggleSlug(opt.slug)}
                          className={`flex w-full items-center justify-between rounded-[var(--desk-radius)] px-2 py-1 text-left text-xs transition-colors ${
                            active ? "bg-accent text-foreground" : "text-foreground hover:bg-accent/60"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate">
                            <Bot className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                            <span className="truncate">{opt.display_name}</span>
                          </span>
                          {active ? (
                            <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div>
              <button
                type="button"
                aria-expanded={!customCollapsed}
                onClick={() => toggleAssigneeGroup("custom")}
                className="mb-1 flex w-full items-center justify-between rounded px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              >
                <span className="inline-flex items-center gap-1">
                  {customCollapsed ? (
                    <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                  )}
                  People &amp; Roles
                </span>
                <span className="rounded bg-muted px-1 py-0.25 text-[9px] font-medium tabular-nums">
                  {customs.length}
                </span>
              </button>
              {!customCollapsed ? (
                customs.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-muted-foreground">
                    No custom people or roles yet.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {customs.map((opt) => {
                      const active = normalizedSelected.includes(opt.slug.toLowerCase());
                      return (
                        <div
                          key={opt.slug}
                          className={`flex items-center justify-between rounded-[var(--desk-radius)] px-2 py-1 text-xs ${
                            active ? "bg-accent text-foreground" : "text-foreground hover:bg-accent/60"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSlug(opt.slug)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left"
                          >
                            <User className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="truncate">{opt.display_name}</span>
                            {opt.kind === "role" ? (
                              <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">
                                role
                              </span>
                            ) : null}
                          </button>
                          <div className="flex items-center gap-1">
                            {active ? (
                              <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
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
                placeholder={newKind === "person" ? "Add person (e.g. Me)..." : "Add role (e.g. QA Lead)..."}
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
