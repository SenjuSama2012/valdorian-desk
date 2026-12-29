import type { BoardsHost } from "../slices";
import type {
  AssigneeOption,
  BoardAssignee,
  BoardCard,
  BoardColumn,
  BoardGroup,
  BoardRecord,
  BoardSnapshot,
  BoardTemplate,
  CalendarEvent,
  ForgejoBadgeConfigView,
  ForgejoRefStatus,
} from "../types";
import { hasControlChars, type PreviewState } from "./state";

const DIABLO_PREVIEW_ERROR = "Diablo answers in the Focus window.";
const MAX_FORGEJO_TOKEN_BYTES = 4096;

function isValidForgejoSegment(seg: string): boolean {
  if (
    seg.length === 0 ||
    seg.length > 64 ||
    seg === "." ||
    seg === ".." ||
    seg.startsWith(".") ||
    seg.endsWith(".")
  ) {
    return false;
  }
  return /^[A-Za-z0-9_.-]+$/.test(seg);
}

function validatePreviewForgejoRef(raw: string): string {
  const trimmed = raw.trim();
  const hashIdx = trimmed.indexOf("#");
  if (hashIdx === -1) {
    throw new Error("Forgejo ref must be in the form owner/repo#number.");
  }
  const repoPart = trimmed.slice(0, hashIdx);
  const numPart = trimmed.slice(hashIdx + 1);
  const slashIdx = repoPart.indexOf("/");
  if (slashIdx === -1 || repoPart.indexOf("/", slashIdx + 1) !== -1) {
    throw new Error("Forgejo ref must be in the form owner/repo#number.");
  }
  const owner = repoPart.slice(0, slashIdx);
  const repo = repoPart.slice(slashIdx + 1);
  if (!isValidForgejoSegment(owner) || !isValidForgejoSegment(repo)) {
    throw new Error(
      "Forgejo owner and repo must be 1-64 chars of [A-Za-z0-9_.-] without leading or trailing dots.",
    );
  }
  if (!/^[0-9]+$/.test(numPart)) {
    throw new Error("Forgejo issue/PR number must be digits between 1 and 99999999.");
  }
  const num = Number(numPart);
  if (!Number.isSafeInteger(num) || num < 1 || num > 99_999_999) {
    throw new Error("Forgejo issue/PR number must be between 1 and 99999999.");
  }
  return `${owner}/${repo}#${num}`;
}

