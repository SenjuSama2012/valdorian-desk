import type { LyceumSnippet } from "@/desk";

export const RESERVED_SNIPPET_TRIGGERS: readonly string[] = [
  "h2",
  "h3",
  "callout",
  "checklist",
  "code",
  "table",
  "quote",
  "cite",
];

const RESERVED_SET = new Set(RESERVED_SNIPPET_TRIGGERS);

export type TemplateTokenVars = {
  title: string;
  date: string;
  time: string;
  reviewDate?: string;
};

export type ExpandedTemplate = {
  text: string;
  /** Offset of the first `{{cursor}}` marker in `text`, or `null` if none was present. */
  cursorOffset: number | null;
};

const TOKEN_RE = /\{\{(date|time|title|reviewDate|cursor)\}\}/g;

/**
 * Single-pass callback-based token expander shared by `renderTemplate` (`lyceumModel.ts`)
 * and custom `/` Snippets. Immune to JS replacement string `$&` / `$$` interpolation quirks.
 */
export function expandTemplateTokens(
  raw: string,
  vars: TemplateTokenVars,
): ExpandedTemplate {
  let cursorOffset: number | null = null;
  let out = "";
  let lastIndex = 0;

  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(raw)) !== null) {
    out += raw.slice(lastIndex, match.index);
    const token = match[1];
    switch (token) {
      case "date":
        out += vars.date;
        break;
      case "time":
        out += vars.time;
        break;
      case "title":
        out += vars.title.trim().length > 0 ? vars.title : "Untitled";
        break;
      case "reviewDate":
        out += vars.reviewDate ?? vars.date;
        break;
      case "cursor":
        if (cursorOffset === null) {
          cursorOffset = out.length;
        }
        break;
    }
    lastIndex = match.index + match[0].length;
  }
  out += raw.slice(lastIndex);
  return { text: out, cursorOffset };
}

export function formatLocalDateParts(now: Date = new Date()): { date: string; time: string } {
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${min}` };
}

export function isValidSnippetTrigger(trigger: string): boolean {
  return /^[a-z0-9-]{1,32}$/.test(trigger.trim());
}

export function isReservedSnippetTrigger(trigger: string): boolean {
  return RESERVED_SET.has(trigger.trim().toLowerCase());
}

export type SlashMenuEntry = {
  id: string;
  trigger: string;
  label: string;
  snippet: string;
  custom: boolean;
};

export function mergeSlashMenuItems(
  builtins: readonly { readonly id: string; readonly label: string; readonly snippet: string }[],
  customSnippets: readonly LyceumSnippet[],
): SlashMenuEntry[] {
  const entries: SlashMenuEntry[] = builtins.map((b) => ({
    id: b.id,
    trigger: b.id,
    label: b.label,
    snippet: b.snippet,
    custom: false,
  }));
  const builtinIds = new Set(builtins.map((b) => b.id.toLowerCase()));
  for (const s of customSnippets) {
    // Built-in commands always take precedence over synced snippet trigger collisions.
    if (builtinIds.has(s.trigger.toLowerCase())) {
      continue;
    }
    entries.push({
      id: `snippet-${s.id}`,
      trigger: s.trigger,
      label: s.label,
      snippet: s.body,
      custom: true,
    });
  }
  return entries;
}
