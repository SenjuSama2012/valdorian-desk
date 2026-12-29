import { wrapFencedBlock } from "../desk/promptFence";

export type AgentPlaybook = {
  id: string;
  label: string;
  prompt: string;
  builtin: boolean;
  isWritingPlaybook?: boolean;
};

export const AGENT_PLAYBOOKS_KEY = "desk-agent-playbooks-v1";
export const MAX_CUSTOM_PLAYBOOKS = 30;
export const MAX_PLAYBOOK_LABEL_LEN = 120;
export const MAX_PLAYBOOK_PROMPT_LEN = 4000;

export const BUILTIN_AGENT_PLAYBOOKS: readonly AgentPlaybook[] = [
  {
    id: "builtin-break-card-subtasks",
    label: "Break Card into Subtasks",
    prompt:
      "Decompose the task below into 4–7 concrete, independently verifiable subtasks ordered by dependency. Highlight any hidden prerequisites or ambiguous acceptance criteria.",
    builtin: true,
  },
  {
    id: "builtin-critique-note-assumptions",
    label: "Critique Note Assumptions",
    prompt:
      "Identify the top 5 unstated assumptions in the material below. For each assumption, explain what breaks if it is false and propose one concrete test or counter-example.",
    builtin: true,
  },
  {
    id: "builtin-compare-against-library",
    label: "Compare Against Library",
    prompt:
      "Compare the thesis and arguments below against the core propositions and terms in my Library notes. Highlight agreements, contradictions, and missing evidence.",
    builtin: true,
  },
  {
    id: "builtin-draft-test-plan",
    label: "Draft Test Plan",
    prompt:
      "Draft a concise, high-signal test plan covering happy paths, boundary conditions, failure modes, and security/permission edge cases for the specification or feature below.",
    builtin: true,
  },
  {
    id: "builtin-developmental-audit",
    label: "Developmental Audit",
    prompt:
      "Audit the structure, thesis clarity, logical progression, and pacing of the draft below. Identify weak transitions, redundant sections, and the single highest-leverage structural edit.",
    builtin: true,
    isWritingPlaybook: true,
  },
  {
    id: "builtin-hook-ending-doctor",
    label: "Hook & Ending Doctor",
    prompt:
      "Diagnose the opening hook and closing paragraph below. Propose 3 sharper openings and 2 stronger endings that land the central insight cleanly without fluff.",
    builtin: true,
    isWritingPlaybook: true,
  },
  {
    id: "builtin-cut-20-percent",
    label: "Cut 20%",
    prompt:
      "Tighten the prose below by roughly 20% without losing meaning, evidence, or voice. Return the rewritten prose directly so it can be compared side-by-side.",
    builtin: true,
    isWritingPlaybook: true,
  },
  {
    id: "builtin-claim-source-audit",
    label: "Claim & Source Audit",
    prompt:
      "List every factual or causal claim in the text below that lacks support, citation, or scope qualification. Flag potential overclaims and suggest what evidence would strengthen or bound each one.",
    builtin: true,
    isWritingPlaybook: true,
  },
  {
    id: "builtin-repurpose-atomizer",
    label: "Repurpose Atomizer",
    prompt:
      "Distill the draft below into: (1) a 2-sentence thesis summary, (2) a standalone Substack Note, and (3) a crisp 5-post X thread preserving the strongest evidence and voice.",
    builtin: true,
    isWritingPlaybook: true,
  },
] as const;

const BUILTIN_IDS = new Set<string>(BUILTIN_AGENT_PLAYBOOKS.map((item) => item.id));

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function safeParseJson(raw: string): unknown {
  return JSON.parse(raw, (key, value: unknown) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return undefined;
    }
    return value;
  });
}

function sanitizePlaybookString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/\0/g, "").trim().slice(0, maxLen);
}

