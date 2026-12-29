import type { FocusHost } from "../slices";
import type { BoardCard, FocusLineRecord, FocusSitting } from "../types";
import type { PreviewState } from "./state";

export function createPreviewFocusHost(state: PreviewState): FocusHost {
  let focusLines: FocusLineRecord[] = [];
  let nextFocusLineId = 1;
  let sitting: FocusSitting = {
    id: 1,
    body: "",
    pinned_card_id: null,
    updated_at: "2026-12-08T00:00:00.000Z",
  };

  function listFocusLinesSync(): FocusLineRecord[] {
    return [...focusLines]
      .sort((a, b) => a.position - b.position || b.id - a.id)
      .map((line) => ({ ...line }));
  }

  return {
    async listFocusLines() {
      return listFocusLinesSync();
    },

    async addFocusLine(text) {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw new Error("A Focus line needs text.");
      }
      const minPos = focusLines.reduce((min, line) => Math.min(min, line.position), 0);
      const stamp = state.nowStamp();
      const created: FocusLineRecord = {
        id: nextFocusLineId,
        text: trimmed,
        done: false,
        position: focusLines.length === 0 ? 0 : minPos - 1,
        created_at: stamp,
        updated_at: stamp,
      };
      nextFocusLineId += 1;
      focusLines = [created, ...focusLines];
      state.bus.emit("focus-changed", undefined);
      state.emitStoreChanged("focus", "add", [created.id]);
      return { ...created };
    },

    async setFocusLineDone(id, done) {
      const existing = focusLines.find((line) => line.id === id);
      if (!existing) {
        throw new Error(`No Focus line with id ${id}`);
      }
      const updated = { ...existing, done, updated_at: state.nowStamp() };
      focusLines = focusLines.map((line) => (line.id === id ? updated : line));
      state.bus.emit("focus-changed", undefined);
      state.emitStoreChanged("focus", "done", [id]);
      return { ...updated };
    },

    async updateFocusLine(id, text) {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw new Error("A Focus line needs text.");
      }
      const existing = focusLines.find((line) => line.id === id);
      if (!existing) {
        throw new Error(`No Focus line with id ${id}`);
      }
      const updated = { ...existing, text: trimmed, updated_at: state.nowStamp() };
      focusLines = focusLines.map((line) => (line.id === id ? updated : line));
      state.bus.emit("focus-changed", undefined);
      state.emitStoreChanged("focus", "update", [id]);
      return { ...updated };
    },

    async deleteFocusLine(id) {
      focusLines = focusLines.filter((line) => line.id !== id);
      state.bus.emit("focus-changed", undefined);
      state.emitStoreChanged("focus", "delete", [id]);
    },

    async reorderFocusLines(orderedIds) {
      if (orderedIds.length > 512) {
        throw new Error("Cannot reorder more than 512 Focus lines at once.");
      }
      const seen = new Set<number>();
      for (const id of orderedIds) {
        if (seen.has(id)) {
          throw new Error(`Duplicate Focus line id ${id} in reorder request.`);
        }
        seen.add(id);
      }
      if (orderedIds.length === 0) {
        return listFocusLinesSync();
      }
      const existing = [...focusLines].sort((a, b) => a.position - b.position || b.id - a.id);
      const byId = new Map(existing.map((line) => [line.id, line]));
      const ordered: FocusLineRecord[] = [];
      const placed = new Set<number>();
      for (const id of orderedIds) {
        const line = byId.get(id);
        if (line && !placed.has(id)) {
          placed.add(id);
          ordered.push(line);
        }
      }
      for (const line of existing) {
        if (!placed.has(line.id)) {
          placed.add(line.id);
          ordered.push(line);
        }
      }
      const stamp = state.nowStamp();
      const changedIds: number[] = [];
      focusLines = ordered.map((line, index) => {
        if (line.position === index) {
          return line;
        }
        changedIds.push(line.id);
        return { ...line, position: index, updated_at: stamp };
      });
      state.bus.emit("focus-changed", undefined);
      if (changedIds.length > 0) {
        state.emitStoreChanged("focus", "reorder", changedIds);
      }
      return listFocusLinesSync();
    },

    async focusSitting() {
      if (sitting.pinned_card_id !== null) {
        const active = state.cards.some(
          (card) => card.id === sitting.pinned_card_id && card.archived_at === null,
        );
        if (!active) {
          sitting = { ...sitting, pinned_card_id: null };
        }
      }
      return { ...sitting };
    },

    async saveFocusSitting(body) {
      sitting = { ...sitting, body, updated_at: state.nowStamp() };
      return { ...sitting };
    },

    async appendFocusSittingLine(line) {
      const cleaned = line.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 500);
      if (cleaned.length === 0) {
        throw new Error("Sprint summary line cannot be empty.");
      }
      const nextBody = sitting.body.trim().length === 0
        ? cleaned
        : `${sitting.body.replace(/\n+$/, "")}\n${cleaned}`;
      if (nextBody.length > 64 * 1024) {
        throw new Error("Focus sitting log has reached its 64 KiB limit.");
      }
      sitting = { ...sitting, body: nextBody, updated_at: state.nowStamp() };
      state.emitStoreChanged("focus", "sitting", [1]);
      return { ...sitting };
    },

    async setFocusPinnedCard(cardId) {
      if (cardId !== null) {
        const active = state.cards.some(
          (card) => card.id === cardId && card.archived_at === null,
        );
        if (!active) {
          throw new Error(`No active board card with id ${cardId}`);
        }
      }
      sitting = { ...sitting, pinned_card_id: cardId, updated_at: state.nowStamp() };
      return { ...sitting };
    },

    async graduateFocusLine(lineId, boardId, columnId) {
      const line = focusLines.find((item) => item.id === lineId);
      if (!line) {
        throw new Error(`No Focus line with id ${lineId}`);
      }
      const position = state.cards.filter((card) => card.column_id === columnId).length + 1;
      const created: BoardCard = {
        id: state.nextCardId,
        column_id: columnId,
        title: line.text,
        position,
        card_date: null,
        at_time: null,
        description: null,
        card_type: "simple",
        board_id: boardId,
        board_name: state.boards.find((b) => b.id === boardId)?.name ?? "Board",
        completed_at: null,
        archived_at: null,
        lane: state.columns.find((c) => c.id === columnId)?.name ?? "Today",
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
      };
      state.nextCardId += 1;
      state.cards = [...state.cards, created];
      focusLines = focusLines.map((item) =>
        item.id === lineId ? { ...item, done: true, updated_at: state.nowStamp() } : item,
      );
      state.bus.emit("focus-changed", undefined);
      state.emitStoreChanged("focus", "graduate", [lineId]);
      state.emitStoreChanged("cards", "add", [created.id]);
      return { ...created };
    },

    async importFocusLegacy(lines, sittingBody) {
      for (const item of lines) {
        const trimmed = item.text.trim();
        if (trimmed.length === 0) {
          continue;
        }
        if (focusLines.some((line) => line.text.toLowerCase() === trimmed.toLowerCase())) {
          continue;
        }
        const stamp = state.nowStamp();
        focusLines = [
          ...focusLines,
          {
            id: nextFocusLineId,
            text: trimmed,
            done: item.done,
            position: focusLines.length,
            created_at: stamp,
            updated_at: stamp,
          },
        ];
        nextFocusLineId += 1;
      }
      if (sitting.body.trim().length === 0 && sittingBody.trim().length > 0) {
        sitting = { ...sitting, body: sittingBody, updated_at: state.nowStamp() };
      }
      state.bus.emit("focus-changed", undefined);
      state.emitStoreChanged("focus", "import", []);
      return listFocusLinesSync();
    },
  };
}
