export type BuiltInBoardTemplate = {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly columns: readonly string[];
};

export const BUILT_IN_BOARD_TEMPLATES: readonly BuiltInBoardTemplate[] = [
  {
    id: "default",
    name: "Default",
    summary: "Standard daily board (Today, Week, Routines).",
    columns: ["Today", "Week", "Routines"],
  },
  {
    id: "classic-kanban",
    name: "Classic Kanban",
    summary: "Simple three-stage pull flow.",
    columns: ["Backlog", "In Progress", "Done"],
  },
  {
    id: "boards-room",
    name: "Boards Room",
    summary: "Idea-to-ship discovery funnel.",
    columns: ["Raw Ideas", "Exploring", "Promising", "Parked", "Done"],
  },
  {
    id: "hermes-kanban",
    name: "Hermes Kanban",
    summary: "Agent orchestration & human review flow.",
    columns: ["Inbox", "Queued", "Agent Running", "Needs Review", "Done"],
  },
  {
    id: "blank",
    name: "Blank",
    summary: "Start empty and add your own columns.",
    columns: [],
  },
  {
    id: "sprint",
    name: "Sprint",
    summary: "Active engineering sprint columns.",
    columns: ["To Do", "Doing", "Review", "Blocked", "Done"],
  },
  {
    id: "bug-triage",
    name: "Bug Triage",
    summary: "Issue reproduction through verification.",
    columns: ["Reported", "Reproduced", "Fixing", "Verified", "Closed"],
  },
  {
    id: "content-pipeline",
    name: "Content Pipeline",
    summary: "Writing, editing, and publishing stages.",
    columns: ["Ideas", "Outline", "Drafting", "Editing", "Published"],
  },
];

export const MAX_TEMPLATE_COLUMNS = 20;
export const MAX_TEMPLATE_NAME_LEN = 80;
export const MAX_COLUMN_NAME_LEN = 60;

export function validateCustomTemplateDraft(
  name: string,
  columns: readonly string[],
): { ok: true; name: string; columns: string[] } | { ok: false; error: string } {
  const cleanName = name.trim();
  if (cleanName.length === 0) {
    return { ok: false, error: "Template name is required." };
  }
  if (cleanName.length > MAX_TEMPLATE_NAME_LEN) {
    return { ok: false, error: `Template name must be ${MAX_TEMPLATE_NAME_LEN} characters or fewer.` };
  }
  if (columns.length > MAX_TEMPLATE_COLUMNS) {
    return { ok: false, error: `A template can have at most ${MAX_TEMPLATE_COLUMNS} columns.` };
  }
  const seen = new Set<string>();
  const cleanCols: string[] = [];
  for (const raw of columns) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: "Column names cannot be blank." };
    }
    if (trimmed.length > MAX_COLUMN_NAME_LEN) {
      return { ok: false, error: `Column names must be ${MAX_COLUMN_NAME_LEN} characters or fewer.` };
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      return { ok: false, error: `Duplicate column name: "${trimmed}".` };
    }
    seen.add(key);
    cleanCols.push(trimmed);
  }
  return { ok: true, name: cleanName, columns: cleanCols };
}