function sanitizePlaybookId(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

export function readCustomPlaybooks(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): AgentPlaybook[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(AGENT_PLAYBOOKS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = safeParseJson(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    const out: AgentPlaybook[] = [];
    for (const item of parsed) {
      if (out.length >= MAX_CUSTOM_PLAYBOOKS) {
        break;
      }
      if (typeof item !== "object" || item === null) {
        continue;
      }
      const id = sanitizePlaybookId(Reflect.get(item, "id"));
      const label = sanitizePlaybookString(Reflect.get(item, "label"), MAX_PLAYBOOK_LABEL_LEN);
      const prompt = sanitizePlaybookString(Reflect.get(item, "prompt"), MAX_PLAYBOOK_PROMPT_LEN);
      if (!id || !label || !prompt || BUILTIN_IDS.has(id) || seen.has(id)) {
        continue;
      }
      seen.add(id);
      out.push({ id, label, prompt, builtin: false });
    }
    return out;
  } catch {
    return [];
  }
}

export function writeCustomPlaybooks(
  playbooks: readonly AgentPlaybook[],
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): AgentPlaybook[] {
  const seen = new Set<string>();
  const clean: AgentPlaybook[] = [];
  for (const item of playbooks) {
    if (clean.length >= MAX_CUSTOM_PLAYBOOKS) {
      break;
    }
    const id = sanitizePlaybookId(item.id);
    const label = sanitizePlaybookString(item.label, MAX_PLAYBOOK_LABEL_LEN);
    const prompt = sanitizePlaybookString(item.prompt, MAX_PLAYBOOK_PROMPT_LEN);
    if (!id || !label || !prompt || BUILTIN_IDS.has(id) || seen.has(id)) {
      continue;
    }
    seen.add(id);
    clean.push({ id, label, prompt, builtin: false });
  }
  if (storage) {
    try {
      storage.setItem(AGENT_PLAYBOOKS_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota / restricted errors
    }
  }
  return clean;
}

export function listAllPlaybooks(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): AgentPlaybook[] {
  return [...BUILTIN_AGENT_PLAYBOOKS, ...readCustomPlaybooks(storage)];
}

export function upsertCustomPlaybook(
  input: { id?: string; label: string; prompt: string },
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultStorage(),
): { ok: true; playbook: AgentPlaybook; custom: AgentPlaybook[] } | { ok: false; error: string } {
  const label = sanitizePlaybookString(input.label, MAX_PLAYBOOK_LABEL_LEN);
  const prompt = sanitizePlaybookString(input.prompt, MAX_PLAYBOOK_PROMPT_LEN);
  if (!label) {
    return { ok: false, error: "Playbook label is required." };
  }
  if (!prompt) {
    return { ok: false, error: "Playbook prompt is required." };
  }
  const existing = readCustomPlaybooks(storage);
  const requestedId = input.id ? sanitizePlaybookId(input.id) : "";
  if (requestedId && BUILTIN_IDS.has(requestedId)) {
    return { ok: false, error: "Built-in playbooks cannot be overwritten." };
  }

  const idx = requestedId ? existing.findIndex((item) => item.id === requestedId) : -1;
  if (idx >= 0) {
    const updated: AgentPlaybook = { id: requestedId, label, prompt, builtin: false };
    const next = existing.map((item, i) => (i === idx ? updated : item));
    const saved = writeCustomPlaybooks(next, storage);
    return { ok: true, playbook: updated, custom: saved };
  }

  if (existing.length >= MAX_CUSTOM_PLAYBOOKS) {
    return {
      ok: false,
      error: `Custom playbook limit reached (${MAX_CUSTOM_PLAYBOOKS}). Delete one to add another.`,
    };
  }
  const id = requestedId || `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const created: AgentPlaybook = { id, label, prompt, builtin: false };
  const saved = writeCustomPlaybooks([...existing, created], storage);
  return { ok: true, playbook: created, custom: saved };
}

export function deleteCustomPlaybook(
  id: string,
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultStorage(),
): AgentPlaybook[] {
  const cleanId = sanitizePlaybookId(id);
  const existing = readCustomPlaybooks(storage);
  const next = existing.filter((item) => item.id !== cleanId);
  return writeCustomPlaybooks(next, storage);
}

export function renderPlaybookPrompt(playbook: AgentPlaybook, contextText?: string): string {
  const basePrompt = sanitizePlaybookString(playbook.prompt, MAX_PLAYBOOK_PROMPT_LEN);
  const trimmedContext = (contextText ?? "").trim();
  if (!trimmedContext) {
    return basePrompt;
  }
  return `${basePrompt}\n\n${wrapFencedBlock(trimmedContext, "playbook_context")}`;
}
