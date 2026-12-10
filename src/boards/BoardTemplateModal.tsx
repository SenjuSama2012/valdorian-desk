import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { errorMessage, useDesk, type BoardGroup, type BoardRecord, type BoardTemplate } from "../desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  BUILT_IN_BOARD_TEMPLATES,
  MAX_TEMPLATE_COLUMNS,
  validateCustomTemplateDraft,
} from "./boardTemplates";

type BoardTemplateModalProps = {
  open: boolean;
  groups: readonly BoardGroup[];
  initialGroupId: number | null;
  onClose: () => void;
  onCreated: (board: BoardRecord) => void;
};

type SelectedTemplate =
  | { kind: "builtin"; id: string }
  | { kind: "custom"; id: number };

type DraftColumnItem = {
  key: number;
  label: string;
};

export function BoardTemplateModal({
  open,
  groups,
  initialGroupId,
  onClose,
  onCreated,
}: BoardTemplateModalProps) {
  const desk = useDesk();
  const titleId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);

  const defaultGroupId =
    initialGroupId ??
    groups.find((g) => g.name === "General")?.id ??
    groups[0]?.id ??
    null;

  const [boardName, setBoardName] = useState("New Board");
  const [groupId, setGroupId] = useState<number | null>(defaultGroupId);
  const [selected, setSelected] = useState<SelectedTemplate>({ kind: "builtin", id: "default" });
  const [customTemplates, setCustomTemplates] = useState<BoardTemplate[]>([]);
  const [manageOpen, setManageOpen] = useState(false);
  const nextColKeyRef = useRef(4);
  const [draftName, setDraftName] = useState("");
  const [draftColumns, setDraftColumns] = useState<DraftColumnItem[]>([
    { key: 1, label: "Backlog" },
    { key: 2, label: "In Progress" },
    { key: 3, label: "Done" },
  ]);
  const [newColInput, setNewColInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    void desk
      .listBoardTemplates()
      .then((list) => {
        if (!cancelled) {
          setCustomTemplates(list);
        }
      })
      .catch(() => {
        // Non-blocking: built-in presets remain available even if custom templates fail to load.
      });
    return () => {
      cancelled = true;
    };
  }, [desk, open]);

  useDismissLayer("board-template-modal", DISMISS_PRIORITY.blockingModal, open, onClose);

  if (!open) {
    return null;
  }

  const effectiveGroupId =
    groupId !== null && groups.some((g) => g.id === groupId) ? groupId : defaultGroupId;

  function selectedColumns(): string[] {
    if (selected.kind === "builtin") {
      const preset = BUILT_IN_BOARD_TEMPLATES.find((t) => t.id === selected.id);
      return preset ? [...preset.columns] : ["Today", "Week", "Routines"];
    }
    const custom = customTemplates.find((t) => t.id === selected.id);
    return custom ? [...custom.columns] : ["Today", "Week", "Routines"];
  }

  async function handleCreateBoard(event: React.FormEvent) {
    event.preventDefault();
    const clean = boardName.trim();
    if (!clean) {
      setError("A board needs a name.");
      nameInputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await desk.createBoardWithColumns(clean, effectiveGroupId, selectedColumns());
      onCreated(created);
      onClose();
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  function appendDraftColumn() {
    const clean = newColInput.trim();
    if (!clean || draftColumns.length >= MAX_TEMPLATE_COLUMNS) {
      return;
    }
    const key = nextColKeyRef.current;
    nextColKeyRef.current += 1;
    setDraftColumns((prev) => [...prev, { key, label: clean }]);
    setNewColInput("");
  }

  function moveDraftColumn(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draftColumns.length) {
      return;
    }
    setDraftColumns((prev) => {
      const copy = [...prev];
      const item = copy[index];
      const swap = copy[nextIdx];
      if (item === undefined || swap === undefined) {
        return prev;
      }
      copy[index] = swap;
      copy[nextIdx] = item;
      return copy;
    });
  }

  async function handleSaveCustomTemplate() {
    const check = validateCustomTemplateDraft(
      draftName,
      draftColumns.map((item) => item.label),
    );
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await desk.createBoardTemplate(check.name, check.columns);
      setCustomTemplates((prev) =>
        [...prev, created].sort(
          (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
        ),
      );
      setSelected({ kind: "custom", id: created.id });
      setDraftName("");
      const base = nextColKeyRef.current;
      nextColKeyRef.current += 3;
      setDraftColumns([
        { key: base, label: "Backlog" },
        { key: base + 1, label: "In Progress" },
        { key: base + 2, label: "Done" },
      ]);
      setManageOpen(false);
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCustomTemplate(id: number) {
    setBusy(true);
    setError(null);
    try {
      const remaining = await desk.deleteBoardTemplate(id);
      setCustomTemplates(remaining);
      if (selected.kind === "custom" && selected.id === id) {
        setSelected({ kind: "builtin", id: "default" });
      }
    } catch (err: unknown) {
      setError(sanitizeDiagnosticsText(errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-4 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card text-foreground shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 id={titleId} className="text-sm font-semibold">
            New Board
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new board dialog"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleCreateBoard(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
            {error ? (
              <div
                role="alert"
                className="rounded-[var(--desk-radius)] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {error}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[11px] font-medium text-muted-foreground">Board name</span>
                <input
                  ref={nameInputRef}
                  autoFocus
                  value={boardName}
                  onChange={(e) => setBoardName(e.currentTarget.value)}
                  maxLength={120}
                  placeholder="Board name"
                  className="rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-muted-foreground">Group</span>
                <select
                  value={effectiveGroupId ?? ""}
                  onChange={(e) => {
                    const num = Number(e.currentTarget.value);
                    setGroupId(Number.isFinite(num) && num > 0 ? num : null);
                  }}
                  className="rounded-[var(--desk-radius)] border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Column template
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setManageOpen((v) => !v);
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] px-2 py-1 text-[11px] font-medium text-primary hover:bg-accent"
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>{manageOpen ? "Hide Creator" : "Create Custom Template"}</span>
                </button>
              </div>

              {manageOpen ? (
                <div className="space-y-2.5 rounded-[var(--desk-radius)] border border-border bg-muted/30 p-3">
                  <div className="text-xs font-medium">New Custom Template</div>
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                      }
                    }}
                    maxLength={80}
                    placeholder="Template name (e.g. Homelab Ops)"
                    className="w-full rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary"
                  />

                  <div className="space-y-1">
                    {draftColumns.map((col, idx) => (
                      <div key={col.key} className="flex items-center gap-1.5">
                        <input
                          value={col.label}
                          maxLength={60}
                          aria-label={`Column ${idx + 1}`}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                            }
                          }}
                          onChange={(e) => {
                            const val = e.currentTarget.value;
                            setDraftColumns((prev) =>
                              prev.map((c) => (c.key === col.key ? { ...c, label: val } : c)),
                            );
                          }}
                          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveDraftColumn(idx, -1)}
                          aria-label={`Move ${col.label || `column ${idx + 1}`} up`}
                          className="rounded p-1 text-muted-foreground hover:bg-accent disabled:opacity-30"
                        >
                          <ArrowUp size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftColumns.length - 1}
                          onClick={() => moveDraftColumn(idx, 1)}
                          aria-label={`Move ${col.label || `column ${idx + 1}`} down`}
                          className="rounded p-1 text-muted-foreground hover:bg-accent disabled:opacity-30"
                        >
                          <ArrowDown size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftColumns((prev) => prev.filter((c) => c.key !== col.key))
                          }
                          aria-label={`Remove ${col.label || `column ${idx + 1}`}`}
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      value={newColInput}
                      maxLength={60}
                      placeholder="Add column title…"
                      onChange={(e) => setNewColInput(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          appendDraftColumn();
                        }
                      }}
                      className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={draftColumns.length >= MAX_TEMPLATE_COLUMNS || !newColInput.trim()}
                      onClick={appendDraftColumn}
                      className="rounded border border-border px-2.5 py-1 text-xs hover:bg-accent disabled:opacity-40"
                    >
                      Add
                    </button>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setManageOpen(false)}
                      className="rounded-[var(--desk-radius)] px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveCustomTemplate()}
                      className="rounded-[var(--desk-radius)] bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                      Save Template
                    </button>
                  </div>
                </div>
              ) : null}

              {customTemplates.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Custom Templates
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {customTemplates.map((tpl) => {
                      const active = selected.kind === "custom" && selected.id === tpl.id;
                      return (
                        <div
                          key={tpl.id}
                          className={
                            active
                              ? "flex items-start justify-between gap-2 rounded-[var(--desk-radius)] border border-primary bg-accent/60 p-2.5"
                              : "flex items-start justify-between gap-2 rounded-[var(--desk-radius)] border border-border bg-background/60 p-2.5 hover:bg-accent/30"
                          }
                        >
                          <button
                            type="button"
                            onClick={() => setSelected({ kind: "custom", id: tpl.id })}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="text-xs font-medium">{tpl.name}</div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {tpl.columns.length === 0 ? (
                                <span className="text-[10px] text-muted-foreground">0 columns (blank)</span>
                              ) : (
                                tpl.columns.map((c) => (
                                  <span
                                    key={c}
                                    className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                  >
                                    {c}
                                  </span>
                                ))
                              )}
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteCustomTemplate(tpl.id)}
                            aria-label={`Delete template ${tpl.name}`}
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Built-In Presets
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {BUILT_IN_BOARD_TEMPLATES.map((preset) => {
                    const active = selected.kind === "builtin" && selected.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSelected({ kind: "builtin", id: preset.id })}
                        className={
                          active
                            ? "rounded-[var(--desk-radius)] border border-primary bg-accent/60 p-2.5 text-left"
                            : "rounded-[var(--desk-radius)] border border-border bg-background/60 p-2.5 text-left hover:bg-accent/30"
                        }
                      >
                        <div className="text-xs font-medium">{preset.name}</div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground">
                          {preset.summary}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {preset.columns.length === 0 ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              0 columns
                            </span>
                          ) : (
                            preset.columns.map((c) => (
                              <span
                                key={c}
                                className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                              >
                                {c}
                              </span>
                            ))
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[var(--desk-radius)] px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !boardName.trim()}
              className="rounded-[var(--desk-radius)] bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Creating…" : "Create Board"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
