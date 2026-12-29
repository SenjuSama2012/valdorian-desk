import { useId, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, X } from "lucide-react";
import type { LyceumSnippet } from "@/desk";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  isReservedSnippetTrigger,
  isValidSnippetTrigger,
  RESERVED_SNIPPET_TRIGGERS,
} from "./snippets";

export type SnippetManagerModalProps = {
  snippets: readonly LyceumSnippet[];
  loading: boolean;
  error: string | null;
  onUpsert: (input: {
    id: number | null;
    trigger: string;
    label: string;
    body: string;
  }) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onClose: () => void;
};

export function SnippetManagerModal({
  snippets,
  loading,
  error,
  onUpsert,
  onDelete,
  onClose,
}: SnippetManagerModalProps) {
  const modalId = useId();
  useDismissLayer(`snippet-manager-${modalId}`, DISMISS_PRIORITY.blockingModal, true, onClose, {
    occludesWebview: true,
  });

  const [editingId, setEditingId] = useState<number | null>(null);
  const [trigger, setTrigger] = useState("");
  const [label, setLabel] = useState("");
  const [body, setBody] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [armedDeleteId, setArmedDeleteId] = useState<number | null>(null);

  function startNew() {
    setEditingId(null);
    setTrigger("");
    setLabel("");
    setBody("");
    setFormError(null);
  }

  function startEdit(s: LyceumSnippet) {
    setEditingId(s.id);
    setTrigger(s.trigger);
    setLabel(s.label);
    setBody(s.body);
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanTrigger = trigger.trim().toLowerCase();
    const cleanLabel = label.trim();
    if (!isValidSnippetTrigger(cleanTrigger)) {
      setFormError("Trigger must be 1–32 lowercase letters, digits, or hyphens.");
      return;
    }
    if (isReservedSnippetTrigger(cleanTrigger)) {
      setFormError(`"/${cleanTrigger}" is reserved for a built-in command.`);
      return;
    }
    if (!cleanLabel) {
      setFormError("Label is required.");
      return;
    }
    if (!body.trim()) {
      setFormError("Snippet body is required.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onUpsert({ id: editingId, trigger: cleanTrigger, label: cleanLabel, body });
      startNew();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save snippet.");
    } finally {
      setSaving(false);
    }
  }

  const node = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Manage slash snippets"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-xl">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Slash Snippets & Macros</h2>
            <p className="text-[11px] text-muted-foreground">
              Tokens: <code>{"{{date}}"}</code>, <code>{"{{time}}"}</code>,{" "}
              <code>{"{{title}}"}</code>, <code>{"{{cursor}}"}</code>. Reserved:{" "}
              {RESERVED_SNIPPET_TRIGGERS.map((r) => `/${r}`).join(", ")}.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close snippet manager"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-[220px_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={startNew}
              className="inline-flex items-center justify-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus size={12} aria-hidden="true" />
              New snippet
            </button>
            {loading ? (
              <p className="text-xs text-muted-foreground">Loading snippets…</p>
            ) : error ? (
              <p className="text-xs text-destructive">{error}</p>
            ) : snippets.length === 0 ? (
              <p className="text-xs text-muted-foreground">No custom snippets yet.</p>
            ) : (
              <ul className="space-y-1">
                {snippets.map((s) => (
                  <li key={s.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(s)}
                      className={`min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left text-xs ${
                        editingId === s.id
                          ? "bg-accent font-medium text-accent-foreground"
                          : "hover:bg-accent/50"
                      }`}
                    >
                      <div className="truncate font-mono text-[11px] text-primary">/{s.trigger}</div>
                      <div className="truncate text-[11px] text-muted-foreground">{s.label}</div>
                    </button>
                    <button
                      type="button"
                      aria-label={
                        armedDeleteId === s.id
                          ? `Confirm delete snippet /${s.trigger}`
                          : `Delete snippet /${s.trigger}`
                      }
                      onClick={() => {
                        if (armedDeleteId === s.id) {
                          setArmedDeleteId(null);
                          void onDelete(s.id);
                        } else {
                          setArmedDeleteId(s.id);
                        }
                      }}
                      className={`rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        armedDeleteId === s.id
                          ? "bg-destructive/15 px-1.5 text-[10px] font-medium text-destructive"
                          : "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      }`}
                    >
                      {armedDeleteId === s.id ? "Confirm" : <Trash2 size={12} aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Trigger</span>
                <input
                  type="text"
                  value={trigger}
                  onChange={(e) => setTrigger(e.currentTarget.value)}
                  placeholder="newsletter-intro"
                  className="rounded border border-border bg-background px-2 py-1.5 font-mono text-xs outline-none focus:border-primary"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Label</span>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.currentTarget.value)}
                  placeholder="Newsletter Intro"
                  className="rounded border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                />
              </label>
            </div>
            <label className="flex flex-1 flex-col gap-1">
              <span className="font-medium text-foreground">Body</span>
              <textarea
                rows={7}
                value={body}
                onChange={(e) => setBody(e.currentTarget.value)}
                placeholder="## {{title}} — {{date}}\n\n{{cursor}}"
                className="min-h-[140px] w-full resize-y rounded border border-border bg-background px-2 py-1.5 font-mono text-xs outline-none focus:border-primary"
              />
            </label>
            {formError ? <p className="text-[11px] text-destructive">{formError}</p> : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Saving…" : editingId !== null ? "Update Snippet" : "Save Snippet"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
