import { describe, expect, test } from "bun:test";
import type { BoardCard } from "./desk";
import {
  DIABLO_DATE_PROMPT_KEY,
  readDiabloDatePrompt,
  syncQueuedDiabloCards,
  writeDiabloDatePrompt,
} from "./diabloSync";

function card(id: number, title: string): BoardCard {
  return {
    id,
    column_id: 1,
    title,
    position: 0,
    card_date: "2026-12-10",
    at_time: null,
    description: null,
    card_type: "advanced",
    board_id: 1,
    board_name: "Board",
    completed_at: null,
    archived_at: null,
    lane: "Today",
    diablo_marked_at: "2026-12-08T00:00:00Z",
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
}

describe("diabloSync", () => {
  test("persists opt-in date prompt toggle", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };
    expect(readDiabloDatePrompt(storage)).toBe(false);
    writeDiabloDatePrompt(storage, true);
    expect(map.get(DIABLO_DATE_PROMPT_KEY)).toBe("on");
    expect(readDiabloDatePrompt(storage)).toBe(true);
    writeDiabloDatePrompt(storage, false);
    expect(readDiabloDatePrompt(storage)).toBe(false);
  });

  test("dispatches queued cards sequentially and reports per-card errors", async () => {
    const sent: number[] = [];
    const client = {
      async confirmDiabloCard(id: number) {
        sent.push(id);
        if (id === 2) {
          throw new Error("Diablo offline");
        }
        return [];
      },
    };
    const result = await syncQueuedDiabloCards(client, [
      card(1, "First"),
      card(2, "Second"),
      card(3, "Third"),
    ]);
    expect(sent).toEqual([1, 2, 3]);
    expect(result.synced).toBe(2);
    expect(result.failures).toEqual([
      { cardId: 2, title: "Second", error: "Diablo offline" },
    ]);
  });
});