function validatePreviewForgejoBaseUrl(raw: string, allowLocalHttp: boolean): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Forgejo base URL is required.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid Forgejo base URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Forgejo base URL must use https:// or http://.");
  }
  if (parsed.protocol === "http:" && !allowLocalHttp) {
    throw new Error(
      "Forgejo base URL must use https:// unless local/mesh HTTP is explicitly enabled.",
    );
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error("Forgejo base URL must not contain credentials.");
  }
  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    throw new Error("Forgejo base URL must not contain query parameters or fragments.");
  }
  if (parsed.hostname.length === 0) {
    throw new Error("Forgejo base URL is missing a host.");
  }
  if (parsed.hostname.endsWith(".")) {
    throw new Error("Trailing-dot hostnames are not allowed.");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function validatePreviewForgejoToken(raw: string): string {
  if (hasControlChars(raw)) {
    throw new Error("Forgejo token must not contain control characters or newlines.");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Forgejo token is required.");
  }
  if (new TextEncoder().encode(trimmed).byteLength > MAX_FORGEJO_TOKEN_BYTES) {
    throw new Error("Forgejo token exceeds maximum allowed length.");
  }
  return trimmed;
}

function advancePreviewDate(day: string, cadence: string): string {
  const date = new Date(`${day}T00:00:00`);
  if (cadence === "week") {
    date.setDate(date.getDate() + 7);
  } else if (cadence === "month") {
    date.setMonth(date.getMonth() + 1);
  } else {
    date.setDate(date.getDate() + 1);
  }
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const nextDay = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${nextDay}`;
}

function normalizePreviewAssigneeKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Assignee key cannot be empty.");
  }
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
  if (slug.length === 0 || slug.length > 64) {
    throw new Error("Assignee key must contain at least one letter or digit.");
  }
  return slug;
}

function normalizePreviewAssignees(raw: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const slug = normalizePreviewAssigneeKey(item);
    if (!seen.has(slug)) {
      if (out.length >= 5) {
        throw new Error("A card can have at most 5 assignees.");
      }
      seen.add(slug);
      out.push(slug);
    }
  }
  return out;
}

export function createPreviewBoardsHost(state: PreviewState): BoardsHost {
  let groups: BoardGroup[] = [{ id: 1, name: "General", position: 0 }];
  let nextGroupId = 2;
  let nextBoardId = 2;
  let nextColumnId = 4;
  let nextTemplateId = 1;
  let boardTemplates: BoardTemplate[] = [];
  let nextAssigneeId = 1;
  let boardAssignees: BoardAssignee[] = [];
  let events: CalendarEvent[] = [];
  let nextEventId = 1;
  let previewForgejoConfig: { baseUrl: string; token: string; allowLocalHttp: boolean } | null =
    null;

  function listGroupsSync(): BoardGroup[] {
    return [...groups].sort((left, right) => left.position - right.position || left.id - right.id);
  }

  function listBoardsSync(): BoardRecord[] {
    const order = new Map(listGroupsSync().map((group, index) => [group.id, index]));
    return state.boards
      .map((board) => ({ ...board }))
      .sort((left, right) => {
        const leftGroup = order.get(left.group_id) ?? 0;
        const rightGroup = order.get(right.group_id) ?? 0;
        return leftGroup - rightGroup || left.position - right.position || left.id - right.id;
      });
  }

  function listColumnsSync(boardId: number): BoardColumn[] {
    return state.columns
      .filter((column) => column.board_id === boardId)
      .sort((left, right) => left.position - right.position || left.id - right.id)
      .map((column) => ({ ...column }));
  }

  function listBoardCardsSync(boardId = 1): BoardCard[] {
    return state.cards
      .filter((card) => card.board_id === boardId && card.archived_at === null)
      .map((card) => ({ ...card }));
  }

  function listArchivedSync(boardId = 1): BoardCard[] {
    return state.cards
      .filter((card) => card.board_id === boardId && card.archived_at !== null)
      .map((card) => ({ ...card }));
  }

  function listEventsSync(): CalendarEvent[] {
    return events.map((event) => ({ ...event }));
  }

  function moveCardSync(id: number, columnId: number, index: number | null): BoardCard[] {
    const card = state.cards.find((item) => item.id === id);
    if (!card) {
      return listBoardCardsSync(1);
    }
    const column = state.columns.find((item) => item.id === columnId);
    if (!column || column.board_id !== card.board_id) {
      return listBoardCardsSync(card.board_id);
    }
    if (card.column_id === columnId && index === null) {
      return listBoardCardsSync(card.board_id);
    }
    const others = state.cards
      .filter((item) => item.column_id === columnId && item.id !== id)
      .sort((left, right) => left.position - right.position || left.id - right.id);
    const placed: BoardCard[] = [];
    let inserted = index === null;
    let seen = 0;
    for (const item of others) {
      if (index !== null && !inserted && item.archived_at === null && seen === index) {
        placed.push({ ...card, column_id: columnId, lane: column.name });
        inserted = true;
      }
      if (item.archived_at === null) {
        seen += 1;
      }
      placed.push(item);
    }
    if (!inserted) {
      placed.push({ ...card, column_id: columnId, lane: column.name });
    }
    const placedIds = new Set(placed.map((item) => item.id));
    const rest = state.cards.filter((item) => item.id !== id && !placedIds.has(item.id));
    state.cards = [...rest, ...placed.map((item, position) => ({ ...item, position }))];
    return listBoardCardsSync(card.board_id);
  }

  function setAssigneesSync(id: number, raw: readonly string[]): BoardCard[] {
    const clean = normalizePreviewAssignees(raw);
    const card = state.cards.find((item) => item.id === id);
    state.cards = state.cards.map((item) =>
      item.id === id
        ? { ...item, assignee: clean[0] ?? null, assignees: clean }
        : item,
    );
    return listBoardCardsSync(card?.board_id ?? 1);
  }

  function setAssigneeSync(id: number, assignee: BoardCard["assignee"]): BoardCard[] {
    const list = assignee && assignee.trim().length > 0 ? [assignee] : [];
    return setAssigneesSync(id, list);
  }

  return {
    async listBoardGroups() {
      return listGroupsSync();
    },

    async createBoardGroup(name) {
      const group = { id: nextGroupId, name, position: groups.length };
      nextGroupId += 1;
      groups = [...groups, group];
      return group;
    },

    async renameBoardGroup(id, name) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("A group needs a name.");
      }
      const group = groups.find((item) => item.id === id);
      if (!group) {
        throw new Error(`No group with id ${id}`);
      }
      groups = groups.map((item) => (item.id === id ? { ...item, name: trimmed } : item));
      return { ...group, name: trimmed };
    },

    async deleteBoardGroup(id) {
      const home = groups.find((group) => group.name === "General") ?? groups[0];
      if (!home || home.id === id) {
        throw new Error("General stays so boards have a home.");
      }
      if (!groups.some((group) => group.id === id)) {
        throw new Error(`No group with id ${id}`);
      }
      const leaving = state.boards
        .filter((board) => board.group_id === id)
        .sort((left, right) => left.position - right.position || left.id - right.id);
      const start =
        state.boards
          .filter((board) => board.group_id === home.id)
          .reduce((max, board) => Math.max(max, board.position), -1) + 1;
      const moved = new Map(
        leaving.map((board, index) => [
          board.id,
          { ...board, group_id: home.id, position: start + index },
        ]),
      );
      state.boards = state.boards.map((board) => moved.get(board.id) ?? board);
      groups = groups.filter((group) => group.id !== id);
      return listGroupsSync();
    },

    async moveBoardGroup(id, index) {
      const ordered = listGroupsSync();
      const currentIdx = ordered.findIndex((g) => g.id === id);
      if (currentIdx < 0) {
        throw new Error("That board group does not exist.");
      }
      const [moved] = ordered.splice(currentIdx, 1);
      if (moved) {
        const slot = Math.max(0, Math.min(index, ordered.length));
        ordered.splice(slot, 0, moved);
      }
      groups = ordered.map((g, position) => ({ ...g, position }));
      return listGroupsSync();
    },

    async listBoardTemplates() {
      return [...boardTemplates].sort(
        (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
      );
    },

    async createBoardTemplate(name, columnNames) {
      const cleanName = name.trim();
      if (cleanName.length === 0 || cleanName.length > 80) {
        throw new Error("Template name must be between 1 and 80 characters.");
      }
      if (columnNames.length > 20) {
        throw new Error("A board template can hold at most 20 columns.");
      }
      const seen = new Set<string>();
      const cleanColumns: string[] = [];
      for (const raw of columnNames) {
        const trimmed = raw.trim();
        if (trimmed.length === 0 || trimmed.length > 60) {
          throw new Error("Column names must be between 1 and 60 characters.");
        }
        const key = trimmed.toLowerCase();
        if (seen.has(key)) {
          throw new Error("Column names in a template must be unique.");
        }
        seen.add(key);
        cleanColumns.push(trimmed);
      }
      const now = new Date().toISOString();
      const created: BoardTemplate = {
        id: nextTemplateId,
        name: cleanName,
        columns: cleanColumns,
        created_at: now,
        updated_at: now,
      };
      nextTemplateId += 1;
      boardTemplates = [...boardTemplates, created];
      return created;
    },

    async deleteBoardTemplate(id) {
      boardTemplates = boardTemplates.filter((item) => item.id !== id);
      return [...boardTemplates].sort(
        (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
      );
    },

    async listBoards() {
      return listBoardsSync();
    },

    async createBoard(name, groupId) {
      const groupIdChosen = groupId ?? groups[0]?.id ?? 1;
      const boardPosition = state.boards.filter((item) => item.group_id === groupIdChosen).length;
      const board = { id: nextBoardId, name, group_id: groupIdChosen, position: boardPosition };
      nextBoardId += 1;
      state.boards = [...state.boards, board];
      const names = ["Today", "Week", "Routines"];
      names.forEach((columnName, position) => {
        state.columns = [
          ...state.columns,
          { id: nextColumnId, board_id: board.id, name: columnName, position, accent: null },
        ];
        nextColumnId += 1;
      });
      return board;
    },

    async createBoardWithColumns(name, groupId, columnNames) {
      const cleanName = name.trim();
      if (cleanName.length === 0) {
        throw new Error("A board needs a name.");
      }
      const groupIdChosen = groupId ?? groups[0]?.id ?? 1;
      if (!groups.some((g) => g.id === groupIdChosen)) {
        throw new Error("That board group does not exist.");
      }
      const boardPosition = state.boards.filter((item) => item.group_id === groupIdChosen).length;
      const board = {
        id: nextBoardId,
        name: cleanName,
        group_id: groupIdChosen,
        position: boardPosition,
      };
      nextBoardId += 1;
      state.boards = [...state.boards, board];
      columnNames.forEach((columnName, position) => {
        state.columns = [
          ...state.columns,
          { id: nextColumnId, board_id: board.id, name: columnName.trim(), position, accent: null },
        ];
        nextColumnId += 1;
      });
      return board;
    },

    async listBoardAssignees() {
      return [...boardAssignees].sort(
        (a, b) => a.display_name.localeCompare(b.display_name) || a.id - b.id,
      );
    },

    async listAssigneeRoster() {
      const seen = new Set<string>();
      const roster: AssigneeOption[] = [];
      for (const agent of state.agents) {
        const source =
          agent.profile && agent.profile.trim().length > 0 ? agent.profile.trim() : agent.name;
        try {
          const slug = normalizePreviewAssigneeKey(source);
          if (!seen.has(slug)) {
            seen.add(slug);
            roster.push({
              slug,
              display_name: agent.name,
              kind: "agent",
              agent_id: agent.id,
              custom_id: null,
            });
          }
        } catch {
          // Skip unsluggable agent names
        }
      }
      for (const custom of [...boardAssignees].sort((a, b) => a.id - b.id)) {
        if (!seen.has(custom.slug)) {
          seen.add(custom.slug);
          roster.push({
            slug: custom.slug,
            display_name: custom.display_name,
            kind: custom.kind,
            agent_id: null,
            custom_id: custom.id,
          });
        }
      }
      return roster;
    },

    async createBoardAssignee(displayName, kind) {
      const cleanName = displayName.trim();
      if (cleanName.length === 0 || cleanName.length > 64) {
        throw new Error("Assignee name must be 1 to 64 characters.");
      }
      const cleanKind: "person" | "role" = kind === "role" ? "role" : "person";
      const slug = normalizePreviewAssigneeKey(cleanName);
      if (boardAssignees.some((a) => a.slug === slug)) {
        throw new Error("An assignee with that slug already exists.");
      }
      if (boardAssignees.length >= 100) {
        throw new Error("You can save at most 100 custom assignees.");
      }
      const now = new Date().toISOString();
      const created: BoardAssignee = {
        id: nextAssigneeId,
        slug,
        display_name: cleanName,
        kind: cleanKind,
        created_at: now,
        updated_at: now,
      };
      nextAssigneeId += 1;
      boardAssignees = [...boardAssignees, created];
      return { ...created };
    },

    async deleteBoardAssignee(id) {
      boardAssignees = boardAssignees.filter((a) => a.id !== id);
      return [...boardAssignees];
    },

    async renameBoard(id, name) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("A board needs a name.");
      }
      const board = state.boards.find((item) => item.id === id);
      if (!board) {
        throw new Error(`No board with id ${id}`);
      }
      state.boards = state.boards.map((item) => (item.id === id ? { ...item, name: trimmed } : item));
      state.cards = state.cards.map((card) =>
        card.board_id === id ? { ...card, board_name: trimmed } : card,
      );
      return { ...board, name: trimmed };
    },

    async copyBoard(id, groupId) {
      const source = state.boards.find((item) => item.id === id);
      if (!source || !groups.some((group) => group.id === groupId)) {
        throw new Error("That board could not be copied.");
      }
      const position = state.boards.filter((item) => item.group_id === groupId).length;
      const board = { id: nextBoardId, name: source.name, group_id: groupId, position };
      nextBoardId += 1;
      state.boards = [...state.boards, board];
      const columnIds = new Map<number, number>();
      for (const column of state.columns.filter((item) => item.board_id === id)) {
        const copy = {
          id: nextColumnId,
          board_id: board.id,
          name: column.name,
          position: column.position,
          accent: column.accent,
        };
        nextColumnId += 1;
        columnIds.set(column.id, copy.id);
        state.columns = [...state.columns, copy];
      }
      for (const card of state.cards.filter((item) => item.board_id === id)) {
        const columnId = columnIds.get(card.column_id);
        if (columnId === undefined) {
          continue;
        }
        state.cards = [
          ...state.cards,
          {
            ...card,
            id: state.nextCardId,
            column_id: columnId,
            board_id: board.id,
            board_name: board.name,
            assignees: [...card.assignees],
            external_source: null,
            external_key: null,
            agent_pulse: null,
            pulse_note: null,
            pulse_updated_at: null,
          },
        ];
        state.nextCardId += 1;
      }
      return board;
    },

    async duplicateBoard(sourceBoardId, name, groupId, options) {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error("A board needs a name.");
      }
      if (trimmed.length > 120) {
        throw new Error("Board name must be 120 characters or fewer.");
      }
      if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
        throw new Error("Board name cannot contain control characters.");
      }
      const source = state.boards.find((item) => item.id === sourceBoardId);
      if (!source) {
        throw new Error("That board could not be duplicated.");
      }
      const targetGroupId = groupId ?? source.group_id;
      if (!groups.some((group) => group.id === targetGroupId)) {
        throw new Error("That group is gone.");
      }
      const position = state.boards.filter((item) => item.group_id === targetGroupId).length;
      const board = { id: nextBoardId, name: trimmed, group_id: targetGroupId, position };
      nextBoardId += 1;
      state.boards = [...state.boards, board];
      const columnIds = new Map<number, { id: number; name: string }>();
      for (const column of state.columns
        .filter((item) => item.board_id === sourceBoardId)
        .sort((a, b) => a.position - b.position || a.id - b.id)) {
        const copy = {
          id: nextColumnId,
          board_id: board.id,
          name: column.name,
          position: column.position,
          accent: column.accent,
        };
        nextColumnId += 1;
        columnIds.set(column.id, { id: copy.id, name: copy.name });
        state.columns = [...state.columns, copy];
      }
      if (options.include_active_cards) {
        const activeCards = state.cards
          .filter(
            (item) =>
              item.board_id === sourceBoardId &&
              item.archived_at === null &&
              item.completed_at === null,
          )
          .sort((a, b) => a.position - b.position || a.id - b.id);
        for (const card of activeCards) {
          const targetCol = columnIds.get(card.column_id);
          if (!targetCol) {
            continue;
          }
          const keepMeta = options.include_card_assignees_and_dates;
          state.cards = [
            ...state.cards,
            {
              ...card,
              id: state.nextCardId,
              column_id: targetCol.id,
              lane: targetCol.name,
              board_id: board.id,
              board_name: board.name,
              completed_at: null,
              archived_at: null,
              diablo_marked_at: null,
              reminded_at: null,
              forgejo_ref: null,
              external_source: null,
              external_key: null,
              agent_pulse: null,
              pulse_note: null,
              pulse_updated_at: null,
              card_type: keepMeta ? card.card_type : "simple",
              card_date: keepMeta ? card.card_date : null,
              at_time: keepMeta ? card.at_time : null,
              remind_minutes: keepMeta ? card.remind_minutes : null,
              cadence: keepMeta ? card.cadence : null,
              assignee: keepMeta ? card.assignee : null,
              assignees: keepMeta ? [...card.assignees] : [],
            },
          ];
          state.nextCardId += 1;
        }
      }
      return board;
    },

    async bulkUpdateBoardCards(boardId, cardIds, patch) {
      if (cardIds.length === 0) {
        throw new Error("Select at least one card.");
      }
      if (cardIds.length > 200) {
        throw new Error("Bulk updates are limited to 200 cards at a time.");
      }
      const uniqueIds = Array.from(new Set(cardIds));
      const targets = uniqueIds.map((cid) => {
        const found = state.cards.find((c) => c.id === cid);
        if (!found) {
          throw new Error(`Card #${cid} was not found.`);
        }
        if (found.board_id !== boardId) {
          throw new Error(`Card "${found.title}" belongs to another board.`);
        }
        if (found.archived_at !== null) {
          throw new Error(`Card "${found.title}" is archived. Restore it before bulk editing.`);
        }
        return found;
      });
      let updatedCount = 0;
      let skippedCount = 0;
      const targetIdSet = new Set(uniqueIds);
      if (patch.kind === "move_column") {
        const targetCol = state.columns.find(
          (c) => c.id === patch.column_id && c.board_id === boardId,
        );
        if (!targetCol) {
          throw new Error("That target column does not exist on this board.");
        }
        const toMove = targets
          .filter((c) => c.column_id !== patch.column_id)
          .sort((a, b) => a.position - b.position || a.id - b.id);
        skippedCount = targets.length - toMove.length;
        let nextPos =
          state.cards
            .filter((c) => c.column_id === patch.column_id)
            .reduce((max, c) => Math.max(max, c.position), -1) + 1;
        const posById = new Map<number, number>();
        for (const card of toMove) {
          posById.set(card.id, nextPos);
          nextPos += 1;
        }
        updatedCount = toMove.length;
        state.cards = state.cards.map((c) => {
          const pos = posById.get(c.id);
          return pos !== undefined
            ? { ...c, column_id: patch.column_id, lane: targetCol.name, position: pos }
            : c;
        });
      } else if (patch.kind === "set_priority") {
        if (
          patch.priority !== null &&
          (!Number.isInteger(patch.priority) || patch.priority < 1 || patch.priority > 99)
        ) {
          throw new Error("Priority must be an integer between 1 and 99.");
        }
        state.cards = state.cards.map((c) => {
          if (!targetIdSet.has(c.id)) {
            return c;
          }
          if (c.priority === patch.priority) {
            skippedCount += 1;
            return c;
          }
          updatedCount += 1;
          return { ...c, priority: patch.priority };
        });
      } else if (patch.kind === "update_assignees") {
        if (patch.assignees.length > 5) {
          throw new Error("A card can have at most 5 assignees.");
        }
        const normalized = normalizePreviewAssignees(patch.assignees);
        const nextById = new Map<number, string[]>();
        for (const card of targets) {
          let next: string[];
          if (patch.mode === "clear") {
            if (patch.assignees.length > 0) {
              throw new Error("Clear mode requires an empty assignee list.");
            }
            next = [];
          } else if (patch.mode === "replace") {
            if (patch.assignees.length === 0) {
              throw new Error("Pick at least one assignee.");
            }
            next = [...normalized];
          } else {
            if (patch.assignees.length === 0) {
              throw new Error("Pick at least one assignee.");
            }
            const merged = [...card.assignees];
            for (const slug of normalized) {
              if (!merged.includes(slug)) {
                merged.push(slug);
              }
            }
            if (merged.length > 5) {
              throw new Error(`Adding assignees would give "${card.title}" more than 5 assignees.`);
            }
            next = merged;
          }
          nextById.set(card.id, next);
        }
        state.cards = state.cards.map((c) => {
          const next = nextById.get(c.id);
          if (!next) {
            return c;
          }
          if (
            c.assignees.length === next.length &&
            c.assignees.every((s, idx) => s === next[idx])
          ) {
            skippedCount += 1;
            return c;
          }
          updatedCount += 1;
          return { ...c, assignee: next[0] ?? null, assignees: next };
        });
      } else if (patch.kind === "set_completed") {
        const stamp = new Date().toISOString();
        const advancePreviewDate = (day: string, cadence: "day" | "week" | "month"): string => {
          const parsed = new Date(`${day}T00:00:00Z`);
          if (Number.isNaN(parsed.getTime())) {
            return day;
          }
          if (cadence === "day") {
            parsed.setUTCDate(parsed.getUTCDate() + 1);
          } else if (cadence === "week") {
            parsed.setUTCDate(parsed.getUTCDate() + 7);
          } else {
            const targetDay = parsed.getUTCDate();
            parsed.setUTCDate(1);
            parsed.setUTCMonth(parsed.getUTCMonth() + 1);
            const daysInMonth = new Date(
              Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, 0),
            ).getUTCDate();
            parsed.setUTCDate(Math.min(targetDay, daysInMonth));
          }
          return parsed.toISOString().slice(0, 10);
        };
        state.cards = state.cards.map((c) => {
          if (!targetIdSet.has(c.id)) {
            return c;
          }
          if (patch.completed) {
            if (c.cadence !== null && c.card_date !== null) {
              updatedCount += 1;
              return {
                ...c,
                card_date: advancePreviewDate(c.card_date, c.cadence),
                completed_at: null,
                reminded_at: null,
              };
            }
            if (c.completed_at !== null) {
              skippedCount += 1;
              return c;
            }
            updatedCount += 1;
            return { ...c, completed_at: stamp };
          }
          if (c.completed_at === null) {
            skippedCount += 1;
            return c;
          }
          updatedCount += 1;
          return { ...c, completed_at: null };
        });
      } else if (patch.kind === "archive") {
        const stamp = new Date().toISOString();
        state.cards = state.cards.map((c) => {
          if (!targetIdSet.has(c.id)) {
            return c;
          }
          updatedCount += 1;
          return { ...c, archived_at: stamp };
        });
      }
      return {
        updated_count: updatedCount,
        skipped_count: skippedCount,
        cards: state.cards.filter((c) => c.board_id === boardId && c.archived_at === null),
      };
    },

    async moveBoard(id, groupId, index) {
      const board = state.boards.find((item) => item.id === id);
      if (!board || !groups.some((group) => group.id === groupId)) {
        return listBoardsSync();
      }
      const oldGroup = board.group_id;
      const target = state.boards
        .filter((item) => item.group_id === groupId && item.id !== id)
        .sort((left, right) => left.position - right.position || left.id - right.id);
      const slot = Math.max(0, Math.min(index, target.length));
      target.splice(slot, 0, { ...board, group_id: groupId });
      const placed = new Map(target.map((item, position) => [item.id, { ...item, position }]));
      state.boards = state.boards
        .filter((item) => item.id !== id && item.group_id !== groupId)
        .concat([...placed.values()]);
      if (oldGroup !== groupId) {
        const left = state.boards
          .filter((item) => item.group_id === oldGroup)
          .sort((a, b) => a.position - b.position || a.id - b.id)
          .map((item, position) => ({ ...item, position }));
        const others = state.boards.filter((item) => item.group_id !== oldGroup);
        state.boards = [...others, ...left];
      }
      return listBoardsSync();
    },

    async deleteBoard(id) {
      state.boards = state.boards.filter((board) => board.id !== id);
      state.columns = state.columns.filter((column) => column.board_id !== id);
      state.cards = state.cards.filter((card) => card.board_id !== id);
      return listBoardsSync();
    },

    async listColumns(boardId) {
      return listColumnsSync(boardId);
    },

    async createColumn(boardId, name) {
      const position = state.columns.filter((column) => column.board_id === boardId).length;
      state.columns = [
        ...state.columns,
        { id: nextColumnId, board_id: boardId, name, position, accent: null },
      ];
      nextColumnId += 1;
      return listColumnsSync(boardId);
    },

    async renameColumn(id, name) {
      const column = state.columns.find((item) => item.id === id);
      state.columns = state.columns.map((item) => (item.id === id ? { ...item, name } : item));
      return listColumnsSync(column?.board_id ?? 0);
    },

    async deleteColumn(id) {
      const column = state.columns.find((item) => item.id === id);
      if (!column) {
        return listColumnsSync(1);
      }
      if (state.cards.some((card) => card.column_id === id)) {
        throw new Error("Move the cards off this column first.");
      }
      const total = state.columns.filter((item) => item.board_id === column.board_id).length;
      if (total <= 1) {
        throw new Error("A board keeps at least one column.");
      }
      state.columns = state.columns.filter((item) => item.id !== id);
      return listColumnsSync(column.board_id);
    },

    async moveColumn(id, index) {
      const column = state.columns.find((item) => item.id === id);
      if (!column) {
        return listColumnsSync(1);
      }
      const ordered = state.columns
        .filter((item) => item.board_id === column.board_id && item.id !== id)
        .sort((left, right) => left.position - right.position || left.id - right.id);
      const slot = Math.max(0, Math.min(index, ordered.length));
      ordered.splice(slot, 0, column);
      state.columns = state.columns.map((item) => {
        if (item.board_id !== column.board_id) {
          return item;
        }
        const position = ordered.findIndex((entry) => entry.id === item.id);
        return { ...item, position };
      });
      return listColumnsSync(column.board_id);
    },

    async setColumnAccent(columnId, accent) {
      const column = state.columns.find((item) => item.id === columnId);
      if (!column) {
        throw new Error(`No column with id ${columnId}`);
      }
      const normalized = accent === null || accent === "neutral" ? null : accent;
      state.columns = state.columns.map((item) =>
        item.id === columnId ? { ...item, accent: normalized } : item,
      );
      return listColumnsSync(column.board_id);
    },

    async listBoardCards(boardId) {
      return listBoardCardsSync(boardId);
    },

    async getBoardSnapshot(boardId, includeArchived = false): Promise<BoardSnapshot> {
      const board = state.boards.find((b) => b.id === boardId);
      if (!board) {
        throw new Error(`No board with id ${boardId}`);
      }
      const group = groups.find((g) => g.id === board.group_id) ?? null;
      const columns = state.columns
        .filter((c) => c.board_id === boardId)
        .sort((a, b) => a.position - b.position || a.id - b.id)
        .map((c) => ({ ...c }));
      const cards = listBoardCardsSync(boardId);
      const archivedCards = includeArchived
        ? state.cards
            .filter((c) => c.board_id === boardId && c.archived_at !== null)
            .map((c) => ({ ...c, assignees: [...c.assignees] }))
        : undefined;
      return {
        board: { ...board },
        group: group ? { ...group } : null,
        columns,
        cards,
        ...(archivedCards ? { archived_cards: archivedCards } : {}),
        cards_truncated: false,
        archived_truncated: false,
      };
    },

    async listArchivedBoardCards(boardId) {
      return listArchivedSync(boardId);
    },

    async addBoardCard(boardId, columnId, title) {
      const board = state.boards.find((item) => item.id === boardId);
      const position = state.cards.filter((card) => card.column_id === columnId).length + 1;
      state.cards = [
        ...state.cards,
        {
          id: state.nextCardId,
          column_id: columnId,
          title,
          position,
          card_date: null,
          at_time: null,
          description: null,
          card_type: "simple",
          board_id: boardId,
          board_name: board?.name ?? "Board",
          completed_at: null,
          archived_at: null,
          lane: state.columns.find((item) => item.id === columnId)?.name ?? "Today",
          diablo_marked_at: null,
          remind_minutes: null,
          reminded_at: null,
          cadence: null,
          assignee: null,
          assignees: [],
          priority: null,
          external_source: null,
          external_key: null,
          agent_pulse: null,
          pulse_note: null,
          pulse_updated_at: null,
        },
      ];
      state.nextCardId += 1;
      return listBoardCardsSync(boardId);
    },

    async addBoardCardWithDetails(boardId, columnId, title, description, priority, assignees) {
      const cleanTitle = title.trim();
      if (cleanTitle.length === 0) {
        throw new Error("A card needs a title.");
      }
      if (priority !== null && (priority < 1 || priority > 99)) {
        throw new Error("Priority must be between 1 and 99.");
      }
      const cleanAssignees = assignees ? normalizePreviewAssignees(assignees) : [];
      const board = state.boards.find((item) => item.id === boardId);
      const col = state.columns.find((item) => item.id === columnId);
      state.cards = state.cards.map((card) =>
        card.column_id === columnId && card.archived_at === null
          ? { ...card, position: card.position + 1 }
          : card,
      );
      const cleanDesc = description && description.trim().length > 0 ? description.trim() : null;
      state.cards = [
        ...state.cards,
        {
          id: state.nextCardId,
          column_id: columnId,
          title: cleanTitle,
          position: 0,
          card_date: null,
          at_time: null,
          description: cleanDesc,
          card_type: "simple",
          board_id: boardId,
          board_name: board?.name ?? "Board",
          completed_at: null,
          archived_at: null,
          lane: col?.name ?? "Today",
          diablo_marked_at: null,
          remind_minutes: null,
          reminded_at: null,
          cadence: null,
          assignee: cleanAssignees[0] ?? null,
          assignees: cleanAssignees,
          priority,
          external_source: null,
          external_key: null,
          agent_pulse: null,
          pulse_note: null,
          pulse_updated_at: null,
        },
      ];
      state.nextCardId += 1;
      return listBoardCardsSync(boardId);
    },

    async updateBoardCard(id, title) {
      const trimmed = title.trim();
      if (trimmed.length === 0) {
        throw new Error("A card needs a title.");
      }
      const card = state.cards.find((item) => item.id === id);
      if (!card) {
        return listBoardCardsSync(1);
      }
      state.cards = state.cards.map((item) => (item.id === id ? { ...item, title: trimmed } : item));
      return listBoardCardsSync(card.board_id);
    },

    async moveBoardCard(cardId, columnId, position) {
      return moveCardSync(cardId, columnId, position);
    },

    async moveBoardCardToBoard(cardId, targetBoardId, targetColumnId) {
      const card = state.cards.find((item) => item.id === cardId && item.archived_at === null);
      if (!card) {
        throw new Error(`No active card with id ${cardId}`);
      }
      const targetBoard = state.boards.find((item) => item.id === targetBoardId);
      if (!targetBoard) {
        throw new Error(`No board with id ${targetBoardId}`);
      }
      const targetColumn = state.columns.find(
        (item) => item.id === targetColumnId && item.board_id === targetBoardId,
      );
      if (!targetColumn) {
        throw new Error(`No column with id ${targetColumnId} on board ${targetBoardId}`);
      }
      const movedCard: BoardCard = {
        ...card,
        board_id: targetBoardId,
        board_name: targetBoard.name,
        column_id: targetColumnId,
        lane: targetColumn.name,
        position: 0,
      };
      state.cards = state.cards.map((item) => {
        if (item.id === cardId) {
          return movedCard;
        }
        if (item.column_id === targetColumnId) {
          return { ...item, position: item.position + 1 };
        }
        return item;
      });
      return { ...movedCard };
    },

    async placeBoardCard(id, columnId, index, assignee) {
      moveCardSync(id, columnId, index);
      return setAssigneeSync(id, assignee);
    },

    async setBoardCardAssignees(id, assignees) {
      return setAssigneesSync(id, assignees);
    },

    async addBoardCardAssignee(id, assignee) {
      const card = state.cards.find((item) => item.id === id);
      const slug = normalizePreviewAssigneeKey(assignee);
      if (!card || card.assignees.includes(slug)) {
        return listBoardCardsSync(card?.board_id ?? 1);
      }
      return setAssigneesSync(id, [...card.assignees, slug]);
    },

    async removeBoardCardAssignee(id, assignee) {
      const card = state.cards.find((item) => item.id === id);
      const slug = normalizePreviewAssigneeKey(assignee);
      if (!card) {
        return listBoardCardsSync(1);
      }
      return setAssigneesSync(
        id,
        card.assignees.filter((item) => item !== slug),
      );
    },

    async placeBoardCardWithAssignees(
      id,
      columnId,
      index,
      assignees,
      priority,
      shiftedPriorities,
    ) {
      const card = state.cards.find((item) => item.id === id);
      if (!card) {
        throw new Error(`No card with id ${id}`);
      }
      moveCardSync(id, columnId, index);
      setAssigneesSync(id, assignees);
      const shiftMap = new Map<number, number>();
      for (const shift of shiftedPriorities) {
        if (shift.priority >= 1 && shift.priority <= 99) {
          shiftMap.set(shift.id, shift.priority);
        }
      }
      state.cards = state.cards.map((item) => {
        if (item.id === id) {
          if (priority.mode === "clear") {
            return { ...item, priority: null };
          }
          if (priority.mode === "set") {
            return { ...item, priority: priority.value };
          }
          return item;
        }
        const shifted = shiftMap.get(item.id);
        return shifted !== undefined ? { ...item, priority: shifted } : item;
      });
      return listBoardCardsSync(card.board_id);
    },

    async listAssignedCards(assignee, boardId, includeCompleted) {
      const slug = normalizePreviewAssigneeKey(assignee);
      return state.cards
        .filter((card) => {
          if (card.archived_at !== null) {
            return false;
          }
          if (boardId !== undefined && boardId !== null && card.board_id !== boardId) {
            return false;
          }
          if (!includeCompleted && card.completed_at !== null) {
            return false;
          }
          return card.assignees.includes(slug);
        })
        .slice(0, 200);
    },

    async deleteBoardCard(id) {
      const card = state.cards.find((item) => item.id === id);
      if (card && card.archived_at !== null) {
        state.cards = state.cards.filter((item) => item.id !== id);
      }
      return listArchivedSync(card?.board_id ?? 1);
    },

    async setBoardCardDate(id, day) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) => (item.id === id ? { ...item, card_date: day } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardTime(id, at) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) => (item.id === id ? { ...item, at_time: at } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardDescription(id, description) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) => (item.id === id ? { ...item, description } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardType(id, cardType) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) =>
        item.id === id ? { ...item, card_type: cardType } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardCompleted(id, completed) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) => {
        if (item.id !== id) {
          return item;
        }
        if (completed && item.cadence && item.card_date) {
          return {
            ...item,
            card_date: advancePreviewDate(item.card_date, item.cadence),
            completed_at: null,
            reminded_at: null,
          };
        }
        if (completed) {
          return { ...item, completed_at: item.completed_at ?? new Date().toISOString() };
        }
        return { ...item, completed_at: null };
      });
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardCadence(id, cadence) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) => (item.id === id ? { ...item, cadence } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardAssignee(id, assignee) {
      return setAssigneeSync(id, assignee);
    },

    async setBoardCardPriority(id, priority) {
      const card = state.cards.find((item) => item.id === id);
      const next = priority !== null && priority >= 1 && priority <= 99 ? priority : null;
      state.cards = state.cards.map((item) => (item.id === id ? { ...item, priority: next } : item));
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardForgejoRef(cardId, forgejoRef) {
      const existing = state.cards.find((item) => item.id === cardId);
      if (!existing) {
        throw new Error(`No board card with id ${cardId}`);
      }
      const nextRef =
        forgejoRef === null || forgejoRef.trim().length === 0
          ? null
          : validatePreviewForgejoRef(forgejoRef);
      const updated: BoardCard = { ...existing, forgejo_ref: nextRef };
      state.cards = state.cards.map((item) => (item.id === cardId ? updated : item));
      state.emitStoreChanged("boards", "card-updated", [cardId]);
      return { ...updated };
    },

    async setBoardCardDiabloMark(id, marked) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) => {
        if (item.id !== id) {
          return item;
        }
        if (marked) {
          return { ...item, diablo_marked_at: item.diablo_marked_at ?? new Date().toISOString() };
        }
        return { ...item, diablo_marked_at: null };
      });
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async setBoardCardReminder(id, minutes) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) =>
        item.id === id ? { ...item, remind_minutes: minutes, reminded_at: null } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async dismissBoardCardReminder(id) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) =>
        item.id === id ? { ...item, reminded_at: new Date().toISOString() } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async dueBoardCards(now) {
      const clock = new Date(`${now.replace(" ", "T")}:00`);
      return state.cards
        .filter((card) => {
          if (card.card_type !== "advanced" || card.card_date === null || card.at_time === null) {
            return false;
          }
          if (
            card.completed_at !== null ||
            card.archived_at !== null ||
            card.remind_minutes === null
          ) {
            return false;
          }
          if (card.reminded_at !== null) {
            return false;
          }
          const due = new Date(`${card.card_date}T${card.at_time}:00`);
          due.setMinutes(due.getMinutes() - card.remind_minutes);
          return clock.getTime() >= due.getTime();
        })
        .map((card) => ({ ...card }));
    },

    async archiveBoardCard(id) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) =>
        item.id === id ? { ...item, archived_at: item.archived_at ?? new Date().toISOString() } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async restoreBoardCard(id) {
      const card = state.cards.find((item) => item.id === id);
      state.cards = state.cards.map((item) =>
        item.id === id ? { ...item, archived_at: null } : item,
      );
      return listBoardCardsSync(card?.board_id ?? 1);
    },

    async listCardEvents() {
      return [];
    },

    async listCardDiabloLines() {
      return [];
    },

    async confirmDiabloCard() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async replyDiabloCard() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async listQueuedDiabloCards() {
      return state.cards
        .filter((card) => card.diablo_marked_at !== null)
        .map((card) => ({ ...card }));
    },

    async listCalendarEvents() {
      return listEventsSync();
    },

    async listCalendarEventsRange(fromDay, toDay, limit = 500) {
      const cap = limit > 0 ? Math.min(limit, 500) : 500;
      return listEventsSync()
        .filter((ev) => ev.day >= fromDay && ev.day <= toDay)
        .slice(0, cap);
    },

    async listDatedBoardCards() {
      return state.cards
        .filter((card) => card.card_type === "advanced" && card.card_date && card.archived_at === null)
        .map((card) => ({ ...card }));
    },

    async addCalendarEvent(day, kind, text, at, durationMinutes) {
      let cleanDuration: number | null = null;
      if (durationMinutes !== undefined && durationMinutes !== null) {
        if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
          throw new Error("Calendar event duration must be between 1 and 1440 minutes.");
        }
        cleanDuration = durationMinutes;
      }
      events = [
        ...events,
        { id: nextEventId, day, kind, text, at_time: at, duration_minutes: cleanDuration },
      ];
      nextEventId += 1;
      return listEventsSync();
    },

    async updateCalendarEvent(id, text, at, durationMinutes) {
      const normalizedDuration = durationMinutes ?? null;
      let cleanDuration: number | null = null;
      if (normalizedDuration !== null) {
        if (
          !Number.isInteger(normalizedDuration) ||
          normalizedDuration < 1 ||
          normalizedDuration > 1440
        ) {
          throw new Error("Calendar event duration must be between 1 and 1440 minutes.");
        }
        cleanDuration = normalizedDuration;
      }
      events = events.map((event) =>
        event.id === id
          ? {
              ...event,
              text,
              at_time: at,
              duration_minutes: cleanDuration,
            }
          : event,
      );
      return listEventsSync();
    },

    async deleteCalendarEvent(id) {
      events = events.filter((event) => event.id !== id);
      return listEventsSync();
    },

    async calendarAskDiablo() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async hermesNewSession() {
      throw new Error(DIABLO_PREVIEW_ERROR);
    },

    async getForgejoBadgeConfig(): Promise<ForgejoBadgeConfigView> {
      if (!previewForgejoConfig) {
        return { configured: false, base_url: null, allow_local_http: false };
      }
      return {
        configured: true,
        base_url: previewForgejoConfig.baseUrl,
        allow_local_http: previewForgejoConfig.allowLocalHttp,
      };
    },

    async setForgejoBadgeConfig(baseUrl, token, allowLocalHttp): Promise<ForgejoBadgeConfigView> {
      const normalizedUrl = validatePreviewForgejoBaseUrl(baseUrl, allowLocalHttp);
      const cleanToken = validatePreviewForgejoToken(token);
      previewForgejoConfig = {
        baseUrl: normalizedUrl,
        token: cleanToken,
        allowLocalHttp,
      };
      return {
        configured: true,
        base_url: normalizedUrl,
        allow_local_http: allowLocalHttp,
      };
    },

    async clearForgejoBadgeConfig() {
      previewForgejoConfig = null;
    },

    async setBoardCardLinkedDoc(cardId, docKind, docRef) {
      const existing = state.cards.find((c) => c.id === cardId);
      if (!existing) throw new Error(`No board card with id ${cardId}`);
      if ((docKind === null) !== (docRef === null)) {
        throw new Error("Invalid linked document reference.");
      }
      const nextKind = docKind;
      const nextRef = docRef ? docRef.trim() : null;
      const parsedDraftId =
        nextKind === "draft" && nextRef && /^[1-9][0-9]*$/.test(nextRef)
          ? Number(nextRef)
          : null;
      const updated: BoardCard = {
        ...existing,
        linked_doc_kind: nextKind,
        linked_doc_ref: nextRef,
        linked_draft_id: parsedDraftId,
      };
      state.cards = state.cards.map((c) => (c.id === cardId ? updated : c));
      state.emitStoreChanged("cards", "update", [cardId]);
      return { ...updated };
    },

    async listCardsForLinkedDoc(docKind, docRef) {
      const normRef = docRef.trim();
      return state.cards
        .filter(
          (c) =>
            c.archived_at === null &&
            c.linked_doc_kind === docKind &&
            c.linked_doc_ref === normRef,
        )
        .map((c) => ({
          card_id: c.id,
          board_id: c.board_id,
          board_name: c.board_name,
          column_id: c.column_id,
          column_name:
            state.columns.find((col) => col.id === c.column_id)?.name ?? c.lane,
          title: c.title,
          card_date: c.card_date,
          completed_at: c.completed_at,
          updated_at: state.nowStamp(),
        }));
    },

    async spawnCardForDoc(docKind, docRef, boardId, columnId, title, excerpt) {
      const trimmedTitle = title.trim();
      if (trimmedTitle.length === 0) throw new Error("A card needs a title.");
      const col = state.columns.find((c) => c.id === columnId && c.board_id === boardId);
      if (!col) throw new Error("Target column was not found on that board.");
      const cleanExcerpt = excerpt.trim().slice(0, 500);
      const normRef = docRef.trim();
      const parsedDraftId =
        docKind === "draft" && /^[1-9][0-9]*$/.test(normRef) ? Number(normRef) : null;
      const maxPos = state.cards
        .filter((c) => c.column_id === columnId && c.archived_at === null)
        .reduce((m, c) => Math.max(m, c.position), -1);
      const created: BoardCard = {
        id: state.nextCardId,
        column_id: columnId,
        title: trimmedTitle,
        position: maxPos + 1,
        card_date: null,
        at_time: null,
        description: cleanExcerpt.length > 0 ? cleanExcerpt : null,
        card_type: "simple",
        board_id: boardId,
        board_name: state.boards.find((b) => b.id === boardId)?.name ?? "Board",
        completed_at: null,
        archived_at: null,
        lane: col.name,
        diablo_marked_at: null,
        remind_minutes: null,
        reminded_at: null,
        cadence: null,
        assignee: null,
        assignees: [],
        priority: null,
        external_source: null,
        external_key: null,
        agent_pulse: null,
        pulse_note: null,
        pulse_updated_at: null,
        linked_doc_kind: docKind,
        linked_doc_ref: normRef,
        linked_draft_id: parsedDraftId,
      };
      state.nextCardId += 1;
      state.cards = [...state.cards, created];
      state.emitStoreChanged("cards", "add", [created.id]);
      return { ...created };
    },

    async fetchForgejoRefStatus(forgejoRef): Promise<ForgejoRefStatus> {
      const canonical = validatePreviewForgejoRef(forgejoRef);
      if (!previewForgejoConfig) {
        throw new Error("Forgejo badges are not configured.");
      }
      const [repoPart = "", numPart = "0"] = canonical.split("#");
      const [owner = "", repo = ""] = repoPart.split("/");
      const number = Number(numPart);
      return {
        forgejo_ref: canonical,
        number,
        title: `Preview issue #${number}`,
        state: "open",
        is_pr: false,
        merged: false,
        url: `${previewForgejoConfig.baseUrl}/${owner}/${repo}/issues/${number}`,
        fetched_at: new Date().toISOString(),
      };
    },
  };
}
