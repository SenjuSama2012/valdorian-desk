import { useId, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, X } from "lucide-react";
import type { LyceumVoiceProfile, LyceumVoiceProfileInput } from "@/desk";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";

export type VoiceProfileModalProps = {
  profiles: readonly LyceumVoiceProfile[];
  activeProfileId: number | null;
  loading: boolean;
  error: string | null;
  onSelectForActiveNote?: (profileId: number | null) => void;
  onUpsert: (input: LyceumVoiceProfileInput) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onClose: () => void;
};

export function VoiceProfileModal({
  profiles,
  activeProfileId,
  loading,
  error,
  onSelectForActiveNote,
  onUpsert,
  onDelete,
  onClose,
}: VoiceProfileModalProps) {
  const modalId = useId();
  useDismissLayer(`voice-profile-${modalId}`, DISMISS_PRIORITY.blockingModal, true, onClose, {
    occludesWebview: true,
  });

  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [audience, setAudience] = useState("");
  const [pov, setPov] = useState("");
  const [cadence, setCadence] = useState("");
  const [bannedPhrases, setBannedPhrases] = useState("");
  const [sampleExcerpt, setSampleExcerpt] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [armedDeleteId, setArmedDeleteId] = useState<number | null>(null);

  function startNew() {
    setEditingId(null);
    setName("");
    setAudience("");
    setPov("");
    setCadence("");
    setBannedPhrases("");
    setSampleExcerpt("");
    setFormError(null);
  }

  function startEdit(p: LyceumVoiceProfile) {
    setEditingId(p.id);
    setName(p.name);
    setAudience(p.audience);
    setPov(p.pov);
    setCadence(p.cadence);
    setBannedPhrases(p.banned_phrases);
    setSampleExcerpt(p.sample_excerpt);
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setFormError("Profile name is required.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onUpsert({
        id: editingId,
        name: name.trim(),
        audience,
        pov,
        cadence,
        banned_phrases: bannedPhrases,
        sample_excerpt: sampleExcerpt,
      });
      startNew();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save voice profile.");
    } finally {
      setSaving(false);
    }
  }

  const node = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Voice Profiles"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card shadow-xl">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Voice Profiles</h2>
            <p className="text-[11px] text-muted-foreground">
              Reusable editorial style guides fenced safely when context scope or writing playbooks are active.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close voice profiles"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-[230px_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={startNew}
              className="inline-flex items-center justify-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent"
            >
              <Plus size={12} aria-hidden="true" />
              New Voice Profile
            </button>
            {loading ? (
              <p className="text-xs text-muted-foreground">Loading profiles…</p>
            ) : error ? (
              <p className="text-xs text-destructive">{error}</p>
            ) : profiles.length === 0 ? (
              <p className="text-xs text-muted-foreground">No voice profiles yet.</p>
            ) : (
              <ul className="space-y-1">
                {profiles.map((p) => (
                  <li key={p.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className={`min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left text-xs ${
                        editingId === p.id
                          ? "bg-accent font-medium text-accent-foreground"
                          : "hover:bg-accent/50"
                      }`}
                    >
                      <div className="truncate font-medium">{p.name}</div>
                      {activeProfileId === p.id ? (
                        <div className="text-[10px] text-primary">Assigned to note</div>
                      ) : null}
                    </button>
                    {onSelectForActiveNote ? (
                      <button
                        type="button"
                        onClick={() => onSelectForActiveNote(activeProfileId === p.id ? null : p.id)}
                        className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                      >
                        {activeProfileId === p.id ? "Clear" : "Use"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label={
                        armedDeleteId === p.id
                          ? `Confirm delete voice profile ${p.name}`
                          : `Delete voice profile ${p.name}`
                      }
                      onClick={() => {
                        if (armedDeleteId === p.id) {
                          setArmedDeleteId(null);
                          void onDelete(p.id);
                        } else {
                          setArmedDeleteId(p.id);
                        }
                      }}
                      className={`rounded p-1 ${
                        armedDeleteId === p.id
                          ? "bg-destructive/15 px-1.5 text-[10px] font-medium text-destructive"
                          : "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      }`}
                    >
                      {armedDeleteId === p.id ? "Confirm" : <Trash2 size={12} aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2.5 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
                placeholder="Technical Essayist"
                className="rounded border border-border bg-background px-2 py-1.5 outline-none focus:border-primary"
              />
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Audience</span>
                <input
                  type="text"
                  value={audience}
                  onChange={(e) => setAudience(e.currentTarget.value)}
                  placeholder="Builders & curious generalists"
                  className="rounded border border-border bg-background px-2 py-1.5 outline-none focus:border-primary"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-foreground">Point of View</span>
                <input
                  type="text"
                  value={pov}
                  onChange={(e) => setPov(e.currentTarget.value)}
                  placeholder="Direct first-person"
                  className="rounded border border-border bg-background px-2 py-1.5 outline-none focus:border-primary"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Cadence</span>
              <input
                type="text"
                value={cadence}
                onChange={(e) => setCadence(e.currentTarget.value)}
                placeholder="Short declarative paragraphs; concrete verbs"
                className="rounded border border-border bg-background px-2 py-1.5 outline-none focus:border-primary"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Banned Phrases (one per line)</span>
              <textarea
                rows={3}
                value={bannedPhrases}
                onChange={(e) => setBannedPhrases(e.currentTarget.value)}
                placeholder={"delve\ntapestry\nin conclusion"}
                className="rounded border border-border bg-background px-2 py-1.5 font-mono text-[11px] outline-none focus:border-primary"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-foreground">Sample Excerpt</span>
              <textarea
                rows={3}
                value={sampleExcerpt}
                onChange={(e) => setSampleExcerpt(e.currentTarget.value)}
                placeholder="Short passage showing preferred rhythm."
                className="rounded border border-border bg-background px-2 py-1.5 text-[11px] outline-none focus:border-primary"
              />
            </label>
            {formError ? <p className="text-[11px] text-destructive">{formError}</p> : null}
            <div className="flex justify-end gap-2 pt-1">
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
                {saving ? "Saving…" : editingId !== null ? "Update Profile" : "Save Profile"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
