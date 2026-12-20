import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  errorMessage,
  useDesk,
  type BoardColumn,
  type BoardGroup,
  type BoardRecord,
  type BoardTemplate,
} from "../desk";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import {
  BUILT_IN_BOARD_TEMPLATES,
  MAX_TEMPLATE_COLUMNS,
  validateCustomTemplateDraft,
} from "./boardTemplates";

export function formatDuplicateBoardName(sourceName: string): string {
  const clean = sourceName.trim();
  const suffix = " Copy";
  const maxBase = 120 - suffix.length;
  const base = clean.length > maxBase ? clean.slice(0, maxBase).trimEnd() : clean;
  return `${base || "Board"}${suffix}`;
}

type BoardTemplateModalProps = {
  open: boolean;
  groups: readonly BoardGroup[];
  boards: readonly BoardRecord[];
  activeBoardId: number | null;
  initialGroupId: number | null;
  initialTab?: "templates" | "duplicate";
  initialSourceBoardId?: number | null;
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
  boards,
  activeBoardId,
  initialGroupId,
  initialTab = "templates",
  initialSourceBoardId = null,
  onClose,
  onCreated,
}: BoardTemplateModalProps) {
  const desk = useDesk();
  const titleId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const defaultGroupId =
    initialGroupId ??
    groups.find((g) => g.name === "General")?.id ??
    groups[0]?.id ??
    null;

  const defaultSourceBoardId =
    initialSourceBoardId ??
    (activeBoardId !== null && boards.some((b) => b.id === activeBoardId) ? activeBoardId : null) ??
    boards[0]?.id ??
    null;

  const initialSourceBoard =
    defaultSourceBoardId !== null ? boards.find((b) => b.id === defaultSourceBoardId) : undefined;

  const [activeTab, setActiveTab] = useState<"templates" | "duplicate">(initialTab);
  const [sourceBoardId, setSourceBoardId] = useState<number | null>(defaultSourceBoardId);
  const [includeActiveCards, setIncludeActiveCards] = useState(false);
  const [includeMeta, setIncludeMeta] = useState(false);
  const [nameEdited, setNameEdited] = useState(false);
  const [previewColumns, setPreviewColumns] = useState<BoardColumn[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [boardName, setBoardName] = useState(() =>
    initialTab === "duplicate" && initialSourceBoard
      ? formatDuplicateBoardName(initialSourceBoard.name)
      : "New Board",
  );
  const [groupId, setGroupId] = useState<number | null>(
    initialTab === "duplicate" && initialSourceBoard ? initialSourceBoard.group_id : defaultGroupId,
  );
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

  const groupNameById = useMemo(
    () => new Map(groups.map((g) => [g.id, g.name])),
    [groups],
  );

  useEffect(() => {
    if (!open || activeTab !== "duplicate" || sourceBoardId === null) {
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    void desk
      .listColumns(sourceBoardId)
      .then((cols) => {
        if (!cancelled) {
          setPreviewColumns(cols);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPreviewColumns([]);
          setPreviewError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPreviewLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, desk, open, sourceBoardId]);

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

  const handleSafeClose = () => {
    if (!busy) {
      onClose();
    }
  };

  useDismissLayer("board-template-modal", DISMISS_PRIORITY.blockingModal, open, handleSafeClose);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const effectiveSourceBoardId =
    sourceBoardId !== null && boards.some((b) => b.id === sourceBoardId)
      ? sourceBoardId
      : (boards[0]?.id ?? null);

  function switchTab(nextTab: "templates" | "duplicate") {
    if (nextTab === activeTab) {
      return;
    }
    setActiveTab(nextTab);
    setError(null);
    if (nextTab === "duplicate") {
      const target =
        effectiveSourceBoardId !== null
          ? boards.find((b) => b.id === effectiveSourceBoardId)
          : undefined;
      if (target) {
        if (!nameEdited) {
          setBoardName(formatDuplicateBoardName(target.name));
        }
        setGroupId(target.group_id);
      }
    } else if (!nameEdited) {
      setBoardName("New Board");
    }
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
      let created: BoardRecord;
      if (activeTab === "duplicate") {
        if (effectiveSourceBoardId === null) {
          setError("Choose a board to duplicate.");
          setBusy(false);
          return;
        }
        created = await desk.duplicateBoard(effectiveSourceBoardId, clean, effectiveGroupId, {
          include_active_cards: includeActiveCards,
          include_card_assignees_and_dates: includeActiveCards && includeMeta,
        });
      } else {
        created = await desk.createBoardWithColumns(clean, effectiveGroupId, selectedColumns());
      }
      if (!mountedRef.current) {
        return;
      }
      onCreated(created);
      onClose();
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(sanitizeDiagnosticsText(errorMessage(err)));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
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

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-4 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleSafeClose();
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
            {activeTab === "duplicate" ? "Duplicate Board" : "New Board"}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={handleSafeClose}
            aria-label="Close new board dialog"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-border px-4 py-2" role="tablist" aria-label="Board source">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "templates"}
            onClick={() => switchTab("templates")}
            className={`rounded-[var(--desk-radius)] px-3 py-1 text-xs font-medium transition-colors ${
              activeTab === "templates"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            Templates
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "duplicate"}
            onClick={() => switchTab("duplicate")}
            className={`rounded-[var(--desk-radius)] px-3 py-1 text-xs font-medium transition-colors ${
              activeTab === "duplicate"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            Duplicate Existing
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
                  onChange={(e) => {
                    setNameEdited(true);
                    setBoardName(e.currentTarget.value);
                  }}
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

            {activeTab === "duplicate" ? (
              <div className="space-y-3">
                {boards.length === 0 ? (
                  <p className="rounded-[var(--desk-radius)] border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    No boards to duplicate yet — create one from a template first.
                  </p>
                ) : (
                  <>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Source board
                      </span>
                      <select
                        value={effectiveSourceBoardId ?? ""}
                        onChange={(e) => {
                          const nextId = Number(e.currentTarget.value);
                          if (!Number.isFinite(nextId)) {
                            return;
                          }
                          setSourceBoardId(nextId);
                          const src = boards.find((b) => b.id === nextId);
                          if (src) {
                            setGroupId(src.group_id);
                            if (!nameEdited) {
                              setBoardName(formatDuplicateBoardName(src.name));
                            }
                          }
                        }}
                        className="rounded-[var(--desk-radius)] border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                      >
                        {boards.map((b) => {
                          const groupLabel = groupNameById.get(b.group_id) ?? "General";
                          return (
                            <option key={b.id} value={b.id}>
                              {groupLabel} · {b.name}
                            </option>
                          );
                        })}
                      </select>
                    </label>

                    <div className="space-y-2 rounded-[var(--desk-radius)] border border-border bg-muted/20 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        What to duplicate
                      </div>
                      <label className="flex items-start gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked
                          disabled
                          className="mt-0.5 accent-primary"
                        />
                        <span className="flex-1">
                          <span className="font-medium">Columns</span>
                          <span className="ml-1.5 text-[10px] text-muted-foreground">
                            (always included)
                          </span>
                          <span className="mt-1 flex flex-wrap gap-1">
                            {previewLoading ? (
                              <span className="text-[10px] text-muted-foreground">
                                Loading columns…
                              </span>
                            ) : previewError ? (
                              <span className="text-[10px] text-destructive">{previewError}</span>
                            ) : previewColumns.length === 0 ? (
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                0 columns
                              </span>
                            ) : (
                              previewColumns.map((col) => (
                                <span
                                  key={col.id}
                                  className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                >
                                  {col.name}
                                </span>
                              ))
                            )}
                          </span>
                        </span>
                      </label>

                      <label className="flex items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked={includeActiveCards}
                          onChange={(e) => {
                            const checked = e.currentTarget.checked;
                            setIncludeActiveCards(checked);
                            if (!checked) {
                              setIncludeMeta(false);
                            }
                          }}
                          className="accent-primary"
                        />
                        <span>Active cards</span>
                        <span className="text-[10px] text-muted-foreground">
                          (skips completed, archived & history)
                        </span>
                      </label>

                      <label
                        className={`ml-5 flex items-center gap-2 text-xs ${
                          includeActiveCards ? "text-foreground" : "text-muted-foreground/60"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={includeActiveCards && includeMeta}
                          disabled={!includeActiveCards}
                          onChange={(e) => setIncludeMeta(e.currentTarget.checked)}
                          className="accent-primary"
                        />
                        <span>Include assignees & dates</span>
                      </label>
                    </div>
                  </>
                )}
              </div>
            ) : (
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
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleSafeClose}
              className="rounded-[var(--desk-radius)] px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                busy ||
                !boardName.trim() ||
                (activeTab === "duplicate" && effectiveSourceBoardId === null)
              }
              className="rounded-[var(--desk-radius)] bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy
                ? activeTab === "duplicate"
                  ? "Duplicating…"
                  : "Creating…"
                : activeTab === "duplicate"
                  ? "Create Duplicate"
                  : "Create Board"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
