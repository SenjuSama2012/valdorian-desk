import type { BoardCard, DeskClient } from "./desk";

export const DIABLO_DATE_PROMPT_KEY = "desk-diablo-date-prompt";

export function readDiabloDatePrompt(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(DIABLO_DATE_PROMPT_KEY) === "on";
  } catch {
    return false;
  }
}

export function writeDiabloDatePrompt(storage: Pick<Storage, "setItem">, enabled: boolean): void {
  try {
    storage.setItem(DIABLO_DATE_PROMPT_KEY, enabled ? "on" : "off");
  } catch {
    // ignore storage errors
  }
}

export type DiabloBatchResult = {
  synced: number;
  failures: Array<{ cardId: number; title: string; error: string }>;
};

/** Sequentially dispatch each queued card to Diablo via confirmDiabloCard, collecting per-card errors. */
export async function syncQueuedDiabloCards(
  client: Pick<DeskClient, "confirmDiabloCard">,
  queued: readonly BoardCard[],
): Promise<DiabloBatchResult> {
  let synced = 0;
  const failures: Array<{ cardId: number; title: string; error: string }> = [];
  for (const card of queued) {
    try {
      await client.confirmDiabloCard(card.id);
      synced += 1;
    } catch (err: unknown) {
      failures.push({
        cardId: card.id,
        title: card.title,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { synced, failures };
}
